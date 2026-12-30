// Optional notarisation: the console sends only finalisation receipt metadata to the
// .NET notary, then verifies the returned ECDSA P-256 attestation in this browser
// with Web Crypto before attaching it to the proof. Record content is never sent.

import type {
  FinalisedReceipt,
  NotaryAttestation,
  Notarisation,
  NotaryConfig,
  NotaryPublicKey,
  NotaryStatement,
  PackId,
} from "../types";
import { canonicalJson, digestCanonical, shortDigest, utf8Bytes } from "./shared";

const NOTARY_TIMEOUT_MS = 90_000;
const HEX_64 = /^[0-9a-f]{64}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const STATEMENT_KEYS = [
  "kind",
  "packId",
  "batchId",
  "mappingVersion",
  "stagedDigest",
  "finalisationReceipt",
  "finalisedCount",
  "excludedCount",
  "consoleOrigin",
].sort();

export class NotaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotaryError";
  }
}

export function buildNotaryStatement(args: {
  packId: PackId;
  batchId: string;
  finalised: FinalisedReceipt;
  excludedCount: number;
  consoleOrigin: string;
}): NotaryStatement {
  return {
    kind: "switchproof.finalisation",
    packId: args.packId,
    batchId: args.batchId,
    mappingVersion: args.finalised.mappingVersion,
    stagedDigest: args.finalised.stagedDigest,
    finalisationReceipt: args.finalised.finalisationReceipt,
    finalisedCount: args.finalised.finalisedCount,
    excludedCount: args.excludedCount,
    consoleOrigin: args.consoleOrigin,
  };
}

/**
 * Ask for explicit consent before the first and only contact with the notary origin.
 * The dialog names the origin, the action and every field that will be sent. Cancel,
 * Escape or closing the dialog resolves false and sends nothing.
 */
export function requestNotaryConsent(notary: NotaryConfig, statement: NotaryStatement): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "sp-window-dialog notary-dialog";
    dialog.setAttribute("data-testid", "notary-consent-dialog");
    dialog.setAttribute("aria-labelledby", "sp-notary-title");
    dialog.setAttribute("aria-describedby", "sp-notary-text");

    const heading = document.createElement("h2");
    heading.id = "sp-notary-title";
    heading.tabIndex = -1;
    heading.textContent = "Send receipt metadata to the notary?";

    const text = document.createElement("p");
    text.id = "sp-notary-text";
    text.textContent = `SwitchProof will contact ${notary.label} at ${notary.origin} with POST /api/notarise. Only these receipt fields are sent. No record content, customer details, ticket text or order lines leave this page.`;

    const list = document.createElement("ul");
    list.className = "notary-consent-list";
    const items = [
      `Pack ${statement.packId} · batch ${statement.batchId} · mapping v${statement.mappingVersion}`,
      `Staged digest ${shortDigest(statement.stagedDigest, 16)} and finalisation receipt ${shortDigest(statement.finalisationReceipt, 16)} (both full 64-character hashes are sent)`,
      `${statement.finalisedCount} finalised records and ${statement.excludedCount} excluded records (counts only)`,
      `This console origin: ${statement.consoleOrigin}`,
    ];
    for (const line of items) {
      const item = document.createElement("li");
      item.textContent = line;
      list.append(item);
    }

    const note = document.createElement("p");
    note.className = "sp-window-note";
    note.textContent =
      "The notary signs these values with a timestamp and returns its public attestation, which this browser checks before attaching it to your proof report. The free-tier notary may take up to a minute to wake. It cannot read the records or change either desk.";

    const actions = document.createElement("div");
    actions.className = "sp-window-actions";
    const send = document.createElement("button");
    send.type = "button";
    send.className = "btn primary";
    send.setAttribute("data-testid", "notary-send");
    send.textContent = "Send metadata to notary";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn ghost";
    cancel.setAttribute("data-testid", "notary-cancel");
    cancel.textContent = "Cancel - send nothing";

    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };
    send.addEventListener("click", () => settle(true));
    cancel.addEventListener("click", () => settle(false));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      settle(false);
    });
    dialog.addEventListener("close", () => settle(false));
    actions.append(send, cancel);
    dialog.append(heading, text, list, note, actions);
    document.body.append(dialog);
    dialog.showModal();
    // Start on the heading so a stray Enter cannot send anything.
    heading.focus();
  });
}

function base64urlToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64URL.test(value) || value.length % 4 === 1) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    let reencoded = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    return reencoded === value ? bytes : null;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validIssuedAt(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().replace(".000Z", "Z") === value;
}

function parseAttestation(raw: unknown): NotaryAttestation | null {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== 1 || raw.algorithm !== "ES256") return null;
  if (typeof raw.keyId !== "string" || typeof raw.issuedAt !== "string" || !validIssuedAt(raw.issuedAt)) return null;
  if (typeof raw.statementDigest !== "string" || !HEX_64.test(raw.statementDigest)) return null;
  if (typeof raw.signature !== "string") return null;
  if (!isPlainObject(raw.statement)) return null;
  const statement = raw.statement;
  const keys = Object.keys(statement).sort();
  if (keys.length !== STATEMENT_KEYS.length || keys.some((key, index) => key !== STATEMENT_KEYS[index])) return null;
  if (
    statement.kind !== "switchproof.finalisation" ||
    typeof statement.packId !== "string" ||
    typeof statement.batchId !== "string" ||
    !Number.isInteger(statement.mappingVersion) ||
    typeof statement.stagedDigest !== "string" ||
    typeof statement.finalisationReceipt !== "string" ||
    !Number.isInteger(statement.finalisedCount) ||
    !Number.isInteger(statement.excludedCount) ||
    typeof statement.consoleOrigin !== "string"
  ) {
    return null;
  }
  return raw as unknown as NotaryAttestation;
}

function parsePublicKey(raw: unknown): NotaryPublicKey | null {
  if (!isPlainObject(raw) || raw.ok !== true) return null;
  if (raw.algorithm !== "ES256" || typeof raw.keyId !== "string" || typeof raw.pem !== "string") return null;
  if (!isPlainObject(raw.jwk)) return null;
  const jwk = raw.jwk;
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") return null;
  const x = base64urlToBytes(jwk.x);
  const y = base64urlToBytes(jwk.y);
  if (!x || !y || x.length !== 32 || y.length !== 32) return null;
  return {
    keyId: raw.keyId,
    algorithm: raw.algorithm,
    jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    pem: raw.pem,
  };
}

/**
 * Verify an attestation in the browser using Web Crypto. The expected statement makes
 * sure the notary signed exactly the receipt values this console finalised.
 */
export async function verifyAttestationInBrowser(
  attestation: NotaryAttestation,
  publicKey: NotaryPublicKey,
  expectedStatement: NotaryStatement,
): Promise<{ ok: boolean; reason: string | null }> {
  if (attestation.keyId !== publicKey.keyId) return { ok: false, reason: "key id does not match" };
  if (canonicalJson(attestation.statement) !== canonicalJson(expectedStatement)) {
    return { ok: false, reason: "signed statement does not match this finalisation" };
  }
  const computedDigest = await digestCanonical(attestation.statement);
  if (computedDigest !== attestation.statementDigest) {
    return { ok: false, reason: "statement digest does not match" };
  }
  const signature = base64urlToBytes(attestation.signature);
  if (!signature || signature.length !== 64) return { ok: false, reason: "signature is not a 64-byte P-256 signature" };
  if (!globalThis.crypto?.subtle) return { ok: false, reason: "Web Crypto is unavailable in this browser context" };

  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: publicKey.jwk.kty, crv: publicKey.jwk.crv, x: publicKey.jwk.x, y: publicKey.jwk.y },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const signingBody = {
      version: attestation.version,
      algorithm: attestation.algorithm,
      keyId: attestation.keyId,
      issuedAt: attestation.issuedAt,
      statement: attestation.statement,
      statementDigest: attestation.statementDigest,
    };
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      signature,
      utf8Bytes(canonicalJson(signingBody)),
    );
    return { ok: valid, reason: valid ? null : "signature did not verify" };
  } catch {
    return { ok: false, reason: "public key could not be imported" };
  }
}

async function readResponse(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await response.text();
    if (!text) return null;
    const parsed = JSON.parse(text) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function serverMessage(body: Record<string, unknown> | null): string | null {
  const error = body?.error;
  if (isPlainObject(error) && typeof error.message === "string") return error.message;
  return null;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NOTARY_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store",
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new NotaryError(
        `The notary did not answer within ${Math.round(NOTARY_TIMEOUT_MS / 1000)} seconds. On the free tier it may still be waking. Your proof report is unchanged; try again in a minute.`,
      );
    }
    throw new NotaryError(
      "The notary could not be reached from this browser. It may be waking up, offline, or blocking this origin. Your proof report is unchanged; try again in a minute.",
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask the notary to attest the statement, then check the returned signature locally.
 * Throws NotaryError with a user-facing reason; never returns an unverified attestation.
 */
export async function notariseProof(notary: NotaryConfig, statement: NotaryStatement): Promise<Notarisation> {
  const at = new Date().toISOString();
  const response = await fetchWithTimeout(`${notary.base}api/notarise`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ statement }),
  });
  const body = await readResponse(response);
  if (!response.ok) {
    const detail = serverMessage(body);
    if (response.status === 403) {
      throw new NotaryError(
        detail || "The notary does not allow this console origin. Check SWITCHPROOF_ALLOWED_ORIGINS on the notary deployment.",
      );
    }
    if (response.status === 400) {
      throw new NotaryError(detail || "The notary rejected the receipt metadata as malformed.");
    }
    throw new NotaryError(
      detail || `The notary returned HTTP ${response.status}. It may still be waking on the free tier; try again shortly.`,
    );
  }
  const attestation = parseAttestation(body?.attestation);
  if (!attestation) throw new NotaryError("The notary returned an attestation in an unexpected shape.");

  const keyResponse = await fetchWithTimeout(`${notary.base}api/public-key`, { method: "GET" });
  const keyBody = await readResponse(keyResponse);
  if (!keyResponse.ok) {
    throw new NotaryError(`The notary's public key could not be read (HTTP ${keyResponse.status}).`);
  }
  const publicKey = parsePublicKey(keyBody);
  if (!publicKey) throw new NotaryError("The notary returned a public key in an unexpected shape.");

  const verification = await verifyAttestationInBrowser(attestation, publicKey, statement);
  if (!verification.ok) {
    throw new NotaryError(`The notary's attestation did not verify in this browser: ${verification.reason}.`);
  }
  return {
    ok: true,
    verified: true,
    attestation,
    publicKey,
    notaryUrl: notary.base,
    at,
  };
}
