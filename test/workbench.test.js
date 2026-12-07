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
