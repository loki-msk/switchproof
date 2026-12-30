// Live check of the optional .NET notary: health, CORS, notarise, browser-compatible
// WebCrypto verification and the public /api/verify endpoint.
//
//   node tools/notary-live-test.mjs
//   NOTARY_URL=https://switchproof-notary.onrender.com node tools/notary-live-test.mjs
//
// The console origin used for the request defaults to the GitHub Pages origin. Override
// with NOTARY_TEST_ORIGIN for a local notary run whose allow-list is the default.

import { webcrypto } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalJson, sha256Hex, utf8Bytes } from "../shared/canonical.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOG_DIR = path.join(ROOT, "logs");
const BASE = (process.env.NOTARY_URL || "http://127.0.0.1:8093").replace(/\/+$/, "");
const CONSOLE_ORIGIN = process.env.NOTARY_TEST_ORIGIN || "https://loki-msk.github.io";
const OUT_FILE = process.env.NOTARY_RESULT || path.join(LOG_DIR, "notary-live-test.json");
const subtle = webcrypto.subtle;

const results = [];

function record(ok, step, detail) {
  results.push({ ok, step, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${step}${detail === undefined ? "" : ` :: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
}

function base64urlToBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Not base64url.");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  return new Uint8Array(Buffer.from(padded, "base64"));
}

function bytesToBase64url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function readJson(response) {
  const text = await response.text();
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

async function verifyInBrowser(attestation, publicKey) {
  const { statement } = attestation;
  const computedDigest = await sha256Hex(canonicalJson(statement));
  if (computedDigest !== attestation.statementDigest) return { ok: false, reason: "statement digest mismatch" };
  if (attestation.version !== 1 || attestation.algorithm !== "ES256") return { ok: false, reason: "unsupported attestation" };
  if (attestation.keyId !== publicKey.keyId) return { ok: false, reason: "key id mismatch" };
  const jwk = publicKey.jwk;
  const key = await subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const signingBody = {
    version: attestation.version,
    algorithm: attestation.algorithm,
    keyId: attestation.keyId,
    issuedAt: attestation.issuedAt,
    statement,
    statementDigest: attestation.statementDigest,
  };
  const signature = base64urlToBytes(attestation.signature);
  if (signature.length !== 64) return { ok: false, reason: "signature is not 64 bytes" };
  const valid = await subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    signature,
    utf8Bytes(canonicalJson(signingBody)),
  );
  return { ok: valid, reason: valid ? null : "signature did not verify" };
}

async function main() {
  mkdirSync(LOG_DIR, { recursive: true });
  const state = { base: BASE, consoleOrigin: CONSOLE_ORIGIN };

  let healthResponse;
  try {
    healthResponse = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(90000) });
  } catch (error) {
    record(false, "notary reachable", String(error?.cause?.code || error?.message || error));
    finish();
    return;
  }
  const health = await readJson(healthResponse);
  record(healthResponse.ok && health.json?.ok === true && health.json?.algorithm === "ES256", "health", health.json);
  if (!healthResponse.ok || health.json?.ok !== true) {
    finish();
    return;
  }
  state.keyId = health.json.keyId;

  const keyResponse = await fetch(`${BASE}/api/public-key`, { signal: AbortSignal.timeout(30000) });
  const keyBody = await readJson(keyResponse);
  const publicKey = keyBody.json;
  const keyOk =
    keyResponse.ok &&
    publicKey?.algorithm === "ES256" &&
    publicKey?.keyId === state.keyId &&
    publicKey?.jwk?.kty === "EC" &&
    publicKey?.jwk?.crv === "P-256" &&
    base64urlToBytes(publicKey.jwk.x).length === 32 &&
    base64urlToBytes(publicKey.jwk.y).length === 32 &&
    typeof publicKey.pem === "string" &&
    publicKey.pem.includes("BEGIN PUBLIC KEY") &&
    !keyBody.text.includes("PRIVATE KEY");
  record(keyOk, "public key is public P-256 material", { keyId: publicKey?.keyId, jwk: publicKey?.jwk });

  const statement = {
    kind: "switchproof.finalisation",
    packId: "support",
    batchId: "SUP-001",
    mappingVersion: 2,
    stagedDigest: "d66d9e2693b0c5c9713878c3b7112683efad54e0c58cbd1db5f03a8569970b6b",
    finalisationReceipt: "f627a1aa3af4255effda5a479c78463379f3a51b582b17cbd56035a5c234f5fc",
    finalisedCount: 6,
    excludedCount: 1,
    consoleOrigin: CONSOLE_ORIGIN,
  };

  const notariseResponse = await fetch(`${BASE}/api/notarise`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: CONSOLE_ORIGIN },
    body: JSON.stringify({ statement }),
    signal: AbortSignal.timeout(90000),
  });
  const notariseBody = await readJson(notariseResponse);
  const attestation = notariseBody.json?.attestation;
  const allowOrigin = notariseResponse.headers.get("access-control-allow-origin");
  record(
    notariseResponse.status === 200 && notariseBody.json?.ok === true && Boolean(attestation),
    "notarise returns an attestation",
    { status: notariseResponse.status, cors: allowOrigin, keyId: attestation?.keyId, issuedAt: attestation?.issuedAt },
  );
  record(allowOrigin === CONSOLE_ORIGIN, "CORS allow-origin names the calling console", { allowOrigin });

  const browserCheck = attestation ? await verifyInBrowser(attestation, publicKey) : { ok: false, reason: "no attestation" };
  record(browserCheck.ok, "WebCrypto verifies the signature over canonical signing body", browserCheck);
  if (attestation && browserCheck.ok) {
    record((await sha256Hex(canonicalJson(attestation.statement))) === attestation.statementDigest, "statement digest recomputes", attestation.statementDigest);
    record(
      attestation.signature === bytesToBase64url(base64urlToBytes(attestation.signature)),
      "signature is canonical base64url (64 raw bytes)",
      { bytes: base64urlToBytes(attestation.signature).length },
    );
  }

  if (attestation) {
    const verifyResponse = await fetch(`${BASE}/api/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: CONSOLE_ORIGIN },
      body: JSON.stringify({ attestation }),
      signal: AbortSignal.timeout(30000),
    });
    const verifyBody = await readJson(verifyResponse);
    record(verifyResponse.status === 200 && verifyBody.json?.valid === true && verifyBody.json?.reason === null, "server /api/verify accepts the attestation", verifyBody.json);

    const tampered = JSON.parse(JSON.stringify(attestation));
    tampered.statement.finalisedCount += 1;
    const tamperedResponse = await fetch(`${BASE}/api/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: CONSOLE_ORIGIN },
      body: JSON.stringify({ attestation: tampered }),
      signal: AbortSignal.timeout(30000),
    });
    const tamperedBody = await readJson(tamperedResponse);
    record(tamperedResponse.status === 200 && tamperedBody.json?.valid === false && tamperedBody.json?.reason === "statement_digest_mismatch", "tampered count is rejected", tamperedBody.json);
  }

  const denied = await fetch(`${BASE}/api/notarise`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://not-allowed.example.test" },
    body: JSON.stringify({ statement: { ...statement, consoleOrigin: "https://not-allowed.example.test" } }),
    signal: AbortSignal.timeout(30000),
  });
  const deniedBody = await readJson(denied);
  record(
    denied.status === 403 && deniedBody.json?.error?.code === "origin_not_allowed" && !denied.headers.get("access-control-allow-origin"),
    "disallowed origin is refused without CORS access",
    { status: denied.status, cors: denied.headers.get("access-control-allow-origin") },
  );

  const oversized = await fetch(`${BASE}/api/notarise`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: CONSOLE_ORIGIN },
    body: JSON.stringify({ statement: { ...statement, padding: "x".repeat(17000) } }),
    signal: AbortSignal.timeout(30000),
  });
  const oversizedBody = await readJson(oversized);
  record(oversized.status === 413 && oversizedBody.json?.error?.code === "request_too_large", "oversized body is rejected", { status: oversized.status });

  finish();
}

function finish() {
  const passed = results.filter((entry) => entry.ok).length;
  const payload = {
    base: BASE,
    consoleOrigin: CONSOLE_ORIGIN,
    ranAt: new Date().toISOString(),
    passed,
    total: results.length,
    results,
  };
  mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`\nResult: ${passed === results.length ? "PASS" : "FAIL"} (${passed}/${results.length} checks) -> ${OUT_FILE}`);
  process.exitCode = passed === results.length ? 0 : 1;
}

main().catch((error) => {
  record(false, "unexpected error", String(error?.stack || error));
  finish();
});
