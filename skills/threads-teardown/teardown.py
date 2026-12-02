#!/usr/bin/env python3
"""拆一篇 Threads 貼文：它是哪種寫法、第一句做了什麼、節奏、用了哪些技巧、怎麼收尾。

  python3 teardown.py --text 貼文.txt                      # 只有文字（或用 - 從標準輸入讀）
  python3 teardown.py --url <貼文網址> 下載的.json          # 從擴充套件下載的檔案裡找那一篇，連數字一起拆

第二種用法若檔案是「對標帳號」檔，會連「贏過該帳號自己幾倍」一起算。"""
import argparse, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "threads-viral"))
try: import swipe as S
except ImportError: sys.exit("找不到 threads-viral/swipe.py。這個 skill 要跟 threads-viral 放在同一層（整包外掛一起裝）。")

def code_of(url):
    m = re.search(r"/post/([\w-]+)", url or "")
    return m.group(1) if m else (url or "").strip()

def find(files, url, window):
    want = code_of(url)
    for f in files:
        d = json.load(open(os.path.expanduser(f), encoding="utf-8"))
        fetched = S.ptime(d.get("fetched_at") or "")
        for a in d.get("accounts", []):
            for p in a.get("posts") or []:
                if code_of(p.get("url")) != want: continue
                pool = []
                for q in a["posts"]:
                    t = S.ptime(q.get("time") or "")
                    if t and not q.get("pinned") and 1 <= (fetched - t).total_seconds() / 86400 <= window: pool.append(q.get("likes") or 0)
                return p, fetched, S.med(pool), len(pool)
        for t in d.get("trends", []):
            for p in t.get("posts") or []:
                if code_of(p.get("url")) == want: return p, fetched, None, 0
    sys.exit("下載的檔案裡找不到這篇。確認網址，或改用 --text 只拆文字。")

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="*"); ap.add_argument("--text"); ap.add_argument("--url"); ap.add_argument("--hooks")
    ap.add_argument("--window-days", type=float, default=90); ap.add_argument("--out")
    x = ap.parse_args()
    formulas = S.load_formulas(x.hooks); lib = S.library()
    post, fetched, m, pool = None, None, None, 0
    if x.url:
        if not x.files: sys.exit("--url 要搭配擴充套件下載的 JSON 檔。")
        post, fetched, m, pool = find(x.files, x.url, x.window_days); text = post.get("text") or ""
    elif x.text: text = sys.stdin.read() if x.text == "-" else open(os.path.expanduser(x.text), encoding="utf-8").read()
    else: sys.exit("給 --text 檔案，或 --url 加下載的 JSON。")
    text = text.strip()
    if not text: sys.exit("貼文是空的。")
    hook = S.first_line(text); fid, name = S.classify_text(text, formulas)
    entry = next((h for h in lib["hooks"] if h.get("id") == fid), {})
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    paras = [p for p in re.split(r"\n\s*\n", text) if p.strip()]
    lens = [S.n_words(l) for l in lines]
    L = ["# 貼文拆解", ""]
    if post:
        likes = post.get("likes") or 0
        L += [f"@{post.get('username')}｜[原文]({post.get('url')})｜{S.media_label(post.get('media_type'))}" + ("｜自己往下接" if (post.get("chain") or 1) > 1 else ""), "",
              "## 成績", "", f"- 讚 {likes:,}｜回覆 {post.get('replies') or 0:,}｜轉發 {post.get('reposts') or 0:,}｜引用 {post.get('quotes') or 0:,}｜分享 {post.get('shares') or 0:,}"]
        if m is not None: L.append(f"- **{likes / max(m, 1):.1f} 倍**（該帳號讚數中位數 {m:g}，基準 {pool} 篇" + ("，樣本少）" if pool < 10 else "）"))
        else: L.append("- 算不出倍數：這篇來自話題檔，沒有該帳號的其他貼文可以當基準。")
        if likes: L.append(f"- 回覆 ÷ 讚 {(post.get('replies') or 0) / likes:.2f}｜（轉發＋引用＋分享）÷ 讚 {((post.get('reposts') or 0) + (post.get('quotes') or 0) + (post.get('shares') or 0)) / likes:.2f}")
        t = S.ptime(post.get("time") or "")
        if t and fetched and (fetched - t).total_seconds() < 86400: L.append("- 發文未滿 24 小時，數字還在漲。")
        L.append("")
    L += ["## 寫法", "", f"- 內容主題：**{name}**" + (f"（{entry['source']}）" if entry.get("source") else ""),
          f"- 這個主題的腳本公式：{entry.get('script', '公式庫裡沒有對到；用人眼讀它的形狀')}", "",
          "## 第一句", "", f"> {hook}", "", f"- {S.n_words(hook)} 個中文字" + ("，偏長（超過 30 字，動態上容易被截斷）" if S.n_words(hook) > 30 else "")]
    hit = [n for n, p in S.TRAITS if p.search(hook)]
    L += [f"- 特徵：{'、'.join(hit) if hit else '沒有命中任何一項（數字、問句等）'}", "",
          "## 節奏", "", f"- 全文 {S.n_words(text)} 個中文字、{len(text)} 字元" + ("（超過 500，一則放不下）" if len(text) > 500 else ""),
          f"- {len(paras)} 段、{len(lines)} 行；每行中位數 {S.med(lens):g} 字，最長一行 {max(lens)} 字",
          f"- 超過 40 字沒換行的行：{sum(1 for v in lens if v > 40)} 行", "", "## 寫作技巧（數得出來的四項）", "", "| 技巧 | 門檻 | 這篇 | 過 |", "|---|---|---|---|"]
    for n, pat, mn, w in S.LIB["techniques"]:
        c = len(pat.findall(text)); L.append(f"| {n} | {w} | {c} 處 | {'是' if c >= mn else '否'} |")
    L += ["", "超白話、無廢話、節奏感、畫面感這四項工具量不出來，要人讀。", "", "## 結尾", "", f"> {S.last_line(text)}", "", f"- 類型：{S.ending(text)}", "",
          "## 還要人判斷的三件事", "", "1. 第一句有沒有讓人知道「看完會得到什麼」（開門見山）。", "2. 把「我」開頭的句子逐句問：乾讀者屁事？", "3. 這個形狀換成自己的故事和數字，第一句會是什麼。", ""]
    if S.LIB["caveat"]: L += ["---", S.LIB["caveat"], ""]
    out = "\n".join(L)
    if x.out:
        p = os.path.expanduser(x.out); os.makedirs(os.path.dirname(p) or ".", exist_ok=True); open(p, "w", encoding="utf-8").write(out); print(f"已寫入 {p}")
    else: print(out)

if __name__ == "__main__": main()
