// 排名與分類。跟 threads-viral/swipe.py、threads-topics/topics.py 同一套算法，改其中一邊要同步另一邊。
const TT = (() => {
  const CJK = /[A-Za-z0-9$%'’-]+|[一-鿿]/g;
  const firstLine = (t) => (t || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean) || "";
  // 先看第一句；對不到再看前三行（痛點型開頭常要到第二行才看得出來）。swipe.py 的 classify_text 同一套。
  const classify = (lib, text) => { const lead = (text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 3).join("\n"); return lib.formulas.find((x) => x.re.test(firstLine(text))) || lib.formulas.find((x) => x.re.test(lead)); };
  const nWords = (s) => ((s || "").match(CJK) || []).length;
  const med = (vals) => {
    const v = vals.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  function compileLib(d) {
    const by = {}; for (const h of d.hooks) by[h.id] = h;
    return {
      version: d.version, caveat: d.caveat, techniquesNote: d.techniques_note,
      formulas: (d.classify_order || Object.keys(by)).filter((i) => by[i]).map((i) => ({ id: i, name: by[i].name, script: by[i].script, source: by[i].source, re: new RegExp(by[i].match, "iu") })),
      techniques: (d.techniques || []).map((t) => {
        let src = t.match, flags = "gu";
        if (src.startsWith("(?m)")) { src = src.slice(4); flags += "m"; }
        return { name: t.name, what: t.what || "", min: t.min || 1, re: new RegExp(src, flags) };
      }),
    };
  }
  const TRAITS = [["第一句有數字", /\d/], ["第一句是問句", /[？?]|嗎\s*$|為什麼|怎麼|如何/],
    ["第一句以「用／如何／教你」起頭（做法句）", /^\s*(?:用|如何|怎麼|教你|手把手)/],
    ["第一句有英文產品或專有名詞", /[A-Za-z]{3,}/], ["第一句用「我」開口", /^\s*(?:我|今天|昨天|剛剛|最近|沒想到)/],
    ["第一句帶標題符號（▍【｜）", /^\s*[▍【\[#｜|■●]/]];

  function analyseAccounts(d, lib, opt) {
    const o = Object.assign({ threshold: 3, minLikes: 30, windowDays: 90, minPool: 8 }, opt);
    const fetched = new Date(d.fetched_at || Date.now());
    const accounts = [], rows = [];
    for (const a of d.accounts || []) {
      const posts = (a.posts || []).filter((p) => p.time && !isNaN(new Date(p.time)) && firstLine(p.text))
        .map((p) => Object.assign({}, p, { _days: (fetched - new Date(p.time)) / 864e5 }));
      const pool = posts.filter((p) => !p.pinned && p._days >= 1 && p._days <= o.windowDays);
      const m = med(pool.map((p) => p.likes || 0));
      const acc = { username: a.username, followers: a.followers, n: posts.length, pool: pool.length, median: m,
        fresh: posts.filter((p) => p._days < 1).length, error: a.error, thin: pool.length < o.minPool };
      accounts.push(acc);
      if (m === null) continue;
      for (const p of posts) {
        if (p._days < 1 || (p._days > o.windowDays && !p.pinned)) continue;
        const likes = p.likes || 0, hook = firstLine(p.text);
        const f = classify(lib, p.text);
        rows.push({ account: "@" + a.username, followers: a.followers, likes, median: m, mult: Math.round(likes / Math.max(m, 1) * 100) / 100,
          hook, formula: f ? f.name : "未分類", script: f ? f.script : "", hookWords: nWords(hook), words: nWords(p.text), chain: p.chain || 1,
          replies: p.replies || 0, reposts: p.reposts || 0, talk: likes ? Math.round((p.replies || 0) / likes * 100) / 100 : null,
          tech: lib.techniques.filter((t) => ((p.text || "").match(t.re) || []).length >= t.min).map((t) => t.name),
          days: Math.round(p._days * 10) / 10, pinned: !!p.pinned, url: p.url, thin: acc.thin, text: p.text || "" });
      }
    }
    rows.sort((x, y) => y.mult - x.mult);
    const third = Math.max(1, Math.floor(rows.length / 3));
    const top = rows.slice(0, third), bottom = rows.slice(-third);
    const hits = rows.filter((r) => r.mult >= o.threshold && r.likes >= o.minLikes);
    const names = [...new Set(rows.map((r) => r.formula))];
    const formulas = names.map((n) => {
      const mine = rows.filter((r) => r.formula === n);
      return { name: n, n: mine.length, median: med(mine.map((r) => r.mult)), hits: hits.filter((r) => r.formula === n).length,
        top: top.filter((r) => r.formula === n).length, bottom: bottom.filter((r) => r.formula === n).length,
        accounts: new Set(mine.filter((r) => r.mult >= o.threshold).map((r) => r.account)).size,
        script: (lib.formulas.find((f) => f.name === n) || {}).script || "" };
    }).sort((x, y) => (y.median || 0) - (x.median || 0));
    const shape = {}; for (const k of ["hookWords", "words", "chain", "talk"]) shape[k] = [med(top.map((r) => r[k])), med(bottom.map((r) => r[k]))];
    return { kind: "accounts", fetched, accounts, rows, third, hits, formulas, shape, opt: o, lib,
      traits: TRAITS.map(([n, re]) => [n, top.filter((r) => re.test(r.hook)).length, bottom.filter((r) => re.test(r.hook)).length]),
      techniques: lib.techniques.map((t) => [t.name, t.what, top.filter((r) => r.tech.includes(t.name)).length, bottom.filter((r) => r.tech.includes(t.name)).length]),
      unclassified: rows.filter((r) => r.formula === "未分類") };
  }

  function analyseTrends(d, opt, lib) {
    const o = Object.assign({ top: 3, maxAgeDays: 7, keywordAgeDays: 90, niche: [] }, opt);
    lib = lib || { formulas: [], techniques: [] };
    const fetched = new Date(d.fetched_at || Date.now());
    const topics = (d.trends || []).map((t) => {
      const posts = (t.posts || []).map((p) => {
        const tm = p.time ? new Date(p.time) : null, likes = p.likes || 0;
        const hours = tm && !isNaN(tm) ? Math.max((fetched - tm) / 36e5, 1) : null;
        const hook = firstLine(p.text), f = classify(lib, p.text);
        return Object.assign({}, p, { hours, vel: hours ? likes / hours : 0, talk: likes ? (p.replies || 0) / likes : 0, hook,
          formula: f ? f.name : "未分類", script: f ? f.script : "", hookWords: nWords(hook), words: nWords(p.text),
          tech: lib.techniques.filter((t) => ((p.text || "").match(t.re) || []).length >= t.min).map((t) => t.name) });
      });
      // 關鍵字搜尋回來的多半是舊的熱門文，用趨勢的 7 天會全被篩掉：放寬天數、改依讚數排
      const kw = t.type === "keyword", days = kw ? o.keywordAgeDays : o.maxAgeDays;
      const fresh = posts.filter((p) => p.hours !== null && p.hours <= days * 24).sort((x, y) => kw ? (y.likes || 0) - (x.likes || 0) : y.vel - x.vel);
      const blob = [t.title, t.summary, t.query].join(" ").toLowerCase();
      return Object.assign({}, t, { posts: fresh, dropped: posts.length - fresh.length, keyword: kw, days, hit: o.niche.filter((k) => blob.includes(k)),
        heat: fresh.slice(0, 5).reduce((s, p) => s + p.vel, 0) });
    });
    topics.sort((x, y) => (y.hit.length - x.hit.length) || (y.heat - x.heat));
    // 這批貼文怎麼寫的：把每個話題列出來的那幾篇合起來看
    const shown = topics.flatMap((t) => t.posts.slice(0, o.top));
    const formulas = [...new Set(shown.map((p) => p.formula))].map((n) => {
      const mine = shown.filter((p) => p.formula === n);
      return { name: n, n: mine.length, likes: med(mine.map((p) => p.likes || 0)), script: mine[0].script, sample: mine.slice().sort((x, y) => (y.likes || 0) - (x.likes || 0))[0] };
    }).sort((x, y) => y.n - x.n || (y.likes || 0) - (x.likes || 0));
    const summary = { n: shown.length, formulas, hookWords: med(shown.map((p) => p.hookWords)), words: med(shown.map((p) => p.words)),
      talk: med(shown.filter((p) => p.likes).map((p) => p.talk)),
      traits: TRAITS.map(([n, re]) => [n, shown.filter((p) => re.test(p.hook)).length]).filter((x) => x[1]),
      techniques: lib.techniques.map((t) => [t.name, t.what, shown.filter((p) => p.tech.includes(t.name)).length]).filter((x) => x[2]) };
    return { kind: "trends", fetched, topics, summary, opt: o, lib };
  }

  // 第一句以外的內文；給 AI 的文字檔用引用區塊帶上，太長就截斷
  const rest = (text, hook) => { const t = (text || "").trim(); return (t.startsWith(hook) ? t.slice(hook.length) : t).trim(); };
  const quote = (text, max) => { const t = (text || "").trim(); return (t.length > max ? t.slice(0, max) + "…（後略）" : t).split(/\r?\n/).map((l) => "  > " + l).join("\n"); };
  const fmt = (v, dgt) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("en-US", { minimumFractionDigits: dgt || 0, maximumFractionDigits: dgt || 0 }));
  const age = (h) => (h === null ? "?" : h < 48 ? Math.round(h) + " 小時前" : Math.round(h / 24) + " 天前");
  const taipei = (dt) => dt.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

  function accountsMarkdown(a) {
    const ok = a.accounts.filter((c) => c.median !== null);
    const L = ["# Threads 對標檔", "", `擷取時間：${taipei(a.fetched)}（台北）｜${ok.length} 個帳號、${a.rows.length} 篇｜依「讚數 ÷ 帳號自身中位數」排序（基準只算非置頂、滿 24 小時、${a.opt.windowDays} 天內的貼文）`, "",
      `這份只列出超標的 ${a.hits.length} 篇，倍數已經算好，直接用。不要拿這份文字重算倍數或做帳號體檢：沒超標的貼文不在裡面，基準線會偏高。要重算請用結果頁「下載原始資料」的檔案。`, "",
      "## 帳號基準線", "", "| 帳號 | 粉絲 | 抓到 | 進基準 | 讚數中位數 |", "|---|---|---|---|---|"];
    for (const c of a.accounts) L.push(`| @${c.username} | ${fmt(c.followers)} | ${c.n} | ${c.pool} | ${fmt(c.median, 1)} |`);
    L.push("", `## 超標（${a.opt.threshold} 倍以上，且至少 ${a.opt.minLikes} 讚）`, "");
    for (const r of a.hits) L.push(`### ${r.mult.toFixed(1)}x　${r.formula}　${r.account}${r.pinned ? "（置頂）" : ""}`,
      `- 讚 ${fmt(r.likes)}（中位數 ${fmt(r.median, 1)}）｜回覆 ${fmt(r.replies)}｜轉發 ${fmt(r.reposts)}｜${Math.round(r.days)} 天前`,
      `- 開頭（原話）：「${r.hook}」`, `- 全文（原話，${r.words} 字）：`, quote(r.text, 800), `- ${r.url}`, "");
    L.push("## 哪種寫法有效", "", "| 公式（內容主題） | 篇數 | 倍數中位數 | 超標篇數 | 腳本公式 |", "|---|---|---|---|---|");
    for (const f of a.formulas) L.push(`| ${f.name} | ${f.n} | ${fmt(f.median, 1)}x | ${f.hits} | ${f.script || "—"} |`);
    L.push("", `樣本：${ok.length} 個帳號、${a.rows.length} 篇，未分類 ${a.unclassified.length} 篇。` + (ok.length < 6 ? "這個量撐不起結論，只能當線索。" : ""), a.lib.caveat || "", "每一列都來自公開貼文，作者已標註。抄開頭的形狀和角度，不抄原文。", "");
    return L.join("\n");
  }
  function trendsMarkdown(a) {
    const L = ["# Threads 選題檔", "", `擷取時間：${taipei(a.fetched)}（台北）｜${a.topics.length} 個話題｜${a.topics.some((t) => t.keyword) ? `關鍵字搜尋依讚數排，只算 ${a.opt.keywordAgeDays} 天內的貼文` : `排名依「每小時讚數」，只算 ${a.opt.maxAgeDays} 天內的貼文`}`, ""];
    a.topics.forEach((t, i) => {
      L.push(`## ${i + 1}. ${t.title || t.query || ""}`, "");
      if (t.summary) L.push(`> ${t.summary}（Threads 的 AI 摘要）`, "");
      if (!t.posts.length) { L.push("沒有抓到貼文。", ""); return; }
      for (const p of t.posts.slice(0, a.opt.top)) L.push(`- ${t.keyword ? "" : Math.round(p.vel) + " 讚/時｜"}讚 ${fmt(p.likes || 0)}｜${age(p.hours)}｜${p.formula}｜@${p.username}「${p.hook.slice(0, 60)}」 ${p.url}`, ...(rest(p.text, p.hook) ? [quote(p.text, 600)] : []));
      L.push("");
    });
    const s = a.summary;
    if (s && s.n) {
      L.push(`## 這 ${s.n} 篇怎麼寫的`, "", "| 寫法 | 篇數 | 讚數中位數 | 腳本公式 |", "|---|---|---|---|");
      for (const f of s.formulas) L.push(`| ${f.name} | ${f.n} | ${fmt(f.likes)} | ${f.script || "—"} |`);
      L.push("", `第一句字數中位數 ${fmt(s.hookWords, 1)}｜全文字數中位數 ${fmt(s.words, 1)}｜回覆 ÷ 讚中位數 ${fmt(s.talk, 2)}`);
      if (s.traits.length) L.push("第一句的特徵：" + s.traits.map(([n, c]) => `${n} ${c} 篇`).join("；"));
      if (s.techniques.length) L.push("用到的技巧：" + s.techniques.map(([n, w, c]) => `${n} ${c} 篇`).join("；"));
      L.push(s.n < 10 ? `只有 ${s.n} 篇，是線索不是結論。` : "", "");
    }
    L.push("每一列都來自公開貼文，作者已標註。抄角度和開頭的形狀，不抄原文。", "");
    return L.join("\n");
  }
  return { firstLine, rest, nWords, med, compileLib, analyseAccounts, analyseTrends, accountsMarkdown, trendsMarkdown, fmt, age, taipei };
})();
if (typeof module !== "undefined") module.exports = TT;
