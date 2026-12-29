import assert from "node:assert/strict";
import test from "node:test";

import { getPack } from "../shared/packs.js";
import { exportBatch } from "../shared/source-data.js";
import {
  buildPlan,
  buildVerificationReceipt,
  initialMapping,
  mappingComplete,
  sourceValues,
  validate,
  validatePayload,
} from "../shared/engine.js";

const reasons = {
  support: { "tickets:T-1003": "Attachment content missing in source - migrate later" },
  crm: { "deals:D-04": "Missing company and unsupported currency" },
  invoicing: {
    "invoices:INV-1003": "Invoice total does not match its lines and tax",
    "invoices:INV-1004": "Duplicate invoice number and unknown tax code",
  },
  projects: {
    "tasks:PT-04": "Missing assignee, invalid dates and dependency cycle",
    "tasks:PT-05": "Dependency cycle with PT-04",
  },
  ecommerce: {
    "variants:V-02": "Duplicate SKU",
    "variants:V-05": "Missing product reference",
    "orders:O-04": "Order total does not match its lines",
  },
};

const mappingChoices = {
  support: { "Pending - Customer": "pending" },
  crm: { "Verbal Yes": "negotiation" },
  invoicing: { "Awaiting payment": "sent" },
  projects: { "Blocked - External": "blocked" },
  ecommerce: { "Part-paid": "paid" },
};

const expectedInitialCodes = {
  support: ["MISSING_ATTACHMENT", "UNMAPPED_VALUE"],
  crm: ["INVALID_VALUE", "ORPHAN_REF", "UNMAPPED_VALUE"],
  invoicing: ["DUPLICATE_VALUE", "INVOICE_TOTAL_MISMATCH", "ORPHAN_REF", "UNMAPPED_VALUE"],
  projects: ["DATE_ORDER", "DEPENDENCY_CYCLE", "ORPHAN_REF", "UNMAPPED_VALUE"],
  ecommerce: ["DUPLICATE_VALUE", "ORPHAN_REF", "ORDER_TOTAL_MISMATCH", "UNMAPPED_VALUE"],
};

test("initial mapping maps exact matches and leaves free-text values undecided", async () => {
  for (const pack of ["support", "crm", "invoicing", "projects", "ecommerce"].map(getPack)) {
    const batch = await exportBatch(pack.batchId);
    const values = sourceValues(pack, batch);
    const mapping = initialMapping(pack, batch);
    assert.equal(mappingComplete(pack, batch, mapping), false, `${pack.id}: mapping starts incomplete`);
    for (const value of values) {
      if (mapping[value] !== null) assert.equal(mapping[value], value, `${pack.id}: exact match only`);
    }
    const unresolved = values.filter((value) => mapping[value] === null);
    assert.deepEqual(unresolved, Object.keys(mappingChoices[pack.id]), `${pack.id}: expected unresolved values`);
  }
});

for (const packId of ["support", "crm", "invoicing", "projects", "ecommerce"]) {
  test(`${packId}: initial validation names the deliberate defects`, async () => {
    const pack = getPack(packId);
    const batch = await exportBatch(pack.batchId);
    const result = await validate({ pack, batch, mapping: initialMapping(pack, batch), mappingVersion: 1 });
    assert.equal(result.verified, false);
    assert.ok(result.counts.exceptions >= 2, `${packId}: several exceptions expected`);
    assert.equal(result.missingMappings.length, 1);
    assert.deepEqual(result.missingMappings[0].value, Object.keys(mappingChoices[packId])[0]);
    const codes = [...new Set(result.exceptions.map((e) => e.code))].sort();
    for (const expected of expectedInitialCodes[packId]) {
      assert.ok(codes.includes(expected), `${packId}: expected ${expected} in ${codes.join(", ")}`);
    }
    assert.ok(result.exceptions.every((e) => typeof e.message === "string" && e.message.length > 10));
    assert.ok(result.exceptions.every((e) => e.key === `${e.collection}:${e.recordId}`));
  });

  test(`${packId}: mapping and exclusions with reasons produce a verified plan`, async () => {
    const pack = getPack(packId);
    const batch = await exportBatch(pack.batchId);
    const mapping = { ...initialMapping(pack, batch), ...mappingChoices[packId] };
    assert.equal(mappingComplete(pack, batch, mapping), true);
    const result = await validate({
      pack,
      batch,
      mapping,
      mappingVersion: 1,
      exclusions: reasons[packId],
    });
    assert.equal(result.verified, true, `${packId}: expected verified, got ${JSON.stringify(result.exceptions)}`);
    assert.equal(result.exceptions.length, 0);
    assert.equal(result.missingMappings.length, 0);
    assert.equal(result.counts.verified, result.counts.total);
    assert.ok(result.counts.total > 0);
    assert.ok(result.counts.excluded >= Object.keys(reasons[packId]).length);
    assert.equal(result.plan.stagedDigest.length, 64);
  });
}

test("invoicing exclusion cascades to invoice lines; ecommerce cascades to order lines", async () => {
  const invoicing = getPack("invoicing");
  const invBatch = await exportBatch(invoicing.batchId);
  const inv = await validate({
    pack: invoicing,
    batch: invBatch,
    mapping: { ...initialMapping(invoicing, invBatch), "Awaiting payment": "sent" },
    exclusions: { "invoices:INV-1004": "Duplicate number" },
  });
  assert.ok(inv.excluded.some((e) => e.key === "invoiceLines:IL-04" && e.cascaded === true));
  assert.ok(inv.excluded.some((e) => e.key === "invoiceLines:IL-05" && e.cascaded === true));
  assert.ok(!inv.plan.collections.invoiceLines.some((l) => l.id === "IL-04"));

  const ecommerce = getPack("ecommerce");
  const ecmBatch = await exportBatch(ecommerce.batchId);
  const ecm = await validate({
    pack: ecommerce,
    batch: ecmBatch,
    mapping: { ...initialMapping(ecommerce, ecmBatch), "Part-paid": "paid" },
    exclusions: { "orders:O-04": "Order total mismatch" },
  });
  assert.ok(ecm.excluded.some((e) => e.key === "orderLines:OL-04" && e.cascaded === true));
  assert.ok(!ecm.plan.collections.orderLines.some((l) => l.id === "OL-04"));
});

test("plans are deterministic and independent of mapping key order", async () => {
  const pack = getPack("crm");
  const batch = await exportBatch(pack.batchId);
  const mapping = { ...initialMapping(pack, batch), "Verbal Yes": "negotiation" };
  const reordered = Object.fromEntries(Object.entries(mapping).reverse());
  const one = await buildPlan({ pack, batch, mapping, exclusions: reasons.crm });
  const two = await buildPlan({ pack, batch, mapping: reordered, exclusions: reasons.crm });
  assert.equal(one.stagedDigest, two.stagedDigest);
  assert.deepEqual(one.collections, two.collections);
});

test("verification receipt requires validation and a matching staging receipt", async () => {
  const pack = getPack("crm");
  const batch = await exportBatch(pack.batchId);
  const validation = await validate({
    pack,
    batch,
    mapping: { ...initialMapping(pack, batch), "Verbal Yes": "negotiation" },
    exclusions: reasons.crm,
  });
  const stagedReceipt = {
    ok: true,
    packId: pack.id,
    batchId: pack.batchId,
    mappingVersion: 1,
    stagedCount: validation.plan.totals.targetTotal,
    stagedDigest: validation.plan.stagedDigest,
  };
  const good = buildVerificationReceipt({ validation, stagedReceipt, batchId: pack.batchId });
  assert.equal(good.ok, true);
  assert.equal(good.receipt.verified, true);
  assert.equal(good.receipt.exceptions.length, 0);
  assert.equal(good.receipt.counts.verified, good.receipt.counts.total);

  const tampered = { ...stagedReceipt, stagedDigest: "0".repeat(64) };
  const bad = buildVerificationReceipt({ validation, stagedReceipt: tampered, batchId: pack.batchId });
  assert.equal(bad.ok, false);
  assert.equal(bad.receipt.verified, false);
  assert.ok(bad.mismatch.some((m) => m.includes("digest")));
});

test("validatePayload enforces required fields, enums, references and unique values", () => {
  const rules = {
    collections: {
      a: {
        primaryKey: "id",
        fields: {
          id: { type: "string", required: true },
          code: { type: "string", required: true, unique: true },
          kind: { type: "string", required: true, enum: ["x", "y"] },
          bId: { type: "string", required: true, ref: "b" },
        },
      },
      b: {
        primaryKey: "id",
        fields: { id: { type: "string", required: true } },
      },
    },
  };
  const issues = validatePayload(rules, {
    a: [
      { id: "A-1", code: "C1", kind: "x", bId: "B-1" },
      { id: "A-2", code: "C1", kind: "z", bId: "B-9" },
      { id: "A-3", code: "", kind: "x", bId: "B-1" },
    ],
    b: [{ id: "B-1" }],
  });
  const codes = issues.map((i) => `${i.code}:${i.recordId}:${i.field}`);
  assert.ok(codes.includes("DUPLICATE_VALUE:A-2:code"));
  assert.ok(codes.includes("INVALID_VALUE:A-2:kind"));
  assert.ok(codes.includes("ORPHAN_REF:A-2:bId"));
  assert.ok(codes.includes("MISSING_FIELD:A-3:code"));
});
