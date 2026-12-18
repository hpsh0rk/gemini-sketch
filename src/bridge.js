/*
 * 和 Gemini 网页打交道的部分。
 *
 * 没有官方的「扩展代发」接口。这里做的是用户本来会亲手做的四件事：
 * 把草图粘进输入框、写上提示词、点发送、等回复里出现新图片再取回来。
 * 不读取登录信息，也不去请求网页内部的私有接口。
 *
 * 图片优先走粘贴。Gemini 自己的文件选择框经常只收文档，不收图片。
 * 任何一步对不上，就停下来说明原因，不会连着乱点。
 */
(function (root) {
  const GeminiSketch = root.GeminiSketch || (root.GeminiSketch = {});

  const config = {
    attachWaitMs: 3500,
    replyWaitMs: 180000,
    settleMs: 900,
    pollMs: 700
  };

  let cancelRequested = false;

  const COMPOSER_SELECTORS = [
    "rich-textarea .ql-editor",
    "rich-textarea div[contenteditable='true']",
    "div.ql-editor[contenteditable='true']",
    ".initial-input-area-container textarea",
    "div[contenteditable='true'][role='textbox']",
    "div[contenteditable='true'][aria-label*='prompt' i]",
    "div[contenteditable='true'][aria-label*='提示']",
    "textarea[aria-label*='prompt' i]",
    "textarea[aria-label*='提示']"
  ];

  const SEND_SELECTORS = [
    "button.send-button",
    "button[aria-label='Send message']",
    "button[aria-label='发送消息']",
    "button[aria-label='Send']",
    "button[aria-label='发送']",
    ".send-button-container button",
    "button[data-test-id='send-button']"
  ];

  const STOP_LABEL = /stop|停止/i;
  const UPLOAD_LABEL = /upload|attach|file|附件|上传|图片|image|media|媒体|工具|tool/i;
  const RESPONSE_SELECTOR = [
    "model-response",
    "message-content",
    "generated-image",
    "single-image",
    ".model-response-text",
    "[data-test-id='model-response']"
  ].join(", ");
  const SHELL_SELECTOR = "input-area-v2, input-container, .input-area-container, .input-area, .text-input-field";

  function log(step, detail) {
    if (detail === undefined) console.info("[gemini-sketch]", step);
    else console.info("[gemini-sketch]", step, detail);
  }

  function configure(options) {
    if (!options) return config;
    for (const key of Object.keys(config)) {
      if (typeof options[key] === "number" && options[key] >= 0) config[key] = options[key];
    }
    return config;
  }

  function requestCancel() {
    cancelRequested = true;
    log("用户停止等待");
  }

  function throwIfCancelled() {
    if (!cancelRequested) return;
    const err = new Error("已停止等待。Gemini 里如果还在生成，不会被关掉。");
    err.code = "cancel";
    throw err;
  }

  function sleep(ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      const watch = setInterval(() => {
        if (!cancelRequested) return;
        clearInterval(watch);
        clearTimeout(timer);
        const err = new Error("已停止等待。Gemini 里如果还在生成，不会被关掉。");
        err.code = "cancel";
        reject(err);
      }, 50);
      setTimeout(() => clearInterval(watch), ms + 20);
    });
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rects = el.getClientRects();
    return rects.length > 0;
  }

  function queryDeep(selector, root) {
    const scope = root || document;
    const found = [];
    const walk = (node) => {
      if (!node || !node.querySelectorAll) return;
      if (node.nodeType === 1 && node.id === "gemini-sketch-root") return;
      let matched;
      let all;
      try {
        matched = node.querySelectorAll(selector);
        all = node.querySelectorAll("*");
      } catch (err) {
        log("选择器无效", { selector: selector, error: String(err) });
        return;
      }
      matched.forEach((el) => found.push(el));
      all.forEach((el) => {
        if (el.id === "gemini-sketch-root") return;
        if (el.shadowRoot) walk(el.shadowRoot);
      });
    };
    walk(scope);
    return found;
  }

  function findComposer() {
    for (const selector of COMPOSER_SELECTORS) {
      const hit = queryDeep(selector).find(isVisible);
      if (hit) return hit;
    }
    return null;
  }

  function composerShell(composer) {
    const near = composer.closest?.(SHELL_SELECTOR);
    if (near) return near;
    let node = composer;
    while (node) {
      const parent = node.parentElement;
      if (parent) {
        if (parent.matches?.(SHELL_SELECTOR)) return parent;
        node = parent;
        continue;
      }
      const rootNode = node.getRootNode?.();
      if (rootNode && rootNode.host) {
        if (rootNode.host.matches?.(SHELL_SELECTOR)) return rootNode.host;
        node = rootNode.host;
        continue;
      }
      break;
    }
    return composer.parentElement || composer;
  }

  function imageSrc(img) {
    return img.currentSrc || img.getAttribute("src") || img.src || "";
  }

  function attachmentState(shell) {
    const parts = [];
    queryDeep("img", shell).forEach((img) => {
      const src = imageSrc(img);
      if (src) parts.push("img:" + src);
    });
    queryDeep("[style*='background-image']", shell).forEach((el) => {
      const bg = el.style && el.style.backgroundImage;
      if (bg && bg !== "none") parts.push("bg:" + bg);
    });
    const chips = queryDeep(
      "uploader-file-preview, file-preview, .file-preview-container, [data-test-id*='file-preview']",
      shell
    ).length;
    parts.push("chips:" + chips);
    return parts.join("\n");
  }

  function labelOf(el) {
    return (el.getAttribute("aria-label") || el.getAttribute("title") || "").trim();
  }

  function isClickable(el) {
    if (!isVisible(el)) return false;
    if (el.disabled) return false;
    if (el.getAttribute("aria-disabled") === "true") return false;
    return true;
  }

  function findSendButton(shell) {
    const scopes = [];
    if (shell) scopes.push(shell);
    scopes.push(document);
    for (const scope of scopes) {
      for (const selector of SEND_SELECTORS) {
        const hit = queryDeep(selector, scope).find(isClickable);
        if (hit) return hit;
      }
    }
    const buttons = queryDeep("button", shell || document);
    for (const button of buttons) {
      const label = labelOf(button);
      if (!label || UPLOAD_LABEL.test(label)) continue;
      if (/send message|发送消息|^send$|^发送$|^提交$/i.test(label) && isClickable(button)) return button;
    }
    return null;
  }

  function isGenerating() {
    const buttons = queryDeep("button");
    return buttons.some((button) => STOP_LABEL.test(labelOf(button)) && isVisible(button));
  }

  function isBigEnough(img) {
    const naturalW = img.naturalWidth || 0;
    const naturalH = img.naturalHeight || 0;
    if (naturalW && naturalH) return naturalW >= 64 && naturalH >= 64;
    const w = img.width || img.clientWidth || 0;
    const h = img.height || img.clientHeight || 0;
    if (w && h) return w >= 64 && h >= 64;
    return false;
  }

  function findResponseImages() {
    const hosts = queryDeep(RESPONSE_SELECTOR);
    const imgs = [];
    hosts.forEach((host) => {
      if (host.tagName === "IMG") imgs.push(host);
      queryDeep("img", host).forEach((img) => imgs.push(img));
    });
    const unique = [];
    const seen = new Set();
    imgs.forEach((img) => {
      if (seen.has(img)) return;
      seen.add(img);
      if (isBigEnough(img)) unique.push(img);
    });
    return unique;
  }

  function snapshotResponseSrcs() {
    return new Set(findResponseImages().map(imageSrc).filter(Boolean));
  }

function clipboardHasPayload(event, dataTransfer) {
  if (!event.clipboardData) return false;
  const wantFile = dataTransfer.files && dataTransfer.files.length > 0;
  if (wantFile) return event.clipboardData.files && event.clipboardData.files.length > 0;
  return true;
}

function makeClipboardEvent(dataTransfer) {
  let event;
  try {
    event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: dataTransfer
    });
  } catch (err) {
    log("无法构造带数据的粘贴事件", String(err));
    event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, composed: true });
  }
  // Chrome 有时会丢掉构造函数里的 clipboardData，监听方就看不到图片。
  if (!clipboardHasPayload(event, dataTransfer)) {
    try {
      Object.defineProperty(event, "clipboardData", {
        configurable: true,
        get: () => dataTransfer
      });
    } catch (err) {
      log("浏览器不允许写入 clipboardData", String(err));
    }
  }
  return event;
}

  function dispatchPaste(target, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    const event = makeClipboardEvent(dataTransfer);
    const notCancelled = target.dispatchEvent(event);
    return {
      notCancelled: notCancelled,
      hasData: !!event.clipboardData,
      fileCount: event.clipboardData && event.clipboardData.files ? event.clipboardData.files.length : 0
    };
  }

  function dispatchDrop(target, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    ["dragenter", "dragover", "drop"].forEach((type) => {
      let event;
      try {
        event = new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          dataTransfer: dataTransfer
        });
      } catch (err) {
        event = new DragEvent(type, { bubbles: true, cancelable: true, composed: true });
      }
      if (!event.dataTransfer) {
        try {
          Object.defineProperty(event, "dataTransfer", { configurable: true, get: () => dataTransfer });
        } catch (defineErr) {
          log("无法写入 dataTransfer", String(defineErr));
        }
      }
      target.dispatchEvent(event);
    });
  }

  function acceptsImage(input) {
    const accept = (input.getAttribute("accept") || "").toLowerCase();
    if (!accept) return true;
    if (accept.includes("image") || accept.includes("*")) return true;
    return false;
  }

  function findImageFileInput(shell) {
    const scopes = shell ? [shell, document] : [document];
    for (const scope of scopes) {
      const inputs = queryDeep("input[type='file']", scope).filter((input) => {
        if (input.disabled) return false;
        return acceptsImage(input);
      });
      const preferred = inputs.find((input) => (input.getAttribute("accept") || "").toLowerCase().includes("image"));
      if (preferred) return preferred;
      if (inputs[0]) return inputs[0];
    }
    return null;
  }

  function assignFile(input, file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    input.files = dataTransfer.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function hasPrompt(el, prompt) {
    const text = el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? el.value : (el.innerText || el.textContent || "");
    const key = prompt.trim().slice(0, 12);
    return key.length > 0 && text.includes(key);
  }

  function writePrompt(el, prompt) {
    try {
      el.focus({ preventScroll: true });
    } catch (err) {
      el.focus();
    }
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      el.value = prompt;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return hasPrompt(el, prompt);
    }
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand("insertText", false, prompt);
    } catch (err) {
      log("insertText 失败", String(err));
    }
    if (!hasPrompt(el, prompt)) {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", prompt);
      el.dispatchEvent(makeClipboardEvent(dataTransfer));
    }
    if (hasPrompt(el, prompt)) {
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: prompt }));
      return true;
    }
    return false;
  }

  function focusComposer(composer) {
    try {
      composer.focus({ preventScroll: true });
    } catch (err) {
      composer.focus();
    }
  }

  async function waitForStateChange(shell, before, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      throwIfCancelled();
      if (attachmentState(shell) !== before) return true;
      await sleep(200);
    }
    return attachmentState(shell) !== before;
  }

  async function waitForSendButton(shell, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      throwIfCancelled();
      const button = findSendButton(shell);
      if (button) return button;
      await sleep(200);
    }
    return null;
  }

  async function copyImage(blob) {
    if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === "undefined") return false;
    try {
      const png = blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      return true;
    } catch (err) {
      log("复制到剪贴板失败", String(err));
      return false;
    }
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBlob(base64, mime) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime || "image/png" });
  }

  async function blobFromImage(img) {
    const src = imageSrc(img);
    if (!src) throw new Error("生成结果里没有图片地址。");
    if (src.startsWith("blob:") || src.startsWith("data:")) {
      const response = await fetch(src);
      if (!response.ok) throw new Error("读取生成图失败（" + response.status + "）。");
      return response.blob();
    }
    try {
      const response = await fetch(src);
      if (response.ok) return response.blob();
      log("页面直接下载生成图失败", response.status);
    } catch (err) {
      log("页面直接下载生成图被拦住", String(err));
    }
    const runtime = root.chrome && root.chrome.runtime;
    if (!runtime || !runtime.sendMessage) {
      throw new Error("生成图在另一个域名上，当前页面读不到。");
    }
    const reply = await runtime.sendMessage({ type: "fetch-image", url: src });
    if (!reply || !reply.ok) throw new Error((reply && reply.error) || "扩展下载生成图失败。");
    return base64ToBlob(reply.base64, reply.mime);
  }

  async function waitForNewImage(beforeSrcs, onStatus) {
    const started = Date.now();
    let stableSrc = "";
    let stableSince = 0;
    while (Date.now() - started < config.replyWaitMs) {
      throwIfCancelled();
      const fresh = findResponseImages().filter((img) => !beforeSrcs.has(imageSrc(img)));
      const candidate = fresh[fresh.length - 1] || null;
      const src = candidate ? imageSrc(candidate) : "";
      if (src && src === stableSrc && !isGenerating() && Date.now() - stableSince >= config.settleMs) {
        log("拿到新图片", src.slice(0, 80));
        return candidate;
      }
      if (src !== stableSrc) {
        stableSrc = src;
        stableSince = src ? Date.now() : 0;
        if (src) onStatus("已经看到新图片，等它画完…");
      } else if (isGenerating()) {
        onStatus("Gemini 正在生成…");
      }
      await sleep(config.pollMs);
    }
    throw new Error("等了 3 分钟还没有新图片。请确认当前对话用的是能画图的模型；如果页面上已经有图但这里没收回来，把这句话告诉我。");
  }

  function startDelivery(blob, prompt) {
    const composer = findComposer();
    if (!composer) {
      const editors = queryDeep("[contenteditable='true'], textarea").filter(isVisible).length;
      log("找不到输入框", { editors: editors });
      return { error: "找不到 Gemini 的输入框。请先打开 gemini.google.com，登录后进入一个对话。" };
    }
    const shell = composerShell(composer);
    const before = attachmentState(shell);
    const file = new File([blob], "sketch.png", { type: "image/png" });
    focusComposer(composer);
    const pasted = dispatchPaste(composer, file);
    const wrote = writePrompt(composer, prompt);
    log("已尝试粘贴草图", { pasted: pasted, wrote: wrote });
    return { composer: composer, shell: shell, file: file, before: before, wrote: wrote, pasted: pasted };
  }

  async function ensureAttached(ctx, onStatus) {
    onStatus("正在把草图放进输入框…");
    if (await waitForStateChange(ctx.shell, ctx.before, config.attachWaitMs)) {
      log("草图已放进输入框", "粘贴");
      return "paste";
    }
    onStatus("粘贴没有成功，改试拖放…");
    dispatchDrop(ctx.shell || ctx.composer, ctx.file);
    if (await waitForStateChange(ctx.shell, ctx.before, Math.round(config.attachWaitMs * 0.6))) {
      log("草图已放进输入框", "拖放");
      return "drop";
    }
    const input = findImageFileInput(ctx.shell);
    if (input) {
      onStatus("改试页面里的文件框…");
      try {
        assignFile(input, ctx.file);
      } catch (err) {
        log("文件框拒绝了图片", String(err));
      }
      if (await waitForStateChange(ctx.shell, ctx.before, Math.round(config.attachWaitMs * 0.6))) {
        log("草图已放进输入框", "文件框");
        return "file";
      }
    }
    return "";
  }

  async function deliverAndWait({ blob, prompt, onStatus }) {
    cancelRequested = false;
    const report = typeof onStatus === "function" ? onStatus : function () {};
    if (!blob) throw new Error("没有拿到草图。");
    const text = (prompt || "").trim();
    if (!text) throw new Error("先写一句你想生成什么样的图。");

    const ctx = startDelivery(blob, text);
    if (ctx.error) throw new Error(ctx.error);
    if (!ctx.wrote) log("提示词可能没写进去", text.slice(0, 40));

    const how = await ensureAttached(ctx, report);
    if (!how) {
      const copied = await copyImage(blob);
      const tail = copied
        ? "图片已复制。请点一下 Gemini 输入框，按 ⌘V（Windows 用 Ctrl+V）粘贴，再自己点发送。"
        : "请点一下 Gemini 输入框，再试一次发送。";
      throw new Error("没能把草图放进 Gemini 输入框。" + tail);
    }

    report("正在发送…");
    const button = await waitForSendButton(ctx.shell, 10000);
    if (!button) {
      throw new Error("草图应该已经在输入框里，但没有找到可点的发送按钮。请你手动点发送。");
    }
    const beforeSrcs = snapshotResponseSrcs();
    button.click();
    log("已点击发送", labelOf(button) || button.className);
    report("Gemini 正在生成…");
    const image = await waitForNewImage(beforeSrcs, report);
    noteResponseSrc(imageSrc(image));
    report("正在把图放回画布…");
    return blobFromImage(image);
  }

  function directText(el) {
    let text = "";
    el.childNodes.forEach((node) => {
      if (node.nodeType === 3) text += node.textContent || "";
    });
    text = text.trim();
    if (text) return text;
    if (el.childNodes.length === 1) return (el.textContent || "").trim();
    return "";
  }

  function isEditorPhrase(text) {
    if (!text || text.length > 32) return false;
    return /^正在编辑|^editing\b/i.test(text)
      || /^重新着色|^recolor\b/i.test(text)
      || /^输入修改内容/i.test(text);
  }

  function isNativeEditorOpen() {
    let title = false;
    let recolor = false;
    let editPrompt = false;
    const nodes = queryDeep("h1, h2, h3, [role='heading'], span, label, p, div, button");
    for (const el of nodes) {
      if (el.id === "gemini-sketch-root") continue;
      if (!isVisible(el)) continue;
      const text = directText(el);
      if (!isEditorPhrase(text)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) continue;
      if (/^正在编辑|^editing\b/i.test(text)) title = true;
      if (/^重新着色|^recolor\b/i.test(text)) recolor = true;
      if (/^输入修改内容/i.test(text)) editPrompt = true;
    }
    if (title || (recolor && editPrompt)) return true;
    return false;
  }

  function buttonText(el) {
    return ((el.innerText || el.textContent || "") + " " + labelOf(el)).replace(/\s+/g, " ").trim();
  }

  function findEditButton(img) {
    const host = img.closest?.("model-response, message-content, generated-image, single-image, .model-response-text") || img.parentElement;
    const pools = [];
    if (host) pools.push(queryDeep("button, [role='button']", host));
    pools.push(queryDeep("button, [role='button']"));
    for (const pool of pools) {
      const hit = pool.find((button) => /编辑图片|edit image/i.test(buttonText(button)));
      if (hit) return hit;
    }
    return null;
  }

  function revealImageChrome(img) {
    const init = { bubbles: true, cancelable: true, composed: true };
    try {
      img.dispatchEvent(new PointerEvent("pointerover", Object.assign({ pointerType: "mouse" }, init)));
    } catch (err) {
      log("pointerover 没发出去", String(err));
    }
    img.dispatchEvent(new MouseEvent("mouseover", init));
    img.dispatchEvent(new MouseEvent("mouseenter", init));
  }

  function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  let knownSrc = "";
  let editorOpen = false;
  let closedStreak = 0;
  let watchTimer = 0;
  let syncEditorWatch = function () {};

  function noteResponseSrc(src) {
    if (src) knownSrc = src;
  }

  function latestResponseImage() {
    const images = findResponseImages();
    return images.length ? images[images.length - 1] : null;
  }

  async function openNativeEditor() {
    const image = latestResponseImage();
    if (!image) {
      throw new Error("对话里还没有可以接着改的图。先发一次草图，等 Gemini 画出图。");
    }
    revealImageChrome(image);
    await pause(250);
    let button = findEditButton(image);
    if (!button) {
      revealImageChrome(image);
      await pause(400);
      button = findEditButton(image);
    }
    if (!button) {
      throw new Error("没有找到「编辑图片」。把鼠标放到 Gemini 那张图上，自己点「编辑图片」。画板会躲开，改完会收回来。");
    }
    noteResponseSrc(imageSrc(image));
    button.click();
    log("已点开编辑图片");
    syncEditorWatch();
  }

  function watchNativeEditor(hooks) {
    if (watchTimer) clearInterval(watchTimer);
    const safe = hooks || {};
    const tick = () => {
      let open = false;
      try {
        open = isNativeEditorOpen();
      } catch (err) {
        log("检查编辑器失败", String(err));
        return;
      }
      if (open) {
        closedStreak = 0;
        if (!editorOpen) {
          editorOpen = true;
          const current = latestResponseImage();
          if (current) noteResponseSrc(imageSrc(current));
          log("Gemini 编辑器打开了");
          if (safe.onOpen) safe.onOpen();
        }
        return;
      }
      if (editorOpen) {
        closedStreak += 1;
        if (closedStreak < 2) return;
        editorOpen = false;
        closedStreak = 0;
        const current = latestResponseImage();
        const src = current ? imageSrc(current) : "";
        log("Gemini 编辑器关闭了", src ? src.slice(0, 80) : "没有图");
        if (current && src && src !== knownSrc) {
          const previous = knownSrc;
          noteResponseSrc(src);
          blobFromImage(current).then((blob) => {
            if (safe.onImage) safe.onImage(blob);
          }).catch((err) => {
            knownSrc = previous;
            log("收回编辑结果失败", String(err));
            if (safe.onError) safe.onError(err);
          });
          return;
        }
        if (safe.onClose) safe.onClose();
      }
    };
    syncEditorWatch = tick;
    tick();
    watchTimer = setInterval(tick, 400);
  }

  GeminiSketch.configure = configure;
  GeminiSketch.requestCancel = requestCancel;
  GeminiSketch.deliverAndWait = deliverAndWait;
  GeminiSketch.openNativeEditor = openNativeEditor;
  GeminiSketch.watchNativeEditor = watchNativeEditor;
  GeminiSketch.isNativeEditorOpen = isNativeEditorOpen;
  GeminiSketch.bytesToBase64 = bytesToBase64;
  GeminiSketch.debug = {
    findComposer: findComposer,
    findSendButton: findSendButton,
    findResponseImages: findResponseImages,
    findEditButton: findEditButton,
    isGenerating: isGenerating,
    isNativeEditorOpen: isNativeEditorOpen
  };
})(globalThis);
