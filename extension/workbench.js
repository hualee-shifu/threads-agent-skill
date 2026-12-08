// 工作台連線的純函式（不碰瀏覽器 API），popup、背景頁與 node 測試共用。
(function (root) {
  const ORIGIN_RE = /^http:\/\/(127\.0\.0\.1|localhost):(\d{1,5})$/;
  // 連線字串長這樣：http://127.0.0.1:4321#key=abcd…
  function parseConnect(input) {
    const s = String(input || "").trim();
    const i = s.indexOf("#");
    if (i < 0) return { ok: false, reason: "連線字串要有 #key=…，請從工作台整段複製。" };
    const origin = s.slice(0, i).replace(/\/+$/, "");
    const m = ORIGIN_RE.exec(origin);
    if (!m || +m[2] < 1 || +m[2] > 65535) return { ok: false, reason: "只接受本機工作台（http://127.0.0.1:埠號 或 http://localhost:埠號）。" };
    const km = /^key=([^&\s]+)$/.exec(s.slice(i + 1));
    if (!km) return { ok: false, reason: "連線字串要有 #key=…，請從工作台整段複製。" };
    let key; try { key = decodeURIComponent(km[1]); } catch (e) { return { ok: false, reason: "連線字串的 key 格式不對。" }; }
    return { ok: true, origin, key };
  }
  // 權限比對樣式不含埠號
  const originPattern = (origin) => origin.replace(/^(http:\/\/[^:/]+).*$/, "$1/*");
  // 把一次連線失敗翻成白話原因（工作台沒開、金鑰錯…）
  function explainFailure(f) {
    if (!f) return "原因不明";
    if (f.network) return f.timeout ? "工作台沒有回應" : "工作台沒開";
    if (f.status === 401 || f.status === 403) return "連線金鑰不對（可能工作台重新產生過），請重新連結";
    if (f.message) return String(f.message); // 伺服器講的優先（例如 404 no_style：風格被刪或改名）
    if (f.status === 404) return "工作台版本太舊，不支援這個功能";
    return "工作台回了錯誤（" + (f.status || "?") + "）";
  }
  // 解讀工作台回應；對 shape 保持寬鬆：{ok:false,error:{message}} / {error:"…"} 都吃
  function classifyResponse(status, body) {
    const b = body && typeof body === "object" ? body : {};
    if (status >= 200 && status < 300 && b.ok !== false) return { ...b, ok: true };
    const e = b.error;
    const message = e && typeof e === "object" ? e.message : typeof e === "string" ? e : b.message;
    return { ok: false, status, message: message || null };
  }
  // 決定這次結果怎麼交付與要顯示什麼字：sent → 不下載；fallback → 走原本的流程
  function decideDelivery(conn, outcome, styleName) {
    if (!conn) return { mode: "local", note: "" };
    if (outcome && outcome.ok) return { mode: "sent", note: "已送進工作台：" + (styleName || "目前風格") };
    return { mode: "fallback", note: explainFailure(outcome) + "，已改成下載檔案" };
  }
  // 連結確認成功後要存的設定：同一個工作台沿用原本選的風格，換工作台就用它目前的風格
  function promoteConn(pending, prev, stylesResp) {
    if (!pending || !pending.origin || !pending.key || !stylesResp || !stylesResp.ok) return null;
    const style = prev && prev.origin === pending.origin && prev.style ? prev.style : stylesResp.current || null;
    const hit = style && Array.isArray(stylesResp.styles) ? stylesResp.styles.find((x) => x.id === style) : null;
    return { origin: pending.origin, key: pending.key, style, ...(hit ? { styleName: hit.name } : {}) };
  }
  const NO_STYLE = { ok: false, message: "請先在擴充套件選風格" };
  const api = { NO_STYLE, parseConnect, promoteConn, originPattern, explainFailure, classifyResponse, decideDelivery };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.WB = api;
})(typeof self !== "undefined" ? self : this);
