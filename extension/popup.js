const $ = (id) => document.getElementById(id);
const status = (t) => { $("status").textContent = t; };
chrome.runtime.onMessage.addListener((m) => { if (m && m.from === "threads-topics" && m.progress) status(m.progress); });
async function go(action, q) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  for (const b of document.querySelectorAll("button")) b.disabled = true;
  status("開始…（跑完前不要關這個小視窗）");
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { to: "threads-topics", action, q });
    status(r.ok ? `完成：${r.trends} 個話題、${r.posts} 篇貼文。\n${r.opened ? "結果已在新分頁打開。" : "結果頁打不開，已改成下載檔案。"}` : "失敗：" + r.error);
  } catch (e) {
    status("這個分頁不是 threads.com，或頁面還沒重新整理。請切到 Threads 分頁、重新整理後再試。");
  }
  for (const b of document.querySelectorAll("button")) b.disabled = false;
}
$("t").onclick = () => go("trends");
$("tp").onclick = () => go("trends+posts");
$("q").onkeydown = (e) => { if (e.key === "Enter" && e.target.value.trim()) go("search", e.target.value.trim()); };
$("ab").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { to: "threads-topics-accounts", handles: $("acc").value });
    status(r.ok ? `開始對標 ${r.handles.length} 個帳號。\n分頁會自己逐一打開帳號主頁，進度顯示在頁面右下角，跑完會自動開結果頁。` : "失敗：" + r.error);
  } catch (e) {
    status("這個分頁不是 threads.com，或頁面還沒重新整理。請切到 Threads 分頁、重新整理後再試。");
  }
};
$("last").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("report.html") });
