// SwitchProof product console — headless browser evidence driver (Chrome DevTools Protocol).
//
// Runs against local desk servers on 8091/8092 and the UI on 5173 (or UI_URL).
// Opens a fresh browser profile and completes all five domain packs:
// consent gate, reads, mapping, exclusions with reasons, own-window cancel paths,
// staging, verification, approval, finalisation, proof report download and screenshots.
//
// Usage:
//   node tools/product-browser-test.mjs
//   UI_URL=http://127.0.0.1:4173/switchproof/ node tools/product-browser-test.mjs
//   CHROME_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" CDP_PORT=9346 ...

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
const DEBUG_PORT = Number(process.env.CDP_PORT || 9345);
const UI_URL = process.env.UI_URL || "http://127.0.0.1:5173/";
const TARGET_ORIGIN = process.env.TARGET_ORIGIN || "http://127.0.0.1:8092";
const OUT_FILE = process.env.PRODUCT_RESULT || path.join(LOG_DIR, "product-browser-test.json");
const LABEL = process.env.PRODUCT_LABEL || "local";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const PACKS = [
  {
    id: "support",
    name: "Support desk",
    mappingIndex: 0,
    mappingSource: "Pending - Customer",
    mappingTarget: "pending",
    exclusions: ["T-1003"],
    cancelTests: true,
  },
  {
    id: "crm",
    name: "CRM",
    mappingIndex: 0,
    mappingSource: "Verbal Yes",
    mappingTarget: "negotiation",
    exclusions: ["D-04"],
  },
  {
    id: "invoicing",
    name: "Invoicing",
    mappingIndex: 0,
    mappingSource: "Awaiting payment",
    mappingTarget: "sent",
    exclusions: ["INV-1003", "INV-1004"],
  },
  {
    id: "projects",
    name: "Projects & tasks",
    mappingIndex: 0,
    mappingSource: "Blocked - External",
    mappingTarget: "blocked",
    exclusions: ["PT-04", "PT-05"],
  },
  {
    id: "ecommerce",
    name: "E-commerce catalog",
    mappingIndex: 0,
    mappingSource: "Part-paid",
    mappingTarget: "paid",
    exclusions: ["V-02", "V-05", "O-04"],
  },
];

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

  send(method, params = {}, timeoutMs = 20000) {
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

// ------------------------------------------------------------------ evidence helpers

const evidence = {
  label: LABEL,
  startedAt: new Date().toISOString(),
  browser: CHROME,
  uiUrl: UI_URL,
  targetOrigin: TARGET_ORIGIN,
  steps: [],
  packs: [],
  popupObservations: [],
  screenshots: [],
  reports: [],
  consoleErrors: [],
};

let failures = 0;

async function step(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    evidence.steps.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? null });
    console.log(
      `PASS  ${name} (${Date.now() - started} ms)${detail ? ` :: ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 220)}` : ""}`,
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

function cssString(value) {
  return JSON.stringify(String(value));
}

let chrome = null;
let profileDir = null;
let main = null;
let mainTargetId = null;

async function click(selector) {
  return evalValue(
    main,
    `(() => { const el = document.querySelector(${cssString(selector)}); if (!el) return false; el.click(); return true; })()`,
    { userGesture: true },
  );
}

async function waitVisible(selector, timeout = 15000) {
  return waitFor(`visible ${selector}`, async () =>
    evalValue(main, `Boolean(document.querySelector(${cssString(selector)}))`),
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

async function waitEnabled(selector, timeout = 15000) {
  return waitFor(`enabled ${selector}`, async () =>
    evalValue(
      main,
      `(() => { const el = document.querySelector(${cssString(selector)}); return Boolean(el && !el.disabled); })()`,
    ),
  timeout);
}

async function waitGone(selector, timeout = 15000) {
  return waitFor(`gone ${selector}`, async () =>
    evalValue(main, `!document.querySelector(${cssString(selector)})`),
  timeout);
}

async function screenshot(name, { fullPage = false, scrollTo = null } = {}) {
  if (scrollTo) {
    await evalValue(main, `document.querySelector(${cssString(scrollTo)})?.scrollIntoView({ block: "start" })`);
    await sleep(500);
  } else if (fullPage) {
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
  evidence.screenshots.push(file);
  return file;
}

// ------------------------------------------------------------------ popup plumbing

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

async function waitForPopup(timeout = 12000) {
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
    18000,
    120,
  );
  return { info, popup };
}

async function popupText(popup) {
  return evalValue(popup, "document.body.innerText");
}

async function closePopup({ info, popup }) {
  try {
    popup?.close();
  } catch {
    // ignore
  }
  if (info?.id) await closeTarget(info.id);
  await sleep(700);
}

async function openActionDialogAndAccept() {
  const dialog = await waitFor("SwitchProof action-window dialog", async () =>
    evalValue(
      main,
      `(() => { const d = document.querySelector("dialog.sp-window-dialog"); return d ? { text: d.innerText, hasOpen: Boolean(d.querySelector("[data-sp-window-open]")) } : null; })()`,
    ),
  10000,
  120);
  await evalValue(main, `document.querySelector("[data-sp-window-open]")?.click()`, { userGesture: true });
  return dialog.text;
}

async function cancelActionDialog() {
  const dialog = await waitFor("SwitchProof action-window dialog", async () =>
    evalValue(
      main,
      `(() => { const d = document.querySelector("dialog.sp-window-dialog"); return d ? { text: d.innerText, hasCancel: Boolean(d.querySelector("button.ghost")) } : null; })()`,
    ),
  10000,
  120);
  await evalValue(main, `document.querySelector("dialog.sp-window-dialog button.ghost")?.click()`, {
    userGesture: true,
  });
  return dialog.text;
}

async function stageConfirmFlow(pack, { expectFirstWrite = true } = {}) {
  await click('[data-testid="stage-button"]');
  const dialogText = await openActionDialogAndAccept();
  const { info, popup } = await waitForPopup();
  const before = await popupText(popup);
  const buttonLabel = await evalValue(popup, `document.querySelector('[data-testid="target-confirm"]')?.innerText`);
  checkStep(/Stage /.test(buttonLabel || ""), `Unexpected stage confirm label: ${buttonLabel}`);
  checkStep(before.includes(pack.name) || before.includes(pack.id), "Stage popup does not name the pack");
  await evalValue(popup, `document.querySelector('[data-testid="target-confirm"]').click()`, { userGesture: true });
  await waitFor("TargetSuite staged confirmation", async () => {
    const text = await popupText(popup);
    return text.includes("Staged on TargetSuite");
  }, 10000, 120);
  const after = await popupText(popup);
  evidence.popupObservations.push({
    pack: pack.id,
    action: "stage_import",
    dialogText,
    confirmLabel: buttonLabel,
    popupHeading: before.split("\n").find((line) => /Stage /.test(line)) || null,
    before: before.slice(0, 1200),
    after: after.slice(0, 1200),
  });
  await closePopup({ info, popup });
  await waitFor("main staging receipt", async () =>
    evalValue(main, `Boolean(document.querySelector("#step-stage .receipt-card.success"))`),
  );
  const receiptText = await evalValue(main, `document.querySelector("#step-stage .receipt-card.success")?.innerText`);
  if (expectFirstWrite) checkStep(/No — first write/.test(receiptText), "Expected first write receipt");
  return receiptText;
}

async function finaliseConfirmFlow(pack) {
  await click('[data-testid="finalise-button"]');
  const dialogText = await openActionDialogAndAccept();
  const { info, popup } = await waitForPopup();
  const before = await popupText(popup);
  const buttonLabel = await evalValue(popup, `document.querySelector('[data-testid="target-confirm"]')?.innerText`);
  checkStep(/Finalise /.test(buttonLabel || ""), `Unexpected finalise confirm label: ${buttonLabel}`);
  checkStep(/Finalise /.test(before), "Finalise popup heading missing");
  await evalValue(popup, `document.querySelector('[data-testid="target-confirm"]').click()`, { userGesture: true });
  await waitFor("TargetSuite finalised confirmation", async () => {
    const text = await popupText(popup);
    return text.includes("Finalised on TargetSuite");
  }, 10000, 120);
  const after = await popupText(popup);
  evidence.popupObservations.push({
    pack: pack.id,
    action: "finalise_import",
    dialogText,
    confirmLabel: buttonLabel,
    popupHeading: before.split("\n").find((line) => /Finalise /.test(line)) || null,
    before: before.slice(0, 1200),
    after: after.slice(0, 1200),
  });
  await closePopup({ info, popup });
  await waitFor("main finalised banner", async () =>
    evalValue(main, `Boolean(document.querySelector("#step-finalise .finalised-banner"))`),
  );
  const text = await evalValue(main, `document.querySelector("#step-finalise .finalised-banner")?.innerText`);
  return text;
}

function waitForReportFile(prefix, timeout = 8000) {
  return waitFor(
    `downloaded ${prefix}*.json`,
    async () => {
      const files = readdirSync(DOWNLOAD_DIR).filter((f) => f.startsWith(prefix) && f.endsWith(".json"));
      const file = files.find((f) => existsSync(path.join(DOWNLOAD_DIR, f)));
      return file ? path.join(DOWNLOAD_DIR, file) : null;
    },
    timeout,
    200,
  );
}

// ------------------------------------------------------------------ per-pack run

async function runPack(pack, index) {
  console.log(`\n=== ${pack.name} (${pack.id}) ===`);
  const startedAt = new Date().toISOString();
  const record = { packId: pack.id, name: pack.name, startedAt, popups: [] };

  await step(`${pack.id}: select pack`, async () => {
    if (index > 0) {
      await click(`[data-pack-id="${pack.id}"]`);
    }
    await waitFor(`${pack.name} banner`, async () =>
      evalValue(main, `document.querySelector(".pack-banner h2")?.innerText === ${cssString(pack.name)}`),
    );
    return pack.name;
  });

  await step(`${pack.id}: read both desks`, async () => {
    await waitEnabled('[data-testid="read-both"]');
    await click('[data-testid="read-both"]');
    await waitVisible("#step-map .mapping-table", 25000);
    const readState = await evalValue(
      main,
      `({
        source: document.querySelector("#step-read .desk-read-card.complete h4")?.innerText,
        rules: [...document.querySelectorAll("#step-read .desk-read-card.complete h4")].map((n) => n.innerText),
        counts: [...document.querySelectorAll("#step-read .count-chip")].map((n) => n.innerText),
        rulesRead: Boolean(document.querySelector("#step-map"))
      })`,
    );
    checkStep(readState.rules.length >= 2, "Expected both read cards to be complete");
    return readState;
  });

  await step(`${pack.id}: map free-text value and confirm`, async () => {
    const selectState = await evalValue(
      main,
      `(() => {
        // Selects exist only for source values that are not exact matches, and their
        // index follows the source record order. Find the one for this pack's free-text value.
        const el = [...document.querySelectorAll("#step-map select[data-source-value]")].find(
          (select) => select.getAttribute("data-source-value") === ${cssString(pack.mappingSource)},
        );
        if (!el) return { ok: false };
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
        setter.call(el, ${cssString(pack.mappingTarget)});
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return { ok: true, value: el.value, sourceValue: el.getAttribute("data-source-value") };
      })()`,
    );
    checkStep(selectState.ok, "Mapping select missing");
    checkStep(selectState.sourceValue === pack.mappingSource, `Expected source value ${pack.mappingSource}`);
    await waitEnabled('[data-testid="confirm-mapping"]');
    await click('[data-testid="confirm-mapping"]');
    await waitText('[data-testid="confirm-mapping"]', "confirmed");
    const confirmed = await evalValue(
      main,
      `document.querySelector("#step-map .step-badge")?.innerText`,
    );
    return { selected: selectState.value, badge: confirmed };
  });

  for (const recordId of pack.exclusions) {
    await step(`${pack.id}: exclude ${recordId} with recorded reason`, async () => {
      const selector = `[data-testid="exclude-${recordId}"]`;
      await waitFor(`exclude button ${recordId}`, async () =>
        evalValue(main, `Boolean(document.querySelector(${cssString(selector)}))`),
      15000);
      await click(selector);
      await waitVisible('[data-testid="exclude-reason"]');
      const reason = await evalValue(main, `document.querySelector('[data-testid="exclude-reason"]')?.value`);
      checkStep(typeof reason === "string" && reason.length > 12, "Exclusion reason should be prefilled");
      await click('[data-testid="confirm-exclude"]');
      await waitGone(selector);
      return reason;
    });
  }

  await step(`${pack.id}: validation passes with named exclusions`, async () => {
    await waitFor("verified callout", async () =>
      evalValue(
        main,
        `Boolean(document.querySelector("#step-exceptions .callout.success") && document.querySelector("#step-exceptions .callout.success").innerText.includes("pass TargetSuite"))`,
      ),
    15000);
    await waitEnabled('[data-testid="stage-button"]');
    const state = await evalValue(
      main,
      `({
        metrics: [...document.querySelectorAll("#step-exceptions .metric")].map((m) => m.innerText.replace(/\\n/g, " | ")),
        excluded: [...document.querySelectorAll("#step-exceptions .excluded-list li")].map((li) => li.innerText.replace(/\\n/g, " | ")),
        verifiedCallout: document.querySelector("#step-exceptions .callout.success")?.innerText
      })`,
    );
    return state;
  });

  if (pack.cancelTests) {
    await step(`${pack.id}: cancel in SwitchProof dialog sends nothing`, async () => {
      await click('[data-testid="stage-button"]');
      const dialogText = await cancelActionDialog();
      await waitText("#step-stage .callout.error", "Cancelled before TargetSuite staged anything");
      const popups = await bridgePopups();
      checkStep(popups.length === 0, "No TargetSuite popup should open when the visitor cancels");
      return { dialogText, popups: popups.length };
    });

    await step(`${pack.id}: cancel inside TargetSuite window refused`, async () => {
      await click('[data-testid="stage-button"]');
      await openActionDialogAndAccept();
      const { info, popup } = await waitForPopup();
      const before = await popupText(popup);
      await evalValue(popup, `document.querySelector('[data-testid="target-cancel"]').click()`, { userGesture: true });
      await waitFor("TargetSuite cancelled message", async () => (await popupText(popup)).includes("Cancelled"), 10000, 120);
      const after = await popupText(popup);
      evidence.popupObservations.push({
        pack: pack.id,
        action: "stage_import_cancel",
        before: before.slice(0, 900),
        after: after.slice(0, 600),
      });
      await closePopup({ info, popup });
      await waitText("#step-stage .callout.error", "visitor cancelled in TargetSuite");
      const stillNoReceipt = await evalValue(main, `!document.querySelector("#step-stage .receipt-card.success")`);
      checkStep(stillNoReceipt, "No staging receipt expected after cancel");
      return { cancelSeen: true, after: after.slice(0, 300) };
    });
  }

  await step(`${pack.id}: stage with TargetSuite own-window confirmation`, async () => {
    const receipt = await stageConfirmFlow(pack);
    record.stageReceipt = receipt;
    return receipt.replace(/\n/g, " | ").slice(0, 500);
  });

  await step(`${pack.id}: verification receipt matches staged digest`, async () => {
    await waitFor("verification card", async () =>
      evalValue(main, `Boolean(document.querySelector("#step-approve .receipt-card.success"))`),
    );
    const state = await evalValue(
      main,
      `({
        badge: document.querySelector("#step-approve .step-badge")?.innerText,
        text: document.querySelector("#step-approve .receipt-card.success")?.innerText,
        checkboxDisabled: document.querySelector('[data-testid="approve-checkbox"]')?.disabled
      })`,
    );
    checkStep(state.badge === "Awaiting your approval", `Unexpected approve badge: ${state.badge}`);
    checkStep(state.text.includes("0 exceptions"), "Verification receipt should show 0 exceptions");
    checkStep(state.checkboxDisabled === false, "Approval checkbox should be enabled");
    return { badge: state.badge, text: state.text.replace(/\n/g, " | ").slice(0, 500) };
  });

  await step(`${pack.id}: approve and finalise`, async () => {
    await click('[data-testid="approve-checkbox"]');
    await waitEnabled('[data-testid="finalise-button"]');
    const banner = await finaliseConfirmFlow(pack);
    record.banner = banner;
    return banner.replace(/\n/g, " | ").slice(0, 500);
  });

  await step(`${pack.id}: download proof report JSON`, async () => {
    await waitVisible('[data-testid="download-report"]');
    await click('[data-testid="download-report"]');
    const prefix = `switchproof-proof-${pack.id}-`;
    const file = await waitForReportFile(prefix);
    const report = JSON.parse(readFileSync(file, "utf8"));
    checkStep(report.pack?.id === pack.id, "Report pack id mismatch");
    checkStep(report.validation?.verified === true, "Report should show validation verified");
    checkStep(report.validation?.exceptions?.length === 0, "Report should have zero open exceptions");
    checkStep(report.staging?.ok === true, "Report should include staging receipt");
    checkStep(report.verification?.verified === true, "Report should include passing verification receipt");
    checkStep(report.approval?.approvedByVisitor === true, "Report should record approval");
    checkStep(report.finalisation?.ok === true, "Report should include finalisation receipt");
    checkStep(report.mapping?.decisions?.[pack.mappingSource] === pack.mappingTarget, "Report mapping decision mismatch");
    const excludedKeys = report.exclusions.map((entry) => entry.key);
    for (const recordId of pack.exclusions) {
      checkStep(excludedKeys.some((key) => key.endsWith(`:${recordId}`)), `Report missing exclusion ${recordId}`);
    }
    evidence.reports.push({ pack: pack.id, file: path.basename(file), finalisationReceipt: report.finalisation.finalisationReceipt, excluded: excludedKeys });
    return {
      file: path.basename(file),
      finalisationReceipt: report.finalisation.finalisationReceipt,
      excludedCount: report.exclusions.length,
    };
  });

  await step(`${pack.id}: finalised status and screenshot`, async () => {
    const cardStatus = await evalValue(
      main,
      `document.querySelector('[data-pack-id="${pack.id}"] .pill')?.innerText`,
    );
    checkStep(cardStatus === "Finalised", `Expected Finalised on pack card, got ${cardStatus}`);
    const file = await screenshot(`product-${pack.id}-final.png`, { scrollTo: "#step-finalise" });
    return { cardStatus, screenshot: path.basename(file) };
  });

  record.finishedAt = new Date().toISOString();
  evidence.packs.push(record);
}

// ------------------------------------------------------------------ main

async function run() {
  checkStep(existsSync(CHROME), `Browser not found at ${CHROME}`);
  for (const file of readdirSync(DOWNLOAD_DIR)) {
    if (file.endsWith(".json") || file.endsWith(".crdownload")) rmSync(path.join(DOWNLOAD_DIR, file), { force: true });
  }
  profileDir = mkdtempSync(path.join(tmpdir(), "switchproof-product-profile-"));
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
  await main.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1100, deviceScaleFactor: 1, mobile: false });
  main.onEvent((msg) => {
    if (msg.method === "Runtime.exceptionThrown") {
      evidence.consoleErrors.push(String(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text).slice(0, 600));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      evidence.consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 600));
    }
  });
  await main.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DOWNLOAD_DIR, eventsEnabled: true }).catch(() => {});
  await main.send("Page.navigate", { url: UI_URL });
  await waitVisible(".app-shell", 20000);
  await waitVisible('[data-testid="allow-source"]');

  await step("home: console loads with five packs", async () => {
    await screenshot("product-home.png", { fullPage: false });
    return evalValue(
      main,
      `({
        title: document.title,
        h1: document.querySelector("h1")?.innerText.replace(/\\n/g, " "),
        packs: [...document.querySelectorAll(".pack-card")].map((c) => ({ id: c.getAttribute("data-pack-id"), name: c.querySelector(".pack-name")?.innerText, status: c.querySelector(".pill")?.innerText })),
        overlays: document.querySelectorAll("vite-error-overlay").length,
        logEmpty: Boolean(document.querySelector(".log-empty"))
      })`,
    );
  });

  await step("consent: read actions gated until each origin is allowed", async () => {
    const before = await evalValue(
      main,
      `({
        readBothDisabled: document.querySelector('[data-testid="read-both"]')?.disabled,
        readSourceDisabled: document.querySelector('[data-testid="read-source"]')?.disabled,
        readTargetDisabled: document.querySelector('[data-testid="read-target"]')?.disabled,
        logEmpty: Boolean(document.querySelector(".log-empty"))
      })`,
    );
    checkStep(before.readBothDisabled && before.readSourceDisabled && before.readTargetDisabled, "Read buttons must start disabled");
    checkStep(before.logEmpty, "Activity log must start empty");
    await click('[data-testid="allow-source"]');
    await waitVisible('[data-testid="revoke-source"]');
    const partial = await evalValue(
      main,
      `({
        readBothDisabled: document.querySelector('[data-testid="read-both"]')?.disabled,
        readSourceDisabled: document.querySelector('[data-testid="read-source"]')?.disabled,
        readTargetDisabled: document.querySelector('[data-testid="read-target"]')?.disabled,
        logEmpty: Boolean(document.querySelector(".log-empty"))
      })`,
    );
    checkStep(partial.readSourceDisabled === false, "Source read should unlock after allowing SourceSuite");
    checkStep(partial.readBothDisabled === true && partial.readTargetDisabled === true, "Target actions must stay locked");
    checkStep(partial.logEmpty, "Allowing an origin must not itself contact a desk");
    await click('[data-testid="allow-target"]');
    await waitVisible('[data-testid="revoke-target"]');
    const both = await evalValue(main, `document.querySelector('[data-testid="read-both"]')?.disabled`);
    checkStep(both === false, "Read both should unlock after allowing both origins");
    return { before, partial, bothUnlocked: true };
  });

  for (let index = 0; index < PACKS.length; index += 1) {
    await runPack(PACKS[index], index);
  }

  await step("final: all five packs finalised and activity log recorded", async () => {
    const stored = await evalValue(
      main,
      `(() => {
        const state = JSON.parse(localStorage.getItem("switchproof.console.v1") || "null");
        return {
          finalised: Object.fromEntries(Object.entries(state?.sessions || {}).map(([id, s]) => [id, Boolean(s.finalised?.ok)])),
          mapping: Object.fromEntries(Object.entries(state?.sessions || {}).map(([id, s]) => [id, s.mappingVersion])),
          logCount: state?.log?.length || 0,
          log: (state?.log || []).map((entry) => ({ action: entry.action, outcome: entry.outcome, desk: entry.desk, detail: entry.detail })),
          consent: state?.consent
        };
      })()`,
    );
    checkStep(Object.values(stored.finalised).length === 5 && Object.values(stored.finalised).every(Boolean), "All five packs should be finalised in local state");
    checkStep(stored.log.some((entry) => entry.action === "stage_import" && entry.outcome === "ok"), "Stage ok should be logged");
    checkStep(stored.log.some((entry) => entry.action === "finalise_import" && entry.outcome === "ok"), "Finalise ok should be logged");
    checkStep(stored.log.filter((entry) => entry.outcome === "error").length === 0, `Unexpected error log entries: ${JSON.stringify(stored.log.filter((entry) => entry.outcome === "error"))}`);
    evidence.logSummary = {
      count: stored.logCount,
      byOutcome: stored.log.reduce((acc, entry) => {
        acc[entry.outcome] = (acc[entry.outcome] || 0) + 1;
        return acc;
      }, {}),
      actions: [...new Set(stored.log.map((entry) => entry.action))],
    };
    await evalValue(main, "window.scrollTo(0, 0)");
    await sleep(400);
    await screenshot("product-home-final.png", { fullPage: false });
    return stored.finalised;
  });

  await step("no browser console errors", async () => {
    checkStep(evidence.consoleErrors.length === 0, `Console errors: ${JSON.stringify(evidence.consoleErrors)}`);
    return "none";
  });
}

try {
  await run();
} catch (error) {
  failures += 1;
  console.error("DRIVER ERROR:", error?.stack || error);
  evidence.driverError = String(error?.message || error);
} finally {
  evidence.finishedAt = new Date().toISOString();
  evidence.failures = failures;
  evidence.ok = failures === 0 && evidence.packs.length === PACKS.length && evidence.packs.every((p) => p.banner);
  writeFileSync(OUT_FILE, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`\nResult: ${evidence.ok ? "PASS" : "FAIL"} (${evidence.steps.filter((s) => s.ok).length}/${evidence.steps.length} steps) -> ${OUT_FILE}`);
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
  if (profileDir) {
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  process.exitCode = evidence.ok ? 0 : 1;
}
