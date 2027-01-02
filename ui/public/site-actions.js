// Generated from ui/agent/site-actions.ts by npm run build:actions. Do not edit by hand.

// shared/canonical.js
var encoder = new TextEncoder();
function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}
function utf8Bytes(text) {
  return encoder.encode(text);
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function digestCanonical(value) {
  return sha256Hex(canonicalJson(value));
}

// shared/packs.js
var string = (extra = {}) => ({ type: "string", ...extra });
var integer = (extra = {}) => ({ type: "integer", ...extra });
var number = (extra = {}) => ({ type: "number", ...extra });
var date = (extra = {}) => ({ type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", ...extra });
var PACK_IDS = ["support", "crm", "invoicing", "projects", "ecommerce"];
var PACKS = [
  // ------------------------------------------------------------------ support desk
  {
    id: "support",
    name: "Support desk",
    shortName: "Support",
    batchId: "SUP-001",
    glyph: "SD",
    accent: "#0f766e",
    tagline: "Tickets, customers, comments and attachments",
    description: "Move a support queue with nested comments and file attachments. The source has a free-text status and one attachment whose content is missing from the export.",
    source: { name: "SourceSuite Support (demo)", schemaVersion: "sourcesuite-support/1" },
    target: { name: "TargetSuite Support (demo)", rulesVersion: "targetsuite-support/1" },
    sourceCollections: [
      { name: "customers", label: "Customers" },
      { name: "tickets", label: "Tickets" }
    ],
    mapping: {
      collection: "tickets",
      field: "status",
      label: "Ticket status",
      help: "Pick the destination status for each source status that has no exact match."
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
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" })
          }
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
            commentCount: integer({ required: true, min: 0, max: 1e4 }),
            attachmentFileName: string({ minLength: 1, maxLength: 160 }),
            attachmentSha256: string({ minLength: 64, maxLength: 64, pattern: "^[0-9a-f]{64}$" }),
            attachmentSize: integer({ min: 0, max: 1e8 })
          },
          checks: ["supportAttachmentPair"]
        }
      }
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
          commentCount: Array.isArray(ticket.comments) ? ticket.comments.length : 0
        };
        if (ticket.attachment) {
          const att = ticket.attachment;
          const hasBytes = typeof att.content === "string" && att.content.length > 0;
          const digest = hasBytes ? await sha256Hex(att.content) : "";
          const size = hasBytes ? utf8Bytes(att.content).length : 0;
          if (att.available !== true || !hasBytes) {
            issues.push({
              code: "MISSING_ATTACHMENT",
              collection: "tickets",
              recordId: ticket.id,
              field: "attachment",
              message: `${ticket.id} references ${att.fileName ?? "an attachment"}, but the file content is missing from the source export. Restore the file or exclude the ticket with a recorded reason.`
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
                message: `The source checksum or size for ${att.fileName} does not match its exported content.`
              });
            }
          }
        }
        tickets.push(target);
      }
      return { collections: { customers, tickets }, issues };
    }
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
    description: "Move a sales pipeline with owners, companies, contacts and deals. One deal has a free-text stage, one points at a company missing from the export, and one uses a currency the destination does not accept.",
    source: { name: "SourceSuite CRM (demo)", schemaVersion: "sourcesuite-crm/1" },
    target: { name: "TargetSuite CRM (demo)", rulesVersion: "targetsuite-crm/1" },
    sourceCollections: [
      { name: "owners", label: "Owners" },
      { name: "companies", label: "Companies" },
      { name: "contacts", label: "Contacts" },
      { name: "deals", label: "Deals" }
    ],
    mapping: {
      collection: "deals",
      field: "stage",
      label: "Deal stage",
      help: "Pick the destination stage for each source stage that has no exact match."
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
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" })
          }
        },
        companies: {
          label: "Companies",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            domain: string({ required: true, minLength: 3, maxLength: 160 }),
            ownerId: string({ required: true, ref: "owners" })
          }
        },
        contacts: {
          label: "Contacts",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 120 }),
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" }),
            companyId: string({ required: true, ref: "companies" }),
            ownerId: string({ required: true, ref: "owners" })
          }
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
            ownerId: string({ required: true, ref: "owners" })
          }
        }
      }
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
            ownerId: c.ownerRef
          })),
          deals: deals.map((d) => ({
            id: d.id,
            name: d.name,
            stage: typeof mapping[d.stage] === "string" ? mapping[d.stage] : "",
            amount: d.amount,
            currency: d.currency,
            companyId: d.companyRef,
            contactId: d.contactRef,
            ownerId: d.ownerRef
          }))
        },
        issues: []
      };
    }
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
    description: "Move billing history with invoice lines and tax codes. The destination recomputes invoice totals and rejects duplicate invoice numbers and unknown tax codes.",
    source: { name: "SourceSuite Billing (demo)", schemaVersion: "sourcesuite-billing/1" },
    target: { name: "TargetSuite Billing (demo)", rulesVersion: "targetsuite-billing/1" },
    sourceCollections: [
      { name: "customers", label: "Customers" },
      { name: "taxCodes", label: "Tax codes" },
      { name: "invoices", label: "Invoices" },
      { name: "invoiceLines", label: "Invoice lines" }
    ],
    mapping: {
      collection: "invoices",
      field: "status",
      label: "Invoice status",
      help: "Pick the destination status for each source status that has no exact match."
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
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" })
          }
        },
        taxCodes: {
          label: "Tax codes",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            code: string({ required: true, unique: true, minLength: 1, maxLength: 20 }),
            name: string({ required: true, minLength: 1, maxLength: 80 }),
            rate: number({ required: true, min: 0, max: 100 })
          }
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
            total: number({ required: true, min: 0 })
          },
          checks: ["invoiceTotals"]
        },
        invoiceLines: {
          label: "Invoice lines",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            invoiceId: string({ required: true, ref: "invoices" }),
            description: string({ required: true, minLength: 1, maxLength: 200 }),
            quantity: number({ required: true, min: 1e-4 }),
            unitPrice: number({ required: true, min: 0 }),
            taxCodeId: string({ required: true, ref: "taxCodes" }),
            lineTotal: number({ required: true, min: 0 })
          }
        }
      }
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
            total: i.total
          })),
          invoiceLines: invoiceLines.map((l) => ({
            id: l.id,
            invoiceId: l.invoiceRef,
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            taxCodeId: l.taxCodeRef,
            lineTotal: l.lineTotal
          }))
        },
        issues: []
      };
    }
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
    description: "Move projects with assignees and task dependencies. The destination checks references, date order and rejects dependency cycles.",
    source: { name: "SourceSuite Projects (demo)", schemaVersion: "sourcesuite-projects/1" },
    target: { name: "TargetSuite Projects (demo)", rulesVersion: "targetsuite-projects/1" },
    sourceCollections: [
      { name: "assignees", label: "Assignees" },
      { name: "projects", label: "Projects" },
      { name: "tasks", label: "Tasks" }
    ],
    mapping: {
      collection: "tasks",
      field: "status",
      label: "Task status",
      help: "Pick the destination status for each source status that has no exact match."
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
            email: string({ required: true, minLength: 3, maxLength: 160, format: "email" })
          }
        },
        projects: {
          label: "Projects",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            ownerId: string({ required: true, ref: "assignees" }),
            startsOn: date({ required: true }),
            dueOn: date({ required: true, notBefore: "startsOn" })
          }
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
              items: { type: "string", ref: "tasks" }
            }
          },
          checks: ["taskDependencyCycle"]
        }
      }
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
            dueOn: p.dueOn
          })),
          tasks: tasks.map((t) => ({
            id: t.id,
            projectId: t.projectRef,
            title: t.title,
            status: typeof mapping[t.status] === "string" ? mapping[t.status] : "",
            assigneeId: t.assigneeRef,
            startsOn: t.startsOn,
            dueOn: t.dueOn,
            dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : []
          }))
        },
        issues: []
      };
    }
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
    description: "Move a catalog and order history with SKUs and line items. The destination rejects duplicate SKUs, missing product references and orders whose lines do not add up.",
    source: { name: "SourceSuite Commerce (demo)", schemaVersion: "sourcesuite-commerce/1" },
    target: { name: "TargetSuite Commerce (demo)", rulesVersion: "targetsuite-commerce/1" },
    sourceCollections: [
      { name: "categories", label: "Categories" },
      { name: "products", label: "Products" },
      { name: "variants", label: "Variants" },
      { name: "orders", label: "Orders" },
      { name: "orderLines", label: "Order lines" }
    ],
    mapping: {
      collection: "orders",
      field: "status",
      label: "Order status",
      help: "Pick the destination status for each source status that has no exact match."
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
            slug: string({ required: true, unique: true, minLength: 1, maxLength: 120 })
          }
        },
        products: {
          label: "Products",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            name: string({ required: true, minLength: 1, maxLength: 160 }),
            categoryId: string({ required: true, ref: "categories" }),
            price: number({ required: true, min: 0 }),
            stock: integer({ required: true, min: 0 })
          }
        },
        variants: {
          label: "Variants",
          primaryKey: "id",
          fields: {
            id: string({ required: true, minLength: 1, maxLength: 40 }),
            sku: string({ required: true, unique: true, minLength: 1, maxLength: 40 }),
            productId: string({ required: true, ref: "products" }),
            price: number({ required: true, min: 0 }),
            stock: integer({ required: true, min: 0 })
          }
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
            total: number({ required: true, min: 0 })
          },
          checks: ["orderTotals"]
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
            lineTotal: number({ required: true, min: 0 })
          }
        }
      }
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
            stock: p.stock
          })),
          variants: variants.map((v) => ({
            id: v.id,
            sku: v.sku,
            productId: v.productRef,
            price: v.price,
            stock: v.stock
          })),
          orders: orders.map((o) => ({
            id: o.id,
            number: o.number,
            customerEmail: o.customerEmail,
            status: typeof mapping[o.status] === "string" ? mapping[o.status] : "",
            currency: o.currency,
            total: o.total
          })),
          orderLines: orderLines.map((l) => ({
            id: l.id,
            orderId: l.orderRef,
            sku: l.sku,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            lineTotal: l.lineTotal
          }))
        },
        issues: []
      };
    }
  }
];
function getPack(packId) {
  const pack = PACKS.find((entry) => entry.id === packId);
  if (!pack) throw new Error(`Unknown pack "${packId}". Known packs: ${PACK_IDS.join(", ")}.`);
  return pack;
}

// shared/checks.js
function issue(code, collection, recordId, field, message) {
  return { code, collection, recordId: String(recordId ?? "(none)"), field, message };
}
function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
function list(value) {
  return Array.isArray(value) ? value : [];
}
var CUSTOM_CHECKS = {
  /** If any attachment field is present, all three must be present and well-formed. */
  supportAttachmentPair(collections, collection) {
    const issues = [];
    for (const ticket of list(collections[collection])) {
      const hasName = typeof ticket.attachmentFileName === "string" && ticket.attachmentFileName.length > 0;
      const hasSha = typeof ticket.attachmentSha256 === "string" && ticket.attachmentSha256.length > 0;
      const hasSize = ticket.attachmentSize !== void 0 && ticket.attachmentSize !== null;
      if ((hasName || hasSha || hasSize) && !(hasName && hasSha && hasSize)) {
        issues.push(
          issue(
            "ATTACHMENT_INCOMPLETE",
            collection,
            ticket.id,
            "attachment",
            "Attachment fields must be present together: fileName, sha256 and size."
          )
        );
      }
    }
    return issues;
  },
  /** Every invoice's lines must sum to its subtotal, and subtotal + tax must equal total. */
  invoiceTotals(collections) {
    const issues = [];
    const lines = list(collections.invoiceLines);
    for (const invoice of list(collections.invoices)) {
      const own = lines.filter((line) => line.invoiceId === invoice.id);
      const lineSum = round2(own.reduce((sum, line) => sum + Number(line.lineTotal || 0), 0));
      if (Math.abs(lineSum - Number(invoice.subtotal)) > 5e-3) {
        issues.push(
          issue(
            "INVOICE_LINES_MISMATCH",
            "invoices",
            invoice.id,
            "subtotal",
            `Invoice ${invoice.id} (${invoice.number}) says subtotal ${invoice.subtotal}, but its ${own.length} line(s) add up to ${lineSum}.`
          )
        );
      }
      const computedTotal = round2(Number(invoice.subtotal) + Number(invoice.taxTotal));
      if (Math.abs(computedTotal - Number(invoice.total)) > 5e-3) {
        issues.push(
          issue(
            "INVOICE_TOTAL_MISMATCH",
            "invoices",
            invoice.id,
            "total",
            `Invoice ${invoice.id} (${invoice.number}) says total ${invoice.total}, but subtotal ${invoice.subtotal} + tax ${invoice.taxTotal} = ${computedTotal}.`
          )
        );
      }
    }
    return issues;
  },
  /** Task dependencies must not form a cycle. Missing targets are reported by the generic ref check. */
  taskDependencyCycle(collections, collection) {
    const tasks = list(collections[collection]);
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const state = /* @__PURE__ */ new Map();
    const path = [];
    const inCycle = /* @__PURE__ */ new Set();
    const visit = (id) => {
      const task = byId.get(id);
      if (!task) return;
      state.set(id, 1);
      path.push(id);
      for (const dependency of list(task.dependsOn)) {
        if (!byId.has(dependency)) continue;
        if (state.get(dependency) === 1) {
          for (const member of path.slice(path.indexOf(dependency))) inCycle.add(member);
        } else if (!state.has(dependency)) {
          visit(dependency);
        }
      }
      path.pop();
      state.set(id, 2);
    };
    for (const task of tasks) {
      if (!state.has(task.id)) visit(task.id);
    }
    return [...inCycle].sort().map(
      (id) => issue(
        "DEPENDENCY_CYCLE",
        collection,
        id,
        "dependsOn",
        `Task ${id} is part of a dependency cycle. Break the cycle or exclude the tasks involved.`
      )
    );
  },
  /** Every order's line totals must add up to the order total. */
  orderTotals(collections) {
    const issues = [];
    const lines = list(collections.orderLines);
    for (const order of list(collections.orders)) {
      const own = lines.filter((line) => line.orderId === order.id);
      const sum = round2(own.reduce((total, line) => total + Number(line.lineTotal || 0), 0));
      if (Math.abs(sum - Number(order.total)) > 5e-3) {
        issues.push(
          issue(
            "ORDER_TOTAL_MISMATCH",
            "orders",
            order.id,
            "total",
            `Order ${order.id} (${order.number}) says total ${order.total}, but its ${own.length} line(s) add up to ${sum}.`
          )
        );
      }
    }
    return issues;
  }
};

// shared/engine.js
var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function list2(value) {
  return Array.isArray(value) ? value : [];
}
function recordKey(collection, recordId) {
  return `${collection}:${recordId}`;
}
function recordLabel(collection, record) {
  if (!record || typeof record !== "object") return String(record ?? "");
  return record.name || record.subject || record.title || record.number || record.code || record.id || "(record)";
}
function sourceValues(pack, batch) {
  const { collection, field } = pack.mapping;
  const values = [];
  for (const record of list2(batch?.collections?.[collection])) {
    const value = record?.[field];
    if (value !== void 0 && value !== null && !values.includes(value)) values.push(value);
  }
  return values;
}
function initialMapping(pack, batch) {
  const enumValues = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field].enum;
  const mapping = {};
  for (const value of sourceValues(pack, batch)) {
    mapping[value] = enumValues.includes(value) ? value : null;
  }
  return mapping;
}
function applyExclusions(pack, batch, exclusions = {}) {
  const excluded = [];
  const excludedKeys = /* @__PURE__ */ new Set();
  const include = (collection, record) => {
    const key = recordKey(collection, record.id);
    if (Object.hasOwn(exclusions, key) && exclusions[key]) {
      excludedKeys.add(key);
      excluded.push({
        key,
        collection,
        recordId: record.id,
        label: recordLabel(collection, record),
        reason: String(exclusions[key]),
        cascaded: false
      });
      return false;
    }
    return true;
  };
  const collections = {};
  for (const [collection, records] of Object.entries(batch.collections || {})) {
    collections[collection] = list2(records).filter((record) => include(collection, record));
  }
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const rule of list2(pack.cascade)) {
      const parentIds = new Set(
        excluded.filter((entry) => entry.collection === rule.parent).map((entry) => entry.recordId)
      );
      if (parentIds.size === 0) continue;
      const kept = [];
      for (const record of list2(collections[rule.child])) {
        const parentId = record[rule.foreignKey];
        const key = recordKey(rule.child, record.id);
        if (parentIds.has(parentId) && !excludedKeys.has(key)) {
          excludedKeys.add(key);
          excluded.push({
            key,
            collection: rule.child,
            recordId: record.id,
            label: recordLabel(rule.child, record),
            reason: `Parent ${rule.parent} ${parentId} was excluded`,
            cascaded: true
          });
          changed = true;
        } else if (!excludedKeys.has(key)) {
          kept.push(record);
        }
      }
      collections[rule.child] = kept;
    }
    if (!changed) break;
  }
  for (const [collection, records] of Object.entries(collections)) {
    collections[collection] = list2(records).filter((record) => !excludedKeys.has(recordKey(collection, record.id)));
  }
  return {
    includedBatch: { ...batch, collections },
    excluded
  };
}
function validatePayload(rules, collections) {
  const issues = [];
  const add = (code, collection, recordId, field, message) => issues.push({ code, collection, recordId: String(recordId ?? "(none)"), field, message });
  const hasRef = (ref, value) => {
    const targetCollection = typeof ref === "string" ? ref : ref.collection;
    const targetField = typeof ref === "string" ? rules.collections[targetCollection]?.primaryKey : ref.field;
    const records = list2(collections[targetCollection]);
    return records.some((record) => record && record[targetField] === value);
  };
  for (const [collectionName, collectionDef] of Object.entries(rules.collections || {})) {
    const records = collections?.[collectionName];
    if (!Array.isArray(records)) {
      add("MISSING_COLLECTION", collectionName, "-", collectionName, `The payload has no "${collectionName}" collection.`);
      continue;
    }
    const primaryKey = collectionDef.primaryKey || "id";
    const uniqueSeen = /* @__PURE__ */ new Map();
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      if (!isPlainObject(record)) {
        add("INVALID_RECORD", collectionName, `#${index}`, collectionName, "Record is not an object.");
        continue;
      }
      const recordId = record[primaryKey] ?? `#${index}`;
      for (const [field, def] of Object.entries(collectionDef.fields || {})) {
        const value = record[field];
        const isMissing = value === void 0 || value === null || def.type === "string" && value === "";
        if (def.required && isMissing) {
          add("MISSING_FIELD", collectionName, recordId, field, `${field} is required by ${collectionName} rules.`);
          continue;
        }
        if (isMissing) continue;
        if (def.type === "string") {
          if (typeof value !== "string") {
            add("INVALID_TYPE", collectionName, recordId, field, `${field} must be a string.`);
            continue;
          }
          if (def.minLength !== void 0 && value.length < def.minLength) {
            add("INVALID_LENGTH", collectionName, recordId, field, `${field} must be at least ${def.minLength} character(s).`);
          }
          if (def.maxLength !== void 0 && value.length > def.maxLength) {
            add("INVALID_LENGTH", collectionName, recordId, field, `${field} must be at most ${def.maxLength} characters.`);
          }
          if (def.pattern && !new RegExp(def.pattern).test(value)) {
            add("INVALID_FORMAT", collectionName, recordId, field, `${field} does not match the required format.`);
          }
          if (def.format === "email" && !EMAIL_PATTERN.test(value)) {
            add("INVALID_EMAIL", collectionName, recordId, field, `${field} is not a valid email address.`);
          }
        } else if (def.type === "integer" || def.type === "number") {
          if (typeof value !== "number" || !Number.isFinite(value)) {
            add("INVALID_TYPE", collectionName, recordId, field, `${field} must be a number.`);
            continue;
          }
          if (def.type === "integer" && !Number.isInteger(value)) {
            add("INVALID_TYPE", collectionName, recordId, field, `${field} must be a whole number.`);
          }
          if (def.min !== void 0 && value < def.min) {
            add("OUT_OF_RANGE", collectionName, recordId, field, `${field} must be at least ${def.min}.`);
          }
          if (def.max !== void 0 && value > def.max) {
            add("OUT_OF_RANGE", collectionName, recordId, field, `${field} must be at most ${def.max}.`);
          }
        } else if (def.type === "array") {
          if (!Array.isArray(value)) {
            add("INVALID_TYPE", collectionName, recordId, field, `${field} must be an array.`);
            continue;
          }
          if (def.maxItems !== void 0 && value.length > def.maxItems) {
            add("OUT_OF_RANGE", collectionName, recordId, field, `${field} may contain at most ${def.maxItems} item(s).`);
          }
          for (const item of value) {
            const itemDef = def.items || {};
            if (itemDef.type === "string" && typeof item !== "string") {
              add("INVALID_TYPE", collectionName, recordId, field, `${field} items must be strings.`);
            } else if (itemDef.type === "integer" && !Number.isInteger(item)) {
              add("INVALID_TYPE", collectionName, recordId, field, `${field} items must be whole numbers.`);
            }
            if (itemDef.enum && !itemDef.enum.includes(item)) {
              add("INVALID_VALUE", collectionName, recordId, field, `${field} item "${item}" is not allowed.`);
            }
            if (itemDef.ref && !hasRef(itemDef.ref, item)) {
              add(
                "ORPHAN_REF",
                collectionName,
                recordId,
                field,
                `${collectionName}.${field} references "${item}", which does not exist in the referenced collection.`
              );
            }
          }
        } else if (def.type === "boolean" && typeof value !== "boolean") {
          add("INVALID_TYPE", collectionName, recordId, field, `${field} must be true or false.`);
        }
        if (def.enum && !def.enum.includes(value)) {
          add(
            "INVALID_VALUE",
            collectionName,
            recordId,
            field,
            `${collectionName}.${field} value "${value}" is not allowed. Allowed: ${def.enum.join(", ")}.`
          );
        }
        if (def.ref && !hasRef(def.ref, value)) {
          const targetCollection = typeof def.ref === "string" ? def.ref : def.ref.collection;
          const targetField = typeof def.ref === "string" ? rules.collections[targetCollection]?.primaryKey : def.ref.field;
          add(
            "ORPHAN_REF",
            collectionName,
            recordId,
            field,
            `${collectionName}.${field} references "${value}", which does not exist in ${targetCollection}.${targetField}.`
          );
        }
        if (def.unique === true && typeof value === "string" && value.length > 0) {
          if (!uniqueSeen.has(field)) uniqueSeen.set(field, /* @__PURE__ */ new Map());
          const seen = uniqueSeen.get(field);
          if (seen.has(value)) {
            add(
              "DUPLICATE_VALUE",
              collectionName,
              recordId,
              field,
              `${collectionName}.${field} value "${value}" is duplicated; it was first used by ${seen.get(value)}.`
            );
          } else {
            seen.set(value, recordId);
          }
        }
        if (def.notBefore) {
          const earlier = record[def.notBefore];
          if (typeof earlier === "string" && typeof value === "string" && value < earlier) {
            add(
              "DATE_ORDER",
              collectionName,
              recordId,
              field,
              `${field} (${value}) is before ${def.notBefore} (${earlier}).`
            );
          }
        }
      }
    }
    for (const checkId of list2(collectionDef.checks)) {
      const check = CUSTOM_CHECKS[checkId];
      if (typeof check !== "function") {
        throw new Error(`Unknown check "${checkId}" on ${collectionName}.`);
      }
      issues.push(...check(collections, collectionName));
    }
  }
  return issues;
}
async function buildPlan({ pack, batch, mapping = {}, mappingVersion = 1, exclusions = {} }) {
  const { includedBatch, excluded } = applyExclusions(pack, batch, exclusions);
  const transformed = await pack.transform(includedBatch, mapping, pack);
  const collections = { ...transformed.collections || {} };
  for (const collectionName of Object.keys(pack.rules.collections)) {
    if (!Array.isArray(collections[collectionName])) collections[collectionName] = [];
  }
  const digestValue = { packId: pack.id, collections };
  const stagedDigest = await sha256Hex(canonicalJson(digestValue));
  const targetCounts = Object.fromEntries(
    Object.keys(pack.rules.collections).map((name) => [name, collections[name].length])
  );
  const sourceCounts = Object.fromEntries(
    Object.entries(batch.collections || {}).map(([name, records]) => [name, list2(records).length])
  );
  const targetTotal = Object.values(targetCounts).reduce((sum, n) => sum + n, 0);
  return {
    packId: pack.id,
    batchId: batch.batchId,
    mappingVersion,
    collections,
    digestValue,
    stagedDigest,
    excluded,
    transformIssues: list2(transformed.issues),
    totals: {
      source: sourceCounts,
      target: targetCounts,
      targetTotal,
      excluded: excluded.length
    }
  };
}
async function validate({ pack, batch, mapping = {}, mappingVersion = 1, exclusions = {} }) {
  const plan = await buildPlan({ pack, batch, mapping, mappingVersion, exclusions });
  const { includedBatch } = applyExclusions(pack, batch, exclusions);
  const mappingEnum = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field].enum;
  const mappingSource = new Map(
    list2(includedBatch.collections[pack.mapping.collection]).map((record) => [record.id, record])
  );
  const rawIssues = [
    ...plan.transformIssues,
    ...validatePayload(pack.rules, plan.collections)
  ];
  const issues = rawIssues.map((issue2) => {
    if (issue2.collection === pack.mapping.collection && issue2.field === pack.mapping.field && (issue2.code === "MISSING_FIELD" || issue2.code === "INVALID_VALUE")) {
      const sourceRecord = mappingSource.get(issue2.recordId);
      const sourceValue = sourceRecord?.[pack.mapping.field];
      const targetValue = mapping?.[sourceValue];
      if (!(typeof targetValue === "string" && mappingEnum.includes(targetValue))) {
        return {
          ...issue2,
          code: "UNMAPPED_VALUE",
          message: `Source ${pack.mapping.label.toLowerCase()} "${String(sourceValue)}" has no confirmed destination value yet.`,
          sourceValue
        };
      }
    }
    return issue2;
  });
  const seen = /* @__PURE__ */ new Set();
  const uniqueIssues = [];
  for (const issue2 of issues) {
    const signature = `${issue2.code}|${issue2.collection}|${issue2.recordId}|${issue2.field}|${issue2.message}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    uniqueIssues.push(issue2);
  }
  const missingMappings = [];
  const byValue = /* @__PURE__ */ new Map();
  for (const record of list2(includedBatch.collections[pack.mapping.collection])) {
    const sourceValue = record[pack.mapping.field];
    const targetValue = mapping?.[sourceValue];
    if (typeof targetValue === "string" && mappingEnum.includes(targetValue)) continue;
    if (!byValue.has(sourceValue)) byValue.set(sourceValue, []);
    byValue.get(sourceValue).push(record.id);
  }
  for (const [value, recordIds] of byValue.entries()) {
    missingMappings.push({
      value,
      field: pack.mapping.field,
      collection: pack.mapping.collection,
      recordIds
    });
  }
  const sourceRecordsByKey = /* @__PURE__ */ new Map();
  for (const [collection, records] of Object.entries(includedBatch.collections)) {
    for (const record of list2(records)) {
      sourceRecordsByKey.set(recordKey(collection, record.id), record);
    }
  }
  const exceptions = uniqueIssues.map((issue2) => {
    const key = recordKey(issue2.collection, issue2.recordId);
    const sourceRecord = sourceRecordsByKey.get(key);
    return {
      ...issue2,
      key,
      recordLabel: sourceRecord ? recordLabel(issue2.collection, sourceRecord) : issue2.recordId
    };
  });
  const recordsWithExceptions = new Set(exceptions.map((entry) => entry.key));
  const targetTotal = plan.totals.targetTotal;
  const verifiedCount = Math.max(0, targetTotal - recordsWithExceptions.size);
  const verified = targetTotal > 0 && exceptions.length === 0;
  return {
    verified,
    packId: pack.id,
    batchId: batch.batchId,
    mappingVersion,
    counts: {
      total: targetTotal,
      verified: verifiedCount,
      exceptions: exceptions.length,
      excluded: plan.excluded.length
    },
    exceptions,
    excluded: plan.excluded,
    missingMappings,
    totals: plan.totals,
    plan
  };
}
function buildVerificationReceipt({ validation, stagedReceipt, batchId }) {
  const plan = validation.plan;
  const mismatch = [];
  if (!stagedReceipt || stagedReceipt.ok !== true) {
    mismatch.push("The destination has not returned a staging receipt.");
  }
  if (stagedReceipt) {
    if (stagedReceipt.packId !== plan.packId) mismatch.push("The staging receipt is for a different domain pack.");
    if (stagedReceipt.batchId !== batchId) mismatch.push("The staging receipt is for a different batch.");
    if (stagedReceipt.mappingVersion !== validation.mappingVersion) {
      mismatch.push("The staging receipt is for a different mapping version.");
    }
    if (stagedReceipt.stagedCount !== plan.totals.targetTotal) {
      mismatch.push("The staged count does not match the locally verified record count.");
    }
    if (stagedReceipt.stagedDigest !== plan.stagedDigest) {
      mismatch.push("The staged digest does not match the digest SwitchProof computed from the mapped batch.");
    }
  }
  const ok = validation.verified && mismatch.length === 0;
  const total = plan.totals.targetTotal;
  return {
    receipt: {
      packId: plan.packId,
      batchId,
      mappingVersion: validation.mappingVersion,
      stagedDigest: plan.stagedDigest,
      verified: ok,
      counts: { total, verified: ok ? total : 0 },
      exceptions: ok ? [] : [
        {
          code: "STAGED_STATE_MISMATCH",
          collection: "-",
          recordId: "-",
          field: "staged",
          message: mismatch.join(" ") || "Validation has not passed."
        }
      ]
    },
    ok,
    mismatch
  };
}

// ui/src/lib/shared.ts
var PACK_ID_LIST = PACK_IDS;
function getPackDefinition(packId) {
  return getPack(packId);
}
function valuesFor(pack, batch) {
  return sourceValues(pack, batch);
}
function startingMapping(pack, batch) {
  return initialMapping(pack, batch);
}
async function runValidation(args) {
  return await validate(args);
}
function makeVerificationReceipt(args) {
  return buildVerificationReceipt(args);
}

// ui/src/lib/storage.ts
var STORAGE_KEY = "switchproof.console.v1";
function emptySession() {
  return {
    mappingVersion: 1,
    exclusions: {},
    staged: null,
    stageError: null,
    stageUnknown: null,
    approved: false,
    approvedAt: null,
    finaliseError: null,
    finaliseUnknown: false,
    finalised: null,
    notarisation: null
  };
}
function emptyState() {
  return {
    version: 1,
    rev: 0,
    activePackId: "support",
    consent: { source: false, target: false },
    sessions: {},
    log: []
  };
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1) return emptyState();
    const sessions = {};
    for (const packId of PACK_ID_LIST) {
      const stored = parsed.sessions?.[packId];
      if (stored && typeof stored === "object") {
        sessions[packId] = { ...emptySession(), ...stored };
      }
    }
    return {
      version: 1,
      rev: typeof parsed.rev === "number" && Number.isFinite(parsed.rev) && parsed.rev >= 0 ? Math.floor(parsed.rev) : 0,
      activePackId: PACK_ID_LIST.includes(parsed.activePackId) ? parsed.activePackId : "support",
      consent: {
        source: parsed.consent?.source === true,
        target: parsed.consent?.target === true
      },
      sessions,
      log: Array.isArray(parsed.log) ? parsed.log.slice(-250) : []
    };
  } catch {
    return emptyState();
  }
}
function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
  }
}

// ui/src/lib/notary.ts
var NOTARY_TIMEOUT_MS = 9e4;
var HEX_64 = /^[0-9a-f]{64}$/;
var BASE64URL = /^[A-Za-z0-9_-]+$/;
var STATEMENT_KEYS = [
  "kind",
  "packId",
  "batchId",
  "mappingVersion",
  "stagedDigest",
  "finalisationReceipt",
  "finalisedCount",
  "excludedCount",
  "consoleOrigin"
].sort();
var NotaryError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "NotaryError";
  }
};
function buildNotaryStatement(args) {
  return {
    kind: "switchproof.finalisation",
    packId: args.packId,
    batchId: args.batchId,
    mappingVersion: args.finalised.mappingVersion,
    stagedDigest: args.finalised.stagedDigest,
    finalisationReceipt: args.finalised.finalisationReceipt,
    finalisedCount: args.finalised.finalisedCount,
    excludedCount: args.excludedCount,
    consoleOrigin: args.consoleOrigin
  };
}
function base64urlToBytes(value) {
  if (!BASE64URL.test(value) || value.length % 4 === 1) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    let reencoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return reencoded === value ? bytes : null;
  } catch {
    return null;
  }
}
function isPlainObject2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validIssuedAt(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().replace(".000Z", "Z") === value;
}
function parseAttestation(raw) {
  if (!isPlainObject2(raw)) return null;
  if (raw.version !== 1 || raw.algorithm !== "ES256") return null;
  if (typeof raw.keyId !== "string" || typeof raw.issuedAt !== "string" || !validIssuedAt(raw.issuedAt)) return null;
  if (typeof raw.statementDigest !== "string" || !HEX_64.test(raw.statementDigest)) return null;
  if (typeof raw.signature !== "string") return null;
  if (!isPlainObject2(raw.statement)) return null;
  const statement = raw.statement;
  const keys = Object.keys(statement).sort();
  if (keys.length !== STATEMENT_KEYS.length || keys.some((key, index) => key !== STATEMENT_KEYS[index])) return null;
  if (statement.kind !== "switchproof.finalisation" || typeof statement.packId !== "string" || typeof statement.batchId !== "string" || !Number.isInteger(statement.mappingVersion) || typeof statement.stagedDigest !== "string" || typeof statement.finalisationReceipt !== "string" || !Number.isInteger(statement.finalisedCount) || !Number.isInteger(statement.excludedCount) || typeof statement.consoleOrigin !== "string") {
    return null;
  }
  return raw;
}
function parsePublicKey(raw) {
  if (!isPlainObject2(raw) || raw.ok !== true) return null;
  if (raw.algorithm !== "ES256" || typeof raw.keyId !== "string" || typeof raw.pem !== "string") return null;
  if (!isPlainObject2(raw.jwk)) return null;
  const jwk = raw.jwk;
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") return null;
  const x = base64urlToBytes(jwk.x);
  const y = base64urlToBytes(jwk.y);
  if (!x || !y || x.length !== 32 || y.length !== 32) return null;
  return {
    keyId: raw.keyId,
    algorithm: raw.algorithm,
    jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    pem: raw.pem
  };
}
async function verifyAttestationInBrowser(attestation, publicKey, expectedStatement) {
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
      ["verify"]
    );
    const signingBody = {
      version: attestation.version,
      algorithm: attestation.algorithm,
      keyId: attestation.keyId,
      issuedAt: attestation.issuedAt,
      statement: attestation.statement,
      statementDigest: attestation.statementDigest
    };
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      signature,
      utf8Bytes(canonicalJson(signingBody))
    );
    return { ok: valid, reason: valid ? null : "signature did not verify" };
  } catch {
    return { ok: false, reason: "public key could not be imported" };
  }
}
async function readResponse(response) {
  try {
    const text = await response.text();
    if (!text) return null;
    const parsed = JSON.parse(text);
    return isPlainObject2(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function serverMessage(body) {
  const error = body?.error;
  if (isPlainObject2(error) && typeof error.message === "string") return error.message;
  return null;
}
async function fetchWithTimeout(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NOTARY_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store"
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new NotaryError(
        `The notary did not answer within ${Math.round(NOTARY_TIMEOUT_MS / 1e3)} seconds. On the free tier it may still be waking. Your proof report is unchanged; try again in a minute.`
      );
    }
    throw new NotaryError(
      "The notary could not be reached from this browser. It may be waking up, offline, or blocking this origin. Your proof report is unchanged; try again in a minute."
    );
  } finally {
    clearTimeout(timer);
  }
}
async function notariseProof(notary2, statement) {
  const at = (/* @__PURE__ */ new Date()).toISOString();
  const response = await fetchWithTimeout(`${notary2.base}api/notarise`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ statement })
  });
  const body = await readResponse(response);
  if (!response.ok) {
    const detail = serverMessage(body);
    if (response.status === 403) {
      throw new NotaryError(
        detail || "The notary does not allow this console origin. Check SWITCHPROOF_ALLOWED_ORIGINS on the notary deployment."
      );
    }
    if (response.status === 400) {
      throw new NotaryError(detail || "The notary rejected the receipt metadata as malformed.");
    }
    throw new NotaryError(
      detail || `The notary returned HTTP ${response.status}. It may still be waking on the free tier; try again shortly.`
    );
  }
  const attestation = parseAttestation(body?.attestation);
  if (!attestation) throw new NotaryError("The notary returned an attestation in an unexpected shape.");
  const keyResponse = await fetchWithTimeout(`${notary2.base}api/public-key`, { method: "GET" });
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
    notaryUrl: notary2.base,
    at
  };
}

// ui/src/lib/console-core.ts
var CONSOLE_EVENT = "switchproof:state";
var coreConfig = null;
var deskWriteInFlight = false;
function configureConsoleCore(config) {
  coreConfig = config;
}
function core() {
  if (!coreConfig) throw new Error("SwitchProof console core is not configured.");
  return coreConfig;
}
function isUnknownOutcome(error) {
  const text = String(error?.message || error);
  return /outcome unknown|Action bridge closed|timed out/i.test(text);
}
function isCancellation(error) {
  if (error?.name === "ActionCancelledError") return true;
  return /Action window cancelled|action not started|User declined/i.test(
    String(error?.message || error)
  );
}
function errorText(error) {
  return String(error?.message || error || "Unknown error");
}
function currentOrigin() {
  return typeof window !== "undefined" ? window.location.origin : "";
}
function newId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function addLogTo(draft, entry) {
  draft.log = [...draft.log.slice(-249), { ...entry, id: newId(), at: (/* @__PURE__ */ new Date()).toISOString() }];
}
function change(mutator) {
  const draft = loadState();
  const result = mutator(draft);
  if (result === false) return draft;
  draft.rev = (Number.isFinite(draft.rev) ? draft.rev : 0) + 1;
  saveState(draft);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CONSOLE_EVENT, { detail: draft }));
  }
  return draft;
}
function sessionOf(state, packId) {
  return state.sessions[packId] ?? emptySession();
}
function sameMapping(a, b) {
  const keys = /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? null) !== (b[key] ?? null)) return false;
  }
  return true;
}
function withInitialMapping(session, pack, batch, rules) {
  const currentBatch = batch ?? session.batch;
  const currentRules = rules ?? session.rules;
  if (!currentBatch || !currentRules || session.mapping) return session;
  const initial = startingMapping(pack, currentBatch);
  return {
    ...session,
    batch: currentBatch,
    rules: currentRules,
    mapping: { ...initial },
    draftMapping: { ...initial },
    mappingVersion: Math.max(1, session.mappingVersion || 1),
    approved: false,
    approvedAt: null,
    stageError: null,
    stageUnknown: null,
    finaliseError: null,
    finaliseUnknown: false
  };
}
function clearDownstream(session, exclusions) {
  return {
    ...session,
    ...exclusions ? { exclusions } : {},
    approved: false,
    approvedAt: null,
    stageError: null,
    stageUnknown: null,
    finaliseError: null,
    finaliseUnknown: false
  };
}
function totalRecords(counts) {
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}
function isMappingReady(pack, session) {
  if (!session.batch || !session.rules || !session.mapping) return false;
  const draft = session.draftMapping ?? session.mapping;
  if (!sameMapping(session.mapping, draft)) return false;
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowed = (fieldDef.enum ?? []).map(String);
  const sourceRecords = session.batch.collections[pack.mapping.collection] ?? [];
  return valuesFor(pack, session.batch).every((value) => {
    const included = sourceRecords.some(
      (record) => record[pack.mapping.field] === value && !Object.hasOwn(session.exclusions, `${pack.mapping.collection}:${String(record.id)}`)
    );
    if (!included) return true;
    const target = session.mapping?.[value];
    return typeof target === "string" && allowed.includes(target);
  });
}
function phaseLabel(phase) {
  switch (phase) {
    case "needs-read":
      return "Not read yet";
    case "validating":
      return "Validating";
    case "needs-mapping":
      return "Needs mapping";
    case "needs-exceptions":
      return "Needs exceptions resolved";
    case "ready-to-stage":
      return "Ready to stage";
    case "staged":
      return "Staged \xB7 ready to finalise";
    case "finalised":
      return "Finalised";
    case "finalised-notarised":
      return "Finalised and notarised";
    default:
      return "Not started";
  }
}
function nextStepFor(state, pack, session, validation, verification, stagedCurrent, finalisedCurrent, notarisationCurrent) {
  if (finalisedCurrent) {
    if (notarisationCurrent) {
      return "Finalised and notarised. Open Proof & limits to download the JSON proof report, or start another pack.";
    }
    return "Finalised. Ask the visitor whether to notarise the proof with website_notarise_proof, or open Proof & limits to download the report.";
  }
  if (!session.batch || !session.rules || !session.mapping) {
    if (!state.consent.source || !state.consent.target) {
      return "Turn on the SourceSuite and TargetSuite permissions in the Permissions panel, then ask me to read the desks (website_read_desks).";
    }
    return "Call website_read_desks to read the synthetic batch from SourceSuite and the import rules from TargetSuite.";
  }
  if (!validation) {
    return "Validation has not finished. Call website_get_status again before the next step.";
  }
  if (validation.missingMappings.length > 0 || !isMappingReady(pack, session)) {
    const first = validation.missingMappings[0];
    const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
    const options = (fieldDef.enum ?? []).map(String).join(", ");
    if (first) {
      return `Ask the visitor what "${first.value}" should become (allowed: ${options}), then call website_set_mapping with value and targetValue.`;
    }
    return "Ask the visitor to confirm or finish the draft mapping, then call website_set_mapping for each changed value.";
  }
  if (!validation.verified || validation.exceptions.length > 0) {
    const keys = [...new Set(validation.exceptions.map((entry) => entry.key))].slice(0, 3).join(", ");
    return `Resolve the ${validation.exceptions.length} named exception(s) first: call website_exclude_record with a record key (${keys}) and the visitor's reason, or website_restore_record to put one back.`;
  }
  if (!stagedCurrent) {
    return "Validation passed. Call website_stage_import with the latest expectedVersion; TargetSuite opens its own window for the visitor to confirm.";
  }
  if (!verification?.ok) {
    return "The staging receipt does not match the current plan. Stage again with website_stage_import.";
  }
  return "Staged and verified. Ask the visitor to confirm finalisation, then call website_finalise_import with the latest expectedVersion. SwitchProof's dialog and TargetSuite's own window both ask before anything goes live.";
}
async function inspectPack(state, packId) {
  const pack = getPackDefinition(packId);
  const session = sessionOf(state, packId);
  let validation = null;
  let validationError = null;
  if (session.batch && session.rules && session.mapping) {
    try {
      validation = await runValidation({
        pack,
        batch: session.batch,
        mapping: session.mapping,
        mappingVersion: session.mappingVersion,
        exclusions: session.exclusions
      });
    } catch (error) {
      validationError = errorText(error);
    }
  }
  const stagedCurrent = Boolean(
    session.staged?.ok && validation && session.staged.packId === pack.id && session.staged.batchId === pack.batchId && session.staged.mappingVersion === session.mappingVersion && session.staged.stagedDigest === validation.plan.stagedDigest
  );
  const verification = validation && session.staged ? makeVerificationReceipt({ validation, stagedReceipt: session.staged, batchId: pack.batchId }) : null;
  const finalisedCurrent = Boolean(
    session.finalised?.ok && validation && session.finalised.packId === pack.id && session.finalised.batchId === pack.batchId && session.finalised.mappingVersion === session.mappingVersion && session.finalised.stagedDigest === validation.plan.stagedDigest
  );
  const notarisationCurrent = Boolean(
    finalisedCurrent && session.notarisation?.ok && session.notarisation.verified && session.notarisation.attestation?.statement?.finalisationReceipt === session.finalised?.finalisationReceipt
  );
  const mappingReady = isMappingReady(pack, session);
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowedMappingValues = (fieldDef.enum ?? []).map(String);
  const missingValues = (validation?.missingMappings ?? []).map((entry) => ({
    value: entry.value,
    recordIds: entry.recordIds,
    options: allowedMappingValues
  }));
  let phase;
  if (finalisedCurrent) phase = notarisationCurrent ? "finalised-notarised" : "finalised";
  else if (!session.batch || !session.rules || !session.mapping) phase = "needs-read";
  else if (!validation) phase = "validating";
  else if (validation.missingMappings.length > 0 || !mappingReady) phase = "needs-mapping";
  else if (!validation.verified || validation.exceptions.length > 0) phase = "needs-exceptions";
  else if (!stagedCurrent) phase = "ready-to-stage";
  else if (!verification?.ok) phase = "ready-to-stage";
  else phase = "staged";
  return {
    packId,
    pack,
    session,
    validation,
    validationError,
    verification,
    stagedCurrent,
    finalisedCurrent,
    notarisationCurrent,
    mappingReady,
    missingValues,
    allowedMappingValues,
    phase,
    label: phaseLabel(phase),
    nextStep: nextStepFor(
      state,
      pack,
      session,
      validation,
      verification,
      stagedCurrent,
      finalisedCurrent,
      notarisationCurrent
    )
  };
}
function validationSummary(validation) {
  if (!validation) return null;
  return {
    verified: validation.verified,
    counts: validation.counts,
    missingMappings: validation.missingMappings,
    exceptions: validation.exceptions.map((entry) => ({
      key: entry.key,
      code: entry.code,
      field: entry.field,
      label: entry.recordLabel,
      message: entry.message
    })),
    excluded: validation.excluded,
    plan: {
      packId: validation.plan.packId,
      batchId: validation.plan.batchId,
      mappingVersion: validation.plan.mappingVersion,
      stagedDigest: validation.plan.stagedDigest,
      targetTotal: validation.plan.totals.targetTotal
    }
  };
}
function selectPack(packId) {
  if (!PACK_ID_LIST.includes(packId)) {
    return { ok: false, field: "packId", reason: "Unknown pack id. Use support, crm, invoicing, projects or ecommerce." };
  }
  const before = loadState();
  if (before.activePackId === packId) {
    return { ok: true, packId, changed: false, version: before.rev };
  }
  const next = change((draft) => {
    draft.activePackId = packId;
  });
  return { ok: true, packId, changed: true, version: next.rev };
}
function describeSourceLog(peers, info) {
  return {
    desk: "SourceSuite",
    origin: peers.source.origin,
    action: "describe_source",
    effect: "read",
    outcome: "ok",
    detail: `Read-only source: ${info.batches?.length ?? 0} synthetic batches listed.`
  };
}
function exportBatchLog(peers, batch) {
  return {
    desk: "SourceSuite",
    origin: peers.source.origin,
    action: "export_batch",
    effect: "read",
    outcome: "ok",
    detail: `${batch.batchId}: ${totalRecords(batch.counts ?? {})} synthetic records exported.`
  };
}
function rulesLog(peers, pack, rules) {
  return {
    desk: "TargetSuite",
    origin: peers.target.origin,
    action: "get_import_rules",
    effect: "read",
    outcome: "ok",
    detail: `${rules.desk ?? pack.target.name}: rules ${rules.rulesVersion ?? "?"} with ${Object.keys(rules.collections ?? {}).length} target collection(s).`
  };
}
async function readWithBridgeWarmup(run) {
  try {
    return await run();
  } catch (error) {
    if (!/Action bridge unavailable/i.test(errorText(error))) throw error;
    return await run();
  }
}
async function readSource(packId) {
  const { peers, bridge: bridge2 } = core();
  const before = loadState();
  if (!before.consent.source) {
    return {
      ok: false,
      field: "consent",
      reason: "SourceSuite permission is off. Turn on SourceSuite reads in the Permissions panel first."
    };
  }
  const pack = getPackDefinition(packId);
  const logs = [];
  let info;
  let batch;
  let failure = null;
  try {
    const { results } = await readWithBridgeWarmup(
      () => bridge2.callRead(peers.source, [
        { name: "describe_source", args: {} },
        { name: "export_batch", args: { batchId: pack.batchId } }
      ])
    );
    const nextInfo = results.describe_source;
    const nextBatch = results.export_batch;
    if (!nextInfo?.ok || !Array.isArray(nextInfo.batches)) {
      throw new Error("SourceSuite returned an unexpected description response.");
    }
    if (!nextBatch?.batchId || nextBatch.packId !== pack.id) {
      throw new Error(`SourceSuite returned batch ${String(nextBatch?.batchId)} instead of ${pack.batchId}.`);
    }
    info = nextInfo;
    batch = nextBatch;
    logs.push(describeSourceLog(peers, nextInfo), exportBatchLog(peers, nextBatch));
  } catch (error) {
    failure = { desk: "SourceSuite", text: errorText(error) };
    logs.push({
      desk: "SourceSuite",
      origin: peers.source.origin,
      action: "describe_source / export_batch",
      effect: "read",
      outcome: "error",
      detail: failure.text
    });
  }
  change((draft) => {
    for (const entry of logs) addLogTo(draft, entry);
    const current = draft.sessions[packId] ?? emptySession();
    const nextSession = withInitialMapping(
      {
        ...current,
        ...info ? { sourceInfo: info } : {},
        ...batch ? { batch } : {}
      },
      pack,
      batch,
      void 0
    );
    draft.sessions = { ...draft.sessions, [packId]: nextSession };
  });
  if (failure) {
    const after = loadState();
    return {
      ok: false,
      field: "desk",
      reason: failure.text,
      errors: [failure],
      partial: Boolean(info || batch),
      version: after.rev
    };
  }
  return { ok: true, packId, batchId: pack.batchId, version: loadState().rev };
}
async function readTarget(packId) {
  const { peers, bridge: bridge2 } = core();
  const before = loadState();
  if (!before.consent.target) {
    return {
      ok: false,
      field: "consent",
      reason: "TargetSuite permission is off. Turn on TargetSuite reads and confirmed writes in the Permissions panel first."
    };
  }
  const pack = getPackDefinition(packId);
  let rules;
  let failure = null;
  const logs = [];
  try {
    const { results } = await readWithBridgeWarmup(
      () => bridge2.callRead(peers.target, [
        { name: "get_import_rules", args: { packId: pack.id } }
      ])
    );
    const nextRules = results.get_import_rules;
    if (!nextRules?.ok || nextRules.packId !== pack.id || !nextRules.collections) {
      throw new Error(
        String(nextRules?.reason || "TargetSuite returned unexpected import rules.")
      );
    }
    rules = nextRules;
    logs.push(rulesLog(peers, pack, nextRules));
  } catch (error) {
    failure = { desk: "TargetSuite", text: errorText(error) };
    logs.push({
      desk: "TargetSuite",
      origin: peers.target.origin,
      action: "get_import_rules",
      effect: "read",
      outcome: "error",
      detail: failure.text
    });
  }
  change((draft) => {
    for (const entry of logs) addLogTo(draft, entry);
    const current = draft.sessions[packId] ?? emptySession();
    const nextSession = withInitialMapping(
      { ...current, ...rules ? { rules } : {} },
      pack,
      void 0,
      rules
    );
    draft.sessions = { ...draft.sessions, [packId]: nextSession };
  });
  if (failure) {
    const after = loadState();
    return {
      ok: false,
      field: "desk",
      reason: failure.text,
      errors: [failure],
      partial: Boolean(rules),
      version: after.rev
    };
  }
  return { ok: true, packId, batchId: pack.batchId, version: loadState().rev };
}
async function readDesks(packId) {
  const before = loadState();
  const id = packId ?? before.activePackId;
  const missing = [];
  if (!before.consent.source) missing.push("SourceSuite");
  if (!before.consent.target) missing.push("TargetSuite");
  if (missing.length > 0) {
    return {
      ok: false,
      field: "consent",
      reason: `Reading the demo desks needs permission for ${missing.join(" and ")}. Turn it on in the Permissions panel, then ask again.`,
      version: before.rev
    };
  }
  const [sourceResult, targetResult] = await Promise.all([readSource(id), readTarget(id)]);
  const errors = [...sourceResult.errors ?? [], ...targetResult.errors ?? []];
  const after = loadState();
  if (errors.length > 0) {
    return {
      ok: false,
      field: "desk",
      partial: Boolean(sourceResult.ok || targetResult.ok),
      errors,
      reason: errors.map((entry) => `${entry.desk}: ${entry.text}`).join(" "),
      version: after.rev
    };
  }
  const inspected = await inspectPack(after, id);
  return {
    ok: true,
    packId: id,
    batchId: inspected.pack.batchId,
    mappingVersion: inspected.session.mappingVersion,
    version: after.rev,
    mapping: inspected.session.mapping ?? {},
    allowedMappingValues: inspected.allowedMappingValues,
    missingValues: inspected.missingValues,
    validation: validationSummary(inspected.validation),
    nextStep: inspected.nextStep
  };
}
async function setMappingConfirmed(packId, value, targetValue) {
  const before = loadState();
  const pack = getPackDefinition(packId);
  const session = sessionOf(before, packId);
  if (!session.batch || !session.rules || !session.mapping) {
    return {
      ok: false,
      field: "state",
      reason: "No batch has been read for this pack yet. Call website_read_desks first so SwitchProof knows the source values and allowed destinations.",
      version: before.rev
    };
  }
  const values = valuesFor(pack, session.batch);
  if (!values.includes(value)) {
    return {
      ok: false,
      field: "value",
      reason: `"${value}" is not a source value in batch ${pack.batchId}. Source values: ${values.join("; ")}.`,
      version: before.rev
    };
  }
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowed = (fieldDef.enum ?? []).map(String);
  if (!allowed.includes(targetValue)) {
    return {
      ok: false,
      field: "targetValue",
      reason: `"${targetValue}" is not an allowed ${pack.mapping.label.toLowerCase()} on ${pack.target.name}. Allowed: ${allowed.join(", ")}.`,
      version: before.rev
    };
  }
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    const base = current.draftMapping ?? current.mapping ?? {};
    const merged = { ...base, [value]: targetValue };
    const unchanged = current.mapping && sameMapping(current.mapping, merged) && sameMapping(current.draftMapping ?? current.mapping, merged);
    if (unchanged) return false;
    const nextVersion = current.mappingVersion + 1;
    draft.sessions = {
      ...draft.sessions,
      [packId]: clearDownstream({
        ...current,
        draftMapping: { ...merged },
        mapping: { ...merged },
        mappingVersion: nextVersion
      })
    };
    addLogTo(draft, {
      desk: "SwitchProof page",
      origin: currentOrigin(),
      action: "website_set_mapping",
      effect: "write",
      outcome: "ok",
      detail: `Mapped "${value}" to "${targetValue}" (mapping v${nextVersion}).`
    });
  });
  const after = loadState();
  const inspected = await inspectPack(after, packId);
  return {
    ok: true,
    packId,
    batchId: pack.batchId,
    mappingVersion: inspected.session.mappingVersion,
    version: after.rev,
    validation: validationSummary(inspected.validation),
    nextStep: inspected.nextStep
  };
}
function recordExists(batch, key) {
  const separator = key.indexOf(":");
  if (separator <= 0) return false;
  const collection = key.slice(0, separator);
  const id = key.slice(separator + 1);
  const records = batch.collections?.[collection];
  if (!Array.isArray(records)) return false;
  return records.some(
    (record) => String(record?.id ?? "") === id
  );
}
async function excludeRecord(packId, key, reason) {
  const reasonText = String(reason ?? "").trim();
  const before = loadState();
  const session = sessionOf(before, packId);
  if (reasonText.length === 0) {
    return { ok: false, field: "reason", reason: "A short exclusion reason is required. Ask the visitor why the record should stay out.", version: before.rev };
  }
  if (!session.batch) {
    return { ok: false, field: "state", reason: "Call website_read_desks first so SwitchProof knows this batch's record keys.", version: before.rev };
  }
  if (!recordExists(session.batch, key)) {
    return {
      ok: false,
      field: "key",
      reason: `"${key}" is not a record key in batch ${session.batch.batchId}. Use collection:id, such as tickets:T-1003, from website_get_status exceptions.`,
      version: before.rev
    };
  }
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    if (current.exclusions[key] === reasonText) return false;
    draft.sessions = {
      ...draft.sessions,
      [packId]: clearDownstream(current, { ...current.exclusions, [key]: reasonText })
    };
    addLogTo(draft, {
      desk: "SwitchProof page",
      origin: currentOrigin(),
      action: "website_exclude_record",
      effect: "write",
      outcome: "ok",
      detail: `Excluded ${key}: ${reasonText}`
    });
  });
  const after = loadState();
  const inspected = await inspectPack(after, packId);
  return {
    ok: true,
    packId,
    batchId: inspected.pack.batchId,
    mappingVersion: inspected.session.mappingVersion,
    version: after.rev,
    exclusions: inspected.session.exclusions,
    excluded: inspected.validation?.excluded ?? [],
    validation: validationSummary(inspected.validation),
    nextStep: inspected.nextStep
  };
}
async function restoreRecord(packId, key) {
  const before = loadState();
  const session = sessionOf(before, packId);
  if (!Object.hasOwn(session.exclusions, key)) {
    return {
      ok: false,
      field: "key",
      reason: `"${key}" is not currently excluded in this pack.`,
      version: before.rev
    };
  }
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    if (!Object.hasOwn(current.exclusions, key)) return false;
    const next = { ...current.exclusions };
    delete next[key];
    draft.sessions = { ...draft.sessions, [packId]: clearDownstream(current, next) };
    addLogTo(draft, {
      desk: "SwitchProof page",
      origin: currentOrigin(),
      action: "website_restore_record",
      effect: "write",
      outcome: "ok",
      detail: `Restored ${key} to the migration.`
    });
  });
  const after = loadState();
  const inspected = await inspectPack(after, packId);
  return {
    ok: true,
    packId,
    batchId: inspected.pack.batchId,
    mappingVersion: inspected.session.mappingVersion,
    version: after.rev,
    exclusions: inspected.session.exclusions,
    excluded: inspected.validation?.excluded ?? [],
    validation: validationSummary(inspected.validation),
    nextStep: inspected.nextStep
  };
}
function idempotencyKeyFor(pack, mappingVersion, digest) {
  return `stage:${pack.batchId}:v${mappingVersion}:${digest}`;
}
function stageRefusalReason(inspected) {
  const session = inspected.session;
  if (!session.batch || !session.rules || !session.mapping) {
    return "No batch has been read and mapped yet. Call website_read_desks first.";
  }
  if (!inspected.validation) {
    return "Validation has not finished. Call website_get_status again, then retry staging.";
  }
  const v = inspected.validation;
  if (v.missingMappings.length > 0) {
    return `Mapping is not complete: "${v.missingMappings[0].value}" still needs a destination value. Call website_set_mapping first.`;
  }
  if (!v.verified || v.exceptions.length > 0) {
    const keys = [...new Set(v.exceptions.map((entry) => entry.key))].slice(0, 3).join(", ");
    return `Validation has not passed (${v.exceptions.length} open issue(s)). Resolve them first${keys ? `: ${keys}` : ""}.`;
  }
  return "This batch cannot be staged yet.";
}
async function stageImport(args = {}) {
  const { peers, bridge: bridge2 } = core();
  const actor = args.actor ?? "console";
  const before = loadState();
  const packId = before.activePackId;
  const pack = getPackDefinition(packId);
  if (deskWriteInFlight) {
    return { ok: false, field: "state", reason: "Another desk write is already in progress. Wait for it to finish." };
  }
  if (actor === "agent") {
    if (!Number.isInteger(args.expectedVersion)) {
      return { ok: false, field: "expectedVersion", reason: "expectedVersion must be the integer version from website_get_status.", version: before.rev };
    }
    if (args.expectedVersion !== before.rev) {
      return {
        ok: false,
        field: "expectedVersion",
        reason: `The page changed since version ${String(args.expectedVersion)}. Call website_get_status again and pass version ${before.rev}.`,
        version: before.rev
      };
    }
  }
  const inspected = await inspectPack(before, packId);
  if (!inspected.validation || !inspected.validation.verified || !inspected.validation.plan) {
    const field = !inspected.session.batch || !inspected.session.rules || !inspected.session.mapping ? "state" : "validation";
    return { ok: false, field, reason: stageRefusalReason(inspected), version: before.rev };
  }
  if (!before.consent.target) {
    return {
      ok: false,
      field: "consent",
      reason: "TargetSuite permission is off. Turn on TargetSuite reads and confirmed writes in the Permissions panel first.",
      version: before.rev
    };
  }
  const validation = inspected.validation;
  const session = inspected.session;
  const packForVersion = pack;
  const idempotencyKey = idempotencyKeyFor(packForVersion, session.mappingVersion, validation.plan.stagedDigest);
  deskWriteInFlight = true;
  try {
    change((draft) => {
      const current = draft.sessions[packId] ?? emptySession();
      draft.sessions = {
        ...draft.sessions,
        [packId]: {
          ...current,
          stageError: null,
          stageUnknown: null,
          approved: false,
          approvedAt: null,
          finaliseError: null,
          finaliseUnknown: false
        }
      };
    });
    try {
      const result = await bridge2.callWrite(peers.target, "stage_import", {
        packId: pack.id,
        batchId: pack.batchId,
        mappingVersion: session.mappingVersion,
        idempotencyKey,
        ...validation.plan.collections
      });
      if (result?.ok === true && result.stagedDigest) {
        const receipt = result;
        const after2 = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "stage_import",
            effect: "write",
            outcome: "ok",
            detail: `Staged ${receipt.stagedCount} records (mapping v${receipt.mappingVersion}, ${receipt.idempotentReplay ? "idempotent replay" : "first write"}). Digest ${String(receipt.stagedDigest).slice(0, 12)}.`
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = {
            ...draft.sessions,
            [packId]: {
              ...current,
              staged: receipt,
              stageError: null,
              stageUnknown: null,
              approved: false,
              approvedAt: null,
              finaliseError: null,
              finaliseUnknown: false
            }
          };
        });
        const finalInspected = await inspectPack(after2, packId);
        return {
          ok: true,
          packId: pack.id,
          batchId: pack.batchId,
          mappingVersion: receipt.mappingVersion,
          stagedCount: receipt.stagedCount,
          stagedDigest: receipt.stagedDigest,
          idempotentReplay: Boolean(receipt.idempotentReplay),
          idempotencyKey: receipt.idempotencyKey,
          version: after2.rev,
          validation: validationSummary(finalInspected.validation),
          nextStep: finalInspected.nextStep
        };
      }
      const reason = String(result?.reason || "TargetSuite refused the batch without a reason.");
      const after = change((draft) => {
        addLogTo(draft, {
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "refused",
          detail: reason
        });
        const current = draft.sessions[packId] ?? emptySession();
        draft.sessions = { ...draft.sessions, [packId]: { ...current, stageError: reason } };
      });
      return { ok: false, reason, field: "target", version: after.rev };
    } catch (error) {
      if (isCancellation(error)) {
        const reason = "Cancelled before TargetSuite staged anything. Nothing was written.";
        const after2 = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "stage_import",
            effect: "write",
            outcome: "cancelled",
            detail: reason
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = { ...draft.sessions, [packId]: { ...current, stageError: reason } };
        });
        return { ok: false, cancelled: true, reason, field: "target", version: after2.rev };
      }
      if (isUnknownOutcome(error)) {
        const message2 = errorText(error);
        const after2 = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "stage_import",
            effect: "write",
            outcome: "unknown",
            detail: `${message2} Retry with the same idempotency key.`
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = {
            ...draft.sessions,
            [packId]: {
              ...current,
              stageUnknown: { key: idempotencyKey, message: message2, at: (/* @__PURE__ */ new Date()).toISOString() }
            }
          };
        });
        return {
          ok: false,
          unknown: true,
          field: "target",
          reason: `${message2} The outcome is unknown; retrying staging with the same plan is idempotent.`,
          version: after2.rev
        };
      }
      const message = errorText(error);
      const after = change((draft) => {
        addLogTo(draft, {
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "error",
          detail: message
        });
        const current = draft.sessions[packId] ?? emptySession();
        draft.sessions = { ...draft.sessions, [packId]: { ...current, stageError: message } };
      });
      return { ok: false, reason: message, field: "target", version: after.rev };
    }
  } finally {
    deskWriteInFlight = false;
  }
}
function expectedVersionReason(expectedVersion, current) {
  if (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion)) {
    return "expectedVersion must be the integer page version from website_get_status.";
  }
  if (expectedVersion !== current) {
    return `The page changed since version ${expectedVersion}. Call website_get_status again and pass version ${current}.`;
  }
  return null;
}
async function checkFinalise(state, packId, expectedVersion, actor = "agent") {
  if (actor === "agent") {
    const mismatch = expectedVersionReason(expectedVersion, state.rev);
    if (mismatch) return { ok: false, reason: mismatch, field: "expectedVersion" };
  }
  const inspected = await inspectPack(state, packId);
  const session = inspected.session;
  if (!session.batch || !session.rules || !session.mapping || !inspected.validation) {
    return { ok: false, field: "state", reason: "No mapped batch is ready. Read the desks and map the batch first." };
  }
  if (!inspected.validation.verified || inspected.validation.exceptions.length > 0) {
    return { ok: false, field: "validation", reason: `Validation has not passed (${inspected.validation.exceptions.length} open issue(s)). Resolve every exception before finalising.` };
  }
  if (!inspected.stagedCurrent || !session.staged?.ok) {
    return {
      ok: false,
      field: "state",
      reason: "Nothing staged matches the current validated plan. Stage the batch on TargetSuite first with website_stage_import."
    };
  }
  if (!inspected.verification?.ok) {
    return {
      ok: false,
      field: "state",
      reason: "The verification receipt does not match the current staging receipt. Stage the batch again."
    };
  }
  if (!state.consent.target) {
    return {
      ok: false,
      field: "consent",
      reason: "TargetSuite permission is off. Turn on TargetSuite reads and confirmed writes in the Permissions panel first."
    };
  }
  if (actor === "console" && !session.approved) {
    return { ok: false, field: "approval", reason: "Tick the approval box in step 5 of the Guided console first." };
  }
  const v = inspected.validation;
  const details = {
    Pack: `${inspected.pack.name} (${inspected.pack.id})`,
    Batch: inspected.pack.batchId,
    "Mapping version": `v${session.mappingVersion}`,
    "Records going live": `${v.plan.totals.targetTotal} synthetic records`,
    "Excluded with reasons": `${v.excluded.length} record(s)`,
    "Staged on TargetSuite": `${session.staged.stagedCount} record(s), digest ${session.staged.stagedDigest.slice(0, 16)}\u2026`,
    "Plan digest": v.plan.stagedDigest,
    "What happens next": "TargetSuite opens its own window and asks you to confirm again. Finalising makes these synthetic records live in the demo and cannot be undone on the page."
  };
  return { ok: true, details, validation: v, verification: inspected.verification };
}
async function finaliseImport(args = {}) {
  const { peers, bridge: bridge2 } = core();
  const actor = args.actor ?? "console";
  if (deskWriteInFlight) {
    return { ok: false, field: "state", reason: "Another desk write is already in progress. Wait for it to finish." };
  }
  const before = loadState();
  const packId = before.activePackId;
  const pack = getPackDefinition(packId);
  const check = await checkFinalise(before, packId, actor === "agent" ? args.expectedVersion : void 0, actor);
  if (!check.ok || !check.verification || !check.validation) {
    return { ok: false, field: check.field, reason: check.reason, version: before.rev };
  }
  const verificationReceipt = check.verification.receipt;
  deskWriteInFlight = true;
  try {
    change((draft) => {
      const current = draft.sessions[packId] ?? emptySession();
      draft.sessions = {
        ...draft.sessions,
        [packId]: { ...current, finaliseError: null, finaliseUnknown: false }
      };
    });
    try {
      const result = await bridge2.callWrite(peers.target, "finalise_import", {
        batchId: pack.batchId,
        verification: verificationReceipt
      });
      if (result?.ok === true && result.finalisationReceipt) {
        const receipt = result;
        const after2 = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "finalise_import",
            effect: "irreversible",
            outcome: "ok",
            detail: `Finalised ${receipt.finalisedCount} records (mapping v${receipt.mappingVersion}, ${receipt.idempotentReplay ? "idempotent replay" : "first finalisation"}). Receipt ${receipt.finalisationReceipt.slice(0, 12)}.`
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = {
            ...draft.sessions,
            [packId]: {
              ...current,
              finalised: receipt,
              finaliseError: null,
              finaliseUnknown: false,
              notarisation: null,
              ...actor === "agent" && !current.approved ? { approved: true, approvedAt: (/* @__PURE__ */ new Date()).toISOString() } : {}
            }
          };
        });
        const finalInspected = await inspectPack(after2, packId);
        return {
          ok: true,
          packId: pack.id,
          batchId: pack.batchId,
          mappingVersion: receipt.mappingVersion,
          finalisedCount: receipt.finalisedCount,
          stagedDigest: receipt.stagedDigest,
          finalisationReceipt: receipt.finalisationReceipt,
          idempotentReplay: Boolean(receipt.idempotentReplay),
          version: after2.rev,
          validation: validationSummary(finalInspected.validation),
          nextStep: finalInspected.nextStep
        };
      }
      const reason = String(result?.reason || "TargetSuite refused to finalise the batch.");
      const after = change((draft) => {
        addLogTo(draft, {
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "refused",
          detail: reason
        });
        const current = draft.sessions[packId] ?? emptySession();
        draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseError: reason } };
      });
      return { ok: false, reason, field: "target", version: after.rev };
    } catch (error) {
      if (isCancellation(error)) {
        const reason = "Cancelled before TargetSuite finalised anything. Nothing went live.";
        const after2 = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "finalise_import",
            effect: "irreversible",
            outcome: "cancelled",
            detail: reason
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseError: reason } };
        });
        return { ok: false, cancelled: true, reason, field: "target", version: after2.rev };
      }
      if (isUnknownOutcome(error)) {
        const message2 = errorText(error);
        const after2 = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "finalise_import",
            effect: "irreversible",
            outcome: "unknown",
            detail: `${message2} Retry is safe; finalisation is idempotent for this batch.`
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseUnknown: true, finaliseError: message2 } };
        });
        return {
          ok: false,
          unknown: true,
          field: "target",
          reason: `${message2} The outcome is unknown. Retrying is safe because finalisation is idempotent for this batch.`,
          version: after2.rev
        };
      }
      const message = errorText(error);
      const after = change((draft) => {
        addLogTo(draft, {
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "error",
          detail: message
        });
        const current = draft.sessions[packId] ?? emptySession();
        draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseError: message } };
      });
      return { ok: false, reason: message, field: "target", version: after.rev };
    }
  } finally {
    deskWriteInFlight = false;
  }
}
async function checkNotarise(state, packId, expectedVersion, actor = "agent") {
  if (actor === "agent") {
    const mismatch = expectedVersionReason(expectedVersion, state.rev);
    if (mismatch) return { ok: false, reason: mismatch, field: "expectedVersion" };
  }
  const inspected = await inspectPack(state, packId);
  const session = inspected.session;
  if (!session.finalised?.ok || !inspected.finalisedCurrent || !inspected.validation) {
    return {
      ok: false,
      field: "state",
      reason: "Only a finalised batch with a current verified proof can be notarised. Finalise the batch first with website_finalise_import."
    };
  }
  const finalised = session.finalised;
  const details = {
    Pack: `${inspected.pack.name} (${inspected.pack.id})`,
    Batch: inspected.pack.batchId,
    "Mapping version": `v${finalised.mappingVersion}`,
    "Finalised records": String(finalised.finalisedCount),
    "Excluded records (count only)": String(inspected.validation.excluded.length),
    "Staged digest": finalised.stagedDigest,
    "Finalisation receipt": finalised.finalisationReceipt,
    "Sent to": `${core().peers.notary.label} at ${core().peers.notary.origin}`,
    "What is not sent": "No record content, names, emails, ticket text or order lines leave this page."
  };
  return { ok: true, details, validation: inspected.validation, verification: inspected.verification };
}
async function notariseFlow(packId, actor, statement, details) {
  const { peers } = core();
  const finalised = details.finalised;
  try {
    const notarisation = await notariseProof(peers.notary, statement);
    const attestation = notarisation.attestation;
    const after = change((draft) => {
      addLogTo(draft, {
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "ok",
        detail: `Attestation received and verified in this browser with key ${String(
          attestation?.keyId ?? ""
        ).slice(0, 16)}. Statement ${String(attestation?.statementDigest ?? "").slice(0, 12)}.`
      });
      const current = draft.sessions[packId] ?? emptySession();
      if (current.finalised?.finalisationReceipt === finalised.finalisationReceipt) {
        draft.sessions = { ...draft.sessions, [packId]: { ...current, notarisation } };
      }
    });
    return {
      ok: true,
      actor,
      packId,
      batchId: finalised.batchId,
      verified: Boolean(notarisation.verified),
      keyId: attestation?.keyId ?? null,
      issuedAt: attestation?.issuedAt ?? null,
      statementDigest: attestation?.statementDigest ?? null,
      finalisationReceipt: finalised.finalisationReceipt,
      version: after.rev
    };
  } catch (error) {
    const reason = error instanceof NotaryError ? error.message : "The notary request failed before a verified attestation could be attached.";
    const after = change((draft) => {
      addLogTo(draft, {
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "error",
        detail: reason
      });
      const current = draft.sessions[packId] ?? emptySession();
      if (current.finalised?.finalisationReceipt === finalised.finalisationReceipt) {
        draft.sessions = {
          ...draft.sessions,
          [packId]: {
            ...current,
            notarisation: {
              ok: false,
              verified: false,
              reason,
              notaryUrl: peers.notary.base,
              at: (/* @__PURE__ */ new Date()).toISOString()
            }
          }
        };
      }
    });
    return { ok: false, field: "notary", reason, version: after.rev };
  }
}
async function notariseProofAction(args = {}) {
  if (deskWriteInFlight) {
    return { ok: false, field: "state", reason: "Another desk write is already in progress. Wait for it to finish." };
  }
  const before = loadState();
  const packId = before.activePackId;
  const check = await checkNotarise(before, packId, args.expectedVersion);
  if (!check.ok || !check.validation) {
    return { ok: false, field: check.field, reason: check.reason, version: before.rev };
  }
  const inspected = await inspectPack(before, packId);
  const finalised = inspected.session.finalised;
  if (!finalised?.ok) {
    return { ok: false, field: "state", reason: "Only a finalised batch can be notarised.", version: before.rev };
  }
  const statement = buildNotaryStatement({
    packId: inspected.pack.id,
    batchId: inspected.pack.batchId,
    finalised,
    excludedCount: check.validation.excluded.length,
    consoleOrigin: currentOrigin()
  });
  deskWriteInFlight = true;
  try {
    return await notariseFlow(packId, "agent", statement, {
      finalised,
      excludedCount: check.validation.excluded.length
    });
  } finally {
    deskWriteInFlight = false;
  }
}
async function reviewIrreversible(action, args) {
  const state = loadState();
  const packId = state.activePackId;
  if (action === "finalise_import") {
    const check = await checkFinalise(state, packId, args.expectedVersion, "agent");
    return check.ok ? { details: check.details ?? {} } : { refusal: check.reason ?? "This migration cannot be finalised." };
  }
  if (action === "notarise_proof") {
    const check = await checkNotarise(state, packId, args.expectedVersion);
    return check.ok ? { details: check.details ?? {} } : { refusal: check.reason ?? "This proof cannot be notarised yet." };
  }
  return {};
}

// ui/agent/site-actions.ts
var local = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
var withSlash = (value) => value.endsWith("/") ? value : `${value}/`;
function peer(key, label, brand, localUrl, prodUrl) {
  const base = withSlash(local ? localUrl : prodUrl);
  return { key, label, brand, origin: new URL(base).origin, base, local };
}
var sourcePeer = peer(
  "source",
  "SourceSuite (demo source desk)",
  "SourceSuite (demo platform)",
  "http://127.0.0.1:8091/",
  "https://switchproof-source.onrender.com/"
);
var targetPeer = peer(
  "target",
  "TargetSuite (demo destination desk)",
  "TargetSuite (demo destination platform)",
  "http://127.0.0.1:8092/",
  "https://switchproof-target.onrender.com/"
);
var notaryBase = withSlash(local ? "http://127.0.0.1:8093/" : "https://switchproof-notary.onrender.com/");
var notary = {
  label: "SwitchProof notary",
  origin: new URL(notaryBase).origin,
  base: notaryBase,
  local
};
var TRANSPORT_URL = new URL("./runtime/action-transport.js", import.meta.url).href;
async function transport() {
  return await import(
    /* @vite-ignore */
    TRANSPORT_URL
  );
}
function bridgeUrl(peerConfig) {
  return `${peerConfig.base}bridge/action-bridge.html`;
}
var bridge = {
  async callRead(peerConfig, actions) {
    const { ActionBridgeClient } = await transport();
    const client = new ActionBridgeClient(bridgeUrl(peerConfig), peerConfig.brand);
    try {
      await client.connect(false);
      const catalog = await client.request("catalog");
      if (!Array.isArray(catalog)) throw new Error(`${peerConfig.label} returned an invalid action catalog.`);
      const results = {};
      for (const { name, args } of actions) {
        if (!catalog.some((entry) => entry?.name === name)) {
          throw new Error(
            `The ${peerConfig.label} bridge does not offer "${name}" to this origin. Check callerOrigins and the desk deployment.`
          );
        }
        results[name] = await client.request("execute", {
          name,
          args,
          requestId: crypto.randomUUID(),
          slyData: {}
        });
      }
      return { catalog, results };
    } finally {
      client.dispose();
    }
  },
  async callWrite(peerConfig, name, args) {
    const { ActionBridgeClient } = await transport();
    const client = new ActionBridgeClient(bridgeUrl(peerConfig), peerConfig.brand);
    try {
      await client.connect(true);
      return await client.request("execute", {
        name,
        args,
        requestId: crypto.randomUUID(),
        slyData: {}
      });
    } catch (error) {
      client.dispose();
      throw error;
    }
  }
};
configureConsoleCore({ peers: { source: sourcePeer, target: targetPeer, notary, local }, bridge });
var partnerLinks = [
  {
    name: "SourceSuite (demo source desk)",
    href: new URL("sourcesuite-source", sourcePeer.base).href,
    role: "Partner agent for questions about SourceSuite's read-only synthetic batches."
  },
  {
    name: "TargetSuite (demo destination desk)",
    href: new URL("targetsuite-target", targetPeer.base).href,
    role: "Partner agent for questions about TargetSuite's published import rules."
  }
];
async function activeDetails(state, packId) {
  const inspected = await inspectPack(state, packId);
  const session = inspected.session;
  const finalised = session.finalised?.ok ? session.finalised : null;
  const notarisation = session.notarisation;
  const notarisedCurrent = Boolean(
    inspected.finalisedCurrent && notarisation?.ok && notarisation.verified && notarisation.attestation?.statement?.finalisationReceipt === finalised?.finalisationReceipt
  );
  return {
    packId,
    packName: inspected.pack.name,
    batchId: inspected.pack.batchId,
    mappingVersion: session.mappingVersion,
    phase: inspected.phase,
    status: inspected.label,
    nextStep: inspected.nextStep,
    hasBatch: Boolean(session.batch),
    hasRules: Boolean(session.rules),
    mapping: session.mapping ?? null,
    draftMapping: session.draftMapping ?? session.mapping ?? null,
    mappingReady: inspected.mappingReady,
    allowedMappingValues: inspected.allowedMappingValues,
    needsMapping: inspected.missingValues,
    exclusions: Object.entries(session.exclusions).map(([key, reason]) => ({ key, reason })),
    validation: validationSummary(inspected.validation),
    validationError: inspected.validationError,
    staged: session.staged?.ok ? {
      packId: session.staged.packId,
      batchId: session.staged.batchId,
      mappingVersion: session.staged.mappingVersion,
      stagedCount: session.staged.stagedCount,
      stagedDigest: session.staged.stagedDigest,
      idempotentReplay: Boolean(session.staged.idempotentReplay),
      current: inspected.stagedCurrent
    } : null,
    stagedCurrent: inspected.stagedCurrent,
    verificationOk: Boolean(inspected.verification?.ok),
    verificationMismatch: inspected.verification?.mismatch ?? [],
    approved: Boolean(session.approved),
    finalised: finalised ? {
      packId: finalised.packId,
      batchId: finalised.batchId,
      mappingVersion: finalised.mappingVersion,
      finalisedCount: finalised.finalisedCount,
      stagedDigest: finalised.stagedDigest,
      finalisationReceipt: finalised.finalisationReceipt,
      idempotentReplay: Boolean(finalised.idempotentReplay),
      current: inspected.finalisedCurrent
    } : null,
    finalisedCurrent: inspected.finalisedCurrent,
    notarised: notarisedCurrent,
    notarisation: notarisation ? notarisation.ok && notarisation.verified && notarisation.attestation ? {
      status: "verified in this browser",
      keyId: notarisation.attestation.keyId,
      issuedAt: notarisation.attestation.issuedAt,
      statementDigest: notarisation.attestation.statementDigest,
      finalisationReceipt: notarisation.attestation.statement.finalisationReceipt,
      current: notarisedCurrent
    } : {
      status: "failed",
      reason: String(notarisation.reason || "The notary did not return a verified attestation."),
      at: notarisation.at ?? null
    } : null,
    errors: {
      stageError: session.stageError || null,
      stageUnknown: Boolean(session.stageUnknown),
      finaliseError: session.finaliseError || null,
      finaliseUnknown: Boolean(session.finaliseUnknown)
    }
  };
}
async function buildStatus() {
  const state = loadState();
  const active = await activeDetails(state, state.activePackId);
  const packs = [];
  for (const packId of PACK_ID_LIST) {
    const view = packId === state.activePackId ? null : await inspectPack(state, packId);
    if (view) {
      packs.push({
        packId,
        name: view.pack.name,
        batchId: view.pack.batchId,
        phase: view.phase,
        status: view.label,
        finalised: view.finalisedCurrent,
        notarised: view.notarisationCurrent
      });
    } else {
      packs.push({
        packId,
        name: getPackDefinition(packId).name,
        batchId: getPackDefinition(packId).batchId,
        phase: active.phase,
        status: active.status,
        finalised: active.finalisedCurrent,
        notarised: active.notarised
      });
    }
  }
  return {
    ok: true,
    site: "SwitchProof (demo)",
    whatItIs: "SwitchProof is an independent, consent-gated migration-proof layer between two fictional demo platforms: SourceSuite (read-only source desk) and TargetSuite (destination desk). Five synthetic packs ship: support desk, CRM, invoicing, projects and tasks, and e-commerce catalog.",
    syntheticData: "SourceSuite and TargetSuite are fictional demo platforms and every record is synthetic. Run state lives in this browser only. SwitchProof proof reports are browser-local consistency records, not third-party audits or compliance certificates.",
    packId: active.packId,
    packName: active.packName,
    batchId: active.batchId,
    mappingVersion: active.mappingVersion,
    version: state.rev,
    expectedVersion: state.rev,
    phase: active.phase,
    status: active.status,
    nextStep: active.nextStep,
    consent: {
      sourceSuite: state.consent.source,
      targetSuite: state.consent.target,
      note: "Reads from the demo desks require the visitor to turn on both permissions in the Permissions panel. Staging and finalising open TargetSuite's own confirmation window."
    },
    active,
    packs,
    partnerLinks,
    noKeyPath: "The Guided console on this page runs the same operations with buttons and no AI key. Switch the page to Guided console.",
    workOrder: "1) website_get_status. 2) website_select_pack if needed. 3) website_read_desks. 4) Resolve each item in active.needsMapping with website_set_mapping, asking the visitor which destination value to use. 5) Resolve each named exception with website_exclude_record (ask the visitor for the reason) or website_restore_record. 6) website_stage_import. 7) Ask the visitor to confirm, then website_finalise_import. 8) Optionally website_notarise_proof. Every irreversible call takes the latest version from website_get_status."
  };
}
var SiteActions = class _SiteActions {
  static registerActions(actions) {
    actions.register(_SiteActions.statusAction());
    actions.register(_SiteActions.selectPackAction());
    actions.register(_SiteActions.readDesksAction());
    actions.register(_SiteActions.setMappingAction());
    actions.register(_SiteActions.excludeAction());
    actions.register(_SiteActions.restoreAction());
    actions.register(_SiteActions.stageAction());
    actions.register(_SiteActions.finaliseAction());
    actions.register(_SiteActions.notariseAction());
  }
  static statusAction() {
    return {
      name: "get_status",
      description: "Read SwitchProof's current state on this page: the active pack, every pack's progress, the source mapping and destination options, validation counts, named exceptions, staging and finalisation receipts, the optional notarisation, the desk permissions and the links to the two partner sites. It is read-only. Call it first in a migration request, and again before any write or irreversible call that needs the latest version or record keys.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: _SiteActions.getStatus
    };
  }
  static getStatus() {
    return buildStatus();
  }
  static selectPackAction() {
    return {
      name: "select_pack",
      description: "Call it only when the visitor asks to switch to a different migration pack. Sets the active pack to support, crm, invoicing, projects or ecommerce, returns its batch, version and next step. It does not read the desks or change saved work in any pack.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["packId"],
        properties: {
          packId: {
            type: "string",
            enum: PACK_ID_LIST,
            description: "Pack id from website_get_status: support, crm, invoicing, projects or ecommerce."
          }
        }
      },
      execute: _SiteActions.selectPack
    };
  }
  static async selectPack(args) {
    const result = selectPack(args.packId);
    if (!result.ok) return result;
    const state = loadState();
    const active = await activeDetails(state, state.activePackId);
    return {
      ...result,
      packId: active.packId,
      packName: active.packName,
      batchId: active.batchId,
      mappingVersion: active.mappingVersion,
      version: state.rev,
      phase: active.phase,
      status: active.status,
      nextStep: active.nextStep,
      consent: {
        sourceSuite: state.consent.source,
        targetSuite: state.consent.target
      }
    };
  }
  static readDesksAction() {
    return {
      name: "read_desks",
      description: "Call it when the visitor asks to read the two demo desks or start the active pack. Reads the synthetic source batch from SourceSuite and the destination import rules from TargetSuite through the read-only desk bridges, then builds the starting mapping on this page. Requires both desk permissions in the Permissions panel; if either is off it refuses and changes nothing. It never writes to either desk.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false
      },
      execute: _SiteActions.readDesks
    };
  }
  static readDesks() {
    return readDesks();
  }
  static setMappingAction() {
    return {
      name: "set_mapping",
      description: "Call it only when the visitor asks or agrees to map a source value to a destination value. Sets and confirms one value in the active pack's mapping, increments the mapping version, clears earlier approval, staging and finalisation state for that plan, and returns fresh validation counts and remaining issues. Use the exact source value and an allowed destination value from website_get_status; ask the visitor before choosing a business meaning. Refuses values that are not in the batch or not allowed by the destination rules.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["value", "targetValue"],
        properties: {
          value: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            description: "Exact source value from website_get_status active.needsMapping, such as Pending - Customer."
          },
          targetValue: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "Allowed destination value chosen by the visitor; options are listed next to the source value."
          }
        }
      },
      execute: _SiteActions.setMapping
    };
  }
  static async setMapping(args) {
    const state = loadState();
    return setMappingConfirmed(state.activePackId, String(args.value ?? ""), String(args.targetValue ?? ""));
  }
  static excludeAction() {
    return {
      name: "exclude_record",
      description: "Call it only when the visitor asks to leave a named record out of the migration and gives a reason. Records one exclusion with the visitor's reason, applies the pack's declared cascade to dependent child records, clears earlier approval, staging and finalisation state, and returns fresh validation counts and named exceptions. The record key comes from website_get_status, such as tickets:T-1003. Never invent a reason: ask the visitor.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["key", "reason"],
        properties: {
          key: {
            type: "string",
            minLength: 3,
            maxLength: 160,
            description: "Record key from website_get_status, in collection:id form such as tickets:T-1003."
          },
          reason: {
            type: "string",
            minLength: 3,
            maxLength: 240,
            description: "Short reason the visitor gave for leaving this record out."
          }
        }
      },
      execute: _SiteActions.exclude
    };
  }
  static async exclude(args) {
    const state = loadState();
    const reason = String(args.reason ?? "").trim();
    if (reason.length < 3) {
      return {
        ok: false,
        field: "reason",
        reason: "Give a short reason from the visitor (at least 3 characters) and try again.",
        version: state.rev
      };
    }
    return excludeRecord(state.activePackId, String(args.key ?? "").trim(), reason);
  }
  static restoreAction() {
    return {
      name: "restore_record",
      description: "Call it only when the visitor asks to put an excluded record back into the migration. Removes one explicit exclusion by key, clears earlier approval, staging and finalisation state, and returns fresh validation counts. A record excluded only by a parent's cascade returns when its parent returns.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["key"],
        properties: {
          key: {
            type: "string",
            minLength: 3,
            maxLength: 160,
            description: "Excluded record key from website_get_status active.exclusions, such as tickets:T-1003."
          }
        }
      },
      execute: _SiteActions.restore
    };
  }
  static restore(args) {
    return restoreRecord(loadState().activePackId, String(args.key ?? "").trim());
  }
  static stageAction() {
    return {
      name: "stage_import",
      description: "Call it only when the visitor asks to stage the validated batch on TargetSuite. First call website_get_status and pass its version as expectedVersion. Checks that validation passed with no open exceptions, the mapping is complete and TargetSuite permission is on; refuses with the blocking reason otherwise. TargetSuite then opens its own window where the visitor confirms before anything is staged. Returns TargetSuite's staging receipt and digest, or the refusal or cancellation. Staging is idempotent for the same mapping version and digest.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest page version from website_get_status, or from the last change in this turn."
          }
        }
      },
      execute: _SiteActions.stage
    };
  }
  static stage(args) {
    return stageImport({ expectedVersion: args.expectedVersion, actor: "agent" });
  }
  static finaliseAction() {
    return {
      name: "finalise_import",
      description: "Call it only when the visitor asks to finalise the staged migration. First call website_get_status in the same turn and pass its version as expectedVersion. The browser asks the visitor to confirm with the exact counts and digest, then TargetSuite opens its own window and asks again before anything goes live. Refuses a stale expectedVersion or a run that is not validated, currently staged and verified. Returns TargetSuite's finalisation receipt.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest page version from website_get_status; a stale value is refused before the dialog opens."
          }
        }
      },
      execute: _SiteActions.finalise
    };
  }
  static finalise(args) {
    return finaliseImport({ expectedVersion: args.expectedVersion, actor: "agent" });
  }
  static notariseAction() {
    return {
      name: "notarise_proof",
      description: "Call it only when the visitor asks for a notary attestation on a finalised proof. First call website_get_status in the same turn and pass its version as expectedVersion. The browser asks the visitor to confirm exactly which receipt metadata is sent; SwitchProof then posts only those receipt fields to the optional SwitchProof notary and verifies the ECDSA attestation in this browser. Refuses a stale expectedVersion or a pack that is not finalised with a current verified proof. No record content is sent.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest page version from website_get_status; a stale value is refused before the dialog opens."
          }
        }
      },
      execute: _SiteActions.notarise
    };
  }
  static notarise(args) {
    return notariseProofAction({ expectedVersion: args.expectedVersion });
  }
};
async function reviewDetailsFor(action, args = {}) {
  const result = await reviewIrreversible(action, args);
  return result.refusal ? { refusal: result.refusal } : { details: result.details ?? {} };
}
var registerActions = SiteActions.registerActions;
export {
  registerActions,
  reviewDetailsFor
};
