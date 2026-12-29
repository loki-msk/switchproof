// TargetSuite (demo destination platform) import rules, staging store and finalisation checks.
//
// Fictional demo platform; synthetic data only. No server: staged batches and the
// finalisation receipt live in this origin's browser storage so they survive between the
// popup windows TargetSuite opens for partner writes.

import { canonicalJson, sha256Hex } from "../shared/canonical.js";
import { PACK_IDS, getPack } from "../shared/packs.js";
import { validatePayload } from "../shared/engine.js";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

export class TargetStore {
  static KEY = "targetsuite.state.v1";

  static emptyState() {
    return { staged: null, finalised: null, history: [] };
  }

  static load() {
    try {
      const raw = localStorage.getItem(TargetStore.KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            staged: parsed.staged ?? null,
            finalised: parsed.finalised ?? null,
            history: Array.isArray(parsed.history) ? parsed.history : [],
          };
        }
      }
    } catch {
      // Storage unavailable: fall back to an empty store. Finalisation then cannot find a
      // staged batch and says so, rather than pretending it worked.
    }
    return TargetStore.emptyState();
  }

  static save(state) {
    try {
      localStorage.setItem(TargetStore.KEY, JSON.stringify(state));
    } catch {
      // Ignore storage errors; the caller still returns the receipt for this run.
    }
  }

  /** Published import rules for one domain pack. */
  static getRules(packId) {
    const pack = getPack(packId);
    return {
      ok: true,
      packId: pack.id,
      packName: pack.name,
      ...pack.rules,
      staging: {
        idempotent: true,
        liveOnlyAfter:
          "finalise_import with a passing verification receipt and confirmation in TargetSuite's own window",
        storage: "this origin's browser storage (demo; no server)",
        supportedPacks: PACK_IDS,
      },
    };
  }

  static countRecords(collections) {
    let total = 0;
    for (const records of Object.values(collections || {})) total += list(records).length;
    return total;
  }

  /** Digest over the pack id and every target collection, in canonical JSON. */
  static async digestBatch({ packId, collections }) {
    return sha256Hex(canonicalJson({ packId, collections }));
  }

  /** Validate the shape and destination rules. Returns null or { reason, issues }. */
  static stageProblem(args) {
    if (!isPlainObject(args)) return { reason: "A stage request is required.", issues: [] };
    if (!PACK_IDS.includes(args.packId)) {
      return { reason: `Unknown packId "${String(args.packId)}". Supported: ${PACK_IDS.join(", ")}.`, issues: [] };
    }
    if (typeof args.batchId !== "string" || !args.batchId.trim()) return { reason: "batchId is required.", issues: [] };
    if (!Number.isInteger(args.mappingVersion) || args.mappingVersion < 1) {
      return { reason: "mappingVersion must be a positive integer.", issues: [] };
    }
    if (typeof args.idempotencyKey !== "string" || !args.idempotencyKey.trim()) {
      return { reason: "idempotencyKey is required.", issues: [] };
    }
    if (!isPlainObject(args.collections)) return { reason: "collections must be an object of record arrays.", issues: [] };

    const pack = getPack(args.packId);
    const expected = new Set(Object.keys(pack.rules.collections));
    for (const key of Object.keys(args.collections)) {
      if (!expected.has(key)) {
        return { reason: `Unexpected collection "${key}" for pack ${pack.id}.`, issues: [] };
      }
    }
    const issues = validatePayload(pack.rules, args.collections);
    if (issues.length > 0) {
      const first = issues[0];
      return {
        reason: `TargetSuite refused the batch: ${issues.length} rule issue(s), starting with ${first.code} on ${first.collection}.${first.recordId}.${first.field}: ${first.message}`,
        issues,
      };
    }
    if (TargetStore.countRecords(args.collections) === 0) {
      return { reason: "A staged batch needs at least one record.", issues: [] };
    }
    return null;
  }

  static stageReceipt(staged, replay) {
    return {
      ok: true,
      packId: staged.packId,
      batchId: staged.batchId,
      mappingVersion: staged.mappingVersion,
      stagedCount: staged.stagedCount,
      stagedDigest: staged.stagedDigest,
      idempotencyKey: staged.idempotencyKey,
      idempotentReplay: replay === true,
      message:
        replay === true
          ? "TargetSuite already had this batch for this idempotency key. No duplicate was created."
          : "Staged on TargetSuite (demo). Not live yet.",
    };
  }

  /** Check that finalisation is allowed for these arguments. Returns a reason string, or null. */
  static async finaliseProblem(args) {
    const state = TargetStore.load();
    const staged = state.staged;
    if (!staged) return "TargetSuite has no staged import to finalise.";
    if (!isPlainObject(args)) return "A finalise request is required.";
    if (args.batchId !== staged.batchId) return `The staged batch is ${staged.batchId}, not ${String(args.batchId)}.`;
    const verification = args.verification;
    if (!isPlainObject(verification)) return "A passing verification receipt is required before finalisation.";
    if (verification.packId !== staged.packId) return "The verification receipt is for a different domain pack.";
    if (verification.batchId !== staged.batchId || verification.mappingVersion !== staged.mappingVersion) {
      return "The verification receipt is for a different batch or mapping version.";
    }
    if (verification.verified !== true) return "The verification receipt does not show a passing verification.";
    if (!Array.isArray(verification.exceptions) || verification.exceptions.length > 0) {
      return "The verification receipt still lists exceptions.";
    }
    if (
      !verification.counts ||
      verification.counts.total !== staged.stagedCount ||
      verification.counts.verified !== staged.stagedCount
    ) {
      return "The verification counts do not match the staged batch.";
    }
    const recomputed = await TargetStore.digestBatch(staged);
    if (verification.stagedDigest !== staged.stagedDigest || staged.stagedDigest !== recomputed) {
      return "The verification digest does not match the staged batch.";
    }
    return null;
  }

  static async finalisationReceipt(staged) {
    const finalisationReceipt = await sha256Hex(
      `targetsuite-finalisation-receipt|${staged.packId}|${staged.batchId}|${staged.mappingVersion}|${staged.stagedDigest}`,
    );
    return {
      packId: staged.packId,
      batchId: staged.batchId,
      mappingVersion: staged.mappingVersion,
      finalisedCount: staged.stagedCount,
      stagedDigest: staged.stagedDigest,
      finalisationReceipt,
    };
  }
}
