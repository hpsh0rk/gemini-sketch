/*
 * 用仿 Gemini 页面把核心流程跑一遍：
 * 画一笔 → 粘贴草图和提示词 → 点发送 → 等新图 → 铺回画布。
 * 另有一条失败路径：页面不接收粘贴时，不能去点发送。
 */
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const mockUrl = pathToFileURL(path.join(root, "test", "mock-gemini.html")).href;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function boot(page) {
  await page.setViewport({ width: 1400, height: 1000 });
  page.on("pageerror", (err) => console.error("PAGE ERROR", err));
  page.on("console", (msg) => {
    const text = msg.text();
    if (text.includes("gemini-sketch") || msg.type() === "error") {
      console.log("PAGE", msg.type(), text);
    }
  });
  await page.addScriptTag({ path: path.join(root, "src", "bridge.js") });
  await page.addScriptTag({ path: path.join(root, "src", "board.js") });
  await page.addScriptTag({ path: path.join(root, "src", "keys.js") });
  await page.addScriptTag({ path: path.join(root, "src", "overlay.js") });
  await page.evaluate(() => {
    window.__api = GeminiSketch.mount({
      attachWaitMs: 800,
      settleMs: 400,
      replyWaitMs: 15000,
      pollMs: 200
    });
  });
}

async function canvasBox(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector("canvas.ink");
    const rect = canvas.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
}

async function clickSend(page) {
  const point = await page.evaluate(() => {
    const button = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector("button.send");
    const rect = button.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(point.x, point.y);
}

async function waitStatus(page, timeout) {
  const handle = await page.waitForFunction(() => {
    const status = document.querySelector("#gemini-sketch-root")?.shadowRoot?.querySelector(".status")?.textContent || "";
    if (status.includes("已放回") || status.includes("没能") || status.includes("找不到") || status.includes("发送失败")) {
      return status;
    }
    return false;
  }, { timeout });
  return handle.jsonValue();
}

async function runHappy(browser) {
  const page = await browser.newPage();
  try {
    await page.goto(mockUrl, { waitUntil: "load" });
    await boot(page);
    await page.evaluate(() => window.__api.setMode("full"));
    const fullBox = await canvasBox(page);
    assert(fullBox.width > 200 && fullBox.height > 200, "全屏画布太小: " + JSON.stringify(fullBox));
    await page.evaluate(() => window.__api.setMode("dock"));
    const box = await canvasBox(page);
    assert(box.width > 200 && box.height > 200, "画布太小: " + JSON.stringify(box));
    await page.mouse.move(box.x + 30, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 8 });
    await page.mouse.up();
    const drew = await page.evaluate(() => window.__api.board.hasInk());
    assert(drew, "鼠标画完后画布上没有笔迹");

    await clickSend(page);
    const status = await waitStatus(page, 20000);
    assert(status.includes("已放回"), "成功流程没有把图放回画布，状态是：" + status);

    const result = await page.evaluate(() => {
      const pixel = window.__api.board.sample("bg", 0.5, 0.5);
      return {
        pixel,
        ink: window.__api.board.hasInk(),
        sent: window.__sentText || "",
        clicks: window.__sendClicks,
        uploads: window.__uploadClicks,
        paste: window.__pasteHadData,
        thumbs: document.querySelectorAll(".thumbs img").length,
        generated: document.querySelectorAll("model-response img").length
      };
    });
    assert(result.ink === false, "放回底图后笔迹应该清掉，方便接着改");
    assert(result.pixel[0] > 200 && result.pixel[1] < 40 && result.pixel[2] < 40, "画布中心不是生成的红图 " + result.pixel.join(","));
    assert(result.sent.includes("保留主体"), "提示词没有写进输入框：" + result.sent);
    assert(result.clicks === 1, "发送按钮点了 " + result.clicks + " 次");
    assert(result.uploads === 0, "不该去点上传按钮");
    assert(result.paste === true, "粘贴事件里没有图片数据");
    assert(result.thumbs === 1, "输入框里没有出现草图缩略图");
    assert(result.generated === 1, "仿页面没有给出生成图");
    console.log("happy path ok", status);
  } catch (err) {
    await page.screenshot({ path: "/tmp/gemini-sketch-happy.png", fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await page.close();
  }
}

async function runDeaf(browser) {
  const page = await browser.newPage();
  try {
    await page.goto(mockUrl + "#deaf", { waitUntil: "load" });
    await boot(page);
    const box = await canvasBox(page);
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 90, { steps: 4 });
    await page.mouse.up();
    await clickSend(page);
    const status = await waitStatus(page, 15000);
    assert(status.includes("没能把草图放进"), "失败时提示不对：" + status);
    const clicks = await page.evaluate(() => ({
      send: window.__sendClicks,
      upload: window.__uploadClicks,
      generated: document.querySelectorAll("model-response img").length
    }));
    assert(clicks.send === 0, "没放进图片时不应该点发送，实际 " + clicks.send);
    assert(clicks.upload === 0, "失败时不应该点上传");
    assert(clicks.generated === 0, "失败时不应该出现生成图");
    console.log("deaf path ok", status);
  } catch (err) {
    await page.screenshot({ path: "/tmp/gemini-sketch-deaf.png", fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await page.close();
  }
}

async function runEditSync(browser) {
  const page = await browser.newPage();
  try {
    await page.goto(mockUrl + "#edit", { waitUntil: "load" });
    await boot(page);
    await page.waitForFunction(() => document.querySelector("model-response img"), { timeout: 5000 });
    await page.evaluate(() => {
      document.querySelector("#gemini-sketch-root").shadowRoot.querySelector("button.edit").click();
    });
    await page.waitForFunction(() => {
      const host = document.querySelector("#gemini-sketch-root");
      const hidden = getComputedStyle(host).display === "none";
      const editorOpen = document.getElementById("native-editor").hidden === false;
      return hidden && editorOpen && host.dataset.sketchMode === "away";
    }, { timeout: 8000 });
    const opened = await page.evaluate(() => window.__editClicks);
    assert(opened === 1, "没有点到页面上的「编辑图片」，次数 " + opened);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const mid = await page.evaluate(() => {
      const host = document.querySelector("#gemini-sketch-root");
      return {
        mode: host.dataset.sketchMode,
        status: host.shadowRoot.querySelector(".status").textContent || ""
      };
    });
    assert(mid.mode === "away", "编辑器还开着，画板却回来了：" + mid.mode);
    assert(!mid.status.includes("没有出现"), "编辑器开着却报了没出现：" + mid.status);

    await page.evaluate(() => document.getElementById("editor-done").click());
    await page.waitForFunction(() => {
      const status = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector(".status").textContent || "";
      return status.includes("修改已放回");
    }, { timeout: 8000 });
    const after = await page.evaluate(() => {
      const pixel = window.__api.board.sample("bg", 0.5, 0.5);
      const host = document.querySelector("#gemini-sketch-root");
      return {
        pixel,
        mode: host.dataset.sketchMode,
        display: getComputedStyle(host).display
      };
    });
    assert(after.pixel[2] > 200 && after.pixel[0] < 40, "编辑后的蓝图没有回到画布 " + after.pixel.join(","));
    assert(after.mode !== "away" && after.display !== "none", "编辑器关掉后画板没有回来 " + after.mode);

    await page.evaluate(() => document.getElementById("edit-image").click());
    await page.waitForFunction(() => document.querySelector("#gemini-sketch-root").dataset.sketchMode === "away", { timeout: 5000 });
    console.log("edit sync ok");
  } catch (err) {
    await page.screenshot({ path: "/tmp/gemini-sketch-edit.png", fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await page.close();
  }
}

async function runShortcuts(browser) {
  const page = await browser.newPage();
  try {
    await page.goto(mockUrl, { waitUntil: "load" });
    await boot(page);
    const clash = await page.evaluate(() => {
      const result = GeminiSketch.shortcuts.rebind(
        GeminiSketch.shortcuts.cloneDefaults(),
        "pen",
        { code: "KeyE", alt: false, ctrl: false, shift: false, meta: false }
      );
      return result.error;
    });
    assert(clash.includes("橡皮"), "占用的快捷键没有拦住：" + clash);

    await page.keyboard.press("e");
    await page.keyboard.press("b");
    await page.keyboard.press("2");
    const color = await page.evaluate(() => {
      const rootNode = document.querySelector("#gemini-sketch-root").shadowRoot;
      return {
        pen: rootNode.querySelectorAll(".tools button")[0].getAttribute("aria-pressed"),
        eraser: rootNode.querySelectorAll(".tools button")[1].getAttribute("aria-pressed"),
        color: rootNode.querySelector("input[type='color']").value
      };
    });
    assert(color.pen === "true" && color.eraser === "false", "B 没有切回画笔 " + JSON.stringify(color));
    assert(color.color.toLowerCase() === "#c23b22", "数字键 2 没有换成红色 " + color.color);

    await page.evaluate(() => {
      document.querySelector("#gemini-sketch-root").shadowRoot.querySelector("[data-key='pen']").click();
    });
    await page.keyboard.press("q");
    await page.keyboard.press("e");
    await page.keyboard.press("q");
    const rebound = await page.evaluate(() => {
      const rootNode = document.querySelector("#gemini-sketch-root").shadowRoot;
      const pen = rootNode.querySelectorAll(".tools button")[0];
      return { text: pen.textContent, pressed: pen.getAttribute("aria-pressed") };
    });
    assert(rebound.text.includes("Q"), "画笔快捷键没有改成 Q：" + rebound.text);
    assert(rebound.pressed === "true", "Q 没有切回画笔");

    await page.evaluate(() => {
      document.querySelector("#gemini-sketch-root").shadowRoot.querySelector("textarea").focus();
    });
    await page.keyboard.press("e");
    const stayed = await page.evaluate(() => {
      return document.querySelector("#gemini-sketch-root").shadowRoot.querySelectorAll(".tools button")[0].getAttribute("aria-pressed");
    });
    assert(stayed === "true", "在提示词里打字时，E 仍然把工具改成了橡皮");

    await page.evaluate(() => {
      const field = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector("textarea");
      field.blur();
    });
    const box = await canvasBox(page);
    await page.mouse.move(box.x + 24, box.y + 24);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, box.y + 70, { steps: 4 });
    await page.mouse.up();
    assert(await page.evaluate(() => window.__api.board.hasInk()), "撤销前没有笔迹");
    await page.keyboard.down("Control");
    await page.keyboard.press("z");
    await page.keyboard.up("Control");
    assert(await page.evaluate(() => window.__api.board.hasInk()) === false, "Ctrl+Z 没有撤销笔迹");

    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 80, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press("k");
    const cancelled = await page.evaluate(() => {
      const box = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector(".confirm");
      const open = !box.classList.contains("shut");
      [...box.querySelectorAll("button")].find((button) => button.textContent === "取消").click();
      return open && box.classList.contains("shut");
    });
    assert(cancelled, "按 K 没有弹出清空确认，或取消没有关掉");
    assert(await page.evaluate(() => window.__api.board.hasInk()), "取消清空后笔迹不该消失");
    await page.keyboard.press("k");
    await page.evaluate(() => {
      const box = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector(".confirm");
      [...box.querySelectorAll("button")].find((button) => button.textContent === "清空").click();
    });
    const cleared = await page.evaluate(() => ({
      ink: window.__api.board.hasInk(),
      pixel: window.__api.board.sample("bg", 0.5, 0.5)
    }));
    assert(cleared.ink === false, "确认清空后还有笔迹");
    assert(cleared.pixel[0] > 240 && cleared.pixel[1] > 240 && cleared.pixel[2] > 240, "清空后底图不是白的");

    await page.mouse.move(640, 420);
    await page.keyboard.press("c");
    await page.waitForFunction(() => {
      const layer = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector(".wheel-layer");
      return layer && !layer.classList.contains("shut");
    }, { timeout: 3000 });
    const placed = await page.evaluate(() => {
      const rect = document.querySelector("#gemini-sketch-root").shadowRoot.querySelector(".wheel-disc").getBoundingClientRect();
      return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 };
    });
    assert(Math.abs(placed.cx - 640) < 2 && Math.abs(placed.cy - 420) < 2, "轮盘中心不在鼠标上 " + JSON.stringify(placed));
    await page.mouse.move(640 + 84, 420);
    const hovered = await page.evaluate(() => {
      const rootNode = document.querySelector("#gemini-sketch-root").shadowRoot;
      return {
        hex: rootNode.querySelector(".wheel-hex").textContent,
        open: !rootNode.querySelector(".wheel-layer").classList.contains("shut")
      };
    });
    const hoverRed = parseInt(hovered.hex.slice(1, 3), 16);
    const hoverGreen = parseInt(hovered.hex.slice(3, 5), 16);
    assert(hovered.open, "预览颜色时轮盘不该关掉");
    assert(hoverRed > 180 && hoverGreen < 90, "鼠标放在轮盘右侧没有显示红色 " + hovered.hex);
    await page.mouse.click(640 + 84, 420);
    const picked = await page.evaluate(() => {
      const rootNode = document.querySelector("#gemini-sketch-root").shadowRoot;
      return {
        color: rootNode.querySelector("input[type='color']").value,
        shut: rootNode.querySelector(".wheel-layer").classList.contains("shut")
      };
    });
    const red = parseInt(picked.color.slice(1, 3), 16);
    const green = parseInt(picked.color.slice(3, 5), 16);
    assert(picked.shut, "选完颜色后轮盘没有关上");
    assert(red > 180 && green < 90, "轮盘右侧没有选成红色 " + picked.color);
    console.log("shortcuts ok", picked.color);
  } catch (err) {
    await page.screenshot({ path: "/tmp/gemini-sketch-keys.png", fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await page.close();
  }
}

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ["--disable-gpu", "--window-size=1400,1000"]
});

try {
  await runHappy(browser);
  await runDeaf(browser);
  await runEditSync(browser);
  await runShortcuts(browser);
  console.log("core flow passed");
} finally {
  await browser.close();
}
