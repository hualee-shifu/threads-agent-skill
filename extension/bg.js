// 內容腳本不能自己開分頁，由這裡代開結果頁：開在發出請求的那個 Threads 分頁旁邊、同一個視窗。
chrome.runtime.onMessage.addListener((m, sender) => {
  if (!(m && m.to === "threads-topics-bg" && m.open)) return;
  const o = { url: chrome.runtime.getURL("report.html#" + m.open), active: true };
  const t = sender && sender.tab;
  if (t) { o.windowId = t.windowId; o.index = t.index + 1; o.openerTabId = t.id; }
  chrome.tabs.create(o);
});
