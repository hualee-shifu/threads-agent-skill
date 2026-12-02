#!/usr/bin/env python3
"""把擴充套件下載的 JSON（趨勢＋貼文，或關鍵字搜尋結果）整理成一份選題檔。

  python3 topics.py threads-trends-2026-12-02-18-40.json --out ~/.claude/threads/topics.md
  python3 topics.py a.json b.json --niche AI,短影音,創業 --top 5

排名用「每小時讚數」（讚數 ÷ 發文至擷取的小時數，不足 1 小時算 1）。
搜尋頁沒有粉絲數，所以這裡算不出「贏過自己帳號幾倍」；那一欄要人工補。"""
import argparse, json, os, sys, datetime

def parse_time(s):
    if not s: return None
    try: return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError: return None

def score(p, fetched):
    t = parse_time(p.get("time")); likes = p.get("likes") or 0
    hours = max((fetched - t).total_seconds() / 3600, 1.0) if t else None
    p["_hours"] = hours
    p["_vel"] = likes / hours if hours else 0.0
    p["_talk"] = (p.get("replies") or 0) / likes if likes else 0.0
    return p

def age(h):
    if h is None: return "?"
    return f"{h:.0f} 小時前" if h < 48 else f"{h/24:.0f} 天前"

def first_line(text, n=60):
    line = next((l.strip() for l in (text or "").splitlines() if l.strip()), "")
    return (line[:n] + "…") if len(line) > n else line

def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("files", nargs="+"); a.add_argument("--out"); a.add_argument("--top", type=int, default=3)
    a.add_argument("--niche", help="逗號分隔的領域關鍵字，命中的話題排前面")
    a.add_argument("--max-age-days", type=float, default=7, help="超過幾天的貼文不列入（預設 7）")
    x = a.parse_args()
    niche = [k.strip().lower() for k in (x.niche or "").split(",") if k.strip()]
    topics = []
    for f in x.files:
        d = json.load(open(os.path.expanduser(f), encoding="utf-8"))
        fetched = parse_time(d.get("fetched_at")) or datetime.datetime.now(datetime.timezone.utc)
        for t in d.get("trends", []):
            posts = [score(dict(p), fetched) for p in t.get("posts") or []]
            fresh = [p for p in posts if p["_hours"] is not None and p["_hours"] <= x.max_age_days * 24]
            fresh.sort(key=lambda p: -p["_vel"])
            blob = " ".join([t.get("title") or "", t.get("summary") or "", t.get("query") or ""]).lower()
            topics.append({**t, "_posts": fresh, "_dropped": len(posts) - len(fresh), "_fetched": fetched,
                           "_hit": [k for k in niche if k in blob],
                           "_heat": sum(p["_vel"] for p in fresh[:5])})
    if not topics: sys.exit("檔案裡沒有話題。")
    topics.sort(key=lambda t: (-len(t["_hit"]), -t["_heat"]))
    L = ["# Threads 選題檔", "",
         f"擷取時間：{topics[0]['_fetched'].astimezone(datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y-%m-%d %H:%M')}（台北）｜"
         f"{len(topics)} 個話題｜排名依「每小時讚數」，只算 {x.max_age_days:g} 天內的貼文", ""]
    L += ["| # | 話題 | Threads 標示 | 抓到 | 最快一篇 | 領域命中 |", "|---|---|---|---|---|---|"]
    for i, t in enumerate(topics, 1):
        top = t["_posts"][0] if t["_posts"] else None
        L.append(f"| {i} | {t.get('title')} | {t.get('posts_label') or '—'} | {len(t['_posts'])} 篇 | "
                 f"{(str(round(top['_vel'])) + ' 讚/時') if top else '沒抓到'} | {'、'.join(t['_hit']) or '—'} |")
    for i, t in enumerate(topics, 1):
        L += ["", f"## {i}. {t.get('title')}", ""]
        if t.get("summary"): L.append(f"> {t['summary']}（Threads 的 AI 摘要）")
        L.append(f"\n話題頁：{t.get('url')}")
        if not t["_posts"]:
            L.append("\n沒有抓到貼文" + (f"（{t['error']}）" if t.get("error") else "") + "。"); continue
        L += ["", "| 每小時讚 | 讚 | 回覆 | 轉發 | 發文 | 作者 | 開頭第一句（原話） | 連結 |", "|---|---|---|---|---|---|---|---|"]
        for p in t["_posts"][:x.top]:
            L.append(f"| {p['_vel']:.0f} | {p.get('likes') or 0} | {p.get('replies') or 0} | {p.get('reposts') or 0} | {age(p['_hours'])} | "
                     f"@{p.get('username')} | {first_line(p.get('text')).replace('|', '｜')} | [開啟]({p.get('url')}) |")
        hot = max(t["_posts"], key=lambda p: p["_talk"] if (p.get("likes") or 0) >= 50 else 0)
        if hot["_talk"] >= 0.3 and hot not in t["_posts"][:x.top]:
            L.append(f"\n吵最兇的一篇（回覆÷讚 = {hot['_talk']:.2f}）：@{hot.get('username')}「{first_line(hot.get('text'), 40)}」[開啟]({hot.get('url')})")
    L += ["", "---", "每一列都來自公開貼文，作者已標註。抄角度和開頭的形狀，不抄原文。", ""]
    out = "\n".join(L)
    if x.out:
        p = os.path.expanduser(x.out); os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
        open(p, "w", encoding="utf-8").write(out); print(f"已寫入 {p}（{len(topics)} 個話題）")
    else: print(out)

if __name__ == "__main__": main()
