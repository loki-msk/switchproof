import assert from "node:assert/strict";
import test from "node:test";

import { canonicalJson, digestCanonical, isSha256Hex, sha256Hex, shortDigest } from "../shared/canonical.js";

test("canonicalJson sorts object keys recursively and preserves array order", () => {
  const a = { b: 1, a: { z: true, y: [3, 2, 1] } };
  const b = { a: { y: [3, 2, 1], z: true }, b: 1 };
  assert.equal(canonicalJson(a), '{"a":{"y":[3,2,1],"z":true},"b":1}');
  assert.equal(canonicalJson(a), canonicalJson(b));
});

test("canonicalJson handles null, strings and nested arrays", () => {
  assert.equal(canonicalJson(null), "null");
  assert.equal(canonicalJson("a\"b"), '"a\\"b"');
  assert.equal(canonicalJson([{ b: 2, a: 1 }, null]), '[{"a":1,"b":2},null]');
});

test("sha256Hex matches a known vector", async () => {
  const digest = await sha256Hex("abc");
  assert.equal(digest, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(isSha256Hex(digest), true);
});

test("digestCanonical is independent of key order", async () => {
  const one = await digestCanonical({ b: [1, 2], a: "x" });
  const two = await digestCanonical({ a: "x", b: [1, 2] });
  assert.equal(one, two);
  assert.equal(isSha256Hex(one), true);
});

test("shortDigest keeps short strings and trims long digests", () => {
  assert.equal(shortDigest("abc"), "abc");
  assert.equal(shortDigest("0123456789abcdef", 8), "01234567…");
});
