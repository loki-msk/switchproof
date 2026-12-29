// Domain packs for SwitchProof.
//
// A pack supplies synthetic source data (see source-data.js), the destination's published
// import rules, the one free-text field that needs a human mapping decision, and a
// transform from source records to target collections. The engine is pack-agnostic.
//
// Every pack and every record here is synthetic. The demo desks are fictional.

import { sha256Hex, utf8Bytes } from "./canonical.js";

const string = (extra = {}) => ({ type: "string", ...extra });
const integer = (extra = {}) => ({ type: "integer", ...extra });
const number = (extra = {}) => ({ type: "number", ...extra });
const date = (extra = {}) => ({ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", ...extra });

export const PACK_IDS = ["support", "crm", "invoicing", "projects", "ecommerce"];

export const PACKS = [
  // ------------------------------------------------------------------ support desk
  {
    id: "support",
    name: "Support desk",
    shortName: "Support",
    batchId: "SUP-001",
    glyph: "SD",
    accent: "#0f766e",
    tagline: "Tickets, customers, comments and attachments",
    description:
      "Move a support queue with nested comments and file attachments. The source has a free-text status and one attachment whose content is missing from the export.",
    source: { name: "SourceSuite Support (demo)", schemaVersion: "sourcesuite-support/1" },
    target: { name: "TargetSuite Support (demo)", rulesVersion: "targetsuite-support/1" },
    sourceCollections: [
      { name: "customers", label: "Customers" },
      { name: "tickets", label: "Tickets" },
    ],
    mapping: {
      collection: "tickets",
      field: "status",
      label: "Ticket status",
      help: "Pick the destination status for each source status that has no exact match.",
    },
    cascade: [],
    rules: {
      desk: "TargetSuite Support (demo)",
      rulesVersion: "targetsuite-support/1",
      note: "Synthetic import rules for the SwitchProof demo. Nothing here is a real helpdesk.",
      collections: {
        customers: {
          label: "Customers",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 120 }),
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
          },
        },
        tickets: {
          label: "Tickets",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            subject: string({ required: true, minLength: 1, maxLength: 200 }),
            status: string({ required: true, enum: ["open", "pending", "solved", "closed"] }),
            priority: string({ required: true, enum: ["low", "normal", "high", "urgent"] }),
            customerId: string({ required: true, ref: "customers" }),
            commentCount: integer({ required: true, min: 0, max: 10000 }),
            attachmentFileName: string({ minLength: 1, maxLength: 160 }),
            attachmentSha256: string({ minLength: 64, maxLength: 64, pattern: "^[0-9a-f]{64}$" }),
            attachmentSize: integer({ min: 0, max: 100000000 }),
          },
          checks: ["supportAttachmentPair"],
        },
      },
    },
    async transform(batch, mapping) {
      const issues = [];
      const customers = batch.collections.customers.map((c) => ({ id: c.id, name: c.name, email: c.email }));
      const tickets = [];
      for (const ticket of batch.collections.tickets) {
        const mappedStatus = typeof mapping[ticket.status] === "string" ? mapping[ticket.status] : "";
        const target = {
          id: ticket.id,
          subject: ticket.subject,
          status: mappedStatus,
          priority: ticket.priority,
          customerId: ticket.customerRef,
          commentCount: Array.isArray(ticket.comments) ? ticket.comments.length : 0,
        };
        if (ticket.attachment) {
          const att = ticket.attachment;
          const hasBytes = typeof att.content === "string" && att.content.length > 0;
          const digest = hasBytes ? await sha256Hex(att.content) : "";
          const size = hasBytes ? utf8Bytes(att.content).length : 0;
          if (att.available !== true || !hasBytes) {
            // No attachment fields are copied: a reference without stored bytes must not
            // look like a complete attachment to the destination.
            issues.push({
              code: "MISSING_ATTACHMENT",
              collection: "tickets",
              recordId: ticket.id,
              field: "attachment",
              message: `${ticket.id} references ${att.fileName ?? "an attachment"}, but the file content is missing from the source export. Restore the file or exclude the ticket with a recorded reason.`,
            });
          } else {
            target.attachmentFileName = att.fileName ?? "attachment";
            target.attachmentSha256 = digest;
            target.attachmentSize = size;
            if (att.sha256 !== digest || att.size !== size) {
              issues.push({
                code: "ATTACHMENT_MISMATCH",
                collection: "tickets",
                recordId: ticket.id,
                field: "attachment",
                message: `The source checksum or size for ${att.fileName} does not match its exported content.`,
              });
            }
          }
        }
        tickets.push(target);
      }
      return { collections: { customers, tickets }, issues };
    },
  },

  // ------------------------------------------------------------------ CRM
  {
    id: "crm",
    name: "CRM",
    shortName: "CRM",
    batchId: "CRM-001",
    glyph: "CR",
    accent: "#1d4ed8",
    tagline: "Owners, companies, contacts and deals",
    description:
      "Move a sales pipeline with owners, companies, contacts and deals. One deal has a free-text stage, one points at a company missing from the export, and one uses a currency the destination does not accept.",
    source: { name: "SourceSuite CRM (demo)", schemaVersion: "sourcesuite-crm/1" },
    target: { name: "TargetSuite CRM (demo)", rulesVersion: "targetsuite-crm/1" },
    sourceCollections: [
      { name: "owners", label: "Owners" },
      { name: "companies", label: "Companies" },
      { name: "contacts", label: "Contacts" },
      { name: "deals", label: "Deals" },
    ],
    mapping: {
      collection: "deals",
      field: "stage",
      label: "Deal stage",
      help: "Pick the destination stage for each source stage that has no exact match.",
    },
    cascade: [],
    rules: {
      desk: "TargetSuite CRM (demo)",
      rulesVersion: "targetsuite-crm/1",
      note: "Synthetic import rules for the SwitchProof demo. Nothing here is a real CRM.",
      collections: {
        owners: {
          label: "Owners",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 120 }),
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
          },
        },
        companies: {
          label: "Companies",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            domain: string({ required: true, minLength: 3, maxLength: 160 }),
            ownerId: string({ required: true, ref: "owners" }),
          },
        },
        contacts: {
          label: "Contacts",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 120 }),
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
            companyId: string({ required: true, ref: "companies" }),
            ownerId: string({ required: true, ref: "owners" }),
          },
        },
        deals: {
          label: "Deals",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            stage: string({ required: true, enum: ["prospecting", "proposal", "negotiation", "closed_won", "closed_lost"] }),
            amount: number({ required: true, min: 0 }),
            currency: string({ required: true, enum: ["USD", "EUR", "GBP", "INR"] }),
            companyId: string({ required: true, ref: "companies" }),
            contactId: string({ required: true, ref: "contacts" }),
            ownerId: string({ required: true, ref: "owners" }),
          },
        },
      },
    },
    async transform(batch, mapping) {
      const { owners, companies, contacts, deals } = batch.collections;
      return {
        collections: {
          owners: owners.map((o) => ({ id: o.id, name: o.name, email: o.email })),
          companies: companies.map((c) => ({ id: c.id, name: c.name, domain: c.domain, ownerId: c.ownerRef })),
          contacts: contacts.map((c) => ({
            id: c.id,
            name: c.name,
            email: c.email,
            companyId: c.companyRef,
            ownerId: c.ownerRef,
          })),
          deals: deals.map((d) => ({
            id: d.id,
            name: d.name,
            stage: typeof mapping[d.stage] === "string" ? mapping[d.stage] : "",
            amount: d.amount,
            currency: d.currency,
            companyId: d.companyRef,
            contactId: d.contactRef,
            ownerId: d.ownerRef,
          })),
        },
        issues: [],
      };
    },
  },

  // ------------------------------------------------------------------ invoicing
  {
    id: "invoicing",
    name: "Invoicing",
    shortName: "Invoicing",
    batchId: "INV-001",
    glyph: "IN",
    accent: "#b45309",
    tagline: "Customers, tax codes, invoices and lines",
    description:
      "Move billing history with invoice lines and tax codes. The destination recomputes invoice totals and rejects duplicate invoice numbers and unknown tax codes.",
    source: { name: "SourceSuite Billing (demo)", schemaVersion: "sourcesuite-billing/1" },
    target: { name: "TargetSuite Billing (demo)", rulesVersion: "targetsuite-billing/1" },
    sourceCollections: [
      { name: "customers", label: "Customers" },
      { name: "taxCodes", label: "Tax codes" },
      { name: "invoices", label: "Invoices" },
      { name: "invoiceLines", label: "Invoice lines" },
    ],
    mapping: {
      collection: "invoices",
      field: "status",
      label: "Invoice status",
      help: "Pick the destination status for each source status that has no exact match.",
    },
    cascade: [{ parent: "invoices", child: "invoiceLines", foreignKey: "invoiceRef" }],
    rules: {
      desk: "TargetSuite Billing (demo)",
      rulesVersion: "targetsuite-billing/1",
      note: "Synthetic import rules for the SwitchProof demo. Nothing here is real accounting software.",
      collections: {
        customers: {
          label: "Customers",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
          },
        },
        taxCodes: {
          label: "Tax codes",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            code: string({ required: true, unique: true, minLength: 1, maxLength: 20 }),
            name: string({ required: true, minLength: 1, maxLength: 80 }),
            rate: number({ required: true, min: 0, max: 100 }),
          },
        },
        invoices: {
          label: "Invoices",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            number: string({ required: true, unique: true, minLength: 1, maxLength: 40 }),
            customerId: string({ required: true, ref: "customers" }),
            currency: string({ required: true, enum: ["INR", "USD", "EUR", "GBP"] }),
            status: string({ required: true, enum: ["draft", "sent", "paid", "void"] }),
            issuedAt: date({ required: true }),
            subtotal: number({ required: true, min: 0 }),
            taxTotal: number({ required: true, min: 0 }),
            total: number({ required: true, min: 0 }),
          },
          checks: ["invoiceTotals"],
        },
        invoiceLines: {
          label: "Invoice lines",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            invoiceId: string({ required: true, ref: "invoices" }),
            description: string({ required: true, minLength: 1, maxLength: 200 }),
            quantity: number({ required: true, min: 0.0001 }),
            unitPrice: number({ required: true, min: 0 }),
            taxCodeId: string({ required: true, ref: "taxCodes" }),
            lineTotal: number({ required: true, min: 0 }),
          },
        },
      },
    },
    async transform(batch, mapping) {
      const { customers, taxCodes, invoices, invoiceLines } = batch.collections;
      return {
        collections: {
          customers: customers.map((c) => ({ id: c.id, name: c.name, email: c.email })),
          taxCodes: taxCodes.map((t) => ({ id: t.id, code: t.code, name: t.name, rate: t.rate })),
          invoices: invoices.map((i) => ({
            id: i.id,
            number: i.number,
            customerId: i.customerRef,
            currency: i.currency,
            status: typeof mapping[i.status] === "string" ? mapping[i.status] : "",
            issuedAt: i.issuedAt,
            subtotal: i.subtotal,
            taxTotal: i.taxTotal,
            total: i.total,
          })),
          invoiceLines: invoiceLines.map((l) => ({
            id: l.id,
            invoiceId: l.invoiceRef,
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            taxCodeId: l.taxCodeRef,
            lineTotal: l.lineTotal,
          })),
        },
        issues: [],
      };
    },
  },

  // ------------------------------------------------------------------ projects & tasks
  {
    id: "projects",
    name: "Projects & tasks",
    shortName: "Projects",
    batchId: "PRJ-001",
    glyph: "PJ",
    accent: "#7c3aed",
    tagline: "Assignees, projects and dependent tasks",
    description:
      "Move projects with assignees and task dependencies. The destination checks references, date order and rejects dependency cycles.",
    source: { name: "SourceSuite Projects (demo)", schemaVersion: "sourcesuite-projects/1" },
    target: { name: "TargetSuite Projects (demo)", rulesVersion: "targetsuite-projects/1" },
    sourceCollections: [
      { name: "assignees", label: "Assignees" },
      { name: "projects", label: "Projects" },
      { name: "tasks", label: "Tasks" },
    ],
    mapping: {
      collection: "tasks",
      field: "status",
      label: "Task status",
      help: "Pick the destination status for each source status that has no exact match.",
    },
    cascade: [],
    rules: {
      desk: "TargetSuite Projects (demo)",
      rulesVersion: "targetsuite-projects/1",
      note: "Synthetic import rules for the SwitchProof demo. Nothing here is a real project tool.",
      collections: {
        assignees: {
          label: "Assignees",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 120 }),
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
          },
        },
        projects: {
          label: "Projects",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            ownerId: string({ required: true, ref: "assignees" }),
            startsOn: date({ required: true }),
            dueOn: date({ required: true, notBefore: "startsOn" }),
          },
        },
        tasks: {
          label: "Tasks",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            projectId: string({ required: true, ref: "projects" }),
            title: string({ required: true, minLength: 1, maxLength: 200 }),
            status: string({ required: true, enum: ["todo", "in_progress", "review", "blocked", "done"] }),
            assigneeId: string({ required: true, ref: "assignees" }),
            startsOn: date({ required: true }),
            dueOn: date({ required: true, notBefore: "startsOn" }),
            dependsOn: {
              type: "array",
              required: true,
              maxItems: 20,
              items: { type: "string", ref: "tasks" },
            },
          },
          checks: ["taskDependencyCycle"],
        },
      },
    },
    async transform(batch, mapping) {
      const { assignees, projects, tasks } = batch.collections;
      return {
        collections: {
          assignees: assignees.map((a) => ({ id: a.id, name: a.name, email: a.email })),
          projects: projects.map((p) => ({
            id: p.id,
            name: p.name,
            ownerId: p.ownerRef,
            startsOn: p.startsOn,
            dueOn: p.dueOn,
          })),
          tasks: tasks.map((t) => ({
            id: t.id,
            projectId: t.projectRef,
            title: t.title,
            status: typeof mapping[t.status] === "string" ? mapping[t.status] : "",
            assigneeId: t.assigneeRef,
            startsOn: t.startsOn,
            dueOn: t.dueOn,
            dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
          })),
        },
        issues: [],
      };
    },
  },

  // ------------------------------------------------------------------ e-commerce catalog
  {
    id: "ecommerce",
    name: "E-commerce catalog",
    shortName: "E-commerce",
    batchId: "ECM-001",
    glyph: "EC",
    accent: "#be185d",
    tagline: "Categories, products, variants, orders and lines",
    description:
      "Move a catalog and order history with SKUs and line items. The destination rejects duplicate SKUs, missing product references and orders whose lines do not add up.",
    source: { name: "SourceSuite Commerce (demo)", schemaVersion: "sourcesuite-commerce/1" },
    target: { name: "TargetSuite Commerce (demo)", rulesVersion: "targetsuite-commerce/1" },
    sourceCollections: [
      { name: "categories", label: "Categories" },
      { name: "products", label: "Products" },
      { name: "variants", label: "Variants" },
      { name: "orders", label: "Orders" },
      { name: "orderLines", label: "Order lines" },
    ],
    mapping: {
      collection: "orders",
      field: "status",
      label: "Order status",
      help: "Pick the destination status for each source status that has no exact match.",
    },
    cascade: [{ parent: "orders", child: "orderLines", foreignKey: "orderRef" }],
    rules: {
      desk: "TargetSuite Commerce (demo)",
      rulesVersion: "targetsuite-commerce/1",
      note: "Synthetic import rules for the SwitchProof demo. Nothing here is a real store.",
      collections: {
        categories: {
          label: "Categories",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 120 }),
            slug: string({ required: true, unique: true, minLength: 1, maxLength: 120 }),
          },
        },
        products: {
          label: "Products",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            categoryId: string({ required: true, ref: "categories" }),
            price: number({ required: true, min: 0 }),
            stock: integer({ required: true, min: 0 }),
          },
        },
        variants: {
          label: "Variants",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            sku: string({ required: true, unique: true, minLength: 1, maxLength: 40 }),
            productId: string({ required: true, ref: "products" }),
            price: number({ required: true, min: 0 }),
            stock: integer({ required: true, min: 0 }),
          },
        },
        orders: {
          label: "Orders",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            number: string({ required: true, unique: true, minLength: 1, maxLength: 40 }),
            customerEmail: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
            status: string({ required: true, enum: ["pending", "paid", "shipped", "cancelled", "refunded"] }),
            currency: string({ required: true, enum: ["USD", "EUR", "GBP", "INR"] }),
            total: number({ required: true, min: 0 }),
          },
          checks: ["orderTotals"],
        },
        orderLines: {
          label: "Order lines",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            orderId: string({ required: true, ref: "orders" }),
            sku: string({ required: true, ref: { collection: "variants", field: "sku" } }),
            quantity: integer({ required: true, min: 1 }),
            unitPrice: number({ required: true, min: 0 }),
            lineTotal: number({ required: true, min: 0 }),
          },
        },
      },
    },
    async transform(batch, mapping) {
      const { categories, products, variants, orders, orderLines } = batch.collections;
      return {
        collections: {
          categories: categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
          products: products.map((p) => ({
            id: p.id,
            name: p.name,
            categoryId: p.categoryRef,
            price: p.price,
            stock: p.stock,
          })),
          variants: variants.map((v) => ({
            id: v.id,
            sku: v.sku,
            productId: v.productRef,
            price: v.price,
            stock: v.stock,
          })),
          orders: orders.map((o) => ({
            id: o.id,
            number: o.number,
            customerEmail: o.customerEmail,
            status: typeof mapping[o.status] === "string" ? mapping[o.status] : "",
            currency: o.currency,
            total: o.total,
          })),
          orderLines: orderLines.map((l) => ({
            id: l.id,
            orderId: l.orderRef,
            sku: l.sku,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            lineTotal: l.lineTotal,
          })),
        },
        issues: [],
      };
    },
  },
];

/** Look up a pack by id. Throws for an unknown pack so bugs fail loudly. */
export function getPack(packId) {
  const pack = PACKS.find((entry) => entry.id === packId);
  if (!pack) throw new Error(`Unknown pack "${packId}". Known packs: ${PACK_IDS.join(", ")}.`);
  return pack;
}

/** The public summary of a pack: safe to send to a partner or show in a picker. */
export function packSummary(pack) {
  return {
    id: pack.id,
    name: pack.name,
    shortName: pack.shortName,
    batchId: pack.batchId,
    glyph: pack.glyph,
    accent: pack.accent,
    tagline: pack.tagline,
    description: pack.description,
    sourceName: pack.source.name,
    targetName: pack.target.name,
    mappingLabel: pack.mapping.label,
    targetCollections: Object.entries(pack.rules.collections).map(([name, collection]) => ({
      name,
      label: collection.label,
      fields: Object.keys(collection.fields),
    })),
  };
}
