function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// 存進擴充套件自己的儲存空間（只在這台電腦），再開結果頁；存不進去才退回下載檔案。
async function deliver(kind, label, data, fallbackName) {
  try {
    const id = String(Date.now());
    const results = (await chrome.storage.local.get("results")).results || [];
    results.unshift({ id, kind, label, fetched_at: data.fetched_at || new Date().toISOString(), data });
    await chrome.storage.local.set({ results: results.slice(0, 5) });
    chrome.runtime.sendMessage({ to: "threads-topics-bg", open: id }).catch(() => {});
    return true;
  } catch (e) { download(fallbackName, data); return false; }
}
let busy = false;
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
    const opened = await deliver("trends", label, data, `threads-${msg.action === "search" ? "search" : "trends"}-${stamp}.json`);
    reply({ ok: true, trends: data.trends.length, posts: n, opened });
  }).catch((e) => reply({ ok: false, error: String(e.message || e) })).finally(() => { busy = false; });
  return true;
});

// ── 對標帳號：逐一打開帳號主頁，往下捲幾次，把貼文與粉絲數存成一個 JSON ──
const QKEY = "__threadsTopicsQueue";
const T = __threadsTopics;
const loadQ = () => { try { return JSON.parse(sessionStorage.getItem(QKEY)); } catch (e) { return null; } };
const saveQ = (q) => sessionStorage.setItem(QKEY, JSON.stringify(q));
function banner(text) {
  let b = document.getElementById("__tt_banner");
  if (!b) {
    b = document.createElement("div"); b.id = "__tt_banner";
    b.style.cssText = "position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:320px;padding:12px 14px;border-radius:10px;background:#1f1e1d;color:#faf9f5;font:13px/1.5 -apple-system,'PingFang TC',sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)";
    const t = document.createElement("div"); t.id = "__tt_text"; b.appendChild(t);
    const s = document.createElement("button"); s.textContent = "停止"; s.id = "__tt_stop";
    s.style.cssText = "margin-top:8px;padding:4px 12px;border-radius:6px;border:1px solid #faf9f5;background:none;color:inherit;font:inherit;cursor:pointer";
    s.onclick = () => { const q = loadQ(); if (q) { q.stop = true; saveQ(q); } s.textContent = "這個帳號跑完就停…"; s.disabled = true; };
    b.appendChild(s); document.documentElement.appendChild(b);
  }
  document.getElementById("__tt_text").textContent = text;
  chrome.runtime.sendMessage({ from: "threads-topics", progress: text }).catch(() => {});
}
function finishQ(q) {
  sessionStorage.removeItem(QKEY);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const n = q.results.reduce((s, a) => s + a.posts.length, 0);
  deliver("accounts", `對標 ${q.results.length} 個帳號`, { source: "threads-topics-extension", kind: "accounts", fetched_at: new Date().toISOString(), accounts: q.results }, `threads-accounts-${stamp}.json`)
    .then((opened) => banner(`完成：${q.results.length} 個帳號、${n} 篇貼文。` + (opened ? "結果已在新分頁打開。" : "結果頁打不開，已改成下載檔案。")));
  const s = document.getElementById("__tt_stop"); if (s) s.remove();
}
async function stepQ() {
  const q = loadQ(); if (!q) return;
  const handle = q.handles[q.i];
  const here = decodeURIComponent(location.pathname).replace(/\/$/, "");
  if (here.toLowerCase() !== "/@" + handle.toLowerCase()) { // 被導走（帳號不存在或改名）
    q.results.push({ username: handle, followers: null, posts: [], error: "打不開這個帳號的主頁（實際到了 " + here + "）" });
  } else {
    banner(`對標 ${q.i + 1}/${q.handles.length}：@${handle}　讀取中…（跑完前不要關這個分頁）`);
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
      while (document.hidden) { banner(`對標 ${q.i + 1}/${q.handles.length}：@${handle}　已暫停——請切回這個分頁，背景分頁不會載入新貼文`); await T.sleep(1500); }
      const before = acc.posts.length;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await T.sleep(2500 + Math.random() * 1000);
      idle = acc.posts.length === before ? idle + 1 : 0;
      banner(`對標 ${q.i + 1}/${q.handles.length}：@${handle}　已讀 ${acc.posts.length} 篇`);
    }
    window.removeEventListener("message", onMsg);
    acc.posts = acc.posts.filter((p) => p.username === handle).map((p) => { delete p.pk; return p; });
    q.results.push(acc);
  }
  q.i++;
  if (q.stop || q.i >= q.handles.length) { saveQ(q); return finishQ(q); }
  saveQ(q);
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
