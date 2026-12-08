const test = require("node:test"), assert = require("node:assert/strict");
const IGC = require("../extension/ig-core.js");

test("短碼換算 media id", () => {
  assert.equal(IGC.codeToMediaId("DfXFeFgs0a_"), "4023708849813014207");
  assert.equal(IGC.codeToMediaId("B"), "1");
  assert.equal(IGC.codeToMediaId(""), null);
  assert.equal(IGC.codeToMediaId("abc!"), null);
});

test("認得三種 Reels 網址", () => {
  const want = { code: "DfXFeFgs0a_", url: "https://www.instagram.com/reel/DfXFeFgs0a_/" };
  assert.deepEqual(IGC.parseReelUrl("https://www.instagram.com/reel/DfXFeFgs0a_/"), { ...want, user: null });
  assert.deepEqual(IGC.parseReelUrl("https://www.instagram.com/reels/DfXFeFgs0a_/?igsh=xyz"), { ...want, user: null });
  assert.deepEqual(IGC.parseReelUrl("https://www.instagram.com/some.user_1/reel/DfXFeFgs0a_"), { ...want, user: "some.user_1" });
});

test("不是 Reels 的網址回 null", () => {
  for (const u of ["https://www.instagram.com/", "https://www.instagram.com/someone/", "https://www.instagram.com/someone/reels/",
    "https://www.instagram.com/reels/", "https://www.instagram.com/p/DfXFeFgs0a_/", "https://www.threads.com/reel/DfXFeFgs0a_/",
    "http://www.instagram.com/reel/DfXFeFgs0a_/", "https://evil.com/reel/DfXFeFgs0a_/", "not a url", "", null])
    assert.equal(IGC.parseReelUrl(u), null, String(u));
});

test("判斷是不是帳號的 Reels 分頁", () => {
  assert.equal(IGC.reelsTabUrl("abc.def"), "https://www.instagram.com/abc.def/reels/");
  assert.equal(IGC.isReelsTab("/abc.def/reels/", "abc.def"), true);
  assert.equal(IGC.isReelsTab("/ABC.def/reels", "abc.def"), true);
  assert.equal(IGC.isReelsTab("/accounts/login/", "abc.def"), false);
  assert.equal(IGC.isReelsTab("/abc.def/", "abc.def"), false);
});

// 仿照 Reels 分頁 /api/graphql 回應的形狀（節錄）
const fixture = {
  data: {
    xdt_api__v1__clips__user__connection_v2: {
      edges: [
        { node: { media: { pk: "1", code: "PINNED1", play_count: 131120, like_count: 900, clips_tab_pinned_user_ids: ["555"], user: { username: "creator", pk: "555" } }, __typename: "XDTClipsItem" }, cursor: "a" },
        { node: { media: { pk: "2", code: "NORMAL2", play_count: 2268, clips_tab_pinned_user_ids: [], user: { username: "creator" } } } },
        { node: { media: { pk: "3", code: "NULLPIN3", play_count: 7691, clips_tab_pinned_user_ids: null, user: { username: "creator" } } } },
        { node: { media: { pk: "4", code: "NOVIEWS4", play_count: null, user: { username: "creator" } } } },
        { node: { media: { pk: "5", code: "OTHER5", play_count: 99, user: { username: "someone_else" } } } },
        { node: { media: { pk: "6", code: "STRVIEWS6", play_count: "12000" } } },
      ],
      page_info: { has_next_page: true, end_cursor: "x" },
    },
  },
  extensions: { is_final: true },
};

test("從 graphql JSON 收集短碼、觀看數、置頂", () => {
  const out = [], seen = new Set();
  IGC.collectFromText(JSON.stringify(fixture), out, seen);
  assert.deepEqual(out.map((r) => [r.code, r.views, r.pinned]), [
    ["PINNED1", 131120, true], ["NORMAL2", 2268, false], ["NULLPIN3", 7691, false], ["OTHER5", 99, false], ["STRVIEWS6", 12000, false]]);
  // 同一份再收一次不會重複
  IGC.collectFromText(JSON.stringify(fixture), out, seen);
  assert.equal(out.length, 5);
  // 只留這個帳號的（沒標作者的也留），數字一定是數字
  const recent = IGC.recentOf(out, "creator", 24);
  assert.deepEqual(recent, [
    { code: "PINNED1", views: 131120, pinned: true }, { code: "NORMAL2", views: 2268, pinned: false },
    { code: "NULLPIN3", views: 7691, pinned: false }, { code: "STRVIEWS6", views: 12000, pinned: false }]);
  assert.equal(IGC.recentOf(out, "creator", 2).length, 2);
});

test("一行一份 JSON 的回應也吃", () => {
  const out = [];
  IGC.collectFromText('{"a":{"code":"X1","play_count":5}}\n{"b":[{"code":"X2","ig_play_count":6}]}\nnot json', out, new Set());
  assert.deepEqual(out.map((r) => r.code), ["X1", "X2"]);
});

const info = { code: "DfXFeFgs0a_", play_count: 10902, ig_play_count: 10950, like_count: 178, comment_count: 186,
  caption: { text: "第一行\n第二行" }, taken_at: 1793883738, user: { username: "creator", pk: "555" } };

test("media info 轉成這支 Reels 的欄位；沒有觀看數回 null", () => {
  assert.deepEqual(IGC.reelFromInfo(info), { url: "https://www.instagram.com/reel/DfXFeFgs0a_/", code: "DfXFeFgs0a_", account: "creator",
    views: 10902, likes: 178, comments: 186, caption: "第一行\n第二行", taken_at: 1793883738 });
  assert.equal(IGC.reelFromInfo({ ...info, play_count: undefined }).views, 10950);
  assert.equal(IGC.reelFromInfo({ ...info, caption: null }).caption, "");
  assert.equal(IGC.reelFromInfo({ ...info, play_count: null, ig_play_count: null }), null);
  assert.equal(IGC.reelFromInfo(null), null);
});

test("組出送進工作台的內容，格式完全照約定", () => {
  const reel = IGC.reelFromInfo(info);
  const now = new Date("2026-12-08T09:05:30.000Z");
  const { filename, data } = IGC.buildPayload(reel, [{ code: "PINNED1", views: 131120, pinned: true }, { code: "NORMAL2", views: "2268", pinned: 0 }], now);
  assert.equal(filename, "ig-reel-DfXFeFgs0a_-2026-12-08-09-05.json");
  assert.deepEqual(data, {
    source: "ig-reels-extension", kind: "ig-reels", fetched_at: "2026-12-08T09:05:30.000Z",
    reels: [{ url: "https://www.instagram.com/reel/DfXFeFgs0a_/", code: "DfXFeFgs0a_", account: "creator", views: 10902, likes: 178, comments: 186,
      caption: "第一行\n第二行", taken_at: 1793883738,
      recent: [{ code: "PINNED1", views: 131120, pinned: true }, { code: "NORMAL2", views: 2268, pinned: false }] }],
  });
  // 缺的數字是 null，不是字串或 undefined
  const p = IGC.buildPayload({ code: "C", account: "@a", views: 1, likes: undefined, comments: "x", taken_at: null }, [], now).data.reels[0];
  assert.equal(p.account, "a"); assert.equal(p.likes, null); assert.equal(p.comments, null); assert.equal(p.taken_at, null); assert.equal(p.caption, "");
  assert.deepEqual(p.recent, []);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
});

test("中位數與顯示用的數字", () => {
  assert.equal(IGC.median([]), null);
  assert.equal(IGC.median([3, 1, 2]), 2);
  assert.equal(IGC.median([4, 1, 3, 2]), 3); // (2+3)/2 四捨五入
  assert.equal(IGC.median([5, null, "7", 1]), 3);
  assert.equal(IGC.fmtViews(7691), "7,691");
  assert.equal(IGC.fmtViews(10000), "1.0 萬");
  assert.equal(IGC.fmtViews(131120), "13.1 萬");
  assert.equal(IGC.fmtViews(null), "?");
  assert.equal(IGC.viewsLabel(7691), "7,691 次觀看");
  assert.equal(IGC.viewsLabel(10902), "1.1 萬次觀看");
  const reel = { code: "SELF", views: 10000 };
  const rec = [{ code: "SELF", views: 1 }, { code: "P", views: 999999, pinned: true }, { code: "A", views: 2000 }, { code: "B", views: 5000 }, { code: "C", views: 3000 }];
  assert.equal(IGC.summary(reel, rec), "這支 1.0 萬次觀看，帳號平常中位數 3,000，約 " + (reel.views / 3000).toFixed(1) + " 倍");
  assert.equal(IGC.summary(reel, rec.slice(0, 4)), "這支 1.0 萬次觀看，帳號近期的 Reels 不夠，沒有基準");
  assert.equal(IGC.summary(reel, []), "這支 1.0 萬次觀看，帳號近期的 Reels 不夠，沒有基準");
});
