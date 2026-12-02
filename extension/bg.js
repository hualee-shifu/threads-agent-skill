// 內容腳本不能自己開分頁，由這裡代開結果頁：開在發出請求的那個 Threads 分頁旁邊、同一個視窗。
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
  chrome.action.setTitle({ title: m.title || "Threads 找話題" });
});
