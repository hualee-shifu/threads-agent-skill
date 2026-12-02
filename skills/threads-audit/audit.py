#!/usr/bin/env python3
"""自己帳號的體檢：哪種寫法、長度、結尾、時段在「自己的帳號上」贏過自己的中位數。

  python3 audit.py ~/Downloads/threads-accounts-*.json --me 我的帳號 --out ~/.claude/threads/audit.md

資料來源跟 threads-viral 一樣：擴充套件的「對標帳號」框裡只填自己的帳號，
跑完在結果頁按「下載原始資料」。

倍數＝這一篇的讚數 ÷ 自己近期貼文的讚數中位數（基準只算非置頂、滿 24 小時、
--window-days 內的貼文）。所有分組都拿倍數中位數來比，1.0 就是你的日常。"""
import argparse, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "threads-viral"))
try: import swipe as S
except ImportError: sys.exit("找不到 threads-viral/swipe.py。這個 skill 要跟 threads-viral 放在同一層（整包外掛一起裝）。")

def load(files, me, window):
    for f in files:
        d = json.load(open(os.path.expanduser(f), encoding="utf-8"))
        if "accounts" not in d: sys.exit(f"{f} 不是「對標帳號」的檔案。")
        fetched = S.ptime(d.get("fetched_at") or "")
        accs = d["accounts"]
        if me: accs = [a for a in accs if str(a.get("username")).lower() == me.lstrip("@").lower()]
        elif len(accs) != 1: sys.exit("檔案裡不只一個帳號，用 --me 指定哪個是你。有：" + "、".join("@" + str(a.get("username")) for a in accs))
        if accs: return accs[0], fetched
    sys.exit(f"檔案裡找不到 @{me}。")

def rows_of(acc, fetched, formulas, window):
    posts = []
    for p in acc.get("posts") or []:
        t = S.ptime(p.get("time") or "")
        if not t or not S.first_line(p.get("text")): continue
        posts.append((p, t, (fetched - t).total_seconds() / 86400))
    pool = [p.get("likes") or 0 for p, _, d in posts if not p.get("pinned") and 1 <= d <= window]
    m = S.med(pool)
    rows = []
    for p, t, d in posts:
        if d < 1 or d > window or p.get("pinned") or m is None: continue
        likes, text = p.get("likes") or 0, p.get("text") or ""
        hook = S.first_line(text); loc = t.astimezone(S.TZ8)
        spread = (p.get("reposts") or 0) + (p.get("quotes") or 0) + (p.get("shares") or 0)
        rows.append({"mult": likes / max(m, 1), "likes": likes, "hook": hook, "url": p.get("url"), "days": d,
                     "寫法（內容主題）": S.classify_text(text, formulas)[1],
                     "全文字數": S.bucket(S.n_words(text), [50, 150, 300], ["50 字以內", "51–150 字", "151–300 字", "300 字以上"]),
                     "第一句字數": S.bucket(S.n_words(hook), [15, 30], ["15 字以內", "16–30 字", "30 字以上"]),
                     "串文": "單則" if (p.get("chain") or 1) <= 1 else "自己往下接",
                     "媒體": S.media_label(p.get("media_type")), "結尾": S.ending(text),
                     "發文時段（台北）": S.bucket(loc.hour, [5, 8, 11, 13, 17, 20], ["00–05", "06–08", "09–11", "12–13", "14–17", "18–20", "21–23"]),
                     "星期": "一二三四五六日"[loc.weekday()],
                     "tech": {n for n, pat, mn, _ in S.LIB["techniques"] if len(pat.findall(text)) >= mn},
                     "talk": (p.get("replies") or 0) / likes if likes else None, "spread": spread / likes if likes else None})
    return rows, m, len(posts)

def table(rows, key, x, order=None):
    g = {}
    for r in rows: g.setdefault(r[key], []).append(r)
    items = sorted(g.items(), key=(lambda kv: order.index(kv[0]) if kv[0] in order else 99) if order else (lambda kv: -S.med([r["mult"] for r in kv[1]])))
    L = [f"### {key}", "", "| 分組 | 篇數 | 倍數中位數 | 超標篇數 | 最高 |", "|---|---|---|---|---|"]
    for k, rs in items:
        thin = "（樣本少）" if len(rs) < x.min_group else ""
        L.append(f"| {k} | {len(rs)}{thin} | {S.med([r['mult'] for r in rs]):.2f}x | {sum(1 for r in rs if r['mult'] >= x.threshold)} | {max(r['mult'] for r in rs):.1f}x |")
    return L + [""]

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+"); ap.add_argument("--me", help="自己的帳號（檔案裡只有一個帳號時可省略）"); ap.add_argument("--out")
    ap.add_argument("--hooks"); ap.add_argument("--threshold", type=float, default=3.0); ap.add_argument("--window-days", type=float, default=90)
    ap.add_argument("--min-group", type=int, default=3, help="一組少於幾篇就標「樣本少」（預設 3）")
    x = ap.parse_args()
    formulas = S.load_formulas(x.hooks)
    acc, fetched = load(x.files, x.me, x.window_days)
    rows, m, n_all = rows_of(acc, fetched, formulas, x.window_days)
    if not rows: sys.exit("沒有可用的貼文（非置頂、滿 24 小時、在時間窗內）。")
    rows.sort(key=lambda r: -r["mult"])
    span = max(r["days"] for r in rows) - min(r["days"] for r in rows)
    fol = acc.get("followers")
    L = [f"# Threads 帳號體檢　@{acc.get('username')}", "",
         f"擷取時間：{fetched.astimezone(S.TZ8).strftime('%Y-%m-%d %H:%M')}（台北）｜抓到 {n_all} 篇，進分析 {len(rows)} 篇（非置頂、滿 24 小時、{x.window_days:g} 天內）", "",
         "## 基準線", "",
         f"- 讚數中位數：**{m:,.1f}**" + (f"（粉絲 {fol:,}，每千粉 {m / fol * 1000:.1f} 讚）" if fol else ""),
         f"- 發文頻率：{len(rows)} 篇橫跨 {span:.0f} 天" + (f"，約每週 {len(rows) / span * 7:.1f} 篇" if span >= 7 else ""),
         f"- 超標（{x.threshold:g} 倍以上）：{sum(1 for r in rows if r['mult'] >= x.threshold)} 篇",
         f"- 回覆 ÷ 讚 中位數 {S.fmt(S.med([r['talk'] for r in rows]), 2)}｜（轉發＋引用＋分享）÷ 讚 中位數 {S.fmt(S.med([r['spread'] for r in rows]), 2)}", ""]
    for title, part in (("最好的 5 篇", rows[:5]), ("最差的 5 篇", rows[-5:][::-1])):
        L += [f"## {title}", ""]
        L += [f"- {r['mult']:.1f}x（{r['likes']:,} 讚）{r['寫法（內容主題）']}｜{r['全文字數']}｜{r['結尾']}：「{r['hook'][:50]}」[開啟]({r['url']})" for r in part]
        L.append("")
    L += ["## 分組比較", "", "每一格都是「這一組貼文的倍數中位數」。1.0 是日常；明顯高於 1 且篇數夠的，才是可以多做的。", ""]
    L += table(rows, "寫法（內容主題）", x) + table(rows, "全文字數", x, ["50 字以內", "51–150 字", "151–300 字", "300 字以上"])
    L += table(rows, "第一句字數", x, ["15 字以內", "16–30 字", "30 字以上"]) + table(rows, "串文", x) + table(rows, "媒體", x) + table(rows, "結尾", x)
    L += ["### 爆文寫作技巧（數得出來的四項）", "", "| 技巧 | 有用到：篇數／倍數中位數 | 沒用到：篇數／倍數中位數 |", "|---|---|---|"]
    for n, _, _, w in S.LIB["techniques"]:
        a, b = [r["mult"] for r in rows if n in r["tech"]], [r["mult"] for r in rows if n not in r["tech"]]
        L.append(f"| {n}：{w} | {len(a)}／{S.fmt(S.med(a), 2)}x | {len(b)}／{S.fmt(S.med(b), 2)}x |")
    L += ["", "## 時間（最後才看）", "", "時段和星期幾乎從來不是原因，卻是大家最想怪的地方。上面幾張表都看不出差別時才看這裡。", ""]
    L += table(rows, "發文時段（台北）", x, ["00–05", "06–08", "09–11", "12–13", "14–17", "18–20", "21–23"]) + table(rows, "星期", x, list("一二三四五六日"))
    L += ["## 回覆最熱的 3 篇（回覆 ÷ 讚）", ""]
    L += [f"- {r['talk']:.2f}（{r['mult']:.1f}x）「{r['hook'][:50]}」[開啟]({r['url']})" for r in sorted([r for r in rows if r["talk"] is not None and r["likes"] >= 10], key=lambda r: -r["talk"])[:3]]
    L += ["", "---", f"樣本 {len(rows)} 篇。" + ("不到 20 篇，分組後每組只剩幾篇，下面的表只能當線索。" if len(rows) < 20 else "分組後篇數少的格子標了「樣本少」，不要拿來下結論。"),
          "沒有瀏覽數（Threads 只給作者本人看），所以分不出「沒人看到」和「看到了沒按讚」。要瀏覽數請用 Meta 官方 Threads API 讀自己的帳號。",
          *([S.LIB["caveat"]] if S.LIB["caveat"] else []), ""]
    out = "\n".join(L)
    if x.out:
        p = os.path.expanduser(x.out); os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
        open(p, "w", encoding="utf-8").write(out); print(f"已寫入 {p}（{len(rows)} 篇）")
    else: print(out)

if __name__ == "__main__": main()
