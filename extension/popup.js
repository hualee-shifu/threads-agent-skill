const $ = (id) => document.getElementById(id);
const status = (t, cls) => { $("status").textContent = t; $("status").className = cls || ""; };
const HOME = "https://www.threads.com/", MATCH = "https://www.threads.com/*";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let igTab = null; // 眼前這個分頁是 IG Reels 才有值
const lock = (on) => { for (const b of document.querySelectorAll("button:not(#last)")) b.disabled = on || (b.id === "ig" && !igTab); };
const isThreads = (t) => !!(t && t.url && t.url.startsWith(HOME));
chrome.runtime.onMessage.addListener((m) => { if (m && m.from === "threads-topics" && m.progress) status(m.progress, "run"); });

// 找一個可以用的 Threads 分頁：眼前這個 → 其他已開的 → 都沒有就開一個
async function findTab() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (isThreads(active)) return active;
  const here = await chrome.tabs.query({ url: MATCH, currentWindow: true });
  const all = here.length ? here : await chrome.tabs.query({ url: MATCH });
  return all[0] || null;
}
const ping = async (id, to) => { try { return !!(await chrome.tabs.sendMessage(id, { to: to || "threads-topics-ping" })).ok; } catch (e) { return false; } };
async function waitReady(id, tries, to) {
  for (let i = 0; i < tries; i++) { if (await ping(id, to)) return true; await sleep(700); }
  return false;
}
// 分頁閒置太久、或擴充套件更新過，分頁會接不上：先補接，不行就自動重新整理那個分頁
async function ready() {
  let tab = await findTab();
  if (!tab) {
    status("沒有開著的 Threads 分頁，幫你開一個…", "run");
    tab = await chrome.tabs.create({ url: HOME, active: false });
    if (await waitReady(tab.id, 30)) return tab;
    throw new Error("Threads 分頁開了但沒有回應。請到那個分頁確認已登入，再按一次。");
  }
  if (await ping(tab.id)) return tab;
  status("Threads 分頁閒置太久，重新接上中…", "run");
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["workbench.js", "core.js", "content.js"] }); } catch (e) {}
  if (await ping(tab.id)) return tab;
  try { await chrome.tabs.reload(tab.id); } catch (e) {}
  if (await waitReady(tab.id, 30)) return tab;
  throw new Error("Threads 分頁沒有回應。請到那個分頁重新整理後，再按一次。");
}
async function go(action, q) {
  lock(true);
  status("開始…\n可以切去別的分頁或關掉這個小視窗，只要別關掉、也別在那個 Threads 分頁換頁。跑完會自動開結果頁。", "run");
  try {
    const tab = await ready();
    status("開始…\n可以切去別的分頁或關掉這個小視窗，只要別關掉、也別在那個 Threads 分頁換頁。跑完會自動開結果頁。", "run");
    const r = await chrome.tabs.sendMessage(tab.id, { to: "threads-topics", action, q });
    if (r.ok) status(`完成：${action === "search" ? "" : r.trends + " 個話題、"}${r.posts} 篇貼文。\n${r.sent ? r.note : (r.note ? r.note + "。\n" : "") + (r.opened ? "結果已在新分頁打開。" : "結果頁打不開，已改成下載檔案。")}`);
    else status("失敗：" + r.error, "bad");
  } catch (e) { status(String(e.message || e), "bad"); }
  lock(false);
}
const doSearch = () => { const q = $("q").value.trim(); if (q) go("search", q); else { status("先輸入要查的關鍵字。", "bad"); $("q").focus(); } };
$("t").onclick = () => go("trends");
$("tp").onclick = () => go("trends+posts");
$("qb").onclick = doSearch;
$("q").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) doSearch(); };
$("ab").onclick = async () => {
  if (!$("acc").value.trim()) { status("先貼上要對標的帳號，一行一個。", "bad"); $("acc").focus(); return; }
  lock(true);
  try {
    const tab = await ready();
    const r = await chrome.tabs.sendMessage(tab.id, { to: "threads-topics-accounts", handles: $("acc").value });
    if (r.ok) {
      status(`開始對標 ${r.handles.length} 個帳號。\n進度看三個地方：Threads 頁面右下角、工具列圖示上的數字、或再點開這個選單。跑完自動開結果頁。`, "run");
      // 對標要往下捲，分頁在背景不會載入新貼文，所以把它切到前面
      chrome.tabs.update(tab.id, { active: true }); chrome.windows.update(tab.windowId, { focused: true });
    } else status("失敗：" + r.error, "bad");
  } catch (e) { status(String(e.message || e), "bad"); }
  lock(false);
};
// 小視窗一失焦就會關掉，填到一半的內容要記住，下次打開還在
for (const id of ["acc", "q"]) {
  const key = "draft_" + id;
  chrome.storage.local.get(key).then((s) => { if (s[key] && !$(id).value) $(id).value = s[key]; });
  $(id).addEventListener("input", () => chrome.storage.local.set({ [key]: $(id).value }));
}
$("last").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("report.html") });
// 一打開就先說現在的狀況：對標還在跑就顯示進度，不然說有沒有找到 Threads 分頁
chrome.storage.local.get("progress").then(async (s) => {
  const p = s.progress;
  if (p && p.running && Date.now() - p.at < 90000) return status(p.text, "run");
  if (p && p.running) { chrome.action.setBadgeText({ text: "" }); chrome.storage.local.remove("progress"); } // 分頁被關掉、中斷了
  await igInit;
  if (igTab) return status("這是一支 Instagram Reels，按下面「收這支 Reels」就會開始。");
  const t = await findTab();
  status(t ? "已找到 Threads 分頁，選下面其中一個就會開始。" : "還沒開 Threads 分頁——直接選下面其中一個，會幫你開。");
}).catch(() => {});

// ── IG 收進對標：只在眼前這個分頁是一支 Reels 時能按 ──
const igInit = chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => {
  igTab = t && t.url && IGC.parseReelUrl(t.url) ? t : null;
  $("ig").disabled = !igTab;
  $("ig-hint").textContent = igTab ? "會先讀這支的數字，再打開這個帳號的 Reels 分頁幾秒讀近期幾支當基準，讀完自己回到這支。" : "先打開一支 Instagram Reels，再按這裡。";
}).catch(() => {});
// 分頁閒置太久或擴充套件更新過會接不上：先補接，不行就重新整理
async function igReady(tab) {
  if (await ping(tab.id, "ig-reels-ping")) return;
  status("IG 分頁接不上，重新接上中…", "run");
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["workbench.js", "ig-core.js", "ig.js"] }); } catch (e) {}
  if (await ping(tab.id, "ig-reels-ping")) return;
  try { await chrome.tabs.reload(tab.id); } catch (e) {}
  if (await waitReady(tab.id, 30, "ig-reels-ping")) return;
  throw new Error("IG 分頁沒有回應。請重新整理那一頁後，再按一次。");
}
$("ig").onclick = async () => {
  if (!igTab) return;
  lock(true);
  status("讀這支 Reels 的觀看數…", "run");
  try {
    await igReady(igTab);
    const r = await chrome.tabs.sendMessage(igTab.id, { to: "ig-reels" });
    if (r && r.ok) status(`這支讀到了。接著會打開 @${r.account} 的 Reels 分頁讀基準，讀完自己回來。\n結果看頁面右下角；可以關掉這個小視窗，但別關掉那個分頁。`, "run");
    else status("失敗：" + ((r && r.error) || "沒有回應"), "bad");
  } catch (e) { status(String(e.message || e), "bad"); }
  lock(false);
};

// ── 連結工作台：貼一次連線字串，之後跑完直接送進去 ──
const wbMsg = (m) => chrome.runtime.sendMessage({ to: "threads-topics-bg", ...m });
async function wbRender() {
  let wb = (await chrome.storage.local.get("wb")).wb;
  if (!wb) { // 上次按「連結」時小視窗被權限詢問關掉了：權限有給就在這裡補完
    const c = await wbMsg({ wbComplete: true }).catch(() => null);
    if (c && c.ok) wb = c.wb;
    else if (c && c.pending) $("wb-msg").textContent = "上次的連結沒完成：" + (c.message || WB.explainFailure(c)) + "，請再按一次「連結」。";
  }
  $("wb-off").hidden = !!wb; $("wb-on").hidden = !wb;
  if (!wb) return;
  $("wb-origin").textContent = "已連結 " + wb.origin;
  const r = await wbMsg({ wbStyles: {} }).catch(() => null);
  const sel = $("wb-style");
  if (!r || !r.ok || !Array.isArray(r.styles)) { sel.replaceChildren(); $("wb-hint").textContent = WB.explainFailure(r || { network: true }) + "；跑完會改成下載檔案。"; return; }
  $("wb-hint").textContent = "跑完的結果會直接送進這個風格的對標庫。";
  sel.replaceChildren(...r.styles.map((s) => { const o = document.createElement("option"); o.value = s.id; o.textContent = s.name; return o; }));
  const want = [wb.style, r.current].find((id) => r.styles.some((s) => s.id === id));
  if (want) sel.value = want;
  await saveStyle();
}
async function saveStyle() {
  const wb = (await chrome.storage.local.get("wb")).wb; const sel = $("wb-style");
  if (!wb || !sel.value) return;
  await chrome.storage.local.set({ wb: { ...wb, style: sel.value, styleName: sel.selectedOptions[0].textContent } });
}
$("wb-style").onchange = saveStyle;
$("wb-save").onclick = async () => {
  const p = WB.parseConnect($("wb-str").value);
  if (!p.ok) { $("wb-msg").textContent = p.reason; return; }
  try {
    // 先記下連線字串再問權限：權限詢問跳出來時小視窗可能被關掉，背景會接手把連結做完
    const saving = chrome.storage.local.set({ wbPending: { origin: p.origin, key: p.key } });
    const granted = await chrome.permissions.request({ origins: [WB.originPattern(p.origin)] }); // 要在點擊當下呼叫
    await saving;
    if (!granted) { await chrome.storage.local.remove("wbPending"); $("wb-msg").textContent = "沒有允許存取本機工作台，無法連結。"; return; }
    const r = await wbMsg({ wbComplete: true });
    if (!r || !r.ok) { $("wb-msg").textContent = "連不上：" + WB.explainFailure(r || { network: true }); return; }
    $("wb-str").value = ""; $("wb-msg").textContent = "";
    await wbRender();
  } catch (e) { $("wb-msg").textContent = String(e.message || e); }
};
$("wb-off-btn").onclick = async () => {
  const wb = (await chrome.storage.local.get("wb")).wb;
  await chrome.storage.local.remove(["wb", "wbPending"]);
  if (wb) chrome.permissions.remove({ origins: [WB.originPattern(wb.origin)] }).catch(() => {});
  wbRender();
};
wbRender().catch(() => {});
