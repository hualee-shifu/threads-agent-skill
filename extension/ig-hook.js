// 在 Instagram 頁面本身的環境裡「旁聽」它自己載入的 Reels 資料（打開帳號的 Reels 分頁時頁面本來就會載入）。
// 不發出任何額外請求、不讀取請求內容或標頭，只把含播放數的回應文字轉交給擴充套件。
(() => {
  const buf = [];
  const send = (text) => window.postMessage({ __igReels: "gql", text }, location.origin);
  const keep = (t) => {
    if (!t || !t.includes('"play_count"')) return;
    if (buf.length < 40) buf.push(t);
    send(t);
  };
  const isGql = (url) => String(url || "").includes("/graphql");
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (isGql(url)) {
      this.addEventListener("load", () => {
        try { if (this.responseType === "" || this.responseType === "text") keep(this.responseText || ""); } catch (e) {}
      });
    }
    return open.apply(this, arguments);
  };
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (input) {
      const p = origFetch.apply(this, arguments);
      try {
        const url = input && typeof input === "object" && "url" in input ? input.url : String(input);
        if (isGql(url)) p.then((r) => r.clone().text()).then(keep).catch(() => {});
      } catch (e) {}
      return p;
    };
  }
  // 擴充套件比頁面晚啟動，啟動後會要求把先前載入的補送一次
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.__igReels === "replay") buf.forEach(send);
  });
})();
