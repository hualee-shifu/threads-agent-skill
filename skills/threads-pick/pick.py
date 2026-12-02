#!/usr/bin/env python3
"""選題推薦：把「現在在紅什麼」（話題檔）和「什麼寫法有效」（對標檔）疊起來。

  python3 pick.py --trends threads-trends-*.json --accounts threads-accounts-*.json --niche AI,短影音 --out ~/.claude/threads/picks.md

兩種檔案給一種也能跑，只是少一半證據。輸出的是候選題目和可用的寫法，不是寫好的貼文。"""
import argparse, json, os, re, sys, datetime
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "threads-viral"))
try: import swipe as S
except ImportError: sys.exit("找不到 threads-viral/swipe.py。這個 skill 要跟 threads-viral 放在同一層（整包外掛一起裝）。")

def has(k, s):
    """英文關鍵字要整個詞命中（ai 不該中 taipei）；中文照子字串比。"""
    return bool(re.search(r"(?<![a-z0-9])" + re.escape(k) + r"(?![a-z0-9])", s)) if k.isascii() else k in s

def trends(files, niche, max_days):
    out = []
    for f in files:
        d = json.load(open(os.path.expanduser(f), encoding="utf-8"))
        fetched = S.ptime(d.get("fetched_at") or "") or datetime.datetime.now(datetime.timezone.utc)
        for t in d.get("trends", []):
            ps = []
            for p in t.get("posts") or []:
                tm = S.ptime(p.get("time") or "")
                if not tm: continue
                h = max((fetched - tm).total_seconds() / 3600, 1.0)
                # 關鍵字搜尋回來的多半是舊的熱門文，跟結果頁一樣放寬到 90 天
                if h <= (90 if t.get("type") == "keyword" else max_days) * 24: ps.append((( p.get("likes") or 0) / h, p))
            ps.sort(key=lambda v: -v[0])
            blob = " ".join([t.get("title") or "", t.get("summary") or "", t.get("query") or ""]).lower()
            texts = [(p.get("text") or "").lower() for _, p in ps]
            out.append({"title": t.get("title"), "summary": t.get("summary"), "label": t.get("posts_label"), "url": t.get("url"),
                        "heat": sum(v for v, _ in ps[:5]), "n": len(ps), "top": ps[0] if ps else None,
                        "hit": [k for k in niche if has(k, blob)],
                        "soft": [k for k in niche if not has(k, blob) and sum(1 for b in texts if has(k, b)) >= 3]})
    out.sort(key=lambda t: (-len(t["hit"]), -len(t["soft"]), -t["heat"]))
    return out

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--trends", nargs="*", default=[]); ap.add_argument("--accounts", nargs="*", default=[])
    ap.add_argument("--niche", help="逗號分隔的領域關鍵字"); ap.add_argument("--top", type=int, default=5); ap.add_argument("--out")
    ap.add_argument("--hooks"); ap.add_argument("--threshold", type=float, default=3.0); ap.add_argument("--min-likes", type=int, default=30)
    ap.add_argument("--window-days", type=float, default=90); ap.add_argument("--min-pool", type=int, default=10)
    ap.add_argument("--max-age-days", type=float, default=7); ap.add_argument("--min-group", type=int, default=3)
    x = ap.parse_args()
    if not x.trends and not x.accounts: sys.exit("至少給 --trends 或 --accounts 其中一種檔案。")
    formulas = S.load_formulas(x.hooks); lib = S.library()
    script = {h["name"]: h.get("script") for h in lib["hooks"]}
    niche = [k.strip().lower() for k in (x.niche or "").split(",") if k.strip()]
    L = ["# Threads 選題推薦", "", "領域關鍵字：" + ("、".join(niche) if niche else "沒給（話題只照熱度排）"), ""]
    ways = []
    if x.accounts:
        a = S.analyse(x.accounts, formulas, x); g = {}
        for r in a["rows"]:
            if not r["pinned"]: g.setdefault(r["formula"], []).append(r)
        for name, rs in g.items():
            if name == "未分類": continue
            ways.append({"name": name, "n": len(rs), "med": S.med([r["mult"] for r in rs]), "hits": sum(1 for r in rs if r["mult"] >= x.threshold and r["likes"] >= x.min_likes),
                         "accs": len({r["account"] for r in rs}), "best": max(rs, key=lambda r: r["mult"])})
        ways.sort(key=lambda w: (w["n"] < x.min_group, -w["med"]))
        L += ["## 一、對標帳號上有效的寫法", "", f"{len(a['accounts'])} 個帳號、{len(a['rows'])} 篇。倍數＝讚數 ÷ 該帳號自己的讚數中位數。", "",
              "| 寫法 | 篇數 | 倍數中位數 | 超標 | 橫跨帳號 | 腳本公式 |", "|---|---|---|---|---|---|"]
        for w in ways:
            thin = "（樣本少）" if w["n"] < x.min_group else ""
            L.append(f"| {w['name']} | {w['n']}{thin} | {w['med']:.2f}x | {w['hits']} | {w['accs']} | {script.get(w['name']) or '—'} |")
        L += ["", "### 已經被驗證過的題目（超標貼文）", "", "題目可以借，原文不能抄。", ""]
        hits = [r for r in a["hits"] if not niche or any(has(k, (r.get("text") or r["hook"]).lower()) for k in niche)] or a["hits"]
        L += [f"- {r['mult']:.1f}x {r['account']}｜{r['formula']}：「{r['hook'][:60]}」[開啟]({r['url']})" for r in hits[:x.top * 2]] or ["- 沒有超標貼文。"]
        L.append("")
    tr = trends(x.trends, niche, x.max_age_days) if x.trends else []
    if x.trends:
        L += ["## 二、現在在紅的話題", "", f"熱度＝最快 5 篇的每小時讚數相加，只算 {x.max_age_days:g} 天內的貼文。", "",
              "| # | 話題 | 熱度 | 抓到 | 領域命中 | 最快一篇的第一句 |", "|---|---|---|---|---|---|"]
        for i, t in enumerate(tr[:x.top * 2], 1):
            hit = "、".join(t["hit"]) or ("3 篇以上內文提到：" + "、".join(t["soft"]) if t["soft"] else "—")
            first = S.first_line(t["top"][1].get("text"))[:40] if t["top"] else "沒抓到"
            L.append(f"| {i} | [{t['title']}]({t['url']}) | {t['heat']:.0f} | {t['n']} 篇 | {hit} | {first} |")
        L.append("")
        if niche and not any(t["hit"] or t["soft"] for t in tr): L += ["**沒有任何話題命中領域關鍵字。** 硬蹭不相關的時事會傷帳號定位；這一輪改從第一節的已驗證題目出發。", ""]
    L += ["## 三、候選組合", ""]
    good = [w for w in ways if w["n"] >= x.min_group][:3]
    cand = [t for t in tr if t["hit"] or t["soft"]][:x.top] or ([] if niche else tr[:x.top])
    if cand and good:
        L += ["| 題目 | 建議寫法 | 腳本公式 | 證據 |", "|---|---|---|---|"]
        for i, t in enumerate(cand):
            w = good[i % len(good)]
            L.append(f"| {t['title']} | {w['name']} | {script.get(w['name']) or '—'} | 話題熱度 {t['heat']:.0f}；這個寫法在對標帳號 {w['n']} 篇、倍數中位數 {w['med']:.2f}x |")
        L += ["", "寫法是輪流配上去的，不是算出來的最佳配對；哪個題目適合哪種寫法要人判斷。"]
    elif good: L += ["沒有可用的時事話題。用第一節的有效寫法，配使用者自己的經驗來寫：", ""] + [f"- **{w['name']}**：{script.get(w['name']) or '—'}（範例：「{w['best']['hook'][:40]}」{w['best']['mult']:.1f}x）" for w in good]
    elif cand: L += ["沒有對標資料，只知道什麼在紅、不知道怎麼寫有效。先跑 threads-viral 再回來。", ""] + [f"- {t['title']}（熱度 {t['heat']:.0f}）" for t in cand]
    else: L.append("兩邊都沒有可用的東西：話題沒命中領域，寫法每種都不到 %d 篇。多抓幾個對標帳號，或換一組領域關鍵字。" % x.min_group)
    L += ["", "---", "每個候選題還要過一關：使用者有沒有第一手的經驗、數字或立場可以講。沒有就跳過，不要硬寫。",
          "熱度和倍數都是讚數推出來的，Threads 不公開瀏覽數。", *([S.LIB["caveat"]] if S.LIB["caveat"] else []), ""]
    out = "\n".join(L)
    if x.out:
        p = os.path.expanduser(x.out); os.makedirs(os.path.dirname(p) or ".", exist_ok=True); open(p, "w", encoding="utf-8").write(out); print(f"已寫入 {p}")
    else: print(out)

if __name__ == "__main__": main()
