// Threads 找話題：只在 threads.com 分頁裡執行，讀「你自己登入後看得到的頁面」。
// 不讀取、不儲存、不傳送任何 cookie 或登入憑證；資料只下載到你的電腦。
(() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const blobs = (html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return [...doc.querySelectorAll('script[type="application/json"]')].map((s) => s.textContent);
  };
  const walk = (o, fn) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach((v) => walk(v, fn));
    fn(o);
    for (const k in o) walk(o[k], fn);
  };
  const frag = (f) => ((f && f.fragments) || []).map((x) => x.plaintext || "").join("");

  function parseTrends(html) {
    const out = [], seen = new Set();
    for (const b of blobs(html)) {
      if (!b.includes('"trends"')) continue;
      let j; try { j = JSON.parse(b); } catch (e) { continue; }
      walk(j, (o) => {
        if (!("serp_query" in o) || !o.fbid || seen.has(o.fbid)) return;
        seen.add(o.fbid);
        out.push({ rank: out.length + 1, title: frag(o.title_text_fragments) || o.title || o.serp_query,
          summary: o.metagen_description || frag(o.summary_text_fragments), posts_label: o.social_context_label,
          query: o.serp_query, trend_fbid: o.fbid, type: o.trend_type, url: o.search_url });
      });
    }
    return out;
  }

  const postOf = (p) => {
    const info = p.text_post_app_info || {}, u = p.user || {};
    return { pk: String(p.pk), username: u.username, verified: !!u.is_verified, text: (p.caption && p.caption.text) || "",
      likes: p.like_count, replies: info.direct_reply_count, reposts: info.repost_count,
      quotes: info.quote_count, shares: info.reshare_count,
      time: p.taken_at ? new Date(p.taken_at * 1000).toISOString() : null,
      url: "https://www.threads.com/@" + u.username + "/post/" + p.code,
      media_type: p.media_type, lang: p.detected_language,
      pinned: !!(info.pinned_post_info && info.pinned_post_info.is_pinned_to_profile) };
  };

  // 個人頁：每串只取第一則（開頭那則），chain 記這串自己接了幾則
  function threadsIn(json, out, seen) {
    walk(json, (o) => {
      if (!Array.isArray(o.thread_items) || !o.thread_items.length) return;
      const p = o.thread_items[0].post; if (!p || !p.pk || seen.has(String(p.pk))) return;
      seen.add(String(p.pk));
      const q = postOf(p); q.chain = o.thread_items.length; out.push(q);
    });
  }
  function parseProfile(doc, handle) {
    const res = { username: handle, followers: null, posts: [] }, seen = new Set();
    for (const s of doc.querySelectorAll('script[type="application/json"]')) {
      const b = s.textContent;
      if (!b.includes('"follower_count"') && !b.includes('"thread_items"')) continue;
      let j; try { j = JSON.parse(b); } catch (e) { continue; }
      walk(j, (o) => { if (o.username === handle && typeof o.follower_count === "number") { res.followers = o.follower_count; res.full_name = o.full_name; res.verified = !!o.is_verified; } });
      threadsIn(j, res.posts, seen);
    }
    res._seen = seen;
    return res;
  }
  function parseGql(text, out, seen) {
    for (const line of text.split(/\r?\n/)) { let j; try { j = JSON.parse(line); } catch (e) { continue; } threadsIn(j, out, seen); }
  }

  function parsePosts(html) {
    const out = [], seen = new Set();
    for (const b of blobs(html)) {
      if (!b.includes("searchResults")) continue;
      let j; try { j = JSON.parse(b); } catch (e) { continue; }
      walk(j, (o) => {
        const sr = o.searchResults;
        if (!sr || !Array.isArray(sr.edges)) return;
        for (const e of sr.edges) {
          const items = (e.node && e.node.thread && e.node.thread.thread_items) || [];
          for (const it of items) {
            const p = it.post; if (!p || !p.pk || seen.has(p.pk)) continue;
            seen.add(p.pk);
            out.push(postOf(p));
          }
        }
      });
    }
    return out;
  }

  async function getHtml(url) {
    let err;
    for (let i = 0; i < 2; i++) { // 網路閃斷時重試一次
      try {
        const r = await fetch(url, { credentials: "include", headers: { Accept: "text/html" } });
        if (!r.ok) throw new Error("HTTP " + r.status);
        return await r.text();
      } catch (e) { err = e; await sleep(3000); }
    }
    throw err;
  }

  // opts: { posts: bool, limit: number, delayMs: number, onProgress: fn }
  async function run(opts = {}) {
    const limit = Math.min(opts.limit || 15, 15), delay = Math.max(opts.delayMs || 4000, 3000);
    const say = opts.onProgress || (() => {});
    say("讀趨勢清單…");
    const trends = parseTrends(await getHtml("https://www.threads.com/search"));
    if (!trends.length) throw new Error("沒讀到趨勢。請確認這個分頁已登入 Threads，且搜尋頁看得到「最新趨勢話題」。");
    if (opts.posts) {
      for (const t of trends.slice(0, limit)) {
        say(`讀貼文 ${t.rank}/${Math.min(limit, trends.length)}：${t.title}`);
        try { t.posts = parsePosts(await getHtml(t.url)); } catch (e) { t.posts = []; t.error = String(e.message || e); }
        await sleep(delay + Math.random() * 1500);
      }
    }
    return { source: "threads-topics-extension", fetched_at: new Date().toISOString(), trends };
  }

  async function search(q) {
    return { source: "threads-topics-extension", fetched_at: new Date().toISOString(),
      trends: [{ rank: 1, title: q, query: q, type: "keyword", url: "https://www.threads.com/search?q=" + encodeURIComponent(q) + "&serp_type=default",
        posts: parsePosts(await getHtml("https://www.threads.com/search?q=" + encodeURIComponent(q) + "&serp_type=default")) }] };
  }

  globalThis.__threadsTopics = { parseTrends, parsePosts, parseProfile, parseGql, run, search, getHtml, sleep };
})();
