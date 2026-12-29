// Synthetic source data for every SwitchProof domain pack.
//
// Fictional platforms, synthetic records only. No real customer, company, invoice,
// project or order is represented. Each batch deliberately contains a small number of
// defects so the console can show mapping decisions and named exceptions.
//
// This module is used by the read-only SourceSuite demo desk and by the test suite.

import { sha256Hex, utf8Bytes } from "./canonical.js";

export const EXPORTED_AT = "2026-12-29T00:00:00Z";

const RAW_BATCHES = {
  "SUP-001": {
    packId: "support",
    source: { name: "SourceSuite Support (demo)", schemaVersion: "sourcesuite-support/1" },
    note: "Synthetic support queue. Status is free text; one attachment reference has no stored content.",
    collections: {
      customers: [
        { id: "C-01", name: "Aarav Sharma", email: "aarav.sharma@example.test" },
        { id: "C-02", name: "Bianca Rossi", email: "bianca.rossi@example.test" },
        { id: "C-03", name: "Chen Wei", email: "chen.wei@example.test" },
      ],
      tickets: [
        {
          id: "T-1001",
          subject: "Cannot reset password",
          status: "open",
          priority: "normal",
          customerRef: "C-01",
          comments: [
            { author: "customer", text: "The reset link says it has expired.", at: "2026-12-01T09:05:00Z" },
            { author: "agent", text: "Sent a fresh link; waiting for confirmation.", at: "2026-12-01T09:40:00Z" },
          ],
          attachment: null,
          updatedAt: "2026-12-01T09:40:00Z",
        },
        {
          id: "T-1002",
          subject: "Refund for duplicate charge",
          status: "Pending - Customer",
          priority: "high",
          customerRef: "C-02",
          comments: [
            { author: "customer", text: "I was charged twice for the same month.", at: "2026-12-02T11:10:00Z" },
            { author: "agent", text: "Raised a refund request; waiting for the customer's confirmation.", at: "2026-12-02T12:00:00Z" },
          ],
          attachment: null,
          updatedAt: "2026-12-02T12:00:00Z",
        },
        {
          id: "T-1003",
          subject: "Invoice PDF missing",
          status: "closed",
          priority: "low",
          customerRef: "C-03",
          comments: [
            { author: "customer", text: "Where can I download last month's invoice?", at: "2026-12-03T08:15:00Z" },
            { author: "agent", text: "Attached the synthetic invoice copy.", at: "2026-12-03T08:30:00Z" },
            { author: "customer", text: "Got it, thank you.", at: "2026-12-03T08:45:00Z" },
          ],
          // The file reference survived, but the stored content is missing from the export.
          attachment: { fileName: "invoice-1042.txt", content: null },
          updatedAt: "2026-12-03T08:45:00Z",
        },
        {
          id: "T-1004",
          subject: "Export button does nothing",
          status: "open",
          priority: "urgent",
          customerRef: "C-01",
          comments: [
            { author: "customer", text: "Clicking export shows an error in the browser console.", at: "2026-12-04T14:05:00Z" },
          ],
          attachment: {
            fileName: "browser-console.txt",
            content: "Synthetic browser console excerpt for the SwitchProof demo. Not real customer data.\nError: export failed with code DEMO-42.\n",
          },
          updatedAt: "2026-12-04T14:05:00Z",
        },
      ],
    },
  },

  "CRM-001": {
    packId: "crm",
    source: { name: "SourceSuite CRM (demo)", schemaVersion: "sourcesuite-crm/1" },
    note: "Synthetic sales pipeline. One deal has a free-text stage, one points at a missing company and uses an unsupported currency.",
    collections: {
      owners: [
        { id: "O-01", name: "Priya Nair", email: "priya.nair@example.test" },
        { id: "O-02", name: "Daniel Okafor", email: "daniel.okafor@example.test" },
      ],
      companies: [
        { id: "CO-01", name: "Northwind Labs (synthetic)", domain: "northwind-labs.example.test", ownerRef: "O-01" },
        { id: "CO-02", name: "Blue Harbor Foods (synthetic)", domain: "blueharbor.example.test", ownerRef: "O-02" },
        { id: "CO-03", name: "Kestrel Analytics (synthetic)", domain: "kestrel.example.test", ownerRef: "O-01" },
      ],
      contacts: [
        { id: "CT-01", name: "Meera Iyer", email: "meera.iyer@example.test", companyRef: "CO-01", ownerRef: "O-01" },
        { id: "CT-02", name: "Lucas Meyer", email: "lucas.meyer@example.test", companyRef: "CO-02", ownerRef: "O-02" },
        { id: "CT-03", name: "Sofia Alvarez", email: "sofia.alvarez@example.test", companyRef: "CO-03", ownerRef: "O-01" },
        { id: "CT-04", name: "Ethan Park", email: "ethan.park@example.test", companyRef: "CO-01", ownerRef: "O-02" },
      ],
      deals: [
        { id: "D-01", name: "Northwind Labs renewal", stage: "negotiation", amount: 24000, currency: "USD", companyRef: "CO-01", contactRef: "CT-01", ownerRef: "O-01" },
        { id: "D-02", name: "Blue Harbor expansion", stage: "Verbal Yes", amount: 18500, currency: "USD", companyRef: "CO-02", contactRef: "CT-02", ownerRef: "O-02" },
        { id: "D-03", name: "Kestrel pilot", stage: "prospecting", amount: 7200, currency: "EUR", companyRef: "CO-03", contactRef: "CT-03", ownerRef: "O-01" },
        { id: "D-04", name: "Orphan account deal", stage: "proposal", amount: 9900, currency: "XYZ", companyRef: "CO-99", contactRef: "CT-04", ownerRef: "O-02" },
        { id: "D-05", name: "Northwind add-on", stage: "closed_won", amount: 5400, currency: "USD", companyRef: "CO-01", contactRef: "CT-04", ownerRef: "O-01" },
      ],
    },
  },

  "INV-001": {
    packId: "invoicing",
    source: { name: "SourceSuite Billing (demo)", schemaVersion: "sourcesuite-billing/1" },
    note: "Synthetic billing history. One invoice status is free text, one invoice total is wrong, one invoice number repeats and one line uses an unknown tax code.",
    collections: {
      customers: [
        { id: "IC-01", name: "Cedar & Co (synthetic)", email: "billing@cedar.example.test" },
        { id: "IC-02", name: "Lumen Studio (synthetic)", email: "accounts@lumen.example.test" },
        { id: "IC-03", name: "Palm Ridge Hotel (synthetic)", email: "finance@palmridge.example.test" },
      ],
      taxCodes: [
        { id: "TX-01", code: "GST-18", name: "GST 18%", rate: 18 },
        { id: "TX-02", code: "GST-5", name: "GST 5%", rate: 5 },
        { id: "TX-03", code: "EXEMPT", name: "Exempt", rate: 0 },
      ],
      invoices: [
        { id: "INV-1001", number: "INV-2026-001", customerRef: "IC-01", currency: "INR", status: "paid", issuedAt: "2026-11-02", subtotal: 1000, taxTotal: 180, total: 1180 },
        { id: "INV-1002", number: "INV-2026-002", customerRef: "IC-02", currency: "INR", status: "Awaiting payment", issuedAt: "2026-11-15", subtotal: 2000, taxTotal: 100, total: 2100 },
        { id: "INV-1003", number: "INV-2026-003", customerRef: "IC-03", currency: "USD", status: "sent", issuedAt: "2026-11-20", subtotal: 500, taxTotal: 0, total: 520 },
        { id: "INV-1004", number: "INV-2026-002", customerRef: "IC-01", currency: "INR", status: "draft", issuedAt: "2026-11-21", subtotal: 354, taxTotal: 0, total: 354 },
      ],
      invoiceLines: [
        { id: "IL-01", invoiceRef: "INV-1001", description: "Monthly bookkeeping", quantity: 1, unitPrice: 1000, taxCodeRef: "TX-01", lineTotal: 1000 },
        { id: "IL-02", invoiceRef: "INV-1002", description: "Design retainer", quantity: 1, unitPrice: 2000, taxCodeRef: "TX-02", lineTotal: 2000 },
        { id: "IL-03", invoiceRef: "INV-1003", description: "Room block", quantity: 2, unitPrice: 250, taxCodeRef: "TX-03", lineTotal: 500 },
        { id: "IL-04", invoiceRef: "INV-1004", description: "Advisory call", quantity: 1, unitPrice: 300, taxCodeRef: "TX-99", lineTotal: 300 },
        { id: "IL-05", invoiceRef: "INV-1004", description: "Follow-up review", quantity: 1, unitPrice: 54, taxCodeRef: "TX-01", lineTotal: 54 },
      ],
    },
  },

  "PRJ-001": {
    packId: "projects",
    source: { name: "SourceSuite Projects (demo)", schemaVersion: "sourcesuite-projects/1" },
    note: "Synthetic projects. One task status is free text, one task points at a missing assignee and has a due date before its start date, and two tasks depend on each other.",
    collections: {
      assignees: [
        { id: "A-01", name: "Nadia Khan", email: "nadia.khan@example.test" },
        { id: "A-02", name: "Tom Becker", email: "tom.becker@example.test" },
        { id: "A-03", name: "Ishaan Rao", email: "ishaan.rao@example.test" },
      ],
      projects: [
        { id: "P-01", name: "Website refresh", ownerRef: "A-01", startsOn: "2026-11-01", dueOn: "2026-12-20" },
        { id: "P-02", name: "Mobile onboarding", ownerRef: "A-02", startsOn: "2026-11-10", dueOn: "2027-01-15" },
      ],
      tasks: [
        { id: "PT-01", projectRef: "P-01", title: "Audit current pages", status: "done", assigneeRef: "A-01", startsOn: "2026-11-01", dueOn: "2026-11-07", dependsOn: [] },
        { id: "PT-02", projectRef: "P-01", title: "Design new navigation", status: "in_progress", assigneeRef: "A-02", startsOn: "2026-11-08", dueOn: "2026-11-21", dependsOn: ["PT-01"] },
        { id: "PT-03", projectRef: "P-02", title: "Map onboarding steps", status: "Blocked - External", assigneeRef: "A-03", startsOn: "2026-11-10", dueOn: "2026-11-18", dependsOn: [] },
        { id: "PT-04", projectRef: "P-02", title: "Build welcome screens", status: "review", assigneeRef: "A-99", startsOn: "2026-11-19", dueOn: "2026-11-15", dependsOn: ["PT-05"] },
        { id: "PT-05", projectRef: "P-02", title: "Wire analytics events", status: "todo", assigneeRef: "A-02", startsOn: "2026-11-16", dueOn: "2026-11-25", dependsOn: ["PT-04"] },
      ],
    },
  },

  "ECM-001": {
    packId: "ecommerce",
    source: { name: "SourceSuite Commerce (demo)", schemaVersion: "sourcesuite-commerce/1" },
    note: "Synthetic catalog and orders. One SKU is duplicated, one variant points at a missing product, one order status is free text, and one order has an unknown SKU and a total that does not match its lines.",
    collections: {
      categories: [
        { id: "CAT-01", name: "Home", slug: "home" },
        { id: "CAT-02", name: "Outdoor", slug: "outdoor" },
        { id: "CAT-03", name: "Desk", slug: "desk" },
      ],
      products: [
        { id: "P-01", name: "Linen Desk Mat", categoryRef: "CAT-03", price: 29.5, stock: 120 },
        { id: "P-02", name: "Trail Bottle", categoryRef: "CAT-02", price: 18, stock: 80 },
        { id: "P-03", name: "Reading Lamp", categoryRef: "CAT-03", price: 42, stock: 35 },
        { id: "P-04", name: "Orphan Sample", categoryRef: "CAT-01", price: 5, stock: 10 },
      ],
      variants: [
        { id: "V-01", sku: "SKU-100", productRef: "P-01", price: 29.5, stock: 60 },
        { id: "V-02", sku: "SKU-100", productRef: "P-01", price: 31, stock: 20 },
        { id: "V-03", sku: "SKU-200", productRef: "P-02", price: 18, stock: 80 },
        { id: "V-04", sku: "SKU-300", productRef: "P-03", price: 42, stock: 35 },
        { id: "V-05", sku: "SKU-999", productRef: "P-99", price: 10, stock: 5 },
      ],
      orders: [
        { id: "O-01", number: "WEB-1001", customerEmail: "maya.singh@example.test", status: "paid", currency: "INR", total: 59 },
        { id: "O-02", number: "WEB-1002", customerEmail: "leo.fischer@example.test", status: "Part-paid", currency: "EUR", total: 36 },
        { id: "O-03", number: "WEB-1003", customerEmail: "zara.ali@example.test", status: "shipped", currency: "USD", total: 42 },
        { id: "O-04", number: "WEB-1004", customerEmail: "noah.brown@example.test", status: "pending", currency: "USD", total: 120 },
      ],
      orderLines: [
        { id: "OL-01", orderRef: "O-01", sku: "SKU-100", quantity: 2, unitPrice: 29.5, lineTotal: 59 },
        { id: "OL-02", orderRef: "O-02", sku: "SKU-200", quantity: 2, unitPrice: 18, lineTotal: 36 },
        { id: "OL-03", orderRef: "O-03", sku: "SKU-300", quantity: 1, unitPrice: 42, lineTotal: 42 },
        { id: "OL-04", orderRef: "O-04", sku: "SKU-404", quantity: 1, unitPrice: 100, lineTotal: 100 },
      ],
    },
  },
};

export const BATCH_IDS = Object.keys(RAW_BATCHES);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Export one synthetic batch, computing attachment metadata the way a real source would.
 * The returned object is a fresh copy; callers cannot mutate the fixture.
 */
export async function exportBatch(batchId) {
  const raw = RAW_BATCHES[batchId];
  if (!raw) {
    throw new Error(`Unknown batch "${batchId}". Available batches: ${BATCH_IDS.join(", ")}.`);
  }
  const collections = clone(raw.collections);
  if (batchId === "SUP-001") {
    for (const ticket of collections.tickets) {
      if (!ticket.attachment) continue;
      const content = ticket.attachment.content;
      if (typeof content === "string" && content.length > 0) {
        ticket.attachment = {
          fileName: ticket.attachment.fileName,
          available: true,
          sha256: await sha256Hex(content),
          size: utf8Bytes(content).length,
          content,
        };
      } else {
        ticket.attachment = {
          fileName: ticket.attachment.fileName,
          available: false,
          sha256: null,
          size: null,
          content: null,
        };
      }
    }
  }
  const counts = {};
  for (const [name, records] of Object.entries(collections)) counts[name] = records.length;
  return {
    batchId,
    packId: raw.packId,
    source: clone(raw.source),
    exportedAt: EXPORTED_AT,
    note: raw.note,
    collections,
    counts,
  };
}

/** Describe one batch's schema and counts without exporting full record bodies. */
export function describeBatch(batchId) {
  const raw = RAW_BATCHES[batchId];
  if (!raw) return null;
  const collections = {};
  for (const [name, records] of Object.entries(raw.collections)) {
    collections[name] = {
      count: records.length,
      fields: records.length ? Object.keys(records[0]) : [],
    };
  }
  return {
    batchId,
    packId: raw.packId,
    source: clone(raw.source),
    note: raw.note,
    collections,
  };
}

/** Summaries of every batch the source desk can export. */
export function listBatches() {
  return BATCH_IDS.map((batchId) => {
    const described = describeBatch(batchId);
    return {
      batchId,
      packId: described.packId,
      source: described.source.name,
      collections: Object.fromEntries(
        Object.entries(described.collections).map(([name, info]) => [name, info.count]),
      ),
    };
  });
}
