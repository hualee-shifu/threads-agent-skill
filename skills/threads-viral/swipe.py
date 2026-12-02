#!/usr/bin/env python3
"""把擴充套件「對標帳號」下載的 JSON 排成 Threads 對標檔。

  python3 swipe.py ~/Downloads/threads-accounts-*.json --out ~/.claude/threads/swipe.md

原始讚數不是證據。一萬粉的帳號拿 300 讚是日常，四千粉的帳號拿 300 讚是找到了什麼。
這裡一律用倍數排名：這一篇的讚數 ÷ 該帳號自己近期貼文的讚數中位數。

基準線怎麼算：只用非置頂、發文滿 24 小時、在 --window-days 內的貼文。
未滿 24 小時的貼文還在漲，不進基準、也不進排名。"""
import argparse, datetime, json, os, re, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK_PATHS = [os.path.join(HERE, "hooks.threads.zh.json"), os.path.join(HERE, "hooks.zh.json"), os.path.join(HERE, "..", "ig-reel", "hooks.zh.json"),
              os.path.expanduser("~/.agents/skills/ig-reel/hooks.zh.json"), os.path.expanduser("~/.claude/skills/ig-reel/hooks.zh.json")]
CJK = re.compile(r"[A-Za-z0-9$%'’-]+|[一-鿿]")

def load_formulas(path):
    for p in ([path] if path else HOOK_PATHS):
        try: d = json.load(open(p, encoding="utf-8"))
        except Exception: continue
        by = {h["id"]: h for h in d["hooks"]}
        global LIB
        LIB = {"path": p, "version": d.get("version"), "caveat": d.get("caveat"), "techniques_note": d.get("techniques_note"),
               "techniques": [(t["name"], re.compile(t["match"]), t.get("min", 1), t.get("what", "")) for t in d.get("techniques") or []]}
        return [(i, by[i]["name"], re.compile(by[i]["match"], re.I)) for i in (d.get("classify_order") or sorted(by)) if i in by]
    return None

LIB = {"path": None, "version": None, "caveat": None, "techniques_note": None, "techniques": []}

def classify(hook, formulas):
    for fid, name, pat in formulas or []:
        if pat.search(hook): return fid, name
    return None, "未分類"

def lead(text):
    return "\n".join([l.strip() for l in (text or "").splitlines() if l.strip()][:3])

def classify_text(text, formulas):
    """先看第一句；對不到再看前三行（痛點型開頭常要到第二行才看得出來）。analyse.js 的 classify 同一套。"""
    fid, name = classify(first_line(text), formulas)
    return (fid, name) if fid else classify(lead(text), formulas)

def ptime(s):
    try: return datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception: return None

def first_line(text):
    return next((l.strip() for l in (text or "").splitlines() if l.strip()), "")

def n_words(s): return len(CJK.findall(s or ""))

TRAITS = [("第一句有數字", re.compile(r"\d")), ("第一句是問句", re.compile(r"[？?]|嗎\s*$|為什麼|怎麼|如何")),
          ("第一句以「用／如何／教你」起頭（做法句）", re.compile(r"^\s*(?:用|如何|怎麼|教你|手把手)")),
          ("第一句有英文產品或專有名詞", re.compile(r"[A-Za-z]{3,}")), ("第一句用「我」開口", re.compile(r"^\s*(?:我|今天|昨天|剛剛|最近|沒想到)")),
          ("第一句帶標題符號（▍【｜）", re.compile(r"^\s*[▍【\[#｜|■●]"))]

# ── 下面這幾個是給 threads-audit、threads-teardown、threads-write、threads-pick 共用的 ──
TZ8 = datetime.timezone(datetime.timedelta(hours=8))
# 媒體代碼是照 Instagram 的慣例對的（1 圖、2 影片、8 多圖、19 純文字），Threads 沒有公開文件，當參考
MEDIA = {1: "單張圖", 2: "影片", 8: "多圖", 19: "純文字"}
def media_label(code): return MEDIA.get(code, f"其他（代碼 {code}）" if code is not None else "不明")
def last_line(text):
    return next((l.strip() for l in reversed((text or "").splitlines()) if l.strip()), "")
def ending(text):
    """最後一句在做什麼。金句與情緒升華規則判不出來，只分得出下面幾種。"""
    l = last_line(text)
    if re.search(r"留言|分享給|收藏|追蹤|按讚|私訊|連結在|點連結|報名|標記|tag", l, re.I): return "行動呼籲"
    if re.search(r"https?://", l): return "連結收尾"
    if re.search(r"[？?]\s*$|[嗎呢]\s*$", l): return "問句收尾"
    return "短句收尾（可能是金句，要人讀）" if n_words(l) <= 20 else "長句收尾"
def bucket(v, edges, labels):
    for e, lab in zip(edges, labels):
        if v <= e: return lab
    return labels[-1]
def library():
    """回傳公式庫原始內容（含每個內容主題的腳本公式）。要先呼叫過 load_formulas。"""
    return json.load(open(LIB["path"], encoding="utf-8")) if LIB["path"] else {"hooks": [], "principles": []}
def med(vals):
    vals = [v for v in vals if v is not None]
    return statistics.median(vals) if vals else None

def analyse(files, formulas, x):
    accounts, rows, fetched = [], [], None
    for f in files:
        d = json.load(open(os.path.expanduser(f), encoding="utf-8"))
        if "accounts" not in d: sys.exit(f"{f} 不是「對標帳號」的檔案（那是話題檔，請用 threads-topics 的 topics.py）。")
        fetched = ptime(d.get("fetched_at") or "") or datetime.datetime.now(datetime.timezone.utc)
        for a in d["accounts"]:
            posts = []
            for p in a.get("posts") or []:
                t = ptime(p.get("time") or "")
                if not t or not first_line(p.get("text")): continue
                p = dict(p); p["_days"] = (fetched - t).total_seconds() / 86400; posts.append(p)
            pool = [p for p in posts if not p.get("pinned") and 1 <= p["_days"] <= x.window_days]
            m = med([p.get("likes") or 0 for p in pool])
            acc = {"username": a.get("username"), "followers": a.get("followers"), "n": len(posts), "pool": len(pool),
                   "median": m, "fresh": sum(1 for p in posts if p["_days"] < 1), "error": a.get("error"),
                   "thin": len(pool) < x.min_pool}
            accounts.append(acc)
            if m is None: continue
            for p in posts:
                if p["_days"] < 1 or p["_days"] > x.window_days and not p.get("pinned"): continue
                likes = p.get("likes") or 0
                hook = first_line(p.get("text"))
                fid, name = classify_text(p.get("text"), formulas)
                rows.append({"account": "@" + str(a.get("username")), "followers": a.get("followers"), "likes": likes, "median": m,
                             "mult": round(likes / max(m, 1), 2), "hook": hook, "formula_id": fid, "formula": name,
                             "hook_words": n_words(hook), "words": n_words(p.get("text")), "chain": p.get("chain") or 1,
                             "replies": p.get("replies") or 0, "reposts": p.get("reposts") or 0,
                             "talk": round((p.get("replies") or 0) / likes, 2) if likes else None,
                             "tech": [n for n, pat, mn, _ in LIB["techniques"] if len(pat.findall(p.get("text") or "")) >= mn], "days": round(p["_days"], 1), "pinned": bool(p.get("pinned")), "url": p.get("url"), "thin": acc["thin"], "text": p.get("text") or ""})
    rows.sort(key=lambda r: -r["mult"])
    third = max(1, len(rows) // 3)
    top, bottom = rows[:third], rows[-third:]
    def count(items):
        c = {}
        for r in items: c[r["formula"]] = c.get(r["formula"], 0) + 1
        return c
    ct, cb = count(top), count(bottom)
    return {"fetched": fetched, "accounts": accounts, "rows": rows, "third": third,
            "hits": [r for r in rows if r["mult"] >= x.threshold and r["likes"] >= x.min_likes],
            "formulas": sorted(((n, c, cb.get(n, 0), len({r["account"] for r in top if r["formula"] == n})) for n, c in ct.items()), key=lambda v: -v[1]),
            "shape": {k: (med([r[k] for r in top]), med([r[k] for r in bottom])) for k in ("hook_words", "words", "chain", "talk")},
            "traits": [(n, sum(1 for r in top if p.search(r["hook"])), sum(1 for r in bottom if p.search(r["hook"]))) for n, p in TRAITS],
            "techniques": [(n, w, sum(1 for r in top if n in r["tech"]), sum(1 for r in bottom if n in r["tech"])) for n, _, _, w in LIB["techniques"]],
            "library": {k: LIB[k] for k in ("path", "version", "caveat", "techniques_note")},
            "unclassified": [r for r in rows if r["formula"] == "未分類"]}

def quote(text, mx):
    t = (text or "").strip()
    return "\n".join("  > " + l for l in ((t[:mx] + "…（後略）") if len(t) > mx else t).splitlines())

def fmt(v, d=0):
    return "—" if v is None else f"{v:,.{d}f}"

def to_markdown(a, x):
    tz = datetime.timezone(datetime.timedelta(hours=8))
    ok = [c for c in a["accounts"] if c["median"] is not None]
    L = ["# Threads 對標檔", "",
         f"擷取時間：{a['fetched'].astimezone(tz).strftime('%Y-%m-%d %H:%M')}（台北）｜{len(ok)} 個帳號、{len(a['rows'])} 篇｜"
         f"依「讚數 ÷ 帳號自身中位數」排序（基準只算非置頂、滿 24 小時、{x.window_days:g} 天內的貼文）", "",
         f"這份只列出超標的 {len(a['hits'])} 篇，倍數已經算好，直接用。不要拿這份文字重算倍數或做帳號體檢：沒超標的貼文不在裡面，基準線會偏高。要重算請用結果頁「下載原始資料」的檔案。", "",
         "## 帳號基準線", "", "| 帳號 | 粉絲 | 抓到 | 進基準 | 讚數中位數 | 備註 |", "|---|---|---|---|---|---|"]
    for c in a["accounts"]:
        note = c["error"] or ("樣本不足，倍數僅供參考" if c["thin"] else "")
        if c["fresh"]: note = (note + "；" if note else "") + f"{c['fresh']} 篇未滿 24 小時未列入"
        L.append(f"| @{c['username']} | {fmt(c['followers'])} | {c['n']} | {c['pool']} | {fmt(c['median'], 1)} | {note or '—'} |")
    L += ["", f"## 超標（{x.threshold:g} 倍以上，且至少 {x.min_likes} 讚）", ""]
    if not a["hits"]: L.append("這一批沒有超標的貼文。")
    for r in a["hits"]:
        tag = "（置頂）" if r["pinned"] else ""
        tech = f"｜技巧：{'、'.join(t.split('（')[0] for t in r['tech'])}" if r["tech"] else ""
        thin = "｜⚠ 基準樣本不足" if r["thin"] else ""
        L += [f"### {r['mult']:.1f}x　{r['formula']}　{r['account']}{tag}",
              f"- 讚 {r['likes']:,}（中位數 {fmt(r['median'], 1)}）｜回覆 {r['replies']:,}｜轉發 {r['reposts']:,}｜{r['days']:.0f} 天前{thin}",
              f"- 開頭 {r['hook_words']} 字、全文 {r['words']} 字、自己接了 {r['chain']} 則{tech}",
              f"- 開頭（原話）：「{r['hook']}」",
              *([f"- 全文（原話）：", quote(r["text"], 800)] if r.get("text", "").strip() not in ("", r["hook"]) else []),
              f"- [開啟貼文]({r['url']})", ""]
    L += ["## 這一批裡正在起作用的東西", "",
          f"倍數前三分之一（{a['third']} 篇）對後三分之一（{a['third']} 篇）：", "",
          "| 公式（內容主題） | 前段出現 | 後段出現 | 前段橫跨帳號數 |", "|---|---|---|---|"]
    L += [f"| {n} | {c} | {b} | {k} |" for n, c, b, k in a["formulas"]]
    s = a["shape"]
    L += ["", "| 形狀 | 前段中位數 | 後段中位數 |", "|---|---|---|",
          f"| 開頭第一句字數 | {fmt(s['hook_words'][0], 1)} | {fmt(s['hook_words'][1], 1)} |",
          f"| 全文字數 | {fmt(s['words'][0], 1)} | {fmt(s['words'][1], 1)} |",
          f"| 自己接了幾則 | {fmt(s['chain'][0], 1)} | {fmt(s['chain'][1], 1)} |",
          f"| 回覆 ÷ 讚 | {fmt(s['talk'][0], 2)} | {fmt(s['talk'][1], 2)} |", "",
          f"| 第一句看得見的特徵 | 前段 {a['third']} 篇裡 | 後段 {a['third']} 篇裡 |", "|---|---|---|"]
    L += [f"| {n} | {t} | {b} |" for n, t, b in a["traits"]]
    if a["techniques"]:
        L += ["", f"| 爆文寫作技巧（數得出來的） | 怎麼算 | 前段 {a['third']} 篇裡 | 後段 {a['third']} 篇裡 |", "|---|---|---|---|"]
        L += [f"| {n} | {w} | {t} | {b} |" for n, w, t, b in a["techniques"]]
        if a["library"]["techniques_note"]: L += ["", a["library"]["techniques_note"]]
    L += ["",
          f"## 未分類（{len(a['unclassified'])} 篇，列倍數最高的 10 篇）", "",
          "公式庫叫不出名字的開頭。要嘛是雜訊，要嘛是還沒收進公式庫的寫法，用人眼讀。", ""]
    L += [f"- {r['mult']:.1f}x {r['account']}「{r['hook'][:60]}」[開啟]({r['url']})" for r in a["unclassified"][:10]]
    n_acc = len(ok)
    L += ["", "---",
          f"樣本：{n_acc} 個帳號、{len(a['rows'])} 篇。" + ("這個量撐不起結論，只能當線索；6 個帳號、每個 30 篇才開始說明一點什麼。" if n_acc < 6 else "手工挑的帳號是證據，不是證明。"),
          f"公式庫：{os.path.basename(a['library']['path'] or '（找不到）')}，這一批有 {len(a['unclassified'])}/{len(a['rows'])} 篇叫不出名字。未分類超過三成時，公式欄不要當結論，先讀未分類清單。",
          *([a["library"]["caveat"]] if a["library"]["caveat"] else []),
          "每一列都來自公開貼文，作者已標註。抄開頭的形狀和角度，不抄原文。", ""]
    return "\n".join(L)

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+"); ap.add_argument("--out"); ap.add_argument("--hooks", help="開頭公式庫 hooks.zh.json 的路徑")
    ap.add_argument("--threshold", type=float, default=3.0, help="幾倍以上算超標（預設 3）")
    ap.add_argument("--min-likes", type=int, default=30, help="低於這個讚數不列入超標（預設 30）")
    ap.add_argument("--window-days", type=float, default=90, help="只看幾天內的貼文（預設 90）")
    ap.add_argument("--min-pool", type=int, default=8, help="基準貼文少於幾篇就標樣本不足（預設 8）")
    ap.add_argument("--json", action="store_true")
    x = ap.parse_args()
    formulas = load_formulas(x.hooks)
    if not formulas: print("注意：找不到開頭公式庫，公式欄全部會是「未分類」。用 --hooks 指定 hooks.zh.json。", file=sys.stderr)
    a = analyse(x.files, formulas, x)
    if not a["rows"]: sys.exit("沒有可用的貼文。")
    if x.json:
        a["fetched"] = a["fetched"].isoformat(); print(json.dumps(a, ensure_ascii=False, indent=1)); return
    out = to_markdown(a, x)
    if x.out:
        p = os.path.expanduser(x.out); os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
        open(p, "w", encoding="utf-8").write(out); print(f"已寫入 {p}（{len(a['rows'])} 篇、超標 {len(a['hits'])} 篇）")
    else: print(out)

if __name__ == "__main__": main()
