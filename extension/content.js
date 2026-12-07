function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// 存進擴充套件自己的儲存空間（只在這台電腦）；有連結工作台就先送進去，成功就不再開結果頁、不下載。
// 沒連結：照舊開結果頁。送失敗：照舊開結果頁，並另外下載檔案、回報原因。存不進去也退回下載檔案。
// 回傳 { opened, sent, note }
async function deliver(kind, label, data, fallbackName) {
  let outcome = null, conn = false;
  try {
    const r = await chrome.runtime.sendMessage({ to: "threads-topics-bg", wbSend: { filename: fallbackName, content: JSON.stringify(data, null, 1) } });
    if (r && r.connected) { conn = true; outcome = r; }
  } catch (e) { /* 背景頁沒回應：當作沒連結，走原本流程 */ }
  const d = WB.decideDelivery(conn ? {} : null, outcome, outcome && outcome.styleName);
  try {
    const id = String(Date.now());
    const results = (await chrome.storage.local.get("results")).results || [];
    results.unshift({ id, kind, label, fetched_at: data.fetched_at || new Date().toISOString(), data });
    await chrome.storage.local.set({ results: results.slice(0, 5) });
    if (d.mode !== "sent") chrome.runtime.sendMessage({ to: "threads-topics-bg", open: id }).catch(() => {});
    if (d.mode === "fallback") download(fallbackName, data);
    return { opened: d.mode !== "sent", sent: d.mode === "sent", note: d.note };
  } catch (e) { if (d.mode !== "sent") download(fallbackName, data); return { opened: false, sent: d.mode === "sent", note: d.note }; }
}
const resultNote = (r) => (r.sent ? r.note + "。" : (r.note ? r.note + "。" : "") + (r.opened ? "結果已在新分頁打開。" : "結果頁打不開，已改成下載檔案。"));
let busy = false;
// 選單先問一聲「在不在」，沒回應就代表這個分頁要重新接上
chrome.runtime.onMessage.addListener((msg, _s, reply) => { if (msg && msg.to === "threads-topics-ping") reply({ ok: true }); });
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (!msg || msg.to !== "threads-topics") return;
  if (busy) { reply({ ok: false, error: "上一次還在跑" }); return; }
  busy = true;
  const progress = (text) => chrome.runtime.sendMessage({ from: "threads-topics", progress: text }).catch(() => {});
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const job = msg.action === "search" ? __threadsTopics.search(msg.q) : __threadsTopics.run({ posts: msg.action === "trends+posts", onProgress: progress });
  job.then(async (data) => {
    const n = data.trends.reduce((s, t) => s + ((t.posts || []).length), 0);
    const label = msg.action === "search" ? `搜尋「${msg.q}」` : `趨勢 ${data.trends.length} 個話題`;
    if (msg.action === "search") chrome.storage.local.remove("draft_q").catch(() => {});
    const opened = await deliver("trends", label, data, `threads-${msg.action === "search" ? "search" : "trends"}-${stamp}.json`);
    reply({ ok: true, trends: data.trends.length, posts: n, ...opened });
  }).catch((e) => reply({ ok: false, error: String(e.message || e) })).finally(() => { busy = false; });
  return true;
});

// ── 對標帳號：逐一打開帳號主頁，往下捲幾次，把貼文與粉絲數存成一個 JSON ──
const QKEY = "__threadsTopicsQueue";
const T = __threadsTopics;
const loadQ = () => { try { return JSON.parse(sessionStorage.getItem(QKEY)); } catch (e) { return null; } };
const saveQ = (q) => sessionStorage.setItem(QKEY, JSON.stringify(q));
function banner(text, q, fin) {
  let b = document.getElementById("__tt_banner");
  const mk = (tag, id, css) => { const e = document.createElement(tag); e.id = id; e.style.cssText = css; b.appendChild(e); return e; };
  if (!b) {
    b = document.createElement("div"); b.id = "__tt_banner";
    b.style.cssText = "position:fixed;z-index:2147483647;right:16px;bottom:16px;width:320px;padding:14px 16px;border-radius:12px;background:#1f1e1d;color:#faf9f5;font:13px/1.5 -apple-system,'PingFang TC',sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)";
    mk("div", "__tt_head", "font-size:15px;font-weight:600;display:none");
    const w = mk("div", "__tt_barw", "display:none;height:6px;margin:8px 0;border-radius:3px;background:#4a4845;overflow:hidden");
    const bar = document.createElement("div"); bar.id = "__tt_bar"; bar.style.cssText = "height:100%;width:0;background:#d97757;transition:width .4s"; w.appendChild(bar);
    mk("div", "__tt_text", "");
    mk("div", "__tt_list", "display:none;margin-top:8px;padding-top:8px;border-top:1px solid #4a4845;max-height:150px;overflow:auto;white-space:pre-line;color:#c9c6bd;font-size:12px");
    const s = mk("button", "__tt_stop", "margin-top:8px;padding:4px 12px;border-radius:6px;border:1px solid #faf9f5;background:none;color:inherit;font:inherit;cursor:pointer");
    s.textContent = "停止";
    s.onclick = () => { const q = loadQ(); if (q) { q.stop = true; saveQ(q); } s.textContent = "這個帳號跑完就停…"; s.disabled = true; };
    document.documentElement.appendChild(b);
  }
  const el = (id) => document.getElementById(id);
  el("__tt_text").textContent = text;
  let full = text;
  if (q) { // 對標：第幾個、進度條、已經跑完哪些
    const total = q.handles.length, done = q.results.length;
    const head = fin ? `對標完成　${done}/${total}` : `對標帳號　第 ${Math.min(done + 1, total)}/${total} 個`;
    const list = q.results.map((a) => (a.error ? "✗ @" + a.username + "　打不開" : "✓ @" + a.username + "　" + a.posts.length + " 篇")).join("\n");
    el("__tt_head").textContent = head; el("__tt_head").style.display = "";
    el("__tt_barw").style.display = ""; el("__tt_bar").style.width = Math.round((done / total) * 100) + "%";
    el("__tt_list").textContent = list; el("__tt_list").style.display = list ? "" : "none";
    full = head + "\n" + text + (list ? "\n" + list : "");
    // 工具列圖示上也標數字，切到別的分頁也看得到；選單重開時從這裡讀回進度
    chrome.runtime.sendMessage({ to: "threads-topics-bg", badge: fin ? "" : (total > 9 ? String(Math.min(done + 1, total)) : Math.min(done + 1, total) + "/" + total), title: fin ? "" : `對標中：第 ${Math.min(done + 1, total)}/${total} 個` }).catch(() => {});
    chrome.storage.local.set({ progress: { text: full, running: !fin, at: Date.now() } }).catch(() => {});
  }
  chrome.runtime.sendMessage({ from: "threads-topics", progress: full }).catch(() => {});
}
function finishQ(q) {
  sessionStorage.removeItem(QKEY);
  if (!q.stop) chrome.storage.local.remove("draft_acc").catch(() => {}); // 跑完就清掉輸入框，下次打開是空的
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const n = q.results.reduce((s, a) => s + a.posts.length, 0);
  deliver("accounts", `對標 ${q.results.length} 個帳號`, { source: "threads-topics-extension", kind: "accounts", fetched_at: new Date().toISOString(), accounts: q.results }, `threads-accounts-${stamp}.json`)
    .then((r) => banner(`${q.results.length} 個帳號、${n} 篇貼文。` + resultNote(r), q, true));
  const s = document.getElementById("__tt_stop"); if (s) s.remove();
}
async function stepQ() {
  const q = loadQ(); if (!q) return;
  const handle = q.handles[q.i];
  banner(`@${handle}　打開主頁中…`, q);
  const here = decodeURIComponent(location.pathname).replace(/\/$/, "");
  if (here.toLowerCase() !== "/@" + handle.toLowerCase()) { // 被導走（帳號不存在或改名）
    q.results.push({ username: handle, followers: null, posts: [], error: "打不開這個帳號的主頁（實際到了 " + here + "）" });
  } else {
    banner(`@${handle}　讀取中…（跑完前不要關這個分頁）`, q);
    await T.sleep(2500);
    let acc = T.parseProfile(document, handle);
    if (acc.followers === null) { // 頁面上的內嵌資料已被清掉時，重讀一次這一頁
      try { acc = T.parseProfile(new DOMParser().parseFromString(await T.getHtml(location.href), "text/html"), handle); } catch (e) {}
    }
    const seen = acc._seen; delete acc._seen;
    const onMsg = (e) => { if (e.source === window && e.data && e.data.__threadsTopics === "gql") T.parseGql(e.data.text, acc.posts, seen); };
    window.addEventListener("message", onMsg);
    window.postMessage({ __threadsTopics: "replay" }, location.origin);
    let idle = 0;
    for (let k = 0; k < q.maxScrolls && acc.posts.length < q.want && idle < 3; k++) {
      while (document.hidden) { banner(`@${handle}　已暫停——請切回這個分頁，背景分頁不會載入新貼文`, q); await T.sleep(1500); }
      const before = acc.posts.length;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await T.sleep(2500 + Math.random() * 1000);
      idle = acc.posts.length === before ? idle + 1 : 0;
      banner(`@${handle}　已讀 ${acc.posts.length}/${q.want} 篇`, q);
    }
    window.removeEventListener("message", onMsg);
    acc.posts = acc.posts.filter((p) => p.username === handle).map((p) => { delete p.pk; return p; });
    q.results.push(acc);
  }
  q.i++;
  if (q.stop || q.i >= q.handles.length) { saveQ(q); return finishQ(q); }
  saveQ(q);
  banner(`@${handle} 讀完了，接著打開 @${q.handles[q.i]}…`, q);
  await T.sleep(4000 + Math.random() * 1500);
  location.href = "https://www.threads.com/@" + encodeURIComponent(q.handles[q.i]);
}
chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (!msg || msg.to !== "threads-topics-accounts") return;
  if (loadQ()) { reply({ ok: false, error: "上一次對標還在跑" }); return; }
  const handles = [...new Set(String(msg.handles || "").split(/[\s,，、]+/).map((h) => h.replace(/^.*threads\.(?:com|net)\/@?/, "").replace(/^@/, "").replace(/[/?].*$/, "").trim().toLowerCase()).filter(Boolean))].slice(0, 12);
  if (!handles.length) { reply({ ok: false, error: "沒有讀到帳號。" }); return; }
  saveQ({ handles, i: 0, results: [], want: 30, maxScrolls: 10 });
  reply({ ok: true, handles });
  setTimeout(() => { location.href = "https://www.threads.com/@" + encodeURIComponent(handles[0]); }, 300);
});
stepQ();
