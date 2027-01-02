// SwitchProof agent-first page - headless browser evidence driver (Chrome DevTools Protocol).
//
// Checks the agent-first page the way the official conformance check does, then drives the
// page's own website_* actions through the runtime's registered action registry:
//   - the Agent view is the default, the runtime boots, all nine website_* actions are
//     registered and offered by the manifest's actions.agentTools;
//   - switching to the Guided console and Proof & limits views keeps the same #agent-app
//     mounted, and a hash deep link opens the right view;
//   - the support pack runs end to end through website_get_status, website_read_desks
//     (refused before consent, then allowed), website_set_mapping (bad value refused, then
//     accepted), website_exclude_record (short reason refused, then accepted),
//     website_restore_record, website_stage_import (stale version refused before any dialog,
//     then TargetSuite's own window), website_finalise_import (refused before it is staged
//     and when stale, declined once in SwitchProof's dialog, then confirmed in SwitchProof's
//     dialog and TargetSuite's own window) and website_notarise_proof (declined once, then
//     sent to the local notary and verified in the browser);
//   - the live React panel, Guided console and Proof view reflect the agent's work, and the
//     downloaded proof report matches the receipts.
//
// This driver calls the registered actions directly (the runtime's model tool loop is
// covered by the official conformance check, conformance/check_site.mjs). It needs the
// built UI on UI_URL (local-site-server.mjs or the public site), desks on 8091/8092 and the
// notary on 8093 (or NOTARY_URL).
//
// Usage:
//   node tools/agent-site-test.mjs
//   UI_URL=http://127.0.0.1:5173/ node tools/agent-site-test.mjs
//   UI_URL=https://loki-msk.github.io/switchproof/ TARGET_ORIGIN=https://switchproof-target.onrender.com \
//     NOTARY_URL=https://switchproof-notary.onrender.com AGENT_LABEL=live node tools/agent-site-test.mjs

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const LOG_DIR = path.join(ROOT, "logs");
const DOWNLOAD_DIR = path.join(LOG_DIR, "downloads");
mkdirSync(DOWNLOAD_DIR, { recursive: true });

const CHROME = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const DEBUG_PORT = Number(process.env.CDP_PORT || 9347);
const UI_URL = process.env.UI_URL || "http://127.0.0.1:8080/switchproof/";
const TARGET_ORIGIN = process.env.TARGET_ORIGIN || "http://127.0.0.1:8092";
const NOTARY_URL = process.env.NOTARY_URL || "http://127.0.0.1:8093";
const OUT_FILE = process.env.AGENT_RESULT || path.join(LOG_DIR, "agent-site-test.json");
const LABEL = process.env.AGENT_LABEL || "local";
const PREFIX = process.env.AGENT_SCREENSHOT_PREFIX || "agent-site";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const EXPECTED_ACTIONS = [
  ["get_status", "read"],
  ["read_desks", "read"],
  ["select_pack", "write"],
  ["set_mapping", "write"],
  ["exclude_record", "write"],
  ["restore_record", "write"],
  ["stage_import", "write"],
  ["finalise_import", "irreversible"],
  ["notarise_proof", "irreversible"],
];
const EXPECTED_APP_TOOLS = EXPECTED_ACTIONS.map(([name]) => name);

// ------------------------------------------------------------------ CDP plumbing

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = [];
    const failPending = (reason) => {
      for (const [, p] of this.pending) p.reject(new Error(`${p.method}: ${reason}`));
      this.pending.clear();
    };
    ws.addEventListener("close", () => failPending("target closed"));
    ws.addEventListener("error", () => failPending("connection error"));
    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${JSON.stringify(msg.error)}`));
        else p.resolve(msg.result);
      } else {
        for (const handler of this.handlers) {
          try {
            handler(msg);
          } catch {
            // ignore handler errors
          }
        }
      }
    });
  }

  static async connect(wsUrl, timeoutMs = 10000) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WebSocket connect timed out")), timeoutMs);
      ws.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      ws.addEventListener(
        "error",
        (e) => {
          clearTimeout(timer);
          reject(new Error(`WebSocket failed: ${e.message || "error"}`));
        },
        { once: true },
      );
    });
    return new Cdp(ws);
  }

  send(method, params = {}, timeoutMs = 120000) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return;
        reject(new Error(`${method}: no reply after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
        method,
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  onEvent(handler) {
    this.handlers.push(handler);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function jsonGet(pathname) {
  const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}${pathname}`, { signal: AbortSignal.timeout(8000) });
  return res.json();
}

async function closeTarget(id) {
  try {
    await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/close/${id}`);
  } catch {
    // ignore
  }
}

async function evalValue(cdp, expression, { awaitPromise = true, userGesture = false } = {}) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture: Boolean(userGesture),
  });
  if (result.exceptionDetails) {
    const detail =
      result.exceptionDetails.exception?.description || result.exceptionDetails.text || "unknown page error";
    throw new Error(`page error: ${detail}`);
  }
  return result.result?.value;
}

async function waitFor(label, check, timeout = 15000, interval = 150) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? ` (last error: ${lastError.message})` : ""}`);
}

// ------------------------------------------------------------------ evidence

const evidence = {
  label: LABEL,
  startedAt: new Date().toISOString(),
  browser: CHROME,
  uiUrl: UI_URL,
  targetOrigin: TARGET_ORIGIN,
  notaryUrl: NOTARY_URL,
  steps: [],
  dialogs: [],
  popups: [],
  screenshots: [],
  reports: [],
  notaryRequests: [],
  consoleErrors: [],
};
let failures = 0;

async function step(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    evidence.steps.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? null });
    console.log(
      `PASS  ${name} (${Date.now() - started} ms)${detail !== undefined && detail !== null ? ` :: ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 260)}` : ""}`,
    );
    return detail;
  } catch (error) {
    failures += 1;
    evidence.steps.push({ name, ok: false, ms: Date.now() - started, error: String(error?.message || error) });
    console.log(`FAIL  ${name} :: ${String(error?.message || error)}`);
    return null;
  }
}

function checkStep(cond, message) {
  if (!cond) throw new Error(message || "Check failed");
}

let chrome = null;
let profileDir = null;
let main = null;
let mainTargetId = null;

function cssString(value) {
  return JSON.stringify(String(value));
}

async function click(selector) {
  return evalValue(
    main,
    `(() => { const el = document.querySelector(${cssString(selector)}); if (!el) return false; el.click(); return true; })()`,
    { userGesture: true },
  );
}

async function waitSelector(selector, timeout = 15000) {
  return waitFor(`element ${selector}`, async () =>
    evalValue(main, `Boolean(document.querySelector(${cssString(selector)}))`),
  timeout);
}

async function waitGone(selector, timeout = 15000) {
  return waitFor(`removed ${selector}`, async () =>
    evalValue(main, `!document.querySelector(${cssString(selector)})`),
  timeout);
}

async function waitText(selector, needle, timeout = 15000) {
  return waitFor(`text ${needle} in ${selector}`, async () =>
    evalValue(
      main,
      `(() => { const el = document.querySelector(${cssString(selector)}); return Boolean(el && el.innerText.includes(${cssString(needle)})); })()`,
    ),
  timeout);
}

async function screenshot(name, { fullPage = false } = {}) {
  if (fullPage) {
    await evalValue(main, "window.scrollTo(0, 0)");
    await sleep(300);
  }
  let params = { format: "png", captureBeyondViewport: fullPage };
  if (fullPage) {
    const metrics = await main.send("Page.getLayoutMetrics");
    const width = Math.min(1400, Math.ceil(metrics.cssContentSize.width));
    const height = Math.min(14000, Math.ceil(metrics.cssContentSize.height));
    params = { ...params, clip: { x: 0, y: 0, width, height, scale: 1 } };
  }
  const shot = await main.send("Page.captureScreenshot", params);
  const file = path.join(LOG_DIR, name);
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  evidence.screenshots.push(path.basename(file));
  return file;
}

async function pageCall(name, args = {}) {
  return evalValue(main, `window.__spTest.call(${JSON.stringify(name)}, ${JSON.stringify(args)})`);
}

async function startCall(name, args = {}) {
  return evalValue(main, `window.__spTest.start(${JSON.stringify(name)}, ${JSON.stringify(args)})`);
}

async function lastCall() {
  return evalValue(main, "window.__spTest.last()");
}

async function status() {
  const out = await pageCall("get_status", {});
  const result = out?.receipt?.result;
  checkStep(result?.ok === true, `get_status failed: ${JSON.stringify(out).slice(0, 300)}`);
  return result;
}

// ------------------------------------------------------------------ popups and dialogs

async function bridgePopups() {
  const list = await jsonGet("/json/list");
  return list.filter(
    (t) =>
      t.type === "page" &&
      t.id !== mainTargetId &&
      t.url.startsWith(TARGET_ORIGIN) &&
      /\/bridge\/action-bridge\.html/.test(t.url) &&
      t.webSocketDebuggerUrl,
  );
}

async function waitForPopup(timeout = 15000) {
  const info = await waitFor("TargetSuite popup", async () => {
    const list = await bridgePopups();
    return list[0];
  }, timeout, 120);
  const popup = await Cdp.connect(info.webSocketDebuggerUrl);
  await popup.send("Runtime.enable");
  await waitFor(
    "TargetSuite confirmation controls",
    async () =>
      evalValue(
        popup,
        `Boolean(document.querySelector('[data-testid="target-confirm"]') || document.querySelector('[data-testid="target-cancel"]'))`,
      ),
    20000,
    120,
  );
  return { info, popup };
}

async function closePopup({ info, popup }) {
  try {
    popup?.close();
  } catch {
    // ignore
  }
  if (info?.id) await closeTarget(info.id);
  await sleep(500);
}

/**
 * The runtime asks for the partner's own window in the chat (runtime/ui.js): a bot card
 * ".ns-action-window" with an "Open ..." button and a Cancel button. It replaces the
 * transport's generic dialog whenever the chat is mounted, so the agent path uses it.
 */
async function waitActionPrompt() {
  const prompt = await waitFor("runtime action-window card in the chat", async () =>
    evalValue(
      main,
      `(() => {
        const cards = [...document.querySelectorAll("#ns-msgs .ns-action-window")].filter((el) => el.querySelector('[data-d="open"]'));
        const el = cards[cards.length - 1];
        if (!el) return null;
        return {
          text: el.innerText,
          title: el.querySelector(".ns-consent-title")?.innerText || "",
          sub: el.querySelector(".ns-consent-sub")?.innerText || "",
          openLabel: el.querySelector('[data-d="open"]')?.innerText || "",
          hasCancel: Boolean(el.querySelector('[data-d="cancel"]')),
        };
      })()`,
    ),
    15000,
    120);
  return prompt;
}

async function openActionWindowFromChat() {
  await evalValue(
    main,
    `(() => {
      const cards = [...document.querySelectorAll("#ns-msgs .ns-action-window")].filter((el) => el.querySelector('[data-d="open"]'));
      cards[cards.length - 1]?.querySelector('[data-d="open"]')?.click();
    })()`,
    { userGesture: true },
  );
}

async function confirmInTargetSuite(actionLabel, expectedAfter) {
  const prompt = await waitActionPrompt();
  checkStep(/will open its own window/.test(prompt.text) && /TargetSuite/.test(prompt.text), `Unexpected chat prompt: ${prompt.text.slice(0, 220)}`);
  checkStep(/^Open /.test(prompt.openLabel) && prompt.hasCancel, `Unexpected chat prompt buttons: open="${prompt.openLabel}" cancel=${prompt.hasCancel}`);
  await openActionWindowFromChat();
  const { info, popup } = await waitForPopup();
  const before = await evalValue(popup, "document.body.innerText");
  const buttonLabel = await evalValue(popup, `document.querySelector('[data-testid="target-confirm"]')?.innerText`);
  checkStep(new RegExp(actionLabel).test(buttonLabel || ""), `Unexpected TargetSuite confirm label: ${buttonLabel}`);
  await evalValue(popup, `document.querySelector('[data-testid="target-confirm"]').click()`, { userGesture: true });
  await waitFor("TargetSuite confirmation text", async () => {
    const text = await evalValue(popup, "document.body.innerText");
    return text.includes(expectedAfter);
  }, 12000, 120);
  const after = await evalValue(popup, "document.body.innerText");
  await closePopup({ info, popup });
  return { prompt, buttonLabel, before, after };
}

async function readReviewDialog() {
  return waitFor("SwitchProof review dialog", async () =>
    evalValue(
      main,
      `(() => {
        const d = document.querySelector("dialog.assistant-review");
        if (!d) return null;
        return {
          open: d.open,
          title: d.querySelector("h2")?.innerText || "",
          sentence: d.querySelector("p")?.innerText || "",
          terms: [...d.querySelectorAll("dl dt")].map((n) => n.textContent || ""),
          values: [...d.querySelectorAll("dl dd")].map((n) => n.textContent || ""),
          technical: d.querySelector("details pre")?.textContent || "",
          buttons: [...d.querySelectorAll("button")].map((n) => ({ label: n.innerText, decline: n.classList.contains("assistant-decline") })),
          activeId: document.activeElement?.id || "",
        };
      })()`,
    ),
  15000,
  120);
}

async function waitDialogClosed() {
  return waitFor("review dialog closed", async () =>
    evalValue(main, `!document.querySelector("dialog.assistant-review")`),
  8000, 100);
}

function waitForReportFile(prefix, timeout = 10000) {
  return waitFor(`report file ${prefix}`, async () => {
    const files = readdirSync(DOWNLOAD_DIR).filter((f) => f.startsWith(prefix) && f.endsWith(".json"));
    if (!files.length) return null;
    const file = path.join(DOWNLOAD_DIR, files.sort().at(-1));
    const text = readFileSync(file, "utf8");
    return text.trim().endsWith("}") ? { file, report: JSON.parse(text) } : null;
  }, timeout, 200);
}

// ------------------------------------------------------------------ main

async function run() {
  checkStep(existsSync(CHROME), `Browser not found at ${CHROME}`);
  for (const file of readdirSync(DOWNLOAD_DIR)) {
    if (file.endsWith(".json") || file.endsWith(".crdownload")) rmSync(path.join(DOWNLOAD_DIR, file), { force: true });
  }
  profileDir = mkdtempSync(path.join(tmpdir(), "switchproof-agent-profile-"));
  const args = [
    "--headless=new",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-popup-blocking",
    "--disable-features=Translate,msEdgeTranslate",
    "--window-size=1400,1100",
    "about:blank",
  ];
  chrome = spawn(CHROME, args, { stdio: "ignore" });

  await waitFor("Chrome DevTools endpoint", async () => {
    try {
      const version = await jsonGet("/json/version");
      evidence.browserVersion = version.Browser;
      return true;
    } catch {
      return false;
    }
  }, 20000, 250);

  const list = await jsonGet("/json/list");
  const page = list.find((t) => t.type === "page");
  mainTargetId = page.id;
  main = await Cdp.connect(page.webSocketDebuggerUrl);
  await main.send("Runtime.enable");
  await main.send("Page.enable");
  await main.send("Network.enable");
  await main.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1100, deviceScaleFactor: 1, mobile: false });
  main.onEvent((msg) => {
    if (msg.method === "Network.requestWillBeSent") {
      const url = String(msg.params?.request?.url || "");
      const method = String(msg.params?.request?.method || "");
      if (method !== "OPTIONS" && (url.includes("/api/notarise") || url.includes("/api/public-key"))) {
        evidence.notaryRequests.push(url);
      }
    }
    if (msg.method === "Runtime.exceptionThrown") {
      evidence.consoleErrors.push(String(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text).slice(0, 600));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      evidence.consoleErrors.push((msg.params?.args || []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 600));
    }
  });
  await main.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DOWNLOAD_DIR, eventsEnabled: true }).catch(() => {});
  await main.send("Page.navigate", { url: UI_URL });
  await waitSelector(".app-shell", 20000);
  await waitSelector('[data-testid="allow-source"]');

  // ------------------------------------------------------------------ agent home

  await step("agent home: runtime boots and registers the nine website actions", async () => {
    const result = await waitFor("runtime engine", async () =>
      evalValue(
        main,
        `(() => {
          const engine = window.__nsweb?.engine;
          if (!engine || !engine.top) return null;
          window.__spTest = {
            entry(name) {
              const top = engine.top;
              return [...engine.actions.entries.values()].find((e) => e.name === name && e.base === top.base && e.network === top.network.name);
            },
            catalog() {
              return engine.actions.catalog({ base: engine.top.base, network: engine.top.network.name }).map((a) => ({ name: a.name, effect: a.effect, availability: a.availability }));
            },
            start(name, args) {
              window.__spLast = this.call(name, args);
              return "started";
            },
            last() {
              return window.__spLast;
            },
            async call(name, args) {
              const entry = this.entry(name);
              if (!entry) return { error: "no entry " + name, stage: "entry" };
              let plan;
              try {
                plan = engine.actions.prepare({ kind: "action", action: entry.ref, arguments: args || {} });
              } catch (e) {
                return { error: String(e && e.message || e), stage: "prepare" };
              }
              const confirm = entry.effect === "irreversible" ? (items) => engine.askVisitor(() => engine.onActionConfirm(items)) : async () => true;
              try {
                const receipts = await engine.actions.execute(plan, confirm, "agent-site-test-" + Math.random().toString(36).slice(2));
                if (receipts === null) return { cancelled: true };
                return { receipt: receipts[0] };
              } catch (e) {
                return { error: String(e && e.message || e), stage: "confirm" };
              }
            },
          };
          return { catalog: window.__spTest.catalog(), top: { base: engine.top.base, network: engine.top.network.name }, manifestTools: engine.top.manifest?.actions?.agentTools || null };
        })()`,
      ),
    45000,
    250);
    evidence.registered = result;
    checkStep(result.catalog.length === 9, `Expected 9 registered website actions, got ${result.catalog.length}`);
    for (const [name, effect] of EXPECTED_ACTIONS) {
      const found = result.catalog.find((a) => a.name === name);
      checkStep(found, `Missing action ${name}`);
      checkStep(found.effect === effect, `Action ${name} effect ${found.effect}, expected ${effect}`);
    }
    checkStep(Array.isArray(result.manifestTools), "Manifest actions.agentTools missing");
    checkStep(
      JSON.stringify([...result.manifestTools].sort()) === JSON.stringify([...EXPECTED_APP_TOOLS].sort()),
      `Manifest agentTools mismatch: ${result.manifestTools.join(",")}`,
    );
    return { actions: result.catalog.map((a) => `${a.name}:${a.effect}:${a.availability}`), base: result.top.base };
  });

  await step("agent home: default view is the Agent with the chat mounted and status reported", async () => {
    const home = await evalValue(
      main,
      `(() => {
        const visible = (el) => Boolean(el && el.getClientRects().length > 0);
        window.__agentAppRef = document.querySelector("#agent-app");
        const links = [...document.querySelectorAll('.agent-side .partner-link-list a')].map((a) => a.getAttribute("href"));
        return {
          hash: location.hash,
          title: document.title,
          h1: document.querySelector(".agent-hero h1")?.innerText.replace(/\\n/g, " "),
          agentVisible: visible(document.querySelector("#top")),
          consoleVisible: visible(document.querySelector("#console")),
          proofVisible: visible(document.querySelector("#proof")),
          appVisible: visible(document.querySelector("#agent-app")),
          appComposed: document.querySelector("#agent-app")?.classList.contains("ns-composed-app") || false,
          status: document.querySelector("#assistant-status")?.innerText || "",
          chatInput: Boolean(document.querySelector("#ns-input")),
          actionStatus: document.querySelector(".ns-action-status")?.textContent || "",
          partnerLinks: links,
          badges: [...document.querySelectorAll(".agent-hero .hero-badge")].map((n) => n.innerText),
          overlays: document.querySelectorAll("vite-error-overlay").length,
        };
      })()`,
    );
    evidence.home = home;
    checkStep(home.agentVisible, "Agent view is not visible on load");
    checkStep(!home.consoleVisible && !home.proofVisible, "Console or Proof view should be hidden on load");
    checkStep(/Ask\. Check\. Prove\./.test(home.h1 || ""), `Unexpected hero heading: ${home.h1}`);
    checkStep(home.appVisible && home.chatInput, "Assistant chat is not mounted/visible in the Agent view");
    checkStep(/needs your AI provider key/.test(home.status), `Unexpected assistant status: ${home.status}`);
    checkStep(!/could not load/i.test(home.status), "Assistant reported a load failure");
    checkStep(/9 website actions connected/.test(home.actionStatus), `Action status line unexpected: ${home.actionStatus.slice(0, 120)}`);
    checkStep(
      /You confirm actions that cannot be undone before they run\./.test(home.actionStatus),
      `Action status should say only irreversible actions ask first: ${home.actionStatus.slice(0, 260)}`,
    );
    checkStep(
      /finalise import \(asks you first\)/.test(home.actionStatus) && /notarise proof \(asks you first\)/.test(home.actionStatus),
      `Irreversible actions are not marked as asking first: ${home.actionStatus.slice(0, 320)}`,
    );
    checkStep(home.partnerLinks.length === 2, `Expected 2 partner links on the agent home, got ${home.partnerLinks.length}`);
    checkStep(home.partnerLinks.some((h) => /\/sourcesuite-source$/.test(h || "")), "SourceSuite partner link missing");
    checkStep(home.partnerLinks.some((h) => /\/targetsuite-target$/.test(h || "")), "TargetSuite partner link missing");
    checkStep(home.overlays === 0, "Vite error overlay present");
    const file = await screenshot(`${PREFIX}-home.png`);
    return { ...home, screenshot: path.basename(file) };
  });

  await step("views: tabs switch Agent, Guided console and Proof; the same chat stays mounted", async () => {
    await click('[data-testid="nav-console"]');
    await waitFor("console view visible", async () =>
      evalValue(main, `(() => { const c = document.querySelector("#console"); const a = document.querySelector("#top"); return Boolean(c && c.getClientRects().length > 0 && !a.getClientRects().length); })()`),
    );
    const consoleState = await evalValue(
      main,
      `({
        hash: location.hash,
        sameApp: window.__agentAppRef === document.querySelector("#agent-app"),
        packs: document.querySelectorAll(".pack-card").length,
        consoleIntro: document.querySelector(".console-intro h2")?.innerText,
        activeTab: document.querySelector(".view-tab.active")?.innerText,
      })`,
    );
    checkStep(consoleState.hash === "#console", `Hash after opening console: ${consoleState.hash}`);
    checkStep(consoleState.sameApp, "#agent-app was replaced when switching to the console");
    checkStep(consoleState.packs === 5, "Console pack picker does not show five packs");
    checkStep(consoleState.activeTab === "Guided console", `Active tab: ${consoleState.activeTab}`);

    await click('[data-testid="nav-proof"]');
    await waitFor("proof view visible", async () =>
      evalValue(main, `(() => { const p = document.querySelector("#proof"); return Boolean(p && p.getClientRects().length > 0); })()`),
    );
    const proofState = await evalValue(
      main,
      `({
        hash: location.hash,
        sameApp: window.__agentAppRef === document.querySelector("#agent-app"),
        empty: document.querySelector(".proof-empty h3")?.innerText || "",
        consoleVisible: Boolean(document.querySelector("#console")?.getClientRects().length),
        howItWorks: Boolean(document.querySelector("#how-it-works")),
        activeTab: document.querySelector(".view-tab.active")?.innerText,
      })`,
    );
    checkStep(proofState.hash === "#proof", `Hash after opening proof: ${proofState.hash}`);
    checkStep(proofState.sameApp, "#agent-app was replaced when switching to Proof");
    checkStep(!proofState.consoleVisible, "Console still visible on Proof view");
    checkStep(/No finalised run yet/.test(proofState.empty), `Unexpected empty proof state: ${proofState.empty}`);
    checkStep(proofState.activeTab === "Proof & limits", `Active tab: ${proofState.activeTab}`);

    await click('[data-testid="nav-agent"]');
    await waitFor("agent view visible again", async () =>
      evalValue(main, `Boolean(document.querySelector("#top")?.getClientRects().length)`),
    );
    const back = await evalValue(
      main,
      `({ hash: location.hash, sameApp: window.__agentAppRef === document.querySelector("#agent-app"), appVisible: Boolean(document.querySelector("#agent-app")?.getClientRects().length) })`,
    );
    checkStep(back.hash === "#agent", `Hash after returning to agent: ${back.hash}`);
    checkStep(back.sameApp && back.appVisible, "Assistant chat did not survive the view round trip");
    return { console: consoleState, proof: proofState, back };
  });

  // ------------------------------------------------------------------ agent actions

  await step("agent: get_status reports a fresh support run and the links to both partner desks", async () => {
    const s = await status();
    checkStep(s.packId === "support" && s.batchId === "SUP-001", `Unexpected active pack: ${s.packId}`);
    checkStep(s.phase === "needs-read", `Unexpected initial phase: ${s.phase}`);
    checkStep(Number.isInteger(s.version) && s.version === s.expectedVersion, "version/expectedVersion missing");
    checkStep(s.packs.length === 5, "Expected five packs in status");
    checkStep(s.consent.sourceSuite === false && s.consent.targetSuite === false, "Consent should start off");
    checkStep(s.partnerLinks?.length === 2, "Partner links missing from status");
    checkStep(s.partnerLinks.some((l) => /\/sourcesuite-source$/.test(l.href)), "SourceSuite link missing from status");
    checkStep(s.partnerLinks.some((l) => /\/targetsuite-target$/.test(l.href)), "TargetSuite link missing from status");
    checkStep(/Guided console/.test(s.noKeyPath || ""), "noKeyPath missing");
    return { phase: s.phase, version: s.version, packs: s.packs.map((p) => `${p.packId}:${p.phase}`), partnerLinks: s.partnerLinks.map((l) => l.href) };
  });

  await step("agent: read_desks is refused before desk permissions, without contacting either desk", async () => {
    const before = await status();
    const out = await pageCall("read_desks", {});
    const result = out?.receipt?.result;
    checkStep(result && result.ok === false && result.field === "consent", `Expected a consent refusal, got ${JSON.stringify(out).slice(0, 300)}`);
    const after = await status();
    checkStep(after.phase === "needs-read", `Phase changed after refused read: ${after.phase}`);
    checkStep(after.version === before.version, "A refused read should not change the page version");
    return { reason: result.reason };
  });

  await step("agent: permissions given in the page animate the agent's desk permissions", async () => {
    await click('[data-testid="allow-source"]');
    await waitSelector('[data-testid="revoke-source"]');
    const partial = await status();
    checkStep(partial.consent.sourceSuite === true && partial.consent.targetSuite === false, "Source permission not reflected in status");
    const partialRead = await pageCall("read_desks", {});
    checkStep(partialRead?.receipt?.result?.field === "consent", "read_desks should still refuse with only one permission");
    await click('[data-testid="allow-target"]');
    await waitSelector('[data-testid="revoke-target"]');
    const both = await status();
    checkStep(both.consent.sourceSuite === true && both.consent.targetSuite === true, "Both permissions not reflected in status");
    checkStep(both.version > partial.version, "Granting permissions should bump the page version");
    return { partialVersion: partial.version, version: both.version };
  });

  let version = 0;
  await step("agent: read_desks reads the synthetic batch and rules and reports the value that needs a decision", async () => {
    const out = await pageCall("read_desks", {});
    const result = out?.receipt?.result;
    evidence.readReceipt = result;
    checkStep(result?.ok === true, `read_desks failed: ${JSON.stringify(out).slice(0, 400)}`);
    const s = await status();
    checkStep(s.phase === "needs-mapping", `Expected needs-mapping, got ${s.phase}`);
    checkStep(Array.isArray(s.active.needsMapping) && s.active.needsMapping.length === 1, `Expected one unmapped value, got ${JSON.stringify(s.active.needsMapping)}`);
    const pending = s.active.needsMapping[0];
    checkStep(pending.value === "Pending - Customer", `Unexpected unmapped value: ${pending.value}`);
    checkStep(Array.isArray(pending.options) && pending.options.includes("pending"), `Destination options missing 'pending': ${JSON.stringify(pending.options)}`);
    checkStep(s.active.validation.verified === false && s.active.validation.exceptions.length >= 1, "Expected open exceptions after the read");
    checkStep(s.active.needsMapping[0].recordIds.length >= 1, "Unmapped value should name the records it blocks");
    version = s.version;
    return { phase: s.phase, needsMapping: s.active.needsMapping, validation: s.active.validation, version };
  });

  await step("agent: finalise_import is refused before anything is staged (no dialog opens)", async () => {
    const s = await status();
    const out = await pageCall("finalise_import", { expectedVersion: s.version });
    checkStep(typeof out?.error === "string" && out.stage === "confirm", `Expected the page check to refuse before confirmation, got ${JSON.stringify(out).slice(0, 300)}`);
    checkStep(/Nothing staged|No mapped batch|Validation has not passed|No batch/i.test(out.error), `Unexpected refusal: ${out.error}`);
    const dialogOpen = await evalValue(main, `Boolean(document.querySelector("dialog.assistant-review"))`);
    checkStep(!dialogOpen, "A confirmation dialog opened for an action that cannot run");
    const after = await status();
    checkStep(after.version === s.version && !after.active.finalisedCurrent, "State changed after the refused finalise");
    return { refusal: out.error };
  });

  await step("agent: set_mapping refuses a destination value the rules do not allow", async () => {
    const before = await status();
    const out = await pageCall("set_mapping", { value: "Pending - Customer", targetValue: "Stage 1 check" });
    const result = out?.receipt?.result;
    checkStep(result && result.ok === false, `Expected an invalid-target refusal, got ${JSON.stringify(out).slice(0, 300)}`);
    checkStep(result.field === "targetValue", `Unexpected refusal field: ${result.field}`);
    const after = await status();
    checkStep(after.phase === "needs-mapping", `Phase after refused mapping: ${after.phase}`);
    checkStep(after.active.mapping?.["Pending - Customer"] == null, `Mapping should be unchanged after refusal: ${JSON.stringify(after.active.mapping)}`);
    checkStep(after.active.mappingVersion === before.active.mappingVersion, "A refused mapping should not bump the mapping version");
    checkStep(after.version === before.version, "A refused mapping should not bump the page version");
    return { reason: result.reason.slice(0, 200) };
  });

  await step("agent: set_mapping accepts the visitor's choice and surfaces the named exception", async () => {
    const out = await pageCall("set_mapping", { value: "Pending - Customer", targetValue: "pending" });
    const result = out?.receipt?.result;
    checkStep(result?.ok === true, `set_mapping failed: ${JSON.stringify(out).slice(0, 400)}`);
    checkStep(result.mappingVersion === 2, `Expected mapping version 2, got ${result.mappingVersion}`);
    const s = await status();
    checkStep(s.phase === "needs-exceptions", `Expected needs-exceptions, got ${s.phase}`);
    checkStep(s.active.needsMapping.length === 0, "No unmapped values should remain");
    checkStep(s.active.validation.exceptions.length === 1, `Expected one open exception, got ${s.active.validation.exceptions.length}`);
    checkStep(s.active.validation.exceptions[0].key === "tickets:T-1003", `Unexpected exception key: ${s.active.validation.exceptions[0].key}`);
    version = s.version;
    return { mappingVersion: s.mappingVersion, exception: s.active.validation.exceptions[0], version };
  });

  await step("agent: exclude_record refuses a missing reason", async () => {
    const schema = await pageCall("exclude_record", { key: "tickets:T-1003", reason: "no" });
    checkStep(schema?.stage === "prepare" && /reason/.test(schema.error || ""), `Schema should reject a 2-character reason: ${JSON.stringify(schema).slice(0, 200)}`);
    const short = await pageCall("exclude_record", { key: "tickets:T-1003", reason: "  " });
    checkStep(short?.stage === "prepare", `Schema should reject a 2-space reason: ${JSON.stringify(short).slice(0, 200)}`);
    // "  a" has three characters for the schema but only one after trimming, so the page check refuses it.
    const blank = await pageCall("exclude_record", { key: "tickets:T-1003", reason: "  a" });
    const result = blank?.receipt?.result;
    checkStep(result && result.ok === false && result.field === "reason", `Expected a reason refusal from the page check, got ${JSON.stringify(blank).slice(0, 300)}`);
    const s = await status();
    checkStep(s.phase === "needs-exceptions" && s.active.exclusions.length === 0, "No exclusion should be recorded");
    return { schema: schema.error, blank: result.reason };
  });

  await step("agent: exclude_record records the visitor's reason, restore_record brings it back, excluding again cleans the plan", async () => {
    const excluded = await pageCall("exclude_record", { key: "tickets:T-1003", reason: "Attachment content missing in source - migrate after restoring the file" });
    const r1 = excluded?.receipt?.result;
    checkStep(r1?.ok === true, `exclude_record failed: ${JSON.stringify(excluded).slice(0, 400)}`);
    let s = await status();
    checkStep(s.phase === "ready-to-stage", `Expected ready-to-stage after exclusion, got ${s.phase}`);
    checkStep(s.active.validation.verified === true && s.active.validation.exceptions.length === 0, "Validation should pass with the named exclusion");
    checkStep(s.active.validation.counts.verified === 6 && s.active.validation.counts.total === 6, `Unexpected counts: ${JSON.stringify(s.active.validation.counts)}`);
    checkStep(s.active.exclusions.length === 1 && s.active.exclusions[0].key === "tickets:T-1003", "Exclusion not recorded in status");

    const restored = await pageCall("restore_record", { key: "tickets:T-1003" });
    checkStep(restored?.receipt?.result?.ok === true, `restore_record failed: ${JSON.stringify(restored).slice(0, 300)}`);
    s = await status();
    checkStep(s.phase === "needs-exceptions" && s.active.exclusions.length === 0, `Record was not restored (phase ${s.phase}, exclusions ${JSON.stringify(s.active.exclusions)})`);

    const again = await pageCall("exclude_record", { key: "tickets:T-1003", reason: "Attachment content missing in source - migrate after restoring the file" });
    checkStep(again?.receipt?.result?.ok === true, `second exclude_record failed: ${JSON.stringify(again).slice(0, 300)}`);
    s = await status();
    version = s.version;
    checkStep(s.phase === "ready-to-stage" && s.active.validation.verified === true, "Plan not clean after excluding again");
    return { phase: s.phase, excluded: s.active.exclusions, counts: s.active.validation.counts, version };
  });

  await step("agent live view: the RunSummary panel reflects the agent's progress without a reload", async () => {
    await waitFor("run summary progress", async () =>
      evalValue(main, `(() => { const r = document.querySelector(".run-summary"); return Boolean(r && r.innerText.includes("Ready to stage")); })()`),
    6000, 120);
    const summary = await evalValue(
      main,
      `(() => {
        const r = document.querySelector(".run-summary");
        return {
          heading: r.querySelector("h2")?.innerText.replace(/\\n/g, " "),
          pill: r.querySelector(".pill")?.innerText,
          steps: [...r.querySelectorAll(".run-steps li")].map((li) => ({ label: li.innerText.trim(), done: li.classList.contains("done") })),
          facts: Object.fromEntries([...r.querySelectorAll(".run-facts > div")].map((d) => [d.querySelector("dt")?.textContent.trim(), d.querySelector("dd")?.textContent.trim()])),
          next: r.querySelector(".run-next p:last-child")?.innerText,
        };
      })()`,
    );
    evidence.summaryReady = summary;
    checkStep(/Support desk/.test(summary.heading) && /SUP-001/.test(summary.heading), `Run summary heading: ${summary.heading}`);
    checkStep(/Ready to stage/.test(summary.pill || ""), `Run summary pill: ${summary.pill}`);
    const done = Object.fromEntries(summary.steps.map((s) => [s.label, s.done]));
    checkStep(done["Read desks"] && done["Map values"] && done["Resolve exceptions"], `Steps not marked done: ${JSON.stringify(done)}`);
    checkStep(!done["Stage on TargetSuite"] && !done["Finalise"], "Stage/finalise should not be done yet");
    checkStep(summary.facts["Records in plan"] === "6" && summary.facts["Verified"] === "6", `Facts: ${JSON.stringify(summary.facts)}`);
    checkStep(summary.facts["Excluded with reasons"] === "1" && summary.facts["Open exceptions"] === "0", `Facts: ${JSON.stringify(summary.facts)}`);
    return summary;
  });

  await step("agent: stage_import refuses a stale expectedVersion before any window", async () => {
    const s = await status();
    const out = await pageCall("stage_import", { expectedVersion: s.version - 1 });
    const result = out?.receipt?.result;
    checkStep(result && result.ok === false && result.field === "expectedVersion", `Expected stale-version refusal, got ${JSON.stringify(out).slice(0, 300)}`);
    checkStep(result.version === s.version, "Refusal should report the current version");
    const promptOrPopup = await evalValue(
      main,
      `Boolean(document.querySelector("dialog.assistant-review, dialog.sp-window-dialog, #ns-msgs .ns-action-window [data-d='open']")) || ${JSON.stringify(await bridgePopups().then((p) => p.length))} > 0`,
    );
    checkStep(!promptOrPopup, "A window or prompt opened despite the stale version");
    checkStep((await status()).active.stagedCurrent === false, "Stale call must not stage anything");
    return { refusal: result.reason };
  });

  await step("agent: stage_import opens TargetSuite's own window and returns the staging receipt", async () => {
    const s = await status();
    await startCall("stage_import", { expectedVersion: s.version });
    const confirmed = await confirmInTargetSuite("Stage ", "Staged on TargetSuite");
    checkStep(confirmed.before.includes("Support desk") || confirmed.before.includes("support"), "TargetSuite stage window does not name the pack");
    evidence.popups.push({
      actionLabel: "stage",
      promptText: confirmed.prompt.text,
      confirmLabel: confirmed.buttonLabel,
      before: confirmed.before.slice(0, 1100),
      after: confirmed.after.slice(0, 900),
    });
    const out = await lastCall();
    const result = out?.receipt?.result;
    evidence.stageReceipt = result;
    checkStep(result?.ok === true, `stage_import failed: ${JSON.stringify(out).slice(0, 500)}`);
    checkStep(result.stagedCount === 6 && result.mappingVersion === 2, `Unexpected stage receipt: ${JSON.stringify(result).slice(0, 300)}`);
    checkStep(typeof result.stagedDigest === "string" && result.stagedDigest.length === 64, "Staged digest missing");
    const afterStatus = await status();
    checkStep(afterStatus.active.stagedCurrent === true && afterStatus.active.verificationOk === true, "Status does not show a current verified staging");
    checkStep(afterStatus.phase === "staged", `Expected staged, got ${afterStatus.phase}`);
    version = afterStatus.version;
    await waitFor("run summary staged", async () =>
      evalValue(main, `(() => { const r = document.querySelector(".run-summary"); return Boolean(r && r.innerText.includes("Staged") && [...r.querySelectorAll(".run-steps li")].find((li) => li.innerText.includes("Stage on TargetSuite"))?.classList.contains("done")); })()`),
    6000, 120);
    const file = await screenshot(`${PREFIX}-staged.png`, { fullPage: true });
    return { stagedCount: result.stagedCount, stagedDigest: result.stagedDigest, version, screenshot: path.basename(file) };
  });

  await step("agent: finalise_import refuses a stale expectedVersion before the review dialog opens", async () => {
    const s = await status();
    const out = await pageCall("finalise_import", { expectedVersion: s.version - 1 });
    checkStep(typeof out?.error === "string" && out.stage === "confirm", `Expected pre-dialog refusal, got ${JSON.stringify(out).slice(0, 300)}`);
    checkStep(/page changed since version/i.test(out.error), `Unexpected refusal: ${out.error}`);
    checkStep(!(await evalValue(main, `Boolean(document.querySelector("dialog.assistant-review"))`)), "Review dialog opened for a stale version");
    const after = await status();
    checkStep(after.version === s.version && after.active.finalisedCurrent === false, "State changed after stale finalise refusal");
    return { refusal: out.error };
  });

  await step("agent: finalise_import shows SwitchProof's dialog with readable details; Don't finalise sends nothing", async () => {
    version = (await status()).version;
    await startCall("finalise_import", { expectedVersion: version });
    const dialog = await readReviewDialog();
    evidence.dialogs.push({ action: "finalise_import", outcome: "declined", ...dialog });
    checkStep(dialog.open, "Review dialog is not open");
    checkStep(dialog.title === "Finalise this staged batch on TargetSuite?", `Unexpected dialog title: ${dialog.title}`);
    checkStep(/TargetSuite opens its own window/.test(dialog.sentence), `Unexpected dialog sentence: ${dialog.sentence}`);
    checkStep(dialog.activeId === "assistant-review-title", `Focus should start on the heading, got ${dialog.activeId}`);
    for (const term of ["Pack", "Batch", "Mapping version", "Records going live", "Excluded with reasons", "Staged on TargetSuite", "Plan digest"]) {
      checkStep(dialog.terms.includes(term), `Dialog is missing detail "${term}" (has: ${dialog.terms.join(", ")})`);
    }
    const values = Object.fromEntries(dialog.terms.map((t, i) => [t, dialog.values[i]]));
    checkStep(/Support desk \(support\)/.test(values["Pack"]), `Pack detail: ${values["Pack"]}`);
    checkStep(values["Batch"] === "SUP-001" && values["Mapping version"] === "v2", `Batch/mapping detail: ${JSON.stringify(values)}`);
    checkStep(/6 synthetic records/.test(values["Records going live"]), `Records detail: ${values["Records going live"]}`);
    checkStep(dialog.buttons.length === 2 && dialog.buttons[0].label === "Continue to TargetSuite" && dialog.buttons[1].label === "Don't finalise" && dialog.buttons[1].decline, `Unexpected dialog buttons: ${JSON.stringify(dialog.buttons)}`);
    checkStep(dialog.technical.includes("finalise_import") && dialog.technical.includes("expectedVersion"), "Technical details do not show the exact call");
    const shot = await screenshot(`${PREFIX}-review-dialog.png`);
    await evalValue(main, `document.querySelector("dialog.assistant-review button.assistant-decline")?.click()`, { userGesture: true });
    await waitDialogClosed();
    const out = await lastCall();
    checkStep(out?.cancelled === true, `Declining should cancel with no receipt, got ${JSON.stringify(out).slice(0, 200)}`);
    const popups = await bridgePopups();
    checkStep(popups.length === 0, "TargetSuite window opened after declining");
    const after = await status();
    checkStep(after.version === version && after.active.finalisedCurrent === false, "Declining changed the state");
    return { dialog: { title: dialog.title, terms: dialog.terms, values: dialog.values, buttons: dialog.buttons.map((b) => b.label) }, screenshot: path.basename(shot), firstCall: dialog.technical };
  });

  let finalisedInfo = null;
  await step("agent: confirming finalise_import goes through SwitchProof's dialog and TargetSuite's own window", async () => {
    const s = await status();
    await startCall("finalise_import", { expectedVersion: s.version });
    const dialog = await readReviewDialog();
    evidence.dialogs.push({ action: "finalise_import", outcome: "confirmed", ...dialog });
    checkStep(dialog.title === "Finalise this staged batch on TargetSuite?", `Unexpected dialog title: ${dialog.title}`);
    await evalValue(main, `document.querySelector("dialog.assistant-review button:not(.assistant-decline)")?.click()`, { userGesture: true });
    await waitDialogClosed();
    const confirmed = await confirmInTargetSuite("Finalise ", "Finalised on TargetSuite");
    checkStep(/Finalise /.test(confirmed.before), "TargetSuite finalise window heading missing");
    evidence.popups.push({
      actionLabel: "finalise",
      promptText: confirmed.prompt.text,
      confirmLabel: confirmed.buttonLabel,
      before: confirmed.before.slice(0, 1100),
      after: confirmed.after.slice(0, 900),
    });
    const out = await lastCall();
    const result = out?.receipt?.result;
    evidence.finaliseReceipt = result;
    checkStep(result?.ok === true, `finalise_import failed: ${JSON.stringify(out).slice(0, 500)}`);
    checkStep(result.finalisedCount === 6 && result.mappingVersion === 2, `Unexpected finalisation receipt: ${JSON.stringify(result).slice(0, 300)}`);
    checkStep(typeof result.finalisationReceipt === "string" && result.finalisationReceipt.length === 64, "Finalisation receipt missing");
    checkStep(result.stagedDigest === evidence.stageReceipt.stagedDigest, "Finalised digest does not match the staging digest");
    const afterStatus = await status();
    checkStep(afterStatus.active.finalisedCurrent === true && afterStatus.phase === "finalised", `Status after finalise: ${afterStatus.phase}`);
    checkStep(afterStatus.active.approved === true, "Agent finalise should record approval");
    version = afterStatus.version;
    finalisedInfo = { finalisedCount: result.finalisedCount, finalisationReceipt: result.finalisationReceipt, stagedDigest: result.stagedDigest, version };
    await waitFor("run summary finalised", async () =>
      evalValue(main, `(() => { const r = document.querySelector(".run-summary"); return Boolean(r && r.innerText.includes("Finalised")); })()`),
    6000, 120);
    return { receipt: result, version };
  });

  await step("agent: notarise_proof refuses a stale expectedVersion before the review dialog opens", async () => {
    const s = await status();
    const out = await pageCall("notarise_proof", { expectedVersion: s.version - 1 });
    checkStep(typeof out?.error === "string" && out.stage === "confirm", `Expected pre-dialog refusal, got ${JSON.stringify(out).slice(0, 300)}`);
    checkStep(/page changed since version/i.test(out.error), `Unexpected refusal: ${out.error}`);
    checkStep(!(await evalValue(main, `Boolean(document.querySelector("dialog.assistant-review"))`)), "Review dialog opened for a stale version");
    return { refusal: out.error };
  });

  await step("agent: notarise_proof dialog names the metadata-only request; Don't notarise sends nothing", async () => {
    version = (await status()).version;
    const requestsBefore = evidence.notaryRequests.length;
    await startCall("notarise_proof", { expectedVersion: version });
    const dialog = await readReviewDialog();
    evidence.dialogs.push({ action: "notarise_proof", outcome: "declined", ...dialog });
    checkStep(dialog.title === "Send receipt metadata to the notary?", `Unexpected dialog title: ${dialog.title}`);
    checkStep(/No record content leaves this page/.test(dialog.sentence), `Unexpected dialog sentence: ${dialog.sentence}`);
    checkStep(dialog.activeId === "assistant-review-title", `Focus should start on the heading, got ${dialog.activeId}`);
    for (const term of ["Pack", "Batch", "Mapping version", "Finalised records", "Staged digest", "Finalisation receipt", "Sent to"]) {
      checkStep(dialog.terms.includes(term), `Notary dialog is missing detail "${term}" (has: ${dialog.terms.join(", ")})`);
    }
    checkStep(dialog.buttons[0].label === "Send metadata to notary" && dialog.buttons[1].label === "Don't notarise", `Unexpected notary dialog buttons: ${JSON.stringify(dialog.buttons)}`);
    await evalValue(main, `document.querySelector("dialog.assistant-review button.assistant-decline")?.click()`, { userGesture: true });
    await waitDialogClosed();
    const out = await lastCall();
    checkStep(out?.cancelled === true, `Declining notarisation should cancel, got ${JSON.stringify(out).slice(0, 200)}`);
    await sleep(300);
    checkStep(evidence.notaryRequests.length === requestsBefore, "Notary was contacted after declining");
    const after = await status();
    checkStep(after.active.notarised === false && after.version === version, "Declining notarisation changed the state");
    return { buttons: dialog.buttons.map((b) => b.label), terms: dialog.terms };
  });

  await step("agent: confirming notarise_proof sends metadata only and the browser verifies the attestation", async () => {
    version = (await status()).version;
    await startCall("notarise_proof", { expectedVersion: version });
    const dialog = await readReviewDialog();
    evidence.dialogs.push({ action: "notarise_proof", outcome: "confirmed", ...dialog });
    checkStep(dialog.title === "Send receipt metadata to the notary?", `Unexpected dialog title: ${dialog.title}`);
    await evalValue(main, `document.querySelector("dialog.assistant-review button:not(.assistant-decline)")?.click()`, { userGesture: true });
    await waitDialogClosed();
    const out = await lastCall();
    const result = out?.receipt?.result;
    evidence.notariseReceipt = result;
    checkStep(result?.ok === true && result.verified === true, `notarise_proof failed: ${JSON.stringify(out).slice(0, 500)}`);
    checkStep(result.actor === "agent" && result.packId === "support", `Unexpected notarise receipt: ${JSON.stringify(result).slice(0, 300)}`);
    checkStep(result.finalisationReceipt === finalisedInfo.finalisationReceipt, "Attestation is not bound to the finalisation receipt");
    checkStep(evidence.notaryRequests.some((u) => u.includes("/api/notarise")), "No /api/notarise request observed");
    const after = await status();
    checkStep(after.active.notarised === true && after.phase === "finalised-notarised", `Status does not show a current notarised proof: ${after.phase}`);
    version = after.version;
    return { keyId: result.keyId, issuedAt: result.issuedAt, statementDigest: result.statementDigest, notaryRequests: evidence.notaryRequests.slice(), version };
  });

  await step("agent: select_pack switches the active pack and back without touching saved work", async () => {
    const switched = await pageCall("select_pack", { packId: "crm" });
    const r = switched?.receipt?.result;
    checkStep(r?.ok === true && r.packId === "crm" && r.batchId === "CRM-001", `select_pack failed: ${JSON.stringify(switched).slice(0, 300)}`);
    const crm = await status();
    checkStep(crm.packId === "crm" && crm.phase === "needs-read", `Expected a fresh CRM run, got ${crm.phase}`);
    const packs = Object.fromEntries(crm.packs.map((p) => [p.packId, p]));
    checkStep(packs.support.finalised === true && packs.support.notarised === true, "Support proof should be remembered while CRM is active");
    await waitFor("run summary follows active pack", async () =>
      evalValue(main, `Boolean(document.querySelector(".run-summary")?.innerText.includes("CRM · CRM-001"))`),
    5000, 120);
    const backOut = await pageCall("select_pack", { packId: "support" });
    checkStep(backOut?.receipt?.result?.ok === true, "select_pack back to support failed");
    const support = await status();
    checkStep(support.packId === "support" && support.phase === "finalised-notarised" && support.active.notarised === true, `Support run lost after switching packs: ${support.phase}`);
    version = support.version;
    return { packs: support.packs.map((p) => `${p.packId}:${p.finalised ? "finalised" : p.phase}${p.notarised ? "+notarised" : ""}`) };
  });

  // ------------------------------------------------------------------ proof view and cross-view state

  await step("proof view: the finalised support proof appears as a card with its attestation", async () => {
    await click('[data-testid="nav-proof"]');
    await waitSelector('[data-testid="proof-card-support"]');
    const card = await evalValue(
      main,
      `(() => {
        const c = document.querySelector('[data-testid="proof-card-support"]');
        const facts = Object.fromEntries([...c.querySelectorAll(".proof-facts > div")].map((d) => [d.querySelector("dt")?.textContent.trim(), d.querySelector("dd")?.textContent.trim()]));
        return {
          hash: location.hash,
          visible: c.getClientRects().length > 0,
          heading: c.querySelector("h3")?.innerText.replace(/\\n/g, " "),
          pill: c.querySelector(".pill")?.innerText.trim(),
          facts,
          download: Boolean(c.querySelector('[data-testid="download-report-support"]')),
          cards: document.querySelectorAll(".proof-card").length,
          partnerLinks: [...document.querySelectorAll("#proof .partner-link-list a")].map((a) => a.getAttribute("href")),
        };
      })()`,
    );
    evidence.proofCard = card;
    checkStep(card.visible && card.cards === 1, `Expected one visible proof card, got ${card.cards}`);
    checkStep(/Support desk/.test(card.heading) && /SUP-001/.test(card.heading), `Proof card heading: ${card.heading}`);
    checkStep(/Notarised/.test(card.pill), `Proof card pill: ${card.pill}`);
    checkStep(card.facts["Records finalised"] === "6" && card.facts["Mapping version"] === "v2", `Proof card facts: ${JSON.stringify(card.facts)}`);
    checkStep(card.facts["Staged digest"] === evidence.stageReceipt.stagedDigest, "Proof card digest differs from the staging digest");
    checkStep(card.facts["Finalisation receipt"] === evidence.finaliseReceipt.finalisationReceipt, "Proof card receipt differs from the finalisation receipt");
    checkStep(/^Signed · /.test(card.facts["Notary attestation"] || ""), `Notary attestation fact: ${card.facts["Notary attestation"]}`);
    checkStep(card.facts["Notary key"] === evidence.notariseReceipt.keyId, "Proof card notary key differs from the attestation");
    checkStep(card.download, "Download button missing on the proof card");
    checkStep(card.partnerLinks.length === 2, "Partner links missing in the Proof view");
    const shot = await screenshot(`${PREFIX}-proof.png`, { fullPage: true });
    return { ...card, screenshot: path.basename(shot) };
  });

  await step("proof view: Download JSON produces the complete notarised proof report", async () => {
    for (const file of readdirSync(DOWNLOAD_DIR)) {
      if (file.endsWith(".json") || file.endsWith(".crdownload")) rmSync(path.join(DOWNLOAD_DIR, file), { force: true });
    }
    await click('[data-testid="download-report-support"]');
    const { file, report } = await waitForReportFile("switchproof-proof-support-SUP-001-");
    const attested = report.notarisation?.attestation;
    checkStep(report.reportVersion === "switchproof-proof/1", `Report version: ${report.reportVersion}`);
    checkStep(report.pack?.id === "support" && report.pack?.batchId === "SUP-001", `Report pack/batch: ${report.pack?.id}/${report.pack?.batchId}`);
    checkStep(report.validation?.verified === true, "Report should show validation verified");
    checkStep(report.validation?.exceptions?.length === 0, "Report should have zero open exceptions");
    checkStep(report.staging?.ok === true && report.staging?.stagedDigest === evidence.stageReceipt.stagedDigest, "Report staging receipt mismatch");
    checkStep(report.verification?.verified === true, "Report should include the passing verification receipt");
    checkStep(report.approval?.approvedByVisitor === true, "Report should record approval");
    checkStep(report.finalisation?.ok === true, "Report should include the finalisation receipt");
    checkStep(report.finalisation?.finalisationReceipt === evidence.finaliseReceipt.finalisationReceipt, "Report finalisation receipt mismatch");
    checkStep(report.finalisation?.finalisedCount === 6 && report.finalisation?.mappingVersion === 2, `Report finalisation counts: ${JSON.stringify(report.finalisation).slice(0, 200)}`);
    checkStep(report.mapping?.decisions?.["Pending - Customer"] === "pending", "Report mapping decision mismatch");
    checkStep(Array.isArray(report.exclusions) && report.exclusions.length === 1 && report.exclusions[0].key === "tickets:T-1003", "Report exclusion missing");
    checkStep(report.notarisation?.ok === true && report.notarisation?.verified === true, "Report should include the verified notary attestation");
    checkStep(attested?.keyId === report.notarisation?.publicKey?.keyId, "Report public key should match the attestation key id");
    checkStep(attested?.statement?.finalisationReceipt === report.finalisation.finalisationReceipt, "Report attestation finalisation receipt mismatch");
    checkStep(attested?.statement?.stagedDigest === report.finalisation.stagedDigest, "Report attestation staged digest mismatch");
    checkStep(attested?.statement?.finalisedCount === 6 && attested?.statement?.excludedCount === 1, "Report attestation counts mismatch");
    checkStep(attested?.statement?.consoleOrigin === new URL(UI_URL).origin, "Report attestation console origin mismatch");
    checkStep(
      JSON.stringify(Object.keys(attested?.statement || {}).sort()) ===
        JSON.stringify(["batchId", "consoleOrigin", "excludedCount", "finalisationReceipt", "finalisedCount", "kind", "mappingVersion", "packId", "stagedDigest"]),
      "Report attestation statement must contain metadata fields only",
    );
    checkStep(/notary/i.test(report.notice || ""), "Report notice should state the notary scope");
    evidence.reports.push({
      pack: "support",
      file: path.basename(file),
      finalisationReceipt: report.finalisation.finalisationReceipt,
      excluded: report.exclusions.map((entry) => entry.key),
      notarised: true,
      notaryKeyId: attested?.keyId,
    });
    return evidence.reports.at(-1);
  });

  await step("guided console: the same run is visible there and can be reset; Proof view follows", async () => {
    await click('[data-testid="nav-console"]');
    await waitSelector("#console");
    await waitFor("console shows finalised support run", async () =>
      evalValue(main, `Boolean(document.querySelector("#step-finalise .finalised-banner"))`),
    8000, 150);
    const consoleState = await evalValue(
      main,
      `({
        hash: location.hash,
        sameApp: window.__agentAppRef === document.querySelector("#agent-app"),
        pack: document.querySelector(".pack-card.active .pack-name")?.innerText,
        pill: document.querySelector(".pack-card.active .pill")?.innerText,
        banner: document.querySelector("#step-finalise .finalised-banner")?.innerText.slice(0, 160),
        mappingSelect: document.querySelector("#step-map .mapping-table select")?.value,
        notaryStatus: document.querySelector('[data-testid="notary-status"]')?.innerText,
      })`,
    );
    evidence.consoleAfterAgent = consoleState;
    checkStep(consoleState.hash === "#console" && consoleState.sameApp, "Console view did not open cleanly");
    checkStep(/Support desk/.test(consoleState.pack || "") && /Finalised/.test(consoleState.pill || ""), `Console pack card: ${JSON.stringify(consoleState)}`);
    checkStep(/migration complete/i.test(consoleState.banner || ""), `Console finalised banner: ${consoleState.banner}`);
    checkStep(consoleState.mappingSelect === "pending", `Console mapping select: ${consoleState.mappingSelect}`);
    checkStep(/Notarised/.test(consoleState.notaryStatus || ""), `Console notary status: ${consoleState.notaryStatus}`);
    const shot = await screenshot(`${PREFIX}-console.png`);
    return { ...consoleState, screenshot: path.basename(shot) };
  });

  await step("deep link: opening the site with #proof lands on Proof & limits", async () => {
    await main.send("Page.navigate", { url: `${UI_URL}#proof` });
    await waitFor("proof view from deep link", async () =>
      evalValue(main, `(() => { const p = document.querySelector("#proof"); return Boolean(p && p.getClientRects().length > 0 && document.querySelector(".proof-view")); })()`),
    25000, 200);
    const deep = await evalValue(
      main,
      `({
        hash: location.hash,
        proofVisible: Boolean(document.querySelector("#proof")?.getClientRects().length),
        agentVisible: Boolean(document.querySelector("#top")?.getClientRects().length),
        activeTab: document.querySelector(".view-tab.active")?.innerText,
        stored: Boolean(document.querySelector('[data-testid="proof-card-support"]')),
        status: document.querySelector("#assistant-status")?.innerText || "",
      })`,
    );
    checkStep(deep.hash === "#proof" && deep.proofVisible && !deep.agentVisible, `Deep link state: ${JSON.stringify(deep)}`);
    checkStep(deep.activeTab === "Proof & limits", `Deep link active tab: ${deep.activeTab}`);
    checkStep(deep.stored, "Stored proof card missing after reload");
    return deep;
  });

  await step("responsive: a phone-width screen shows the Agent view with all tabs and no sideways scrolling", async () => {
    await main.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await main.send("Page.navigate", { url: UI_URL });
    await waitFor("agent view at phone width", async () =>
      evalValue(main, `(() => { const a = document.querySelector("#top"); return Boolean(a && a.getClientRects().length > 0 && document.querySelector("#agent-app.ns-composed-app")); })()`),
    25000, 200);
    await waitSelector('[data-testid="nav-agent"]');
    await sleep(500);
    const phone = await evalValue(
      main,
      `(() => {
        const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), visible: el.getClientRects().length > 0 }; };
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          tabs: [...document.querySelectorAll(".view-tab")].map((b) => ({ label: b.innerText, visible: b.getClientRects().length > 0, left: Math.round(b.getBoundingClientRect().left), right: Math.round(b.getBoundingClientRect().right) })),
          agent: box("#agent-app"),
          chat: box(".agent-chat"),
          summary: box(".run-summary"),
          consent: box(".consent-panel, .agent-side .panel"),
          overflowers: [...document.querySelectorAll("body *")].filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(el).position !== "fixed").slice(0, 6).map((el) => el.tagName + "." + String(el.className || "").split(" ")[0]),
        };
      })()`,
    );
    evidence.phone = phone;
    checkStep(phone.scrollWidth <= phone.innerWidth + 1, `Page scrolls sideways at phone width: ${phone.scrollWidth} > ${phone.innerWidth} (${phone.overflowers.join(", ")})`);
    checkStep(phone.overflowers.length === 0, `Elements overflow the viewport: ${phone.overflowers.join(", ")}`);
    checkStep(phone.tabs.length === 3 && phone.tabs.every((t) => t.visible && t.left >= 0 && t.right <= phone.innerWidth + 1), `Tabs are not all on screen at phone width: ${JSON.stringify(phone.tabs)}`);
    checkStep(phone.chat?.visible && phone.chat.width <= phone.innerWidth, `Chat is not usable at phone width: ${JSON.stringify(phone.chat)}`);
    checkStep(phone.summary?.visible, "Run summary is not shown at phone width");
    const shot = await screenshot(`${PREFIX}-phone.png`, { fullPage: true });
    await main.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1100, deviceScaleFactor: 1, mobile: false });
    return { ...phone, screenshot: path.basename(shot) };
  });

  await step("no browser console errors", async () => {
    checkStep(evidence.consoleErrors.length === 0, `Console errors: ${evidence.consoleErrors.join(" | ").slice(0, 500)}`);
    return "none";
  });
}

// ------------------------------------------------------------------ entry point

let exitCode = 0;
try {
  await run();
  if (failures > 0) exitCode = 1;
} catch (error) {
  failures += 1;
  evidence.steps.push({ name: "driver", ok: false, error: String(error?.stack || error) });
  console.error(`DRIVER ERROR ${String(error?.stack || error)}`);
  exitCode = 1;
} finally {
  evidence.finishedAt = new Date().toISOString();
  evidence.failures = failures;
  writeFileSync(OUT_FILE, `${JSON.stringify(evidence, null, 2)}\n`);
  try {
    main?.close();
  } catch {
    // ignore
  }
  try {
    chrome?.kill();
  } catch {
    // ignore
  }
  await sleep(400);
  try {
    if (profileDir) rmSync(profileDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  console.log(`\nResult: ${failures === 0 ? "PASS" : "FAIL"} (${evidence.steps.filter((s) => s.ok).length}/${evidence.steps.length} steps) -> ${OUT_FILE}`);
}
process.exit(exitCode);
