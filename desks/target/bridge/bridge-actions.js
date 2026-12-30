// Actions TargetSuite (demo destination platform) shares with other agent sites.
//
// The bridge loads this module in a hidden frame (reads) or in TargetSuite's own popup
// window (writes), always on TargetSuite's origin.

import { PACK_IDS, PACKS } from "../shared/packs.js";
import { TargetStore } from "./target-store.js";
import { ConfirmWindow } from "./target-writes.js";

// Top-level stage arguments that are not target collections.
const STAGE_META_KEYS = new Set(["packId", "batchId", "mappingVersion", "idempotencyKey"]);

/**
 * Turn one published field rule into the strict JSON Schema subset the action
 * runtime accepts. The runtime allows only listed keywords, so rule-only keys
 * (ref, unique, pattern, notBefore) stay with TargetStore's own validator,
 * which returns named rule issues. Dates are plain strings here for the same
 * reason: TargetStore explains a bad date better than "Invalid arguments".
 */
function fieldSchema(def) {
  const schema = { type: def.type };
  if (def.type === "string") {
    if (Number.isFinite(def.minLength)) schema.minLength = def.minLength;
    if (Number.isFinite(def.maxLength)) schema.maxLength = def.maxLength;
    if (Array.isArray(def.enum)) schema.enum = [...def.enum];
  } else if (def.type === "integer" || def.type === "number") {
    if (Number.isFinite(def.min)) schema.minimum = def.min;
    if (Number.isFinite(def.max)) schema.maximum = def.max;
  } else if (def.type === "array") {
    if (Number.isFinite(def.maxItems)) schema.maxItems = def.maxItems;
    schema.items = fieldSchema(def.items ?? { type: "string" });
  } else if (def.type !== "boolean") {
    throw new Error(`Unsupported field type in pack rules: ${String(def.type)}`);
  }
  return schema;
}

/**
 * Build one typed array property per target collection name across all packs.
 * Record schemas are closed (additionalProperties false) because the runtime
 * rejects unknown fields. Collections shared by two packs (customers) take the
 * union of their fields and the wider bounds; TargetStore still checks the
 * chosen pack's exact rules.
 */
function collectionProperties() {
  const byCollection = new Map();
  for (const pack of PACKS) {
    for (const [collection, rules] of Object.entries(pack.rules.collections)) {
      if (!byCollection.has(collection)) byCollection.set(collection, new Map());
      const fields = byCollection.get(collection);
      for (const [name, def] of Object.entries(rules.fields)) {
        const existing = fields.get(name);
        if (!existing) {
          fields.set(name, { schema: fieldSchema(def), required: def.required === true });
          continue;
        }
        existing.required = existing.required || def.required === true;
        const schema = existing.schema;
        if (Number.isFinite(def.minLength)) schema.minLength = Math.min(schema.minLength ?? Infinity, def.minLength);
        if (Number.isFinite(def.maxLength)) schema.maxLength = Math.max(schema.maxLength ?? 0, def.maxLength);
        if (Number.isFinite(def.min)) schema.minimum = Math.min(schema.minimum ?? Infinity, def.min);
        if (Number.isFinite(def.max)) schema.maximum = Math.max(schema.maximum ?? -Infinity, def.max);
        if (Number.isFinite(def.maxItems)) schema.maxItems = Math.max(schema.maxItems ?? 0, def.maxItems);
      }
    }
  }
  const properties = {};
  for (const [collection, fields] of byCollection) {
    const recordProperties = {};
    const required = [];
    for (const [name, entry] of fields) {
      recordProperties[name] = entry.schema;
      if (entry.required) required.push(name);
    }
    properties[collection] = {
      type: "array",
      maxItems: 1000,
      description: `Mapped ${collection} records for the chosen pack (omit collections that belong to other packs).`,
      items: { type: "object", additionalProperties: false, required, properties: recordProperties },
    };
  }
  return properties;
}

class BridgeActions {
  // Exact origins allowed to call these actions. Writes are never shared with "*".
  static CALLERS = [
    "https://loki-msk.github.io",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "http://127.0.0.1:8080",
    "http://localhost:8080",
  ];

  static registerActions(actions) {
    actions.register(BridgeActions.importRulesAction());
    actions.register(BridgeActions.stageImportAction());
    actions.register(BridgeActions.finaliseImportAction());
  }

  static importRulesAction() {
    return {
      name: "get_import_rules",
      description:
        "Read TargetSuite's import rules for one SwitchProof domain pack (support, crm, invoicing, projects or ecommerce): target collections, required fields, allowed values, references, uniqueness and custom checks. Changes nothing. Call it before mapping or staging.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {
          packId: {
            type: "string",
            enum: PACK_IDS,
            description: "Domain pack id: support, crm, invoicing, projects or ecommerce.",
          },
        },
        required: ["packId"],
        additionalProperties: false,
      },
      execute: BridgeActions.getImportRules,
    };
  }

  static stageImportAction() {
    return {
      name: "stage_import",
      description:
        "Stage a mapped batch on TargetSuite (demo). Opens TargetSuite's own window where the visitor confirms the staged counts before anything is stored; staged records are not live. Pass the pack's mapped target collections as top-level arrays named exactly as get_import_rules publishes them (for example customers and tickets for the support pack); the target record fields are described in this schema. TargetSuite validates the payload against the pack's rules and refuses invalid batches. Idempotent by idempotencyKey: repeating the same key with the same payload returns the existing receipt and creates no duplicate. Returns the pack id, batch id, mapping version, staged count, staged digest and whether it was an idempotent replay, or ok false with TargetSuite's reason.",
      effect: "write",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        description: "Stage request: the four named fields plus the chosen pack's mapped target collections as top-level arrays.",
        required: ["packId", "batchId", "mappingVersion", "idempotencyKey"],
        properties: {
          packId: { type: "string", enum: PACK_IDS, description: "Domain pack id." },
          batchId: { type: "string", minLength: 1, maxLength: 40, description: "Batch id from the source desk." },
          mappingVersion: {
            type: "integer",
            minimum: 1,
            maximum: 1000,
            description: "The confirmed mapping version this batch was built with.",
          },
          idempotencyKey: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            description: "Stable key for this stage attempt, such as stage:SUP-001:v1. Reuse it when retrying an unknown outcome.",
          },
          ...collectionProperties(),
        },
      },
      execute: BridgeActions.stageImport,
    };
  }

  static finaliseImportAction() {
    return {
      name: "finalise_import",
      description:
        "Finalise the staged import on TargetSuite (demo), making it live. Refused unless the arguments include a passing verification receipt for the currently staged batch: same pack, batch and mapping version, verified true, no exceptions, counts matching the staged count and a staged digest equal to the staged batch's digest. Opens TargetSuite's own window for the visitor's explicit confirmation. Idempotent for the same batch and mapping version. Returns the finalisation receipt, or ok false with the reason.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["batchId", "verification"],
        properties: {
          batchId: { type: "string", minLength: 1, maxLength: 40, description: "The staged batch id." },
          verification: {
            type: "object",
            additionalProperties: false,
            required: ["packId", "batchId", "mappingVersion", "stagedDigest", "verified", "counts", "exceptions"],
            description: "The passing verification receipt produced by the migration console.",
            properties: {
              packId: { type: "string", enum: PACK_IDS },
              batchId: { type: "string", minLength: 1, maxLength: 40 },
              mappingVersion: { type: "integer", minimum: 1, maximum: 1000 },
              stagedDigest: { type: "string", minLength: 64, maxLength: 64 },
              verified: { type: "boolean" },
              counts: {
                type: "object",
                additionalProperties: false,
                required: ["total", "verified"],
                properties: {
                  total: { type: "integer", minimum: 0, maximum: 100000 },
                  verified: { type: "integer", minimum: 0, maximum: 100000 },
                },
              },
              exceptions: {
                type: "array",
                maxItems: 1000,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["code", "collection", "recordId", "field", "message"],
                  properties: {
                    code: { type: "string", minLength: 1, maxLength: 80 },
                    collection: { type: "string", minLength: 1, maxLength: 80 },
                    recordId: { type: "string", minLength: 1, maxLength: 80 },
                    field: { type: "string", minLength: 1, maxLength: 80 },
                    message: { type: "string", minLength: 1, maxLength: 600 },
                  },
                },
              },
            },
          },
        },
      },
      execute: BridgeActions.finaliseImport,
    };
  }

  static getImportRules(args) {
    try {
      return TargetStore.getRules(args.packId);
    } catch (error) {
      return { ok: false, reason: error.message };
    }
  }

  static async stageImport(rawArgs, context) {
    if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
      return { ok: false, reason: "A stage request is required.", issues: [] };
    }
    // Collections arrive as top-level arrays; everything else is stage metadata.
    const collections = {};
    for (const [key, value] of Object.entries(rawArgs)) {
      if (!STAGE_META_KEYS.has(key)) collections[key] = value;
    }
    const args = {
      packId: rawArgs.packId,
      batchId: rawArgs.batchId,
      mappingVersion: rawArgs.mappingVersion,
      idempotencyKey: rawArgs.idempotencyKey,
      collections,
    };
    const problem = TargetStore.stageProblem(args);
    if (problem) return { ok: false, reason: problem.reason, issues: problem.issues || [] };
    const digest = await TargetStore.digestBatch(args);
    const existing = TargetStore.load().staged;
    if (existing && existing.idempotencyKey === args.idempotencyKey) {
      if (existing.stagedDigest !== digest || existing.packId !== args.packId) {
        return { ok: false, reason: "This idempotency key was already used with a different payload. Nothing changed." };
      }
      return TargetStore.stageReceipt(existing, true);
    }

    const pack = TargetStore.getRules(args.packId);
    const total = TargetStore.countRecords(collections);
    const countsLine = Object.entries(collections)
      .map(([name, records]) => `${records.length} ${name}`)
      .join(", ");
    const choice = await ConfirmWindow.show({
      title: "Stage import",
      callerOrigin: context?.callerOrigin,
      heading: `Stage ${pack.packName} batch ${args.batchId} (mapping v${args.mappingVersion})?`,
      lines: [
        { text: `${total} synthetic records will be staged on TargetSuite (demo): ${countsLine}.` },
        { text: `Idempotency key: ${args.idempotencyKey}` },
        { text: `Batch digest: ${digest}`, className: "digest" },
        { text: "Staging does not make the records live. Nothing changes until a separate finalisation." },
      ],
      note: "Synthetic demo import. No real customer data is involved.",
      confirmLabel: `Stage ${total} synthetic records`,
    });
    if (!choice.confirmed) {
      ConfirmWindow.done("Cancelled", ["Nothing was staged on TargetSuite."]);
      return { ok: false, reason: "The visitor cancelled in TargetSuite's window. Nothing was staged." };
    }

    const fresh = TargetStore.load();
    if (fresh.staged && fresh.staged.idempotencyKey === args.idempotencyKey) {
      if (fresh.staged.stagedDigest !== digest || fresh.staged.packId !== args.packId) {
        return { ok: false, reason: "This idempotency key was already used with a different payload. Nothing changed." };
      }
      return TargetStore.stageReceipt(fresh.staged, true);
    }
    const keepFinalised =
      fresh.finalised &&
      fresh.finalised.packId === args.packId &&
      fresh.finalised.batchId === args.batchId &&
      fresh.finalised.mappingVersion === args.mappingVersion &&
      fresh.finalised.stagedDigest === digest
        ? fresh.finalised
        : null;
    const staged = {
      packId: args.packId,
      batchId: args.batchId,
      mappingVersion: args.mappingVersion,
      idempotencyKey: args.idempotencyKey,
      collections,
      stagedCount: total,
      stagedDigest: digest,
      stagedAt: new Date().toISOString(),
    };
    fresh.staged = staged;
    fresh.finalised = keepFinalised;
    fresh.history.push({
      event: "staged",
      at: staged.stagedAt,
      packId: staged.packId,
      batchId: staged.batchId,
      mappingVersion: staged.mappingVersion,
      stagedCount: staged.stagedCount,
      stagedDigest: digest,
    });
    TargetStore.save(fresh);
    const receipt = TargetStore.stageReceipt(staged, false);
    ConfirmWindow.done("Staged on TargetSuite (demo)", [
      `${receipt.stagedCount} synthetic records are staged. Nothing is live yet.`,
      `Pack ${receipt.packId}, batch ${receipt.batchId}, mapping v${receipt.mappingVersion}.`,
      `Staged digest: ${receipt.stagedDigest}`,
      "Returning the receipt to the SwitchProof console…",
    ]);
    return receipt;
  }

  static async finaliseImport(args, context) {
    const problem = await TargetStore.finaliseProblem(args);
    if (problem) return { ok: false, reason: problem };
    const state = TargetStore.load();
    const staged = state.staged;
    const digest = await TargetStore.digestBatch(staged);
    if (
      state.finalised &&
      state.finalised.packId === staged.packId &&
      state.finalised.batchId === staged.batchId &&
      state.finalised.mappingVersion === staged.mappingVersion &&
      state.finalised.stagedDigest === digest
    ) {
      return {
        ok: true,
        ...state.finalised,
        idempotentReplay: true,
        message: "This batch was already finalised on TargetSuite. The same receipt is returned and nothing was duplicated.",
      };
    }

    const pack = TargetStore.getRules(staged.packId);
    const choice = await ConfirmWindow.show({
      title: "Finalise import",
      callerOrigin: context?.callerOrigin,
      heading: `Finalise ${pack.packName} batch ${staged.batchId} (mapping v${staged.mappingVersion})?`,
      lines: [
        { text: `${staged.stagedCount} synthetic records are staged on TargetSuite (demo).` },
        { text: "A passing verification receipt was supplied: all staged records verified, no exceptions." },
        { text: `Staged digest: ${staged.stagedDigest}`, className: "digest" },
        {
          text: "Finalising makes these synthetic records live on TargetSuite (demo). This cannot be undone from the demo.",
        },
      ],
      note: "Synthetic demo import. Nothing leaves this browser.",
      confirmLabel: `Finalise ${staged.stagedCount} synthetic records`,
    });
    if (!choice.confirmed) {
      ConfirmWindow.done("Cancelled", ["Nothing was finalised on TargetSuite."]);
      return { ok: false, reason: "The visitor cancelled in TargetSuite's window. Nothing was finalised." };
    }

    const again = await TargetStore.finaliseProblem(args);
    if (again) return { ok: false, reason: again };
    const fresh = TargetStore.load();
    const receipt = await TargetStore.finalisationReceipt(fresh.staged);
    fresh.finalised = receipt;
    fresh.history.push({ event: "finalised", at: new Date().toISOString(), ...receipt });
    TargetStore.save(fresh);
    ConfirmWindow.done("Finalised on TargetSuite (demo)", [
      `${receipt.finalisedCount} synthetic records are now live on TargetSuite (demo).`,
      `Pack ${receipt.packId}, batch ${receipt.batchId}, mapping v${receipt.mappingVersion}.`,
      `Staged digest: ${receipt.stagedDigest}`,
      `Finalisation receipt: ${receipt.finalisationReceipt}`,
    ]);
    return {
      ok: true,
      ...receipt,
      idempotentReplay: false,
      message: "Finalised on TargetSuite (demo). The synthetic records are now live on TargetSuite.",
    };
  }
}

export const registerActions = BridgeActions.registerActions;
