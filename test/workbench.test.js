const test = require("node:test"), assert = require("node:assert/strict");
const WB = require("../extension/workbench.js");
test("parseConnect 接受本機來源", () => {
  assert.deepEqual(WB.parseConnect(" http://127.0.0.1:4321#key=abc123 "), { ok: true, origin: "http://127.0.0.1:4321", key: "abc123" });
  assert.equal(WB.parseConnect("http://localhost:80/#key=k").origin, "http://localhost:80");
});
test("parseConnect 拒絕不合規的字串", () => {
  for (const s of ["", "http://127.0.0.1:4321", "http://127.0.0.1:4321#key=", "https://127.0.0.1:4321#key=a", "http://example.com:4321#key=a", "http://127.0.0.1#key=a", "http://127.0.0.1:99999#key=a", "http://127.0.0.1.evil.com:80#key=a", "http://127.0.0.1:4321#x=1"])
    assert.equal(WB.parseConnect(s).ok, false, s);
});
test("originPattern 不含埠號", () => {
  assert.equal(WB.originPattern("http://127.0.0.1:4321"), "http://127.0.0.1/*");
  assert.equal(WB.originPattern("http://localhost:3000"), "http://localhost/*");
});
test("classifyResponse 寬鬆解讀", () => {
  assert.equal(WB.classifyResponse(200, { ok: true, entry: { id: 1 } }).ok, true);
  assert.equal(WB.classifyResponse(400, { ok: false, error: { code: "x", message: "壞了" } }).message, "壞了");
  assert.equal(WB.classifyResponse(200, { ok: false, error: "no" }).message, "no");
  assert.equal(WB.classifyResponse(401, null).status, 401);
});
test("decideDelivery：未連線照舊、成功不下載、失敗退回下載", () => {
  assert.equal(WB.decideDelivery(null, null).mode, "local");
  const sent = WB.decideDelivery({}, { ok: true }, "阿明");
  assert.equal(sent.mode, "sent"); assert.equal(sent.note, "已送進工作台：阿明");
  const down = WB.decideDelivery({}, { network: true });
  assert.equal(down.mode, "fallback"); assert.match(down.note, /工作台沒開，已改成下載檔案/);
  assert.match(WB.decideDelivery({}, { status: 401 }).note, /金鑰/);
});
test("404 優先用伺服器訊息，沒有才說版本太舊", () => {
  const f = WB.classifyResponse(404, { ok: false, error: { code: "no_style", message: "找不到這個風格" } });
  assert.equal(WB.explainFailure(f), "找不到這個風格");
  assert.match(WB.explainFailure(WB.classifyResponse(404, null)), /版本太舊/);
});
test("classifyResponse 成功時保留完整內容", () => {
  const r = WB.classifyResponse(200, { ok: true, styles: [{ id: "a", name: "甲" }], current: "a" });
  assert.equal(r.current, "a"); assert.equal(r.styles[0].name, "甲");
});
// 載入真正的 bg.js（模擬 chrome 與 fetch）跑完整流程
function loadBg(store, fetchImpl) {
  const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
  let handlers = [];
  const ctx = {
    importScripts() {}, WB, AbortController, setTimeout, clearTimeout, URL, fetch: fetchImpl, console,
    chrome: { runtime: { onMessage: { addListener: (f) => handlers.push(f) }, getURL: (x) => x }, tabs: {}, action: {},
      storage: { local: { get: async () => store } } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../extension/bg.js"), "utf8"), ctx);
  return (m) => new Promise((res) => { for (const h of handlers) if (h(m, {}, res) === true) return; });
}
const json = (status, body) => async () => ({ status, json: async () => body });
test("bg：styles 流程回傳 styles 與 current", async () => {
  const send = loadBg({ wb: { origin: "http://127.0.0.1:1", key: "k" } }, json(200, { ok: true, styles: [{ id: "alpha", name: "甲" }], current: "alpha" }));
  const r = await send({ to: "threads-topics-bg", wbStyles: {} });
  assert.equal(r.ok, true); assert.equal(r.current, "alpha"); assert.deepEqual(r.styles, [{ id: "alpha", name: "甲" }]);
});
test("bg：沒選風格不送，直接備援並說明", async () => {
  let called = false;
  const send = loadBg({ wb: { origin: "http://127.0.0.1:1", key: "k" } }, async () => { called = true; return { status: 200, json: async () => ({ ok: true }) }; });
  const r = await send({ to: "threads-topics-bg", wbSend: { filename: "f.json", content: "{}" } });
  assert.equal(called, false); assert.equal(r.connected, true); assert.equal(r.ok, false);
  assert.match(WB.decideDelivery({}, r).note, /請先在擴充套件選風格，已改成下載檔案/);
});
test("bg：送出成功帶風格名稱", async () => {
  const send = loadBg({ wb: { origin: "http://127.0.0.1:1", key: "k", style: "alpha", styleName: "甲" } }, json(200, { ok: true, entry: {} }));
  const r = await send({ to: "threads-topics-bg", wbSend: { filename: "f.json", content: "{}" } });
  assert.equal(r.ok, true); assert.equal(r.styleName, "甲");
});
