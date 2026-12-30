// Quick headless smoke: load the console, check the first screen, capture a screenshot.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const LOG_DIR = path.join(ROOT, "logs");
mkdirSync(LOG_DIR, { recursive: true });
const CHROME = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = Number(process.env.CDP_PORT || 9345);
const URL_TO_OPEN = process.env.UI_URL || "http://127.0.0.1:5173/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Cdp(ws);
  }
  send(method, params = {}, timeout = 20000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method}: timeout`));
      }, timeout);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function jsonGet(pathname) {
  const res = await fetch(`http://127.0.0.1:${PORT}${pathname}`, { signal: AbortSignal.timeout(8000) });
  return res.json();
}

async function evalValue(cdp, expression, opts = {}) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: Boolean(opts.userGesture),
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result?.value;
}

async function waitFor(label, check, timeout = 15000, interval = 150) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // retry
    }
    await sleep(interval);
  }
  throw new Error(`Timeout waiting for ${label}`);
}

const profile = mkdtempSync(path.join(tmpdir(), "switchproof-smoke-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-popup-blocking",
    "--window-size=1400,1100",
    "about:blank",
  ],
  { stdio: "ignore" },
);

try {
  await waitFor("devtools", async () => {
    try {
      return await jsonGet("/json/version");
    } catch {
      return false;
    }
  });
  const target = await jsonGet("/json/list");
  const page = target.find((t) => t.type === "page");
  const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1100, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Page.navigate", { url: URL_TO_OPEN });
  await waitFor("page root", async () =>
    evalValue(cdp, `Boolean(document.querySelector(".app-shell") && document.querySelector('[data-testid="allow-source"]'))`),
  );
  await sleep(1200);
  const info = await evalValue(
    cdp,
    `({
      title: document.title,
      h1: document.querySelector("h1")?.innerText,
      packs: [...document.querySelectorAll(".pack-card .pack-name")].map((n) => n.textContent),
      height: document.documentElement.scrollHeight,
      overlays: [...document.querySelectorAll("vite-error-overlay")].length,
      bodyText: document.body.innerText.slice(0, 300)
    })`,
  );
  console.log(JSON.stringify(info, null, 2));
  const shot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  writeFileSync(path.join(LOG_DIR, "ui-smoke-home.png"), Buffer.from(shot.data, "base64"));
  const errors = cdp.events
    .filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Runtime.consoleAPICalled" && e.params?.type === "error"))
    .map((e) => JSON.stringify(e.params).slice(0, 400));
  console.log("errors:", errors.length ? errors : "none");
} finally {
  try {
    chrome.kill();
  } catch {
    // ignore
  }
}
