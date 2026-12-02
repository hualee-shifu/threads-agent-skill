// 在頁面本身的環境裡「旁聽」Threads 自己載入的貼文資料（你往下捲時頁面本來就會載入）。
// 不發出任何額外請求、不讀取請求內容或標頭，只把含貼文的回應文字轉交給擴充套件。
(() => {
  const buf = [];
  const send = (text) => window.postMessage({ __threadsTopics: "gql", text }, location.origin);
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (String(url).includes("/graphql/query")) {
      this.addEventListener("load", () => {
        try {
          const t = this.responseText || "";
          if (!t.includes('"thread_items"')) return;
          if (buf.length < 40) buf.push(t);
          send(t);
        } catch (e) {}
      });
    }
    return open.apply(this, arguments);
  };
  // 擴充套件比頁面晚啟動，啟動後會要求把先前載入的補送一次
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.__threadsTopics === "replay") buf.forEach(send);
  });
})();
