importScripts("workbench.js");
// 內容腳本不能自己開分頁，由這裡代開結果頁：開在發出請求的那個 Threads 分頁旁邊、同一個視窗。（IG 不開結果頁，沒連結就下載檔案）
chrome.runtime.onMessage.addListener((m, sender) => {
  if (!(m && m.to === "threads-topics-bg" && m.open)) return;
  const o = { url: chrome.runtime.getURL("report.html#" + m.open), active: true };
  const t = sender && sender.tab;
  if (t) { o.windowId = t.windowId; o.index = t.index + 1; o.openerTabId = t.id; }
  chrome.tabs.create(o);
});
// 對標進度：在工具列圖示上標「第幾個／共幾個」，不用切回 Threads 分頁也看得到
chrome.runtime.onMessage.addListener((m) => {
  if (!(m && m.to === "threads-topics-bg" && typeof m.badge === "string")) return;
  chrome.action.setBadgeBackgroundColor({ color: "#d97757" });
  chrome.action.setBadgeText({ text: m.badge });
  chrome.action.setTitle({ title: m.title || "Threads／IG 對標" });
});

// 把結果送進本機工作台（Threads 與 IG 共用）。網路請求放在這裡（不在網站的內容腳本裡），避免頁面的 CORS／混合內容限制。
async function wbFetch(conn, path, init, ms) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms || 15000);
  try {
    const r = await fetch(conn.origin + path, { ...init, signal: ctl.signal, headers: { ...(init && init.headers), "X-Studio-Ext-Key": conn.key } });
    let body = null; try { body = await r.json(); } catch (e) {}
    return WB.classifyResponse(r.status, body);
  } catch (e) { return { ok: false, network: true, timeout: e && e.name === "AbortError" }; }
  finally { clearTimeout(timer); }
}
async function wbSend(filename, content) {
  const conn = (await chrome.storage.local.get("wb")).wb;
  if (!conn) return { connected: false };
  if (!conn.style) return { connected: true, ...WB.NO_STYLE };
  // 伺服器會先跑完整理與挑選才回應，所以給 90 秒
  const out = await wbFetch(conn, "/api/ext/benchmark", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ style: conn.style, filename, content }) }, 90000);
  return { connected: true, ...out, styleName: conn.styleName || conn.style };
}
// 按「連結」時 Chrome 會跳權限詢問，小視窗常在這時被關掉、後面的程式跑不到。
// 所以小視窗先把連線字串存成 wbPending，權限一給就由這裡（背景）確認並存成正式連線。
async function wbCompletePending() {
  const { wbPending: pending, wb: prev } = await chrome.storage.local.get(["wbPending", "wb"]);
  if (!pending) return { ok: false, pending: false };
  const granted = await chrome.permissions.contains({ origins: [WB.originPattern(pending.origin)] });
  if (!granted) return { ok: false, pending: true, message: "沒有允許存取本機工作台，無法連結。" };
  const r = await wbFetch(pending, "/api/ext/styles");
  const next = WB.promoteConn(pending, prev, r);
  if (!next) return { ...r, ok: false, pending: true };
  await chrome.storage.local.set({ wb: next });
  await chrome.storage.local.remove("wbPending");
  return { ok: true, wb: next };
}
chrome.permissions.onAdded.addListener(() => { wbCompletePending().catch(() => {}); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (!(m && m.to === "threads-topics-bg" && (m.wbSend || m.wbStyles || m.wbComplete))) return;
  (async () => {
    if (m.wbComplete) return wbCompletePending();
    if (m.wbSend) return wbSend(m.wbSend.filename, m.wbSend.content);
    const conn = m.wbStyles.conn || (await chrome.storage.local.get("wb")).wb; // 連結時還沒存，由小視窗帶進來
    return conn ? wbFetch(conn, "/api/ext/styles") : { ok: false, network: true };
  })().then(reply, (e) => reply({ ok: false, message: String(e && e.message || e) }));
  return true;
});
