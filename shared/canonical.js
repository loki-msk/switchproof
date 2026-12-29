// Deterministic serialisation and hashing shared by the console, the demo desks and tests.
// Pure functions: no DOM, no network, no clock. Works in browsers (Web Crypto) and Node 22+.

const encoder = new TextEncoder();

/**
 * Stable JSON: object keys sorted recursively, so digests do not depend on key order.
 * Values that JSON.stringify would omit (undefined, functions) are rejected by callers
 * building payloads, not silently dropped here.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/** UTF-8 bytes of a string. */
export function utf8Bytes(text) {
  return encoder.encode(text);
}

/** Lowercase hex SHA-256 of a UTF-8 string. */
export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Lowercase hex SHA-256 of any JSON-serialisable value, using canonical JSON. */
export async function digestCanonical(value) {
  return sha256Hex(canonicalJson(value));
}

/** True for a lowercase 64-character SHA-256 hex string. */
export function isSha256Hex(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** A short display form of a digest. */
export function shortDigest(digest, length = 12) {
  return typeof digest === "string" && digest.length > length ? `${digest.slice(0, length)}…` : String(digest ?? "");
}
