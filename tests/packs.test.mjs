import assert from "node:assert/strict";
import test from "node:test";

import { PACKS, PACK_IDS, getPack, packSummary } from "../shared/packs.js";
import { BATCH_IDS, describeBatch, exportBatch, listBatches } from "../shared/source-data.js";

test("there are five packs with unique ids and matching batch ids", () => {
  assert.deepEqual(PACK_IDS, ["support", "crm", "invoicing", "projects", "ecommerce"]);
  assert.equal(PACKS.length, 5);
  assert.equal(new Set(PACKS.map((p) => p.id)).size, 5);
  for (const pack of PACKS) {
    assert.equal(typeof pack.batchId, "string");
    assert.ok(pack.rules.collections[pack.mapping.collection], `${pack.id}: mapping collection exists`);
    const mappedField = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
    assert.ok(mappedField?.enum, `${pack.id}: mapping field is an enum`);
  }
  assert.deepEqual([...BATCH_IDS].sort(), PACKS.map((p) => p.batchId).sort());
});

test("every pack has at least one source value that needs a human mapping decision", async () => {
  for (const pack of PACKS) {
    const batch = await exportBatch(pack.batchId);
    const enumValues = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field].enum;
    const values = new Set(batch.collections[pack.mapping.collection].map((r) => r[pack.mapping.field]));
    const unmapped = [...values].filter((v) => !enumValues.includes(v));
    assert.ok(unmapped.length > 0, `${pack.id}: expected at least one unmapped source value`);
  }
});

test("source batches are fresh copies and include the intended deliberate defects", async () => {
  const first = await exportBatch("SUP-001");
  first.collections.tickets[0].subject = "mutated";
  const second = await exportBatch("SUP-001");
  assert.notEqual(second.collections.tickets[0].subject, "mutated");
  const missing = second.collections.tickets.find((t) => t.id === "T-1003");
  assert.equal(missing.attachment.available, false);
  assert.equal(missing.attachment.content, null);
  const present = second.collections.tickets.find((t) => t.id === "T-1004");
  assert.equal(present.attachment.available, true);
  assert.equal(present.attachment.sha256.length, 64);

  const crm = await exportBatch("CRM-001");
  assert.ok(crm.collections.deals.some((d) => d.companyRef === "CO-99"));
  assert.ok(crm.collections.deals.some((d) => d.currency === "XYZ"));

  const inv = await exportBatch("INV-001");
  const numbers = inv.collections.invoices.map((i) => i.number);
  assert.ok(numbers.length > new Set(numbers).size, "duplicate invoice number");
  assert.ok(inv.collections.invoiceLines.some((l) => l.taxCodeRef === "TX-99"));

  const prj = await exportBatch("PRJ-001");
  const tasks = new Map(prj.collections.tasks.map((t) => [t.id, t]));
  assert.ok(tasks.get("PT-04").dependsOn.includes("PT-05"));
  assert.ok(tasks.get("PT-05").dependsOn.includes("PT-04"));
  assert.ok(tasks.has("PT-04") && tasks.get("PT-04").assigneeRef === "A-99");

  const ecm = await exportBatch("ECM-001");
  const skus = ecm.collections.variants.map((v) => v.sku);
  assert.ok(skus.length > new Set(skus).size, "duplicate SKU");
  assert.ok(ecm.collections.orderLines.some((l) => l.sku === "SKU-404"));
});

test("describeBatch, listBatches and packSummary expose safe summaries", async () => {
  const described = describeBatch("CRM-001");
  assert.equal(described.packId, "crm");
  assert.equal(described.collections.deals.count, 5);
  assert.ok(described.collections.deals.fields.includes("stage"));
  assert.equal(describeBatch("NOPE"), null);
  assert.equal(listBatches().length, 5);

  const summary = packSummary(getPack("support"));
  assert.equal(summary.id, "support");
  assert.equal(summary.mappingLabel, "Ticket status");
  assert.ok(summary.targetCollections.some((c) => c.name === "tickets"));
  assert.equal(JSON.stringify(summary).includes("aarav"), false, "summary contains no record data");
});
