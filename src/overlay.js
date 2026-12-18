/*
 * 浮在 Gemini 页面上的画板。画的时候可以全屏，一点发送就收成小条，避免挡住对话。
 * 样式都在自己的 Shadow DOM 里，不会和网页的样式混在一起。
 */
(function (root) {
  const GeminiSketch = root.GeminiSketch || (root.GeminiSketch = {});

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .panel, .pill {
      font-family: "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
      color: #1c1b19;
    }
    .panel {
      position: relative;
      width: 380px;
      max-height: calc(100vh - 32px);
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px;
      background: #f6f3ec;
      border: 1px solid #e4dccc;
      border-radius: 14px;
      box-shadow: 0 12px 40px rgba(40, 32, 20, 0.18);
    }
    :host(.full) .panel {
      width: 100%;
      height: 100%;
      max-height: none;
    }
    header {
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: grab;
      user-select: none;
    }
    header:active { cursor: grabbing; }
    .mark {
      font-weight: 650;
      letter-spacing: 0.04em;
    }
    .spacer { flex: 1; }
    .status {
      font-size: 12px;
      line-height: 1.45;
      color: #6d675e;
      min-height: 1.45em;
    }
    .status.warn { color: #8a3d2f; }
    button, input { font: inherit; }
    button {
      border: 1px solid transparent;
      background: transparent;
      color: inherit;
      border-radius: 8px;
      padding: 4px 8px;
      cursor: pointer;
    }
    button:disabled { opacity: 0.45; cursor: default; }
    .icon-btn {
      width: 28px;
      height: 28px;
      padding: 0;
      border-color: #e4dccc;
      background: #fffdf8;
    }
    .stage-wrap {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .stage {
      position: relative;
      width: 100%;
      aspect-ratio: 1;
      background: #fff;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid #e7e0d4;
      touch-action: none;
    }
    :host(.full) .stage {
      width: auto;
      height: min(100%, calc(100vh - 230px));
      max-width: 100%;
    }
    canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      touch-action: none;
    }
    canvas.bg { pointer-events: none; }
    canvas.ink { cursor: crosshair; }
    .tools {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .tools button[aria-pressed="true"] {
      background: #1c1b19;
      color: #f6f3ec;
    }
    .tools input[type="color"] {
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1px solid #e4dccc;
      background: #fff;
      border-radius: 8px;
    }
    .tools input[type="range"] { width: 88px; }
    .swatches { display: flex; gap: 4px; align-items: center; }
    .swatch {
      width: 22px;
      height: 22px;
      padding: 0;
      border-radius: 50%;
      border: 2px solid #fffdf8;
      box-shadow: 0 0 0 1px #d9d0c2;
    }
    .swatch[aria-pressed="true"] { box-shadow: 0 0 0 2px #1c1b19; }
    .actions { display: flex; gap: 8px; }
    .send { flex: 1.3; }
    .edit {
      flex: 1;
      height: 38px;
      border: 1px solid #cfc6b8;
      border-radius: 10px;
      background: #fffdf8;
    }
    .text-btn { color: #0f6b4c; padding: 0 2px; }
    .keys { display: flex; flex-direction: column; gap: 6px; }
    .keys.shut { display: none; }
    .key-row { display: flex; align-items: center; gap: 8px; font-size: 13px; }
    .key-row span { flex: 1; }
    .keycap {
      min-width: 76px;
      border: 1px solid #e4dccc;
      background: #fffdf8;
    }
    .keycap.arm { outline: 2px solid #0f6b4c; }
    .key-row input[type="color"] {
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1px solid #e4dccc;
      background: #fff;
      border-radius: 8px;
    }
    textarea {
      width: 100%;
      min-height: 64px;
      resize: vertical;
      border: 1px solid #e4dccc;
      border-radius: 10px;
      padding: 8px 10px;
      background: #fffdf8;
      color: #1c1b19;
      user-select: text;
    }
    textarea:focus { outline: 2px solid #0f6b4c; border-color: transparent; }
    .send {
      height: 38px;
      border: 0;
      border-radius: 10px;
      background: #0f6b4c;
      color: #f4fbf7;
      font-weight: 650;
    }
    .send:disabled { background: #8aa99b; }
    .pill {
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: min(420px, calc(100vw - 24px));
      padding: 8px 10px 8px 14px;
      background: #1c1b19;
      color: #f6f3ec;
      border-radius: 999px;
      box-shadow: 0 8px 24px rgba(40, 32, 20, 0.25);
      cursor: pointer;
    }
    .pill .pill-status {
      flex: 1;
      min-width: 0;
      font-size: 13px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pill button {
      color: #f6f3ec;
      border-color: rgba(255,255,255,0.25);
      background: transparent;
    }
    .confirm {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(28, 27, 25, 0.28);
      border-radius: 14px;
      z-index: 6;
    }
    .wheel-layer {
      position: fixed;
      inset: 0;
      z-index: 6;
    }
    .confirm.shut, .wheel-layer.shut { display: none; }
    .confirm-card, .wheel-card {
      width: min(280px, calc(100vw - 32px));
      background: #f6f3ec;
      border: 1px solid #e4dccc;
      border-radius: 16px;
      padding: 16px;
      box-shadow: 0 16px 40px rgba(40, 32, 20, 0.2);
    }
    .confirm-card p { margin: 0 0 12px; line-height: 1.45; }
    .confirm-actions { display: flex; justify-content: flex-end; gap: 8px; }
    .confirm-actions .danger {
      background: #8a3d2f;
      color: #fffdf8;
      border-radius: 8px;
    }
    .wheel-anchor { position: fixed; width: 220px; height: 220px; }
    .wheel-disc { width: 220px; height: 220px; border-radius: 50%; cursor: crosshair; touch-action: none; display: block; }
    .wheel-dot {
      position: absolute;
      width: 18px;
      height: 18px;
      margin: -9px 0 0 -9px;
      border-radius: 50%;
      border: 2px solid #fff;
      box-shadow: 0 0 0 1px #1c1b19;
      pointer-events: none;
      display: none;
    }
    .wheel-preview {
      position: absolute;
      left: 50%;
      top: calc(100% + 10px);
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 10px 4px 4px;
      background: #f6f3ec;
      border: 1px solid #e4dccc;
      border-radius: 999px;
      font-size: 13px;
      pointer-events: none;
      white-space: nowrap;
    }
    .wheel-side {
      position: absolute;
      left: calc(100% + 12px);
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 120px;
      padding: 8px;
      background: #f6f3ec;
      border: 1px solid #e4dccc;
      border-radius: 12px;
      font-size: 13px;
    }
    .wheel-side input[type="range"] { width: 100%; }
    .wheel-now { width: 22px; height: 22px; border-radius: 50%; border: 1px solid #e4dccc; display: inline-block; }
    :host(.min) .panel { display: none; }
    :host(:not(.min)) .pill { display: none; }
  `;

  const DEFAULT_PROMPT = "严格按这张草图的构图生成图片，保留主体的位置和朝向。";

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (value == null) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else node.setAttribute(key, String(value));
    });
    (children || []).forEach((child) => node.append(child));
    return node;
  }

  function pin(host, box) {
    const style = Object.assign({
      all: "initial",
      position: "fixed",
      "z-index": "2147483646",
      display: "block",
      margin: "0",
      padding: "0",
      border: "0",
      background: "transparent",
      width: "auto",
      height: "auto",
      left: "auto",
      right: "16px",
      top: "auto",
      bottom: "16px"
    }, box);
    Object.entries(style).forEach(([key, value]) => {
      host.style.setProperty(key, value, "important");
    });
  }

  function mount(options) {
    if (GeminiSketch.isAlive && GeminiSketch.current) return GeminiSketch.current;
    if (!GeminiSketch.createBoard || !GeminiSketch.deliverAndWait || !GeminiSketch.shortcuts || !GeminiSketch.openNativeEditor) {
      throw new Error("[gemini-sketch] 脚本还没装齐，画板不能打开。");
    }
    GeminiSketch.configure(options);

    const host = document.createElement("div");
    host.id = "gemini-sketch-root";
    host.setAttribute("lang", "zh-CN");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    shadow.append(style);

    const status = el("div", { class: "status", text: "画完后点下面的按钮" });
    const minBtn = el("button", { class: "icon-btn", type: "button", title: "收起", text: "–" });
    const fullBtn = el("button", { class: "icon-btn", type: "button", title: "全屏", text: "全" });
    const header = el("header", {}, [
      el("span", { class: "mark", text: "草图" }),
      el("span", { class: "spacer" }),
      minBtn,
      fullBtn
    ]);

    const stage = el("div", { class: "stage" });
    const stageWrap = el("div", { class: "stage-wrap" }, [stage]);
    const penBtn = el("button", { type: "button", text: "画笔", "aria-pressed": "true" });
    const eraserBtn = el("button", { type: "button", text: "橡皮", "aria-pressed": "false" });
    const colorInput = el("input", { type: "color", value: "#1d1b16", "aria-label": "当前颜色" });
    const swatches = el("div", { class: "swatches" });
    const sizeInput = el("input", { type: "range", min: "1", max: "32", value: "6", "aria-label": "粗细" });
    const undoBtn = el("button", { type: "button", text: "撤销", disabled: "disabled" });
    const clearBtn = el("button", { type: "button", text: "清空" });
    const tools = el("div", { class: "tools" }, [penBtn, eraserBtn, colorInput, swatches, sizeInput, undoBtn, clearBtn]);
    const prompt = el("textarea", { "aria-label": "提示词", rows: "3" });
    prompt.value = DEFAULT_PROMPT;
    const sendBtn = el("button", { class: "send", type: "button", text: "发给 Gemini" });
    const editBtn = el("button", { class: "edit", type: "button", text: "用 Gemini 接着改" });
    const actions = el("div", { class: "actions" }, [sendBtn, editBtn]);
    const keysToggle = el("button", { class: "text-btn", type: "button", text: "快捷键" });
    const keysBox = el("div", { class: "keys shut" });
    const panel = el("div", { class: "panel" }, [header, status, stageWrap, tools, prompt, actions, keysToggle, keysBox]);

    const pillStatus = el("span", { class: "pill-status", text: "草图" });
    const cancelBtn = el("button", { type: "button", text: "停止等待", hidden: "hidden" });
    const pill = el("div", { class: "pill", title: "点开画板" }, [pillStatus, cancelBtn]);
    const confirmText = el("p", { text: "清空画布？笔迹和底图都会去掉。" });
    const confirmNo = el("button", { type: "button", text: "取消" });
    const confirmYes = el("button", { type: "button", class: "danger", text: "清空" });
    const confirmBox = el("div", { class: "confirm shut" }, [
      el("div", { class: "confirm-card" }, [
        confirmText,
        el("div", { class: "confirm-actions" }, [confirmNo, confirmYes])
      ])
    ]);
    const wheelDisc = el("canvas", { class: "wheel-disc", width: "220", height: "220" });
    const wheelDot = el("span", { class: "wheel-dot" });
    const wheelNow = el("span", { class: "wheel-now" });
    const wheelHex = el("span", { class: "wheel-hex", text: "把鼠标放在轮盘上" });
    const wheelPreview = el("div", { class: "wheel-preview" }, [wheelNow, wheelHex]);
    const wheelValue = el("input", { type: "range", min: "0", max: "100", value: "100", "aria-label": "明暗" });
    const wheelSide = el("div", { class: "wheel-side" }, [
      el("span", { text: "明暗" }),
      wheelValue
    ]);
    const wheelAnchor = el("div", { class: "wheel-anchor" }, [wheelDisc, wheelDot, wheelPreview, wheelSide]);
    const wheelLayer = el("div", { class: "wheel-layer shut" }, [wheelAnchor]);
    panel.append(confirmBox);
    shadow.append(panel, pill, wheelLayer);
    document.documentElement.append(host);

    const board = GeminiSketch.createBoard(stage);
    let mode = "dock";
    let pos = null;
    let busy = false;
    let away = false;
    let wheelOpen = false;
    let confirmOpen = false;
    let wheelV = 1;
    let pointerX = 0;
    let pointerY = 0;
    let hoverX = 0;
    let hoverY = 0;
    let hoverOnDisc = false;
    const wheelSize = 220;
    let modeBeforeAway = "dock";
    let bindings = GeminiSketch.shortcuts.cloneDefaults();
    let activeColorId = "color-1";
    let recordingId = "";
    let keysOpen = false;
    let sawEditor = false;
    let typingInside = false;

    function watchTyping(node) {
      node.addEventListener("focus", () => {
        typingInside = true;
      });
      node.addEventListener("blur", () => {
        typingInside = false;
      });
    }

    function remember() {
      try {
        const storage = root.chrome && root.chrome.storage && root.chrome.storage.local;
        if (!storage) return;
        storage.set({
          sketchUi: {
            mode: mode === "min" || mode === "full" || mode === "dock" ? mode : "dock",
            pos: pos,
            color: colorInput.value,
            size: sizeInput.value,
            keys: bindings
          }
        });
      } catch (err) {
        console.info("[gemini-sketch] 没记住画板位置", err);
      }
    }

    function applyBox() {
      if (wheelOpen) {
        pin(host, {
          display: "block",
          left: "0px",
          top: "0px",
          right: "auto",
          bottom: "auto",
          width: "100vw",
          height: "100vh",
          "pointer-events": "auto"
        });
        host.dataset.sketchMode = "wheel";
        return;
      }
      host.classList.toggle("full", !away && mode === "full");
      host.classList.toggle("min", !away && mode === "min");
      fullBtn.textContent = mode === "full" ? "收" : "全";
      fullBtn.title = mode === "full" ? "退出全屏" : "全屏";
      if (away) {
        pin(host, {
          display: "none",
          width: "0px",
          height: "0px",
          left: "0px",
          top: "0px",
          right: "auto",
          bottom: "auto",
          "pointer-events": "none"
        });
        host.dataset.sketchMode = "away";
        return;
      }
      host.dataset.sketchMode = mode;
      if (mode === "full") {
        pin(host, {
          display: "block",
          "pointer-events": "auto",
          left: "12px",
          top: "12px",
          right: "auto",
          bottom: "auto",
          width: Math.max(320, window.innerWidth - 24) + "px",
          height: Math.max(420, window.innerHeight - 24) + "px"
        });
        return;
      }
      if (pos) {
        pin(host, {
          display: "block",
          "pointer-events": "auto",
          left: pos.left + "px",
          top: pos.top + "px",
          right: "auto",
          bottom: "auto",
          width: mode === "min" ? "auto" : "380px",
          height: "auto"
        });
        return;
      }
      pin(host, {
        display: "block",
        "pointer-events": "auto",
        width: mode === "min" ? "auto" : "380px",
        height: "auto"
      });
    }

    function setAway(next) {
      if (next) {
        if (!away) modeBeforeAway = mode;
        away = true;
        wheelOpen = false;
        wheelLayer.classList.add("shut");
        confirmOpen = false;
        confirmBox.classList.add("shut");
        applyBox();
        return;
      }
      away = false;
      mode = modeBeforeAway || mode || "dock";
      applyBox();
    }

    function setMode(next) {
      if (away) {
        modeBeforeAway = next;
        mode = next;
        return;
      }
      mode = next;
      applyBox();
      remember();
    }

    function bindingById(id) {
      return bindings.find((item) => item.id === id) || null;
    }

    function updateToolLabels() {
      const pen = bindingById("pen");
      const eraser = bindingById("eraser");
      penBtn.textContent = "画笔 " + GeminiSketch.shortcuts.formatBinding(pen);
      eraserBtn.textContent = "橡皮 " + GeminiSketch.shortcuts.formatBinding(eraser);
    }

    function renderSwatches() {
      swatches.replaceChildren();
      bindings.filter((item) => item.kind === "color").forEach((item) => {
        const button = el("button", {
          type: "button",
          class: "swatch",
          title: item.label + " " + GeminiSketch.shortcuts.formatBinding(item),
          "aria-label": item.label,
          "aria-pressed": item.id === activeColorId ? "true" : "false"
        });
        button.style.background = item.color;
        button.addEventListener("click", () => applyBinding(item));
        swatches.append(button);
      });
    }

    function renderKeys() {
      keysBox.replaceChildren();
      bindings.forEach((item) => {
        const cap = el("button", {
          type: "button",
          class: "keycap" + (recordingId === item.id ? " arm" : ""),
          "data-key": item.id,
          text: recordingId === item.id ? "请按键" : GeminiSketch.shortcuts.formatBinding(item)
        });
        cap.addEventListener("click", () => {
          prompt.blur();
          recordingId = item.id;
          setStatus("按下「" + item.label + "」的新快捷键。Esc 取消。");
          renderKeys();
        });
        const row = el("div", { class: "key-row" }, [el("span", { text: item.label }), cap]);
        if (item.kind === "color") {
          const picker = el("input", { type: "color", value: item.color, "aria-label": item.label + "的颜色" });
          watchTyping(picker);
          picker.addEventListener("input", () => {
            bindings = GeminiSketch.shortcuts.setColor(bindings, item.id, picker.value);
            if (activeColorId === item.id) {
              colorInput.value = picker.value;
              board.setColor(picker.value);
            }
            renderSwatches();
            remember();
          });
          row.append(picker);
        }
        keysBox.append(row);
      });
      const reset = el("button", { type: "button", class: "text-btn", text: "恢复默认快捷键" });
      reset.addEventListener("click", () => {
        bindings = GeminiSketch.shortcuts.cloneDefaults();
        recordingId = "";
        activeColorId = "color-1";
        const first = bindingById("color-1");
        if (first) {
          colorInput.value = first.color;
          board.setColor(first.color);
        }
        renderKeys();
        renderSwatches();
        updateToolLabels();
        remember();
        setStatus("快捷键已恢复默认");
      });
      keysBox.append(reset);
    }

    function hsvToHex(hue, sat, value) {
      const c = value * sat;
      const hp = (((hue % 360) + 360) % 360) / 60;
      const x = c * (1 - Math.abs(hp % 2 - 1));
      let r = 0;
      let g = 0;
      let b = 0;
      if (hp < 1) { r = c; g = x; }
      else if (hp < 2) { r = x; g = c; }
      else if (hp < 3) { g = c; b = x; }
      else if (hp < 4) { g = x; b = c; }
      else if (hp < 5) { r = x; b = c; }
      else { r = c; b = x; }
      const m = value - c;
      return "#" + [r, g, b].map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, "0")).join("");
    }

    function drawWheel() {
      const ctx = wheelDisc.getContext("2d");
      const size = wheelDisc.width;
      const image = ctx.createImageData(size, size);
      const center = (size - 1) / 2;
      const radius = size / 2 - 1;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = (x - center) / radius;
          const dy = (y - center) / radius;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const offset = (y * size + x) * 4;
          if (dist > 1) {
            image.data[offset + 3] = 0;
            continue;
          }
          let hue = Math.atan2(dy, dx) * 180 / Math.PI;
          if (hue < 0) hue += 360;
          const hex = hsvToHex(hue, dist, wheelV);
          image.data[offset] = parseInt(hex.slice(1, 3), 16);
          image.data[offset + 1] = parseInt(hex.slice(3, 5), 16);
          image.data[offset + 2] = parseInt(hex.slice(5, 7), 16);
          image.data[offset + 3] = 255;
        }
      }
      ctx.clearRect(0, 0, size, size);
      ctx.putImageData(image, 0, 0);
    }

    function colorOnDisc(clientX, clientY) {
      const rect = wheelDisc.getBoundingClientRect();
      const x = (clientX - rect.left) * (wheelDisc.width / Math.max(rect.width, 1));
      const y = (clientY - rect.top) * (wheelDisc.height / Math.max(rect.height, 1));
      const center = (wheelDisc.width - 1) / 2;
      const radius = wheelDisc.width / 2 - 1;
      const dx = (x - center) / radius;
      const dy = (y - center) / radius;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 1) return "";
      let hue = Math.atan2(dy, dx) * 180 / Math.PI;
      if (hue < 0) hue += 360;
      return hsvToHex(hue, dist, wheelV);
    }

    function placeWheel(x, y) {
      const radius = wheelSize / 2;
      wheelAnchor.style.left = (x - radius) + "px";
      wheelAnchor.style.top = (y - radius) + "px";
      const roomRight = window.innerWidth - x;
      const roomBelow = window.innerHeight - y;
      wheelSide.style.left = roomRight < radius + 140 ? "auto" : "calc(100% + 12px)";
      wheelSide.style.right = roomRight < radius + 140 ? "calc(100% + 12px)" : "auto";
      wheelPreview.style.top = roomBelow < radius + 48 ? "auto" : "calc(100% + 10px)";
      wheelPreview.style.bottom = roomBelow < radius + 48 ? "calc(100% + 10px)" : "auto";
    }

    function showHoverColor(clientX, clientY) {
      const hex = colorOnDisc(clientX, clientY);
      const rect = wheelDisc.getBoundingClientRect();
      if (!hex) {
        hoverOnDisc = false;
        wheelDot.style.display = "none";
        wheelHex.textContent = "把鼠标放在轮盘上";
        return "";
      }
      hoverOnDisc = true;
      hoverX = clientX;
      hoverY = clientY;
      wheelDot.style.display = "block";
      wheelDot.style.left = (clientX - rect.left) + "px";
      wheelDot.style.top = (clientY - rect.top) + "px";
      wheelDot.style.background = hex;
      wheelNow.style.background = hex;
      wheelHex.textContent = hex;
      return hex;
    }

    function openWheel() {
      if (away) return;
      wheelOpen = true;
      if (!pointerX && !pointerY) {
        pointerX = window.innerWidth / 2;
        pointerY = window.innerHeight / 2;
      }
      placeWheel(pointerX, pointerY);
      wheelLayer.classList.remove("shut");
      drawWheel();
      wheelDot.style.display = "none";
      wheelNow.style.background = colorInput.value;
      wheelHex.textContent = "把鼠标放在轮盘上";
      applyBox();
    }

    function closeWheel() {
      wheelOpen = false;
      wheelLayer.classList.add("shut");
      applyBox();
    }

    function applyWheelColor(hex) {
      activeColorId = "";
      colorInput.value = hex;
      board.setColor(hex);
      selectTool("pen");
      renderSwatches();
      remember();
      setStatus("笔刷颜色已换成 " + hex);
    }

    function showConfirm() {
      if (away) return;
      if (mode === "min") setMode("dock");
      confirmOpen = true;
      confirmBox.classList.remove("shut");
    }

    function hideConfirm() {
      confirmOpen = false;
      confirmBox.classList.add("shut");
    }

    function applyBinding(binding) {
      if (!binding) return;
      if (binding.kind === "tool") selectTool(binding.tool);
      if (binding.kind === "color") {
        activeColorId = binding.id;
        colorInput.value = binding.color;
        board.setColor(binding.color);
        renderSwatches();
        remember();
      }
      if (binding.kind === "action") {
        if (binding.action === "undo") {
          board.undo();
          refreshUndo();
        }
        if (binding.action === "clear") showConfirm();
        if (binding.action === "wheel") {
          if (wheelOpen) closeWheel();
          else openWheel();
        }
      }
    }

    function isTyping(event) {
      const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
      return path.some((node) => {
        if (!node || node.nodeType !== 1) return false;
        const tag = node.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
        return !!node.isContentEditable;
      });
    }

    function setStatus(text, warn) {
      status.textContent = text;
      pillStatus.textContent = text;
      status.classList.toggle("warn", !!warn);
    }

    function refreshUndo() {
      if (board.canUndo()) undoBtn.removeAttribute("disabled");
      else undoBtn.setAttribute("disabled", "disabled");
    }

    board.onChange = refreshUndo;
    refreshUndo();
    applyBox();

    function selectTool(next) {
      board.setTool(next);
      penBtn.setAttribute("aria-pressed", next === "pen" ? "true" : "false");
      eraserBtn.setAttribute("aria-pressed", next === "eraser" ? "true" : "false");
    }

    updateToolLabels();
    renderSwatches();
    renderKeys();

    penBtn.addEventListener("click", () => selectTool("pen"));
    eraserBtn.addEventListener("click", () => selectTool("eraser"));
    colorInput.addEventListener("input", () => {
      board.setColor(colorInput.value);
      if (activeColorId) bindings = GeminiSketch.shortcuts.setColor(bindings, activeColorId, colorInput.value);
      renderSwatches();
      renderKeys();
      remember();
    });
    sizeInput.addEventListener("input", () => {
      board.setSize(sizeInput.value);
      remember();
    });
    undoBtn.addEventListener("click", () => {
      board.undo();
      refreshUndo();
    });
    clearBtn.addEventListener("click", () => showConfirm());
    confirmNo.addEventListener("click", () => hideConfirm());
    confirmYes.addEventListener("click", () => {
      board.clear();
      refreshUndo();
      hideConfirm();
      setStatus("画布已清空");
    });
    confirmBox.addEventListener("click", (event) => {
      if (event.target === confirmBox) hideConfirm();
    });
    wheelValue.addEventListener("input", () => {
      wheelV = Number(wheelValue.value) / 100;
      drawWheel();
      if (hoverOnDisc) showHoverColor(hoverX, hoverY);
    });
    wheelDisc.addEventListener("pointermove", (event) => {
      showHoverColor(event.clientX, event.clientY);
    });
    wheelDisc.addEventListener("pointerleave", () => {
      hoverOnDisc = false;
      wheelDot.style.display = "none";
      wheelHex.textContent = "把鼠标放在轮盘上";
    });
    wheelDisc.addEventListener("pointerdown", (event) => {
      const hex = showHoverColor(event.clientX, event.clientY);
      if (!hex) return;
      applyWheelColor(hex);
      closeWheel();
    });
    wheelLayer.addEventListener("click", (event) => {
      if (event.target === wheelLayer) closeWheel();
    });

    minBtn.addEventListener("click", () => setMode("min"));
    fullBtn.addEventListener("click", () => setMode(mode === "full" ? "dock" : "full"));
    pill.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      setMode(mode === "min" ? "dock" : mode);
      if (mode === "min") setMode("dock");
    });
    cancelBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      GeminiSketch.requestCancel();
    });

    window.addEventListener("pointermove", (event) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
    }, true);

    prompt.addEventListener("keydown", (event) => event.stopPropagation());
    prompt.addEventListener("keyup", (event) => event.stopPropagation());

    let drag = null;
    header.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button") || mode === "full") return;
      const rect = host.getBoundingClientRect();
      drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
      header.setPointerCapture(event.pointerId);
    });
    header.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const width = host.offsetWidth || 380;
      const left = Math.min(Math.max(8, event.clientX - drag.dx), Math.max(8, window.innerWidth - width - 8));
      const top = Math.min(Math.max(8, event.clientY - drag.dy), Math.max(8, window.innerHeight - 80));
      pos = { left: Math.round(left), top: Math.round(top) };
      applyBox();
    });
    header.addEventListener("pointerup", () => {
      if (!drag) return;
      drag = null;
      remember();
    });

    async function onSend() {
      if (busy) return;
      const text = prompt.value.trim();
      if (!text) {
        setStatus("先写一句你想生成什么样的图", true);
        return;
      }
      busy = true;
      sendBtn.disabled = true;
      sendBtn.textContent = "发送中…";
      cancelBtn.hidden = false;
      const blob = board.exportPng();
      const returnMode = mode === "min" ? "dock" : mode;
      setMode("min");
      try {
        const result = await GeminiSketch.deliverAndWait({
          blob: blob,
          prompt: text,
          onStatus: (message) => setStatus(message)
        });
        await board.setBackground(result);
        setStatus("已放回画布，可以接着改");
        setMode(returnMode === "min" ? "dock" : returnMode);
      } catch (err) {
        console.error("[gemini-sketch] 发送失败", err);
        const cancelled = err && err.code === "cancel";
        setStatus(err && err.message ? err.message : "发送失败", !cancelled);
        setMode(returnMode === "min" ? "dock" : returnMode);
      } finally {
        busy = false;
        sendBtn.disabled = false;
        sendBtn.textContent = "发给 Gemini";
        cancelBtn.hidden = true;
        refreshUndo();
      }
    }

    sendBtn.addEventListener("click", () => {
      onSend().catch((err) => console.error("[gemini-sketch] 未接住的错误", err));
    });

    keysToggle.addEventListener("click", () => {
      keysOpen = !keysOpen;
      keysBox.classList.toggle("shut", !keysOpen);
    });

    async function onEdit() {
      if (busy || away) return;
      editBtn.disabled = true;
      sawEditor = false;
      try {
        await GeminiSketch.openNativeEditor();
        setAway(true);
        setStatus("正在用 Gemini 编辑，画板先躲开");
      } catch (err) {
        console.error("[gemini-sketch] 打开编辑失败", err);
        setStatus(err && err.message ? err.message : "没有打开 Gemini 的编辑", true);
      } finally {
        editBtn.disabled = false;
      }
    }

    editBtn.addEventListener("click", () => {
      onEdit().catch((err) => console.error("[gemini-sketch] 未接住的编辑错误", err));
    });

    watchTyping(prompt);
    watchTyping(colorInput);

    window.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (confirmOpen) {
        if (event.code === "Escape") {
          event.preventDefault();
          hideConfirm();
        }
        return;
      }
      if (wheelOpen) {
        if (event.code === "Escape") {
          event.preventDefault();
          closeWheel();
          return;
        }
        const wheelHit = GeminiSketch.shortcuts.match(bindings, event);
        if (wheelHit && wheelHit.action === "wheel") {
          event.preventDefault();
          closeWheel();
        }
        return;
      }
      if (away || typingInside || isTyping(event)) return;
      if (recordingId) {
        event.preventDefault();
        event.stopPropagation();
        if (event.code === "Escape") {
          recordingId = "";
          renderKeys();
          setStatus("没有改快捷键");
          return;
        }
        const chord = GeminiSketch.shortcuts.fromEvent(event);
        const result = GeminiSketch.shortcuts.rebind(bindings, recordingId, chord);
        if (result.error) {
          setStatus(result.error, true);
          return;
        }
        bindings = result.list;
        recordingId = "";
        renderKeys();
        renderSwatches();
        updateToolLabels();
        remember();
        setStatus("快捷键已改成 " + GeminiSketch.shortcuts.formatBinding(chord));
        return;
      }
      const hit = GeminiSketch.shortcuts.match(bindings, event);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      applyBinding(hit);
    }, true);

    GeminiSketch.watchNativeEditor({
      onOpen: () => {
        sawEditor = true;
        setAway(true);
      },
      onImage: (blob) => {
        board.setBackground(blob).then(() => {
          setAway(false);
          setStatus("Gemini 的修改已放回，可以接着画");
          refreshUndo();
        }).catch((err) => {
          setAway(false);
          setStatus(err && err.message ? err.message : "没能把编辑后的图放回画布", true);
        });
      },
      onClose: () => {
        setAway(false);
        setStatus("编辑器已关闭");
      },
      onError: (err) => {
        setAway(false);
        setStatus(err && err.message ? err.message : "没能把编辑后的图放回画布", true);
      }
    });

    try {
      const storage = root.chrome && root.chrome.storage && root.chrome.storage.local;
      if (storage) {
        storage.get("sketchUi", (saved) => {
          const ui = saved && saved.sketchUi;
          if (!ui || busy) return;
          if (ui.pos && typeof ui.pos.left === "number") pos = ui.pos;
          if (ui.color) {
            colorInput.value = ui.color;
            board.setColor(ui.color);
          }
          if (ui.size) {
            sizeInput.value = ui.size;
            board.setSize(ui.size);
          }
          if (ui.mode === "full" || ui.mode === "min" || ui.mode === "dock") mode = ui.mode;
          if (ui.keys) {
            bindings = GeminiSketch.shortcuts.restoreSaved(ui.keys);
            const matched = bindings.find((item) => item.kind === "color" && item.color.toLowerCase() === String(ui.color || colorInput.value).toLowerCase());
            if (matched) activeColorId = matched.id;
            renderSwatches();
            renderKeys();
            updateToolLabels();
          }
          applyBox();
        });
      }
    } catch (err) {
      console.info("[gemini-sketch] 读不到上次的位置", err);
    }

    const api = {
      toggle: () => {
        if (away) {
          setAway(false);
          return;
        }
        setMode(mode === "min" ? "dock" : "min");
      },
      setMode: setMode,
      board: board,
      getStatus: () => status.textContent,
      host: host
    };
    GeminiSketch.isAlive = true;
    GeminiSketch.current = api;
    console.info("[gemini-sketch] 画板已打开");
    return api;
  }

  GeminiSketch.mount = mount;
})(globalThis);
