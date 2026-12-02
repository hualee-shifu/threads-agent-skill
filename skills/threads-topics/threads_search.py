#!/usr/bin/env python3
"""Threads 網頁版搜尋（未登入）。用法:
  python3 threads_search.py "關鍵字" [--recent] [--tag TAG_ID] [--json]
只讀公開搜尋頁內嵌的資料，不登入、不帶任何帳號憑證。非官方介面，隨時可能失效。"""
import sys, re, json, argparse, urllib.request, urllib.parse, http.cookiejar, datetime

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

def fetch(q, recent=False, tag=None, lang="zh-TW,zh;q=0.9"):
    p = {"q": q, "serp_type": "tags" if tag else "default"}
    if tag: p["tag_id"] = tag
    if recent: p["filter"] = "recent"
    url = "https://www.threads.com/search?" + urllib.parse.urlencode(p)
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    r = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": lang, "Accept": "text/html",
        "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"})
    return op.open(r, timeout=30).read().decode("utf-8", "ignore")

def walk(o, key):
    if isinstance(o, dict):
        if key in o: yield o[key]
        for v in o.values(): yield from walk(v, key)
    elif isinstance(o, list):
        for v in o: yield from walk(v, key)

def parse(html):
    out, seen = [], set()
    for b in re.findall(r'<script type="application/json"[^>]*>(.*?)</script>', html, re.S):
        if "searchResults" not in b: continue
        try: j = json.loads(b)
        except Exception: continue
        for sr in walk(j, "searchResults"):
            if not isinstance(sr, dict): continue
            for e in sr.get("edges") or []:
                th = (e.get("node") or {}).get("thread") or {}
                for it in th.get("thread_items") or []:
                    p = it.get("post") or {}
                    if not p.get("pk") or p["pk"] in seen: continue
                    seen.add(p["pk"])
                    info = p.get("text_post_app_info") or {}
                    u = p.get("user") or {}
                    out.append({
                        "username": u.get("username"), "verified": u.get("is_verified"),
                        "text": (p.get("caption") or {}).get("text", ""),
                        "likes": p.get("like_count"), "replies": info.get("direct_reply_count"),
                        "reposts": info.get("repost_count"), "quotes": info.get("quote_count"),
                        "shares": info.get("reshare_count"),
                        "time": datetime.datetime.fromtimestamp(p["taken_at"], datetime.timezone(datetime.timedelta(hours=8))).isoformat() if p.get("taken_at") else None,
                        "url": f"https://www.threads.com/@{u.get('username')}/post/{p.get('code')}",
                        "media_type": p.get("media_type"), "lang": p.get("detected_language"),
                    })
    return out

if __name__ == "__main__":
    a = argparse.ArgumentParser(); a.add_argument("q"); a.add_argument("--recent", action="store_true")
    a.add_argument("--tag"); a.add_argument("--json", action="store_true"); x = a.parse_args()
    rows = parse(fetch(x.q, x.recent, x.tag))
    if x.json: print(json.dumps(rows, ensure_ascii=False, indent=1))
    else:
        print(f"{len(rows)} 篇")
        for r in sorted(rows, key=lambda r: -(r["likes"] or 0)):
            print(f'{r["likes"]:>7} 讚 {r["replies"] or 0:>5} 回 {r["time"][:16]} @{r["username"]}: {r["text"][:50]!r}')
