// IG Reels 收進對標的純函式（不碰瀏覽器 API），內容腳本與 node 測試共用。
(function (root) {
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const REEL_URL = (code) => "https://www.instagram.com/reel/" + code + "/";

  // 網址裡的短碼 → 數字 media id（IG 固定的 64 進位字母表）；看不懂就回 null
  function codeToMediaId(code) {
    const s = String(code || "").slice(0, 11); // 較長的短碼（私人分享）前 11 碼才是 media id
    if (!s || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
    let n = 0n;
    for (const ch of s) n = n * 64n + BigInt(ALPHABET.indexOf(ch));
    return n.toString();
  }

  // 認得三種 Reels 網址：/reel/<短碼>/、/reels/<短碼>/、/<帳號>/reel/<短碼>/；其他都回 null
  function parseReelUrl(url) {
    let u; try { u = new URL(String(url || "")); } catch (e) { return null; }
    if (u.protocol !== "https:" || !/^(www\.)?instagram\.com$/.test(u.hostname)) return null;
    const m = /^\/(?:([A-Za-z0-9._]+)\/)?reels?\/([A-Za-z0-9_-]+)\/?$/.exec(u.pathname);
    if (!m) return null;
    return { code: m[2], user: m[1] || null, url: REEL_URL(m[2]) };
  }

  // 帳號的 Reels 分頁網址；判斷「現在是不是在這個帳號的 Reels 分頁」也用它
  const reelsTabUrl = (username) => "https://www.instagram.com/" + encodeURIComponent(username) + "/reels/";
  const isReelsTab = (pathname, username) => decodeURIComponent(String(pathname || "")).replace(/\/+$/, "").toLowerCase() === "/" + String(username || "").toLowerCase() + "/reels";

  // 數字或 null，絕不回字串
  const num = (x) => {
    if (typeof x === "number") return Number.isFinite(x) ? x : null;
    if (typeof x === "string" && /^\d+$/.test(x)) return Number(x);
    return null;
  };

  const walk = (o, fn) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach((v) => walk(v, fn));
    fn(o);
    for (const k in o) walk(o[k], fn);
  };

  // 從一份 JSON 裡收集「有短碼也有播放數」的 Reels → { code, views, pinned, owner }
  // out 是陣列，seen 是記錄已收過短碼的 Set（重複出現時只留第一次）
  function collectReels(json, out, seen) {
    walk(json, (o) => {
      if (typeof o.code !== "string" || !o.code) return;
      const views = num(o.play_count != null ? o.play_count : o.ig_play_count);
      if (views === null || seen.has(o.code)) return;
      seen.add(o.code);
      const owner = (o.user && o.user.username) || (o.owner && o.owner.username) || null;
      out.push({ code: o.code, views, pinned: Array.isArray(o.clips_tab_pinned_user_ids) && o.clips_tab_pinned_user_ids.length > 0, owner });
    });
    return out;
  }
  // 頁面回應的文字：通常是一整份 JSON，有時是一行一份
  function collectFromText(text, out, seen) {
    const t = String(text || "");
    try { return collectReels(JSON.parse(t), out, seen); } catch (e) {}
    for (const line of t.split(/\r?\n/)) { let j; try { j = JSON.parse(line); } catch (e) { continue; } collectReels(j, out, seen); }
    return out;
  }

  // 只留這個帳號自己的（沒標作者的也留），最多 24 支，輸出 { code, views, pinned }
  const recentOf = (list, account, max) => list
    .filter((r) => !r.owner || !account || r.owner.toLowerCase() === String(account).toLowerCase())
    .slice(0, max || 24)
    .map((r) => ({ code: r.code, views: r.views, pinned: !!r.pinned }));

  // media info API 回來的 items[0] → 這支 Reels 的欄位；讀不到觀看數就回 null
  function reelFromInfo(item, fallbackCode) {
    if (!item || typeof item !== "object") return null;
    const views = num(item.play_count != null ? item.play_count : item.ig_play_count);
    const code = item.code || fallbackCode;
    const account = item.user && item.user.username;
    if (views === null || !code || !account) return null;
    return { url: REEL_URL(code), code, account: String(account).replace(/^@/, ""), views,
      likes: num(item.like_count), comments: num(item.comment_count),
      caption: (item.caption && typeof item.caption.text === "string") ? item.caption.text : "",
      taken_at: num(item.taken_at) };
  }

  // 檔名用的時間：YYYY-MM-DD-HH-MM（跟 Threads 那邊一樣用 UTC）
  const stamp = (d) => (d || new Date()).toISOString().slice(0, 16).replace(/[:T]/g, "-");
  // 組出要送進工作台的內容（格式由工作台解析，欄位不能亂改）
  function buildPayload(reel, recent, now) {
    const d = now || new Date();
    const r = { url: REEL_URL(reel.code), code: reel.code, account: String(reel.account || "").replace(/^@/, ""),
      views: num(reel.views), likes: num(reel.likes), comments: num(reel.comments),
      caption: typeof reel.caption === "string" ? reel.caption : "", taken_at: num(reel.taken_at),
      recent: (recent || []).map((x) => ({ code: String(x.code), views: num(x.views), pinned: !!x.pinned })) };
    return { filename: "ig-reel-" + reel.code + "-" + stamp(d) + ".json",
      data: { source: "ig-reels-extension", kind: "ig-reels", fetched_at: d.toISOString(), reels: [r] } };
  }

  // 只給畫面顯示用的中位數（工作台會自己算）；沒有數字回 null
  function median(nums) {
    const a = (nums || []).filter((x) => typeof x === "number" && Number.isFinite(x)).sort((x, y) => x - y);
    if (!a.length) return null;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
  }
  // 觀看數寫成好讀的樣子：一萬以上用「萬」，以下加千分位
  function fmtViews(n) {
    if (typeof n !== "number" || !Number.isFinite(n)) return "?";
    if (n >= 1e8) return (n / 1e8).toFixed(1) + " 億";
    if (n >= 1e4) return (n / 1e4).toFixed(1) + " 萬";
    return n.toLocaleString("en-US");
  }
  // 「1.0 萬次觀看」「7,691 次觀看」
  const viewsLabel = (n) => { const t = fmtViews(n); return t + (/[萬億]$/.test(t) ? "" : " ") + "次觀看"; };
  // 結果橫幅的那句話（不含交付狀態的前半句）
  function summary(reel, recent) {
    // 跟工作台同一個算法：扣掉這支和置頂（置頂多半爆過，會拉高基準），至少 3 支才算
    const vals = (recent || []).filter((r) => r.code !== reel.code && !r.pinned).map((r) => r.views);
    const m = vals.length >= 3 ? median(vals) : null;
    const med = m > 0 ? m : null; // 平常都 0 觀看＝沒有基準
    return "這支 " + viewsLabel(reel.views) + "，" + (med === null ? "帳號近期的 Reels 不夠，沒有基準" : "帳號平常中位數 " + fmtViews(med) + "，約 " + (reel.views / med).toFixed(1) + " 倍");
  }

  const api = { ALPHABET, codeToMediaId, parseReelUrl, reelsTabUrl, isReelsTab, collectReels, collectFromText, recentOf, reelFromInfo, buildPayload, median, fmtViews, viewsLabel, summary, stamp };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.IGC = api;
})(typeof self !== "undefined" ? self : this);
