// Pack-specific deterministic checks, keyed by the check ids named in packs.js.
// Each check receives the mapped target collections and returns named exceptions.
// The same functions run in the console and in the destination desk's stage guard.

function issue(code, collection, recordId, field, message) {
  return { code, collection, recordId: String(recordId ?? "(none)"), field, message };
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

export const CUSTOM_CHECKS = {
  /** If any attachment field is present, all three must be present and well-formed. */
  supportAttachmentPair(collections, collection) {
    const issues = [];
    for (const ticket of list(collections[collection])) {
      const hasName = typeof ticket.attachmentFileName === "string" && ticket.attachmentFileName.length > 0;
      const hasSha = typeof ticket.attachmentSha256 === "string" && ticket.attachmentSha256.length > 0;
      const hasSize = ticket.attachmentSize !== undefined && ticket.attachmentSize !== null;
      if ((hasName || hasSha || hasSize) && !(hasName && hasSha && hasSize)) {
        issues.push(
          issue(
            "ATTACHMENT_INCOMPLETE",
            collection,
            ticket.id,
            "attachment",
            "Attachment fields must be present together: fileName, sha256 and size.",
          ),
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
      if (Math.abs(lineSum - Number(invoice.subtotal)) > 0.005) {
        issues.push(
          issue(
            "INVOICE_LINES_MISMATCH",
            "invoices",
            invoice.id,
            "subtotal",
            `Invoice ${invoice.id} (${invoice.number}) says subtotal ${invoice.subtotal}, but its ${own.length} line(s) add up to ${lineSum}.`,
          ),
        );
      }
      const computedTotal = round2(Number(invoice.subtotal) + Number(invoice.taxTotal));
      if (Math.abs(computedTotal - Number(invoice.total)) > 0.005) {
        issues.push(
          issue(
            "INVOICE_TOTAL_MISMATCH",
            "invoices",
            invoice.id,
            "total",
            `Invoice ${invoice.id} (${invoice.number}) says total ${invoice.total}, but subtotal ${invoice.subtotal} + tax ${invoice.taxTotal} = ${computedTotal}.`,
          ),
        );
      }
    }
    return issues;
  },

  /** Task dependencies must not form a cycle. Missing targets are reported by the generic ref check. */
  taskDependencyCycle(collections, collection) {
    const tasks = list(collections[collection]);
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const state = new Map(); // 1 = on the current path, 2 = finished
    const path = [];
    const inCycle = new Set();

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
    return [...inCycle]
      .sort()
      .map((id) =>
        issue(
          "DEPENDENCY_CYCLE",
          collection,
          id,
          "dependsOn",
          `Task ${id} is part of a dependency cycle. Break the cycle or exclude the tasks involved.`,
        ),
      );
  },

  /** Every order's line totals must add up to the order total. */
  orderTotals(collections) {
    const issues = [];
    const lines = list(collections.orderLines);
    for (const order of list(collections.orders)) {
      const own = lines.filter((line) => line.orderId === order.id);
      const sum = round2(own.reduce((total, line) => total + Number(line.lineTotal || 0), 0));
      if (Math.abs(sum - Number(order.total)) > 0.005) {
        issues.push(
          issue(
            "ORDER_TOTAL_MISMATCH",
            "orders",
            order.id,
            "total",
            `Order ${order.id} (${order.number}) says total ${order.total}, but its ${own.length} line(s) add up to ${sum}.`,
          ),
        );
      }
    }
    return issues;
  },
};
