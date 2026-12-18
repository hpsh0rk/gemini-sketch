/*
 * 扩展按钮：在 Gemini 页面上打开或收起画板。
 * 生成图如果在 googleusercontent 上，页面里直接下载会被跨域拦住，改由这里下载字节。
 * 只允许图片域名，避免这个扩展变成任意网址的代理。
 */
const FILES = ["src/bridge.js", "src/board.js", "src/keys.js", "src/overlay.js", "src/content.js"];

function log(step, detail) {
  if (detail === undefined) console.info("[gemini-sketch]", step);
  else console.info("[gemini-sketch]", step, detail);
}

function allowedImageUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname;
    return host === "googleusercontent.com"
      || host.endsWith(".googleusercontent.com")
      || host === "ggpht.com"
      || host.endsWith(".ggpht.com");
  } catch (err) {
    return false;
  }
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function openOrToggle(tabId, url) {
  if (!url || !url.startsWith("https://gemini.google.com/")) {
    await chrome.tabs.create({ url: "https://gemini.google.com/app" });
    return;
  }
  try {
    await chrome.tabs.sendMessage(tabId, { type: "toggle" });
  } catch (err) {
    log("页面里还没有画板，重新注入", String(err));
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: FILES });
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab || tab.id == null) return;
  openOrToggle(tab.id, tab.url).catch((err) => log("打开画板失败", String(err)));
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "toggle-sketch") return;
  chrome.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
    const tab = tabs[0];
    if (!tab || tab.id == null) return;
    return openOrToggle(tab.id, tab.url);
  }).catch((err) => log("快捷键失败", String(err)));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "fetch-image") return;
  const url = message.url;
  if (!allowedImageUrl(url)) {
    sendResponse({ ok: false, error: "这个图片地址不在允许的域名里。" });
    return;
  }
  fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error("下载生成图失败（HTTP " + response.status + "）。");
      const mime = response.headers.get("content-type") || "image/png";
      return response.arrayBuffer().then((buffer) => ({ mime: mime, buffer: buffer }));
    })
    .then((result) => {
      sendResponse({ ok: true, mime: result.mime, base64: bytesToBase64(result.buffer) });
    })
    .catch((err) => {
      log("下载生成图失败", String(err));
      sendResponse({ ok: false, error: String(err && err.message || err) });
    });
  return true;
});
