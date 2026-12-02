#!/usr/bin/env python3
"""把擴充套件下載的 JSON（趨勢＋貼文，或關鍵字搜尋結果）整理成一份選題檔。

  python3 topics.py threads-trends-2026-12-02-18-40.json --out ~/.claude/threads/topics.md
  python3 topics.py a.json b.json --niche AI,短影音,創業 --top 5

跟擴充套件結果頁同一套算法（extension/analyse.js 的 analyseTrends），改一邊要同步另一邊：
- 趨勢話題：依「每小時讚數」排（讚數 ÷ 發文至擷取的小時數，不足 1 小時算 1），只算 --max-age-days 內。
- 關鍵字搜尋：回來的多半是舊的熱門文，放寬到 --keyword-age-days、改依讚數排。
- 每篇依第一句歸到一種寫法，最後有「這 N 篇怎麼寫的」摘要。
搜尋頁沒有粉絲數，算不出「贏過自己帳號幾倍」；那要用對標帳號（threads-viral）。"""
import argparse, json, os, re, sys, datetime, statistics

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK_PATHS = [os.path.join(HERE, "extension", "hooks.threads.zh.json"), os.path.join(HERE, "..", "threads-viral", "hooks.threads.zh.json"),
              os.path.join(HERE, "..", "..", "extension", "hooks.threads.zh.json")]
CJK = re.compile(r"[A-Za-z0-9$%'’-]+|[一-鿿]")
TZ8 = datetime.timezone(datetime.timedelta(hours=8))
TRAITS = [("第一句有數字", re.compile(r"\d")), ("第一句是問句", re.compile(r"[？?]|嗎\s*$|為什麼|怎麼|如何")),
          ("第一句以「用／如何／教你」起頭（做法句）", re.compile(r"^\s*(?:用|如何|怎麼|教你|手把手)")),
          ("第一句有英文產品或專有名詞", re.compile(r"[A-Za-z]{3,}")), ("第一句用「我」開口", re.compile(r"^\s*(?:我|今天|昨天|剛剛|最近|沒想到)")),
          ("第一句帶標題符號（▍【｜）", re.compile(r"^\s*[▍【\[#｜|■●]"))]

def load_lib(path):
    for p in ([path] if path else HOOK_PATHS):
        try: d = json.load(open(p, encoding="utf-8"))
        except Exception: continue
        by = {h["id"]: h for h in d["hooks"]}
        return {"path": p,
                "formulas": [(by[i]["name"], by[i].get("script") or "", re.compile(by[i]["match"], re.I)) for i in (d.get("classify_order") or sorted(by)) if i in by],
                "techniques": [(t["name"], t.get("what", ""), t.get("min", 1), re.compile(t["match"])) for t in d.get("techniques") or []]}
    return {"path": None, "formulas": [], "techniques": []}

def parse_time(s):
    if not s: return None
    try: return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError: return None

def first_line(text):
    return next((l.strip() for l in (text or "").splitlines() if l.strip()), "")
def n_words(s): return len(CJK.findall(s or ""))
def med(vals):
    vals = [v for v in vals if v is not None]
    return statistics.median(vals) if vals else None
def fmt(v, d=0): return "—" if v is None else f"{v:,.{d}f}"
def age(h):
    if h is None: return "?"
    return f"{h:.0f} 小時前" if h < 48 else f"{h/24:.0f} 天前"
def quote(text, mx):
    t = (text or "").strip()
    return "\n".join("  > " + l for l in ((t[:mx] + "…（後略）") if len(t) > mx else t).splitlines())

def score(p, fetched, lib):
    t = parse_time(p.get("time")); likes = p.get("likes") or 0
    hours = max((fetched - t).total_seconds() / 3600, 1.0) if t else None
    hook = first_line(p.get("text"))
    lead = "\n".join([l.strip() for l in (p.get("text") or "").splitlines() if l.strip()][:3])  # 第一句對不到再看前三行
    f = next(((n, s) for n, s, pat in lib["formulas"] if pat.search(hook)), None) or next(((n, s) for n, s, pat in lib["formulas"] if pat.search(lead)), ("未分類", ""))
    p.update(_hours=hours, _vel=likes / hours if hours else 0.0, _talk=(p.get("replies") or 0) / likes if likes else 0.0,
             _hook=hook, _formula=f[0], _script=f[1], _hook_words=n_words(hook), _words=n_words(p.get("text")),
             _tech=[n for n, _, mn, pat in lib["techniques"] if len(pat.findall(p.get("text") or "")) >= mn])
    return p

def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("files", nargs="+"); a.add_argument("--out"); a.add_argument("--top", type=int, default=3)
    a.add_argument("--niche", help="逗號分隔的領域關鍵字，命中的話題排前面")
    a.add_argument("--max-age-days", type=float, default=7, help="趨勢話題：超過幾天的貼文不列入（預設 7）")
    a.add_argument("--keyword-age-days", type=float, default=90, help="關鍵字搜尋：超過幾天的貼文不列入（預設 90）")
    a.add_argument("--hooks", help="寫法公式庫 hooks.threads.zh.json 的路徑")
    a.add_argument("--no-text", action="store_true", help="不附貼文全文，只列第一句")
    x = a.parse_args()
    lib = load_lib(x.hooks)
    niche = [k.strip().lower() for k in (x.niche or "").split(",") if k.strip()]
    topics = []
    for f in x.files:
        d = json.load(open(os.path.expanduser(f), encoding="utf-8"))
        if "trends" not in d: sys.exit(f"{f} 不是話題或關鍵字搜尋的檔案（那是對標檔，請用 threads-viral 的 swipe.py）。")
        fetched = parse_time(d.get("fetched_at")) or datetime.datetime.now(datetime.timezone.utc)
        for t in d.get("trends", []):
            posts = [score(dict(p), fetched, lib) for p in t.get("posts") or []]
            kw = t.get("type") == "keyword"
            days = x.keyword_age_days if kw else x.max_age_days
            fresh = [p for p in posts if p["_hours"] is not None and p["_hours"] <= days * 24]
            fresh.sort(key=lambda p: -(p.get("likes") or 0) if kw else -p["_vel"])
            blob = " ".join([t.get("title") or "", t.get("summary") or "", t.get("query") or ""]).lower()
            topics.append({**t, "_posts": fresh, "_dropped": len(posts) - len(fresh), "_days": days, "_kw": kw, "_fetched": fetched,
                           "_hit": [k for k in niche if k in blob], "_heat": sum(p["_vel"] for p in fresh[:5])})
    if not topics: sys.exit("檔案裡沒有話題。")
    topics.sort(key=lambda t: (-len(t["_hit"]), -t["_heat"]))
    any_kw, all_kw = any(t["_kw"] for t in topics), all(t["_kw"] for t in topics)
    rule = (f"關鍵字搜尋依讚數排，只算 {x.keyword_age_days:g} 天內的貼文" if all_kw else
            f"排名依「每小時讚數」，只算 {x.max_age_days:g} 天內的貼文" + (f"；關鍵字搜尋依讚數排，只算 {x.keyword_age_days:g} 天內" if any_kw else ""))
    L = ["# Threads 選題檔", "", f"擷取時間：{topics[0]['_fetched'].astimezone(TZ8).strftime('%Y-%m-%d %H:%M')}（台北）｜{len(topics)} 個話題｜{rule}", "",
         "| # | 話題 | Threads 標示 | 抓到 | 最前面一篇 | 領域命中 |", "|---|---|---|---|---|---|"]
    for i, t in enumerate(topics, 1):
        top = t["_posts"][0] if t["_posts"] else None
        lead = "沒抓到" if not top else f"{top.get('likes') or 0:,} 讚" if t["_kw"] else f"{top['_vel']:.0f} 讚/時"
        L.append(f"| {i} | {t.get('title') or t.get('query') or ''} | {t.get('posts_label') or '—'} | {len(t['_posts'])} 篇 | {lead} | {'、'.join(t['_hit']) or '—'} |")
    shown = []
    for i, t in enumerate(topics, 1):
        L += ["", f"## {i}. {t.get('title') or t.get('query') or ''}", ""]
        if t.get("summary"): L += [f"> {t['summary']}（Threads 的 AI 摘要）", ""]
        L.append(f"{'搜尋頁' if t['_kw'] else '話題頁'}：{t.get('url')}")
        if not t["_posts"]:
            L.append("\n" + (f"讀取失敗（{t['error']}）" if t.get("error") else f"讀到 {t['_dropped']} 篇，但都超過 {t['_days']:g} 天" if t["_dropped"] else "這一頁沒有讀到貼文") + "。"); continue
        L.append("")
        for p in t["_posts"][:x.top]:
            shown.append(p)
            tech = f"｜技巧：{'、'.join(n.split('（')[0] for n in p['_tech'])}" if p["_tech"] else ""
            vel = "" if t["_kw"] else f"{p['_vel']:.0f} 讚/時｜"
            L.append(f"- {vel}讚 {p.get('likes') or 0:,}｜回覆 {p.get('replies') or 0:,}｜轉發 {p.get('reposts') or 0:,}｜{age(p['_hours'])}｜"
                     f"{p['_formula']}{tech}｜@{p.get('username')}「{p['_hook'][:60]}」 {p.get('url')}")
            if not x.no_text and (p.get("text") or "").strip() != p["_hook"]: L.append(quote(p.get("text"), 600))
        if t["_dropped"]: L.append(f"\n另有 {t['_dropped']} 篇超過 {t['_days']:g} 天，沒列入。")
        hot = max(t["_posts"], key=lambda p: p["_talk"] if (p.get("likes") or 0) >= 50 else 0)
        if hot["_talk"] >= 0.3 and hot not in t["_posts"][:x.top]:
            L.append(f"\n吵最兇的一篇（回覆÷讚 = {hot['_talk']:.2f}）：@{hot.get('username')}「{hot['_hook'][:40]}」 {hot.get('url')}")
    if shown:
        n = len(shown)
        names = list(dict.fromkeys(p["_formula"] for p in shown))
        rows = sorted(((nm, [p for p in shown if p["_formula"] == nm]) for nm in names),
                      key=lambda v: (-len(v[1]), -(med([p.get("likes") or 0 for p in v[1]]) or 0)))
        L += ["", f"## 這 {n} 篇怎麼寫的", "", "每篇依第一句歸到陳修平寫作法的一個內容主題。", "",
              "| 寫法 | 篇數 | 讚數中位數 | 腳本公式 | 例子 |", "|---|---|---|---|---|"]
        for nm, mine in rows:
            ex = max(mine, key=lambda p: p.get("likes") or 0)["_hook"][:28].replace("|", "｜")
            L.append(f"| {nm} | {len(mine)} | {fmt(med([p.get('likes') or 0 for p in mine]))} | {mine[0]['_script'] or '—'} | 「{ex}」 |")
        L += ["", f"第一句字數中位數 {fmt(med([p['_hook_words'] for p in shown]), 1)}｜全文字數中位數 {fmt(med([p['_words'] for p in shown]), 1)}｜"
                  f"回覆 ÷ 讚中位數 {fmt(med([p['_talk'] for p in shown if p.get('likes')]), 2)}"]
        tr = [(nm, sum(1 for p in shown if pat.search(p["_hook"]))) for nm, pat in TRAITS]
        if any(c for _, c in tr): L.append("第一句的特徵：" + "；".join(f"{nm} {c} 篇" for nm, c in tr if c))
        te = [(nm, sum(1 for p in shown if nm in p["_tech"])) for nm, _, _, _ in lib["techniques"]]
        if any(c for _, c in te): L.append("用到的技巧：" + "；".join(f"{nm} {c} 篇" for nm, c in te if c))
        if n < 10: L.append(f"只有 {n} 篇，是線索不是結論。")
        if not lib["path"]: L.append("找不到寫法公式庫（hooks.threads.zh.json），寫法欄全部是未分類。")
        L.append("想知道哪種寫法「贏過平常幾倍」，要用對標帳號（threads-viral）：那裡有每個帳號自己的基準可以比。")
    L += ["", "---", "每一列都來自公開貼文，作者已標註。抄角度和開頭的形狀，不抄原文。", ""]
    out = "\n".join(L)
    if x.out:
        p = os.path.expanduser(x.out); os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
        open(p, "w", encoding="utf-8").write(out); print(f"已寫入 {p}（{len(topics)} 個話題）")
    else: print(out)

if __name__ == "__main__": main()
