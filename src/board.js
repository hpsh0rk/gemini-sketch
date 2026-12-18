/*
 * 画布。底下是底图（Gemini 送回来的图铺在这里），上面是你新画的笔迹。
 * 发出去的 PNG 会把两层合在一起。内部固定 800×800，显示大小随窗口变，笔迹不会被拉糊。
 */
(function (root) {
  const GeminiSketch = root.GeminiSketch || (root.GeminiSketch = {});
  const SIZE = 800;

  function createBoard(stage) {
    const bg = document.createElement("canvas");
    const ink = document.createElement("canvas");
    bg.className = "bg";
    ink.className = "ink";
    bg.width = SIZE;
    bg.height = SIZE;
    ink.width = SIZE;
    ink.height = SIZE;
    stage.replaceChildren(bg, ink);

    const bgCtx = bg.getContext("2d", { willReadFrequently: true });
    const inkCtx = ink.getContext("2d", { willReadFrequently: true });
    bgCtx.fillStyle = "#ffffff";
    bgCtx.fillRect(0, 0, SIZE, SIZE);

    const undo = [];
    let tool = "pen";
    let color = "#1d1b16";
    let size = 6;
    let drawing = false;
    let last = null;
    let onChange = null;

    function notify() {
      if (typeof onChange === "function") onChange();
    }

    function snapshot() {
      const bgCopy = document.createElement("canvas");
      const inkCopy = document.createElement("canvas");
      bgCopy.width = SIZE;
      bgCopy.height = SIZE;
      inkCopy.width = SIZE;
      inkCopy.height = SIZE;
      bgCopy.getContext("2d").drawImage(bg, 0, 0);
      inkCopy.getContext("2d").drawImage(ink, 0, 0);
      undo.push({ bg: bgCopy, ink: inkCopy });
      if (undo.length > 12) undo.shift();
    }

    function restore(shot) {
      bgCtx.clearRect(0, 0, SIZE, SIZE);
      bgCtx.drawImage(shot.bg, 0, 0);
      inkCtx.clearRect(0, 0, SIZE, SIZE);
      inkCtx.drawImage(shot.ink, 0, 0);
      notify();
    }

    function pointOf(event) {
      const rect = ink.getBoundingClientRect();
      const width = rect.width || 1;
      const height = rect.height || 1;
      const pressure = event.pointerType === "pen" && event.pressure > 0 ? event.pressure : 0.5;
      return {
        x: ((event.clientX - rect.left) / width) * SIZE,
        y: ((event.clientY - rect.top) / height) * SIZE,
        pressure: pressure
      };
    }

    function lineWidth(point) {
      const base = tool === "eraser" ? size * 2.4 : size;
      return Math.max(1, base * (0.35 + point.pressure));
    }

    function prepare() {
      inkCtx.lineCap = "round";
      inkCtx.lineJoin = "round";
      inkCtx.strokeStyle = color;
      inkCtx.fillStyle = color;
      inkCtx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    }

    function stamp(point) {
      prepare();
      inkCtx.beginPath();
      inkCtx.arc(point.x, point.y, lineWidth(point) / 2, 0, Math.PI * 2);
      inkCtx.fill();
    }

    function segment(from, to) {
      prepare();
      inkCtx.lineWidth = lineWidth(to);
      inkCtx.beginPath();
      inkCtx.moveTo(from.x, from.y);
      inkCtx.lineTo(to.x, to.y);
      inkCtx.stroke();
    }

    function onDown(event) {
      if (event.button != null && event.button !== 0) return;
      event.preventDefault();
      try {
        ink.setPointerCapture(event.pointerId);
      } catch (err) {
        console.info("[gemini-sketch] 无法捕获指针", err);
      }
      drawing = true;
      snapshot();
      last = pointOf(event);
      stamp(last);
      notify();
    }

    function onMove(event) {
      if (!drawing) return;
      event.preventDefault();
      const next = pointOf(event);
      segment(last, next);
      last = next;
    }

    function onUp(event) {
      if (!drawing) return;
      drawing = false;
      last = null;
      inkCtx.globalCompositeOperation = "source-over";
      if (event) event.preventDefault();
    }

    ink.addEventListener("pointerdown", onDown);
    ink.addEventListener("pointermove", onMove);
    ink.addEventListener("pointerup", onUp);
    ink.addEventListener("pointercancel", onUp);

    function exportPng() {
      const flat = document.createElement("canvas");
      flat.width = SIZE;
      flat.height = SIZE;
      const ctx = flat.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.drawImage(bg, 0, 0);
      ctx.drawImage(ink, 0, 0);
      const dataUrl = flat.toDataURL("image/png");
      const parts = dataUrl.split(",");
      const mime = /:(.*?);/.exec(parts[0])[1];
      const binary = atob(parts[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }

    function setBackground(blob) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          snapshot();
          bgCtx.fillStyle = "#ffffff";
          bgCtx.fillRect(0, 0, SIZE, SIZE);
          const scale = Math.min(SIZE / img.width, SIZE / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          bgCtx.drawImage(img, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
          inkCtx.clearRect(0, 0, SIZE, SIZE);
          URL.revokeObjectURL(url);
          notify();
          resolve();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("生成图无法显示。"));
        };
        img.src = url;
      });
    }

    function undoStroke() {
      const shot = undo.pop();
      if (!shot) return false;
      restore(shot);
      return true;
    }

    function clearAll() {
      snapshot();
      bgCtx.fillStyle = "#ffffff";
      bgCtx.fillRect(0, 0, SIZE, SIZE);
      inkCtx.clearRect(0, 0, SIZE, SIZE);
      notify();
    }

    function hasInk() {
      const data = inkCtx.getImageData(0, 0, SIZE, SIZE).data;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 12) return true;
      }
      return false;
    }

    function sample(layer, nx, ny) {
      const source = layer === "ink" ? inkCtx : bgCtx;
      const x = Math.max(0, Math.min(SIZE - 1, Math.round(nx * (SIZE - 1))));
      const y = Math.max(0, Math.min(SIZE - 1, Math.round(ny * (SIZE - 1))));
      const pixel = source.getImageData(x, y, 1, 1).data;
      return [pixel[0], pixel[1], pixel[2], pixel[3]];
    }

    return {
      exportPng: exportPng,
      setBackground: setBackground,
      undo: undoStroke,
      clear: clearAll,
      setTool: (next) => {
        tool = next === "eraser" ? "eraser" : "pen";
        ink.style.cursor = tool === "eraser" ? "cell" : "crosshair";
      },
      setColor: (next) => {
        if (typeof next === "string" && next) color = next;
      },
      setSize: (next) => {
        const n = Number(next);
        if (n >= 1 && n <= 48) size = n;
      },
      canUndo: () => undo.length > 0,
      hasInk: hasInk,
      sample: sample,
      set onChange(fn) {
        onChange = fn;
      }
    };
  }

  GeminiSketch.createBoard = createBoard;
})(globalThis);
