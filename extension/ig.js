// IG Reels 收進對標：在你自己登入的 Instagram 分頁裡讀這支 Reels 的數字，
// 再打開這個帳號的 Reels 分頁讀近期幾支的觀看數當基準，整理好送進工作台（沒連結就下載檔案）。
// 不讀取、不儲存、不傳送任何 cookie 或登入憑證。
(() => {
  const JKEY = "__igReelsJob";
  const MAX_AGE = 10 * 60 * 1000; // 超過 10 分鐘還沒跑完的就當作中斷了
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const loadJ = () => { try { return JSON.parse(sessionStorage.getItem(JKEY)); } catch (e) { return null; } };
  const saveJ = (j) => sessionStorage.setItem(JKEY, JSON.stringify(j));
  const clearJ = () => sessionStorage.removeItem(JKEY);
  const progress = (text) => chrome.runtime.sendMessage({ from: "threads-topics", progress: text }).catch(() => {});

  function download(name, data) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // 右下角的小橫幅，樣式跟 Threads 那邊一樣；fin 時換成「關閉」鈕，cancel 時給「取消」鈕
  function banner(text, opts) {
    const o = opts || {};
    let b = document.getElementById("__ig_banner");
    if (!b) {
      b = document.createElement("div"); b.id = "__ig_banner";
      b.style.cssText = "position:fixed;z-index:2147483647;right:16px;bottom:16px;width:320px;padding:14px 16px;border-radius:12px;background:#1f1e1d;color:#faf9f5;font:13px/1.5 -apple-system,'PingFang TC',sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)";
      const h = document.createElement("div"); h.id = "__ig_head"; h.style.cssText = "font-size:15px;font-weight:600;margin-bottom:4px"; b.appendChild(h);
      const t = document.createElement("div"); t.id = "__ig_text"; t.style.whiteSpace = "pre-line"; b.appendChild(t);
      const btn = document.createElement("button"); btn.id = "__ig_btn";
      btn.style.cssText = "margin-top:8px;padding:4px 12px;border-radius:6px;border:1px solid #faf9f5;background:none;color:inherit;font:inherit;cursor:pointer";
      b.appendChild(btn);
      document.documentElement.appendChild(b);
    }
    document.getElementById("__ig_head").textContent = o.head || "收進對標";
    document.getElementById("__ig_text").textContent = text;
    const btn = document.getElementById("__ig_btn");
    if (o.fin) { btn.hidden = false; btn.textContent = "關閉"; btn.onclick = () => b.remove(); }
    else if (o.cancel) {
      btn.hidden = false; btn.textContent = "取消";
      btn.onclick = () => { clearJ(); btn.hidden = true; document.getElementById("__ig_text").textContent = "已取消，沒有送出任何東西。"; };
    } else btn.hidden = true;
    progress((o.head ? o.head + "\n" : "") + text);
  }

  // 這支 Reels 的數字：先用短碼換算的 media id，不行再用頁面原始碼裡的 media_id
  function htmlMediaId() {
    for (const s of document.querySelectorAll("script")) {
      const m = /"media_id":"(\d+)"/.exec(s.textContent || "");
      if (m) return m[1];
    }
    return null;
  }
  async function readReel(code) {
    const ids = [...new Set([IGC.codeToMediaId(code), htmlMediaId()].filter(Boolean))];
    for (const id of ids) {
      try {
        const r = await fetch("/api/v1/media/" + id + "/info/", { headers: { "X-IG-App-ID": "936619743392459" }, credentials: "include" });
        if (!r.ok) continue;
        const j = await r.json();
        const reel = IGC.reelFromInfo(j && j.items && j.items[0], code);
        if (reel) return reel;
      } catch (e) { /* 這個 id 不行就換下一個 */ }
    }
    return null;
  }

  // 送進工作台（經背景頁）；沒連結或送失敗就下載檔案。回傳要給使用者看的前半句
  async function deliver(name, data) {
    let outcome = null, conn = false;
    try {
      const r = await chrome.runtime.sendMessage({ to: "threads-topics-bg", wbSend: { filename: name, content: JSON.stringify(data, null, 1) } });
      if (r && r.connected) { conn = true; outcome = r; }
    } catch (e) { /* 背景頁沒回應：當作沒連結 */ }
    const d = WB.decideDelivery(conn ? {} : null, outcome, outcome && outcome.styleName);
    if (d.mode !== "sent") { try { download(name, data); } catch (e) {} }
    return d.mode === "local" ? "還沒連結工作台，已下載檔案" : d.note;
  }

  // 在帳號的 Reels 分頁：收集頁面自己載入的 Reels 觀看數，夠了就送出、回到原本那支
  async function collect(job) {
    const acc = job.reel.account;
    const list = [], seen = new Set();
    const count = () => IGC.recentOf(list, acc, 24).length;
    const onMsg = (e) => { if (e.source === window && e.data && e.data.__igReels === "gql") IGC.collectFromText(e.data.text, list, seen); };
    window.addEventListener("message", onMsg);
    window.postMessage({ __igReels: "replay" }, location.origin);
    for (const s of document.querySelectorAll('script[type="application/json"]')) {
      if ((s.textContent || "").includes('"play_count"')) IGC.collectFromText(s.textContent, list, seen);
    }
    banner(`讀 @${acc} 近期的 Reels…（跑完前不要關這個分頁）`, { cancel: true });
    await sleep(3000);
    let idle = 0;
    for (let k = 0; k < 4 && count() < 12 && idle < 3; k++) {
      if (!loadJ()) break; // 按了取消
      while (document.hidden) { banner(`已暫停——請切回這個分頁，背景分頁不會載入新的 Reels`, { cancel: true }); await sleep(1500); }
      const before = count();
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(2500 + Math.random() * 1000);
      idle = count() === before ? idle + 1 : 0;
      banner(`讀 @${acc} 近期的 Reels：已讀 ${count()} 支`, { cancel: true });
    }
    window.removeEventListener("message", onMsg);
    if (!loadJ()) return; // 按了取消
    await finish(job, IGC.recentOf(list, acc, 24), "");
  }

  async function finish(job, recent, why) {
    banner("整理中…");
    const { filename, data } = IGC.buildPayload(job.reel, recent);
    const head = await deliver(filename, data);
    const text = head + "，" + IGC.summary(job.reel, recent) + (why ? "。\n" + why : "");
    saveJ({ ...job, stage: "done", text });
    banner(text + "\n回到原本那支 Reels…");
    await sleep(1500); // 讓下載有時間開始
    location.href = job.back;
  }

  // 選單先問一聲「在不在」
  chrome.runtime.onMessage.addListener((msg, _s, reply) => { if (msg && msg.to === "ig-reels-ping") reply({ ok: true }); });
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg || msg.to !== "ig-reels") return;
    const j = loadJ();
    if (j && j.stage === "collect" && Date.now() - j.at < MAX_AGE) { reply({ ok: false, error: "上一次還在跑" }); return; }
    const here = IGC.parseReelUrl(location.href);
    if (!here) { reply({ ok: false, error: "這個分頁不是一支 Instagram Reels。" }); return; }
    banner("讀這支 Reels 的觀看數…");
    readReel(here.code).then((reel) => {
      if (!reel) {
        banner("讀不到觀看數，請確認已登入 Instagram，再重新整理這一頁試一次。沒有送出任何東西。", { head: "沒收成", fin: true });
        reply({ ok: false, error: "讀不到觀看數，請確認已登入 Instagram，再重新整理這一頁試一次。" });
        return;
      }
      saveJ({ stage: "collect", reel, back: location.href, at: Date.now() });
      banner(`這支 ${IGC.viewsLabel(reel.views)}。接著打開 @${reel.account} 的 Reels 分頁讀基準，讀完會自己回來…`, { cancel: true });
      reply({ ok: true, account: reel.account, views: reel.views });
      setTimeout(() => { if (loadJ()) location.href = IGC.reelsTabUrl(reel.account); }, 1500);
    }).catch((e) => reply({ ok: false, error: String(e.message || e) }));
    return true;
  });

  // 每次頁面載入：看看是不是跑到一半
  (async () => {
    const job = loadJ(); if (!job) return;
    if (!job.reel || Date.now() - job.at > MAX_AGE) { clearJ(); return; }
    if (job.stage === "done") { clearJ(); banner(job.text, { head: "收進對標完成", fin: true }); return; }
    if (job.stage !== "collect") { clearJ(); return; }
    if (IGC.isReelsTab(location.pathname, job.reel.account)) return collect(job);
    // 被導去別的頁（例如登入頁或帳號不存在）：基準讀不到，這支的數字照樣送
    await finish(job, [], "打不開 @" + job.reel.account + " 的 Reels 分頁，這次沒有帳號基準。");
  })();
})();
