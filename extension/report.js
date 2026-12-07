const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v; else if (k.startsWith("on")) e[k] = v; else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
const link = (url, text) => (/^https:\/\/www\.threads\.(com|net)\//.test(url || "") ? h("a", { href: url, target: "_blank", rel: "noopener" }, text) : null);
const toast = (t) => { $("toast").textContent = t; $("toast").classList.add("on"); setTimeout(() => $("toast").classList.remove("on"), 1800); };
const save = (name, text, type) => { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); };
const table = (heads, rows) => h("div", { class: "tbl-wrap" }, h("table", {},
  h("thead", {}, h("tr", {}, heads.map((x) => h("th", { class: x.n ? "n" : null }, x.t || x)))),
  h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: heads[i].n ? "n" : null }, c)))))));
const { fmt, age, taipei } = TT;
// 第一句當標題，底下接內文；超過幾行先收起來，點一下展開
function body(text, hook) {
  const more = TT.rest(text, hook);
  if (!more) return h("div", { class: "hook" }, "「" + hook + "」");
  const long = more.length > 110 || more.split("\n").length > 4;
  const box = h("div", { class: "body" + (long ? " clamp" : "") }, more);
  const btn = long ? h("button", { class: "more", onclick: () => { const open = box.classList.toggle("clamp"); btn.textContent = open ? "展開全文" : "收合"; } }, "展開全文") : null;
  return [h("div", { class: "hook" }, hook), box, btn];
}
let lib = null, results = [], current = null, analysis = null, opt = { threshold: 3, minLikes: 30, niche: [] };

function renderAccounts(a) {
  const ok = a.accounts.filter((c) => c.median !== null);
  const maxMed = Math.max(1, ...a.formulas.map((f) => f.median || 0));
  const controls = h("div", { class: "bar", style: "margin:6px 0 12px" },
    "超標門檻",
    h("select", { onchange: (e) => { opt.threshold = Number(e.target.value); render(); } }, [2, 3, 5, 10].map((v) => h("option", { value: v, selected: v === opt.threshold ? "" : null }, v + " 倍以上"))),
    "至少",
    h("select", { onchange: (e) => { opt.minLikes = Number(e.target.value); render(); } }, [0, 10, 30, 100].map((v) => h("option", { value: v, selected: v === opt.minLikes ? "" : null }, v + " 讚"))));
  return [
    h("div", { class: "nums" },
      h("div", { class: "num" }, h("b", {}, ok.length), h("span", {}, "個帳號")),
      h("div", { class: "num" }, h("b", {}, a.rows.length), h("span", {}, "篇貼文")),
      h("div", { class: "num" }, h("b", {}, a.hits.length), h("span", {}, `篇超標（${a.opt.threshold} 倍以上）`)),
      h("div", { class: "num" }, h("b", {}, a.hits.length ? a.hits[0].mult.toFixed(1) + "x" : "—"), h("span", {}, "最高倍數"))),
    h("h2", {}, "哪種寫法有效"),
    h("p", { class: "sub" }, "每篇依第一句歸到陳修平寫作法的一個內容主題。倍數＝該篇讚數 ÷ 那個帳號自己的讚數中位數，1 倍就是平常水準。"),
    table(["寫法", { t: "篇數", n: 1 }, "倍數中位數", { t: "超標篇數", n: 1 }, "這種寫法的腳本公式"],
      a.formulas.map((f) => [f.name, f.n, h("span", {}, h("span", { class: "meter", style: `width:${Math.round((f.median || 0) / maxMed * 90) + 2}px` }), fmt(f.median, 1) + "x"), f.hits, f.script || "—"])),
    h("h2", {}, `超標貼文（${a.hits.length} 篇）`), controls,
    a.hits.length ? h("div", { class: "cards" }, a.hits.map((r) => h("div", { class: "card" },
      h("div", { class: "mult" }, r.mult.toFixed(1) + "x", h("small", {}, `讚 ${fmt(r.likes)}`, h("br"), `平常 ${fmt(r.median, 0)}`)),
      h("div", {},
        h("span", { class: "chip f" }, r.formula), r.tech.map((t) => h("span", { class: "chip t" }, t.split("（")[0])), r.pinned ? h("span", { class: "chip" }, "置頂") : null, r.thin ? h("span", { class: "chip" }, "基準樣本不足") : null,
        body(r.text, r.hook),
        h("div", { class: "meta" }, `${r.account}｜${Math.round(r.days)} 天前｜回覆 ${fmt(r.replies)}｜轉發 ${fmt(r.reposts)}｜全文 ${r.words} 字、接了 ${r.chain} 則　`, link(r.url, "看原文")))))) : h("p", { class: "sub" }, "這個門檻下沒有超標的貼文。"),
    h("h2", {}, "帳號基準線"),
    table(["帳號", { t: "粉絲", n: 1 }, { t: "抓到", n: 1 }, { t: "進基準", n: 1 }, { t: "讚數中位數", n: 1 }, "備註"],
      a.accounts.map((c) => ["@" + c.username, fmt(c.followers), c.n, c.pool, fmt(c.median, 1), c.error || (c.thin ? "樣本不足，倍數僅供參考" : "—")])),
    h("h2", {}, "前段和後段差在哪"),
    h("p", { class: "sub" }, `倍數前三分之一（${a.third} 篇）對後三分之一（${a.third} 篇）。`),
    table(["項目", { t: "前段", n: 1 }, { t: "後段", n: 1 }], [
      ["第一句字數（中位數）", fmt(a.shape.hookWords[0], 1), fmt(a.shape.hookWords[1], 1)], ["全文字數（中位數）", fmt(a.shape.words[0], 1), fmt(a.shape.words[1], 1)],
      ["自己接了幾則（中位數）", fmt(a.shape.chain[0], 1), fmt(a.shape.chain[1], 1)], ["回覆 ÷ 讚（中位數）", fmt(a.shape.talk[0], 2), fmt(a.shape.talk[1], 2)],
      ...a.traits.map(([n, t, b]) => [n, t + " 篇", b + " 篇"]), ...a.techniques.map(([n, w, t, b]) => [`${n}：${w}`, t + " 篇", b + " 篇"])]),
    a.unclassified.length ? h("details", { style: "margin-top:28px" }, h("summary", {}, `叫不出寫法的貼文（${a.unclassified.length} 篇）`, h("span", {}, "用人眼讀")),
      a.unclassified.map((r) => h("div", { class: "meta", style: "margin-top:8px" }, `${r.mult.toFixed(1)}x ${r.account}「${r.hook.slice(0, 70)}」 `, link(r.url, "看原文")))) : null,
    h("p", { class: "note" }, `樣本：${ok.length} 個帳號、${a.rows.length} 篇。` + (ok.length < 6 ? "這個量撐不起結論，只能當線索；6 個帳號、每個 30 篇才開始說明一點什麼。" : "手工挑的帳號是證據，不是證明。"),
      h("br"), "Threads 的瀏覽數只有作者看得到，這裡用讚數。基準只算非置頂、滿 24 小時、90 天內的貼文。", h("br"), a.lib.caveat || "", h("br"), "每一列都來自公開貼文。抄開頭的形狀和角度，不抄原文。"),
  ];
}
function renderSummary(a) {
  const s = a.summary;
  if (!s || !s.n) return [];
  return [
    h("h2", {}, `這 ${s.n} 篇怎麼寫的`),
    h("p", { class: "sub" }, "每篇依第一句歸到陳修平寫作法的一個內容主題。" + (s.n < 10 ? `只有 ${s.n} 篇，是線索不是結論。` : "")),
    table(["寫法", { t: "篇數", n: 1 }, { t: "讚數中位數", n: 1 }, "這種寫法的腳本公式", "例子"],
      s.formulas.map((f) => [f.name, f.n, fmt(f.likes), f.script || "—", "「" + f.sample.hook.slice(0, 28) + (f.sample.hook.length > 28 ? "…" : "") + "」"])),
    table(["項目", "這批貼文"], [
      ["第一句字數（中位數）", fmt(s.hookWords, 1)], ["全文字數（中位數）", fmt(s.words, 1)], ["回覆 ÷ 讚（中位數）", fmt(s.talk, 2)],
      ...s.traits.map(([n, c]) => [n, `${c} / ${s.n} 篇`]), ...s.techniques.map(([n, w, c]) => [`${n}：${w}`, `${c} / ${s.n} 篇`])]),
    h("p", { class: "sub", style: "margin-top:10px" }, "想知道哪種寫法「贏過平常幾倍」，要用選單的「對標帳號」：那裡有每個帳號自己的基準可以比。"),
    h("h2", {}, "貼文"),
  ];
}
function renderTrends(a) {
  return [
    renderSummary(a),
    h("div", { class: "bar", style: "margin-bottom:14px" }, "我的領域關鍵字",
      h("input", { placeholder: "例如 AI, 短影音, 創業", value: opt.niche.join(", "), style: "min-width:240px",
        onchange: (e) => { opt.niche = e.target.value.split(/[,，、\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean); render(); } }),
      h("span", { class: "meta" }, "命中的話題排前面")),
    a.topics.map((t, i) => h("details", { open: i < 3 ? "" : null },
      h("summary", {}, `${i + 1}. ${t.title || t.query || ""}`, h("span", {}, [t.posts_label, t.posts.length ? (t.keyword ? `${t.posts.length} 篇，最高 ${fmt(t.posts[0].likes || 0)} 讚` : `最快 ${Math.round(t.posts[0].vel)} 讚/時`) : (t.error ? "讀取失敗：" + t.error : t.dropped ? `讀到 ${t.dropped} 篇，但都超過 ${t.days} 天` : "這一頁沒有讀到貼文"), t.hit.length ? "命中：" + t.hit.join("、") : null].filter(Boolean).join("｜"))),
      t.summary ? h("p", { class: "sub", style: "margin-top:8px" }, t.summary + "（Threads 的 AI 摘要）") : null,
      t.posts.slice(0, a.opt.top).map((p) => h("div", { class: "card", style: "margin-top:10px" },
        h("div", { class: "mult" }, t.keyword ? fmt(p.likes || 0) : Math.round(p.vel), h("small", {}, t.keyword ? "讚" : "讚／小時")),
        h("div", {}, h("span", { class: "chip f" }, p.formula), p.tech.map((x) => h("span", { class: "chip t" }, x.split("（")[0])),
          body(p.text, p.hook),
          h("div", { class: "meta" }, `@${p.username}｜${age(p.hours)}｜讚 ${fmt(p.likes || 0)}｜回覆 ${fmt(p.replies || 0)}｜轉發 ${fmt(p.reposts || 0)}　`, link(p.url, "看原文"))))),
      t.posts.length && t.dropped ? h("div", { class: "meta", style: "margin-top:10px" }, `另有 ${t.dropped} 篇超過 ${t.days} 天，沒列入。`) : null,
      h("div", { class: "meta", style: "margin-top:10px" }, link(t.url, t.keyword ? "在 Threads 打開這個搜尋" : "打開這個話題頁")))),
    h("p", { class: "note" }, a.topics.some((t) => t.keyword) ? `關鍵字搜尋：依讚數排，只算 ${a.opt.keywordAgeDays} 天內的貼文；Threads 搜尋頁一次只給最前面幾篇，所以篇數不多。` : `排名依「每小時讚數」（讚數 ÷ 發文到擷取的小時數），只算 ${a.opt.maxAgeDays} 天內的貼文。`, h("br"), "每一列都來自公開貼文。抄角度和開頭的形狀，不抄原文。"),
  ];
}
function render() {
  if (!current) return;
  const d = current.data;
  analysis = current.kind === "accounts" ? TT.analyseAccounts(d, lib, opt) : TT.analyseTrends(d, opt, lib);
  $("title").textContent = current.kind === "accounts" ? "Threads 對標結果" : "Threads 選題結果";
  $("when").textContent = `擷取時間 ${taipei(analysis.fetched)}（台北）｜資料只存在這台電腦的瀏覽器裡`;
  $("main").replaceChildren(...(current.kind === "accounts" ? renderAccounts(analysis) : renderTrends(analysis)).flat().filter(Boolean));
}
const markdown = () => (current.kind === "accounts" ? TT.accountsMarkdown(analysis) : TT.trendsMarkdown(analysis));
const stamp = () => (current.fetched_at || new Date().toISOString()).slice(0, 16).replace(/[:T]/g, "-");
$("copy").onclick = async () => { if (!current) return; await navigator.clipboard.writeText(markdown()); toast("已複製（含貼文全文），貼給 AI 就能接著寫"); };
$("md").onclick = () => current && save(`threads-${current.kind}-${stamp()}.md`, markdown(), "text/markdown");
$("raw").onclick = () => current && save(`threads-${current.kind}-${stamp()}.json`, JSON.stringify(current.data, null, 1), "application/json");
// 已連結工作台時，結果頁也能手動再送一次（例如剛才工作台沒開）
chrome.storage.local.get("wb").then((s) => { if (s.wb) $("wb").hidden = false; });
$("wb").onclick = async () => {
  if (!current) return;
  const r = await chrome.runtime.sendMessage({ to: "threads-topics-bg", wbSend: { filename: `threads-${current.kind === "accounts" ? "accounts" : (current.label || "").startsWith("搜尋") ? "search" : "trends"}-${stamp()}.json`, content: JSON.stringify(current.data, null, 1) } }).catch(() => null);
  const d = WB.decideDelivery(r && r.connected ? {} : null, r, r && r.styleName);
  toast(d.mode === "sent" ? d.note : d.mode === "fallback" ? d.note.replace("，已改成下載檔案", "，可改按「下載原始資料」") : "尚未連結工作台");
};
$("pick").onchange = (e) => { current = results.find((r) => r.id === e.target.value); location.hash = current.id; render(); };
(async () => {
  lib = TT.compileLib(await (await fetch(chrome.runtime.getURL("hooks.threads.zh.json"))).json());
  results = (await chrome.storage.local.get("results")).results || [];
  if (!results.length) { $("pick").style.display = "none"; return; }
  current = results.find((r) => r.id === location.hash.slice(1)) || results[0];
  $("pick").replaceChildren(...results.map((r) => h("option", { value: r.id, selected: r.id === current.id ? "" : null }, `${taipei(new Date(r.fetched_at))}　${r.label}`)));
  render();
})();
