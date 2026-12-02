#!/usr/bin/env python3
"""發文前檢查草稿。一個檔案可以放一串（多則），用單獨一行 --- 隔開。

  python3 check.py 草稿.txt        # 或： pbpaste | python3 check.py -

「不過」的項目（超過字數上限、空白）會讓結束代碼變成 1；其餘是提醒，要人判斷。"""
import argparse, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "threads-viral"))
try: import swipe as S
except ImportError: sys.exit("找不到 threads-viral/swipe.py。這個 skill 要跟 threads-viral 放在同一層（整包外掛一起裝）。")

LIMIT = 500
SLOW = re.compile(r"^(?:大家好|哈囉|嗨[，,！! ]|各位|今天(?:想|要|來)(?:跟|和)?(?:大家|你們)?|最近(?:很多人|常常|一直)|隨著.{2,20}(?:發展|普及|興起)|在這個.{2,15}的時代|相信(?:大家|很多人)|不知道(?:大家|你們)|想跟大家(?:分享|聊))")
STIFF = [("完全可以", "翻譯腔"), ("最瘋狂的是", "翻譯腔"), ("被稱為", "翻譯腔"), ("不需要花費任何", "翻譯腔"), ("值得注意的是", "AI 套話"), ("總而言之", "AI 套話"), ("綜上所述", "AI 套話"),
         ("讓我們", "AI 套話"), ("在當今", "AI 套話"), ("深入探討", "AI 套話"), ("至關重要", "AI 套話"), ("不可或缺", "AI 套話"), ("賦能", "商業黑話"), ("痛點", "商業黑話"),
         ("閉環", "商業黑話"), ("顆粒度", "商業黑話"), ("抓手", "商業黑話"), ("底層邏輯", "商業黑話")]
PAIR = re.compile(r"不(?:是|只是|僅僅是)[^。！？\n]{1,25}[，,]\s*(?:而是|更是)")
JARGON = re.compile(r"[A-Za-z][A-Za-z0-9+.-]{1,}")

def check(text, formulas, lib):
    hard, warn, info = [], [], []
    hook = S.first_line(text); lines = [l.strip() for l in text.splitlines() if l.strip()]
    if not hook: return ["空的"], [], []
    if len(text) > LIMIT: hard.append(f"{len(text)} 字元，超過一則 {LIMIT} 的上限（多 {len(text) - LIMIT}）。刪，或拆成往下接的一串。")
    info.append(f"{len(text)} 字元、{S.n_words(text)} 個中文字、{len(lines)} 行")
    fid, name = S.classify_text(text, formulas)
    entry = next((h for h in lib["hooks"] if h.get("id") == fid), {})
    info.append(f"第一句歸類：{name}" + (f"｜腳本公式：{entry['script']}" if entry.get("script") else "（公式庫沒對到，確認第一句有沒有講出好處）"))
    if SLOW.search(hook): warn.append("第一句是鋪陳（打招呼、交代背景）。原則 4 開門見山：第一句就讓人知道看完得到什麼。")
    if S.n_words(hook) > 30: warn.append(f"第一句 {S.n_words(hook)} 字，超過 30 字，動態上容易被截。")
    used = [(n, len(pat.findall(text)) >= mn) for n, pat, mn, _ in S.LIB["techniques"]]
    info.append(f"四項技巧用到 {sum(1 for _, ok in used if ok)} 項：" + "、".join(f"{n}{'有' if ok else '無'}" for n, ok in used))
    if not any(ok for _, ok in used): warn.append("數得出來的四項技巧一項都沒用到（具體數字、列點、比喻、口語）。至少補一個具體數字。")
    me, you = len(re.findall(r"我", text)), len(re.findall(r"你|妳|大家", text))
    if me >= 3 and you == 0: warn.append(f"「我」出現 {me} 次、「你」0 次。逐句做乾我屁事檢測：讀者為什麼要在意？")
    for w, kind in STIFF:
        if w in text: warn.append(f"{kind}：「{w}」")
    if PAIR.search(text): warn.append("「不是……而是……」句型，AI 文案最常見的指紋之一；確定要用就只留一處。")
    if text.count("——") >= 2: warn.append(f"破折號 {text.count('——')} 處，偏多。")
    long = [l for l in lines if S.n_words(l) > 40]
    if long: warn.append(f"{len(long)} 行超過 40 字沒換行，手機上是一整塊：「{long[0][:20]}…」")
    tags = re.findall(r"(?<!\w)#[^\s#]+", text)
    if len(tags) > 1: warn.append(f"{len(tags)} 個 # 標籤。Threads 一則貼文只有一個主題標籤會生效。")
    j = sorted(set(JARGON.findall(re.sub(r"https?://\S+", "", text))))
    if j: info.append("小六檢測要人看的英文詞：" + "、".join(j[:12]))
    body = "\n".join(l for l in lines if not re.fullmatch(r"(?:#[^\s#]+\s*)+", l)) or text
    info.append(f"結尾：{S.ending(body)}「{S.last_line(body)[:30]}」")
    return hard, warn, info

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file"); ap.add_argument("--hooks"); x = ap.parse_args()
    raw = sys.stdin.read() if x.file == "-" else open(os.path.expanduser(x.file), encoding="utf-8").read()
    formulas = S.load_formulas(x.hooks); lib = S.library()
    posts = [p.strip() for p in re.split(r"(?m)^\s*---\s*$", raw)]
    posts = [p for p in posts if p] or [""]
    bad = 0
    for i, p in enumerate(posts, 1):
        hard, warn, info = check(p, formulas, lib); bad += len(hard)
        print(f"## 第 {i} 則" + ("（串文的第一則，成敗看這則）" if i == 1 and len(posts) > 1 else ""))
        for s in hard: print(f"- 不過：{s}")
        for s in warn: print(f"- 提醒：{s}")
        for s in info: print(f"- {s}")
        print()
    print("工具量不出來、要人讀的：超白話、無廢話、節奏感、畫面感；以及這篇有沒有使用者自己的故事或數字。")
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
