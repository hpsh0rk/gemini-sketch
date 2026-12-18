/*
 * 画笔、橡皮和颜色的快捷键。
 * 默认：B 画笔，E 橡皮，1 到 6 是六支颜色，C 取色轮盘，⌘/Ctrl+Z 撤销，K 清空。
 * 用户改过的键存在这里的数据结构里，由画板写进浏览器本地存储。
 */
(function (root) {
  const GeminiSketch = root.GeminiSketch || (root.GeminiSketch = {});

  const DEFAULTS = [
    { id: "pen", kind: "tool", tool: "pen", label: "画笔", code: "KeyB" },
    { id: "eraser", kind: "tool", tool: "eraser", label: "橡皮", code: "KeyE" },
    { id: "color-1", kind: "color", color: "#1d1b16", label: "墨色", code: "Digit1" },
    { id: "color-2", kind: "color", color: "#c23b22", label: "红色", code: "Digit2" },
    { id: "color-3", kind: "color", color: "#2f6f4e", label: "绿色", code: "Digit3" },
    { id: "color-4", kind: "color", color: "#2457b2", label: "蓝色", code: "Digit4" },
    { id: "color-5", kind: "color", color: "#e0a106", label: "黄色", code: "Digit5" },
    { id: "color-6", kind: "color", color: "#f4f1ea", label: "纸色", code: "Digit6" },
    { id: "wheel", kind: "action", action: "wheel", label: "取色轮盘", code: "KeyC" },
    { id: "undo", kind: "action", action: "undo", label: "撤销", code: "KeyZ", mod: true },
    { id: "clear", kind: "action", action: "clear", label: "清空", code: "KeyK" }
  ];

  function cloneDefaults() {
    return DEFAULTS.map((item) => Object.assign({ alt: false, ctrl: false, shift: false, meta: false, mod: false }, item));
  }

  function codeLabel(code) {
    if (!code) return "";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    const names = {
      Space: "空格",
      Escape: "Esc",
      Backquote: "`",
      Minus: "-",
      Equal: "=",
      BracketLeft: "[",
      BracketRight: "]",
      Backspace: "退格",
      Delete: "删除",
      Backslash: "\\",
      Semicolon: ";",
      Quote: "'",
      Comma: ",",
      Period: ".",
      Slash: "/",
      ArrowUp: "上",
      ArrowDown: "下",
      ArrowLeft: "左",
      ArrowRight: "右"
    };
    if (names[code]) return names[code];
    if (code.startsWith("Numpad")) return "数字" + code.slice(6);
    return code;
  }

  function formatBinding(binding) {
    if (!binding || !binding.code) return "未设置";
    const parts = [];
    if (binding.mod) parts.push("⌘/Ctrl");
    else {
      if (binding.ctrl) parts.push("Ctrl");
      if (binding.meta) parts.push("⌘");
    }
    if (binding.alt) parts.push("Alt");
    if (binding.shift) parts.push("Shift");
    parts.push(codeLabel(binding.code));
    return parts.join("+");
  }

  function fromEvent(event) {
    const code = event.code;
    if (!code || /^(Control|Shift|Alt|Meta)/.test(code)) return null;
    return {
      code: code,
      alt: !!event.altKey,
      ctrl: !!event.ctrlKey,
      shift: !!event.shiftKey,
      meta: !!event.metaKey
    };
  }

  function sameChord(binding, chord) {
    if (!binding || !chord || !binding.code || !chord.code) return false;
    if (binding.code !== chord.code) return false;
    if (!!binding.alt !== !!chord.alt) return false;
    if (!!binding.shift !== !!chord.shift) return false;
    if (binding.mod) return !!(chord.ctrl || chord.meta);
    return !!binding.ctrl === !!chord.ctrl && !!binding.meta === !!chord.meta;
  }

  function rebind(list, id, chord) {
    const next = list.map((item) => Object.assign({}, item));
    const target = next.find((item) => item.id === id);
    if (!target) return { list: next, error: "没有这项快捷键" };
    if (!chord) return { list: next, error: "这个键不能当作快捷键" };
    const clash = next.find((item) => item.id !== id && sameChord(item, chord));
    if (clash) return { list: next, error: "这个键已经给「" + clash.label + "」了" };
    target.code = chord.code;
    target.alt = !!chord.alt;
    target.ctrl = !!chord.ctrl;
    target.shift = !!chord.shift;
    target.meta = !!chord.meta;
    target.mod = false;
    return { list: next, error: "" };
  }

  function match(list, event) {
    const chord = fromEvent(event);
    if (!chord) return null;
    return list.find((item) => sameChord(item, chord)) || null;
  }

  function setColor(list, id, color) {
    return list.map((item) => item.id === id ? Object.assign({}, item, { color: color }) : Object.assign({}, item));
  }

  function restoreSaved(saved) {
    const defaults = cloneDefaults();
    if (!Array.isArray(saved)) return defaults;
    return defaults.map((item) => {
      const found = saved.find((entry) => entry && entry.id === item.id);
      if (!found || typeof found.code !== "string" || !found.code) return item;
      return Object.assign({}, item, {
        code: found.code,
        alt: !!found.alt,
        ctrl: !!found.ctrl,
        shift: !!found.shift,
        meta: !!found.meta,
        mod: typeof found.mod === "boolean" ? found.mod : item.mod,
        color: typeof found.color === "string" && found.color ? found.color : item.color
      });
    });
  }

  GeminiSketch.shortcuts = {
    cloneDefaults: cloneDefaults,
    formatBinding: formatBinding,
    fromEvent: fromEvent,
    rebind: rebind,
    match: match,
    setColor: setColor,
    restoreSaved: restoreSaved
  };
})(globalThis);
