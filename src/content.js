/*
 * 进入 gemini.google.com 时打开画板。
 * 扩展重新加载后，旧画板还在页面上但已经没有功能，这里会拆掉再装一个新的。
 */
(function () {
  function boot(command) {
    const orphan = document.getElementById("gemini-sketch-root");
    if (orphan && !GeminiSketch.isAlive) orphan.remove();
    if (!GeminiSketch.isAlive) {
      GeminiSketch.mount();
      return;
    }
    if (command === "toggle" && GeminiSketch.current) GeminiSketch.current.toggle();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === "toggle") boot("toggle");
  });

  boot();
})();
