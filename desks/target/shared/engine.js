// Generic, deterministic migration engine.
//
// The engine knows nothing about tickets, deals or invoices. A domain pack supplies its
// target rules and a transform; this module builds the target payload, validates every
// record, names exceptions, computes the staged digest and builds verification receipts.
//
// Pure functions: no DOM, no network, no clock. The same module runs in the console, in
// the destination desk's stage guard and in Node tests.

import { canonicalJson, digestCanonical, sha256Hex } from "./canonical.js";
import { CUSTOM_CHECKS } from "./checks.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

export function recordKey(collection, recordId) {
  return `${collection}:${recordId}`;
}

/** A human-friendly label for a record, used in exception lists and exclusion summaries. */
export function recordLabel(collection, record) {
  if (!record || typeof record !== "object") return String(record ?? "");
  return (
    record.name ||
    record.subject ||
    record.title ||
    record.number ||
    record.code ||
    record.id ||
    "(record)"
  );
}

/** Distinct values of the pack's free-text mapping field, in first-seen order. */
export function sourceValues(pack, batch) {
  const { collection, field } = pack.mapping;
  const values = [];
  for (const record of list(batch?.collections?.[collection])) {
    const value = record?.[field];
    if (value !== undefined && value !== null && !values.includes(value)) values.push(value);
  }
  return values;
}

/** Starting mapping: only values that exactly match an allowed destination value are mapped. */
export function initialMapping(pack, batch) {
  const enumValues = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field].enum;
  const mapping = {};
  for (const value of sourceValues(pack, batch)) {
    mapping[value] = enumValues.includes(value) ? value : null;
  }
  return mapping;
}

/** True when every source value has a destination value allowed by the rules. */
export function mappingComplete(pack, batch, mapping) {
  const enumValues = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field].enum;
  return sourceValues(pack, batch).every((value) => {
    const target = mapping?.[value];
    return typeof target === "string" && enumValues.includes(target);
  });
}

/**
 * Remove excluded records from the source batch and apply each pack's declared cascades.
 * Exclusions are keyed "<collection>:<id>" and carry a reason string.
 */
export function applyExclusions(pack, batch, exclusions = {}) {
  const excluded = [];
  const excludedKeys = new Set();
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
        cascaded: false,
      });
      return false;
    }
    return true;
  };

  // First pass: explicit exclusions.
  const collections = {};
  for (const [collection, records] of Object.entries(batch.collections || {})) {
    collections[collection] = list(records).filter((record) => include(collection, record));
  }

  // Cascade pass: excluding a parent can remove its children (for example an invoice
  // removes its invoice lines). Loop so chained cascades also settle.
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const rule of list(pack.cascade)) {
      const parentIds = new Set(
        excluded.filter((entry) => entry.collection === rule.parent).map((entry) => entry.recordId),
      );
      if (parentIds.size === 0) continue;
      const kept = [];
      for (const record of list(collections[rule.child])) {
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
            cascaded: true,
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

  // Final safety filter: drop anything marked excluded (covers records filtered above).
  for (const [collection, records] of Object.entries(collections)) {
    collections[collection] = list(records).filter((record) => !excludedKeys.has(recordKey(collection, record.id)));
  }

  return {
    includedBatch: { ...batch, collections },
    excluded,
  };
}

/**
 * Validate target collections against the destination's published rules.
 * Returns named issues; never throws for data problems.
 */
export function validatePayload(rules, collections) {
  const issues = [];
  const add = (code, collection, recordId, field, message) =>
    issues.push({ code, collection, recordId: String(recordId ?? "(none)"), field, message });

  const hasRef = (ref, value) => {
    const targetCollection = typeof ref === "string" ? ref : ref.collection;
    const targetField = typeof ref === "string" ? rules.collections[targetCollection]?.primaryKey : ref.field;
    const records = list(collections[targetCollection]);
    return records.some((record) => record && record[targetField] === value);
  };

  for (const [collectionName, collectionDef] of Object.entries(rules.collections || {})) {
    const records = collections?.[collectionName];
    if (!Array.isArray(records)) {
      add("MISSING_COLLECTION", collectionName, "-", collectionName, `The payload has no "${collectionName}" collection.`);
      continue;
    }
    const primaryKey = collectionDef.primaryKey || "id";
    const uniqueSeen = new Map(); // field -> Map(value -> first record id)

    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      if (!isPlainObject(record)) {
        add("INVALID_RECORD", collectionName, `#${index}`, collectionName, "Record is not an object.");
        continue;
      }
      const recordId = record[primaryKey] ?? `#${index}`;

      for (const [field, def] of Object.entries(collectionDef.fields || {})) {
        const value = record[field];
        const isMissing =
          value === undefined ||
          value === null ||
          (def.type === "string" && value === "");
        if (def.required && isMissing) {
          add("MISSING_FIELD", collectionName, recordId, field, `${field} is required by ${collectionName} rules.`);
          continue;
        }
        if (isMissing) continue;

        // Type and per-type constraints.
        if (def.type === "string") {
          if (typeof value !== "string") {
            add("INVALID_TYPE", collectionName, recordId, field, `${field} must be a string.`);
            continue;
          }
          if (def.minLength !== undefined && value.length < def.minLength) {
            add("INVALID_LENGTH", collectionName, recordId, field, `${field} must be at least ${def.minLength} character(s).`);
          }
          if (def.maxLength !== undefined && value.length > def.maxLength) {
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
          if (def.min !== undefined && value < def.min) {
            add("OUT_OF_RANGE", collectionName, recordId, field, `${field} must be at least ${def.min}.`);
          }
          if (def.max !== undefined && value > def.max) {
            add("OUT_OF_RANGE", collectionName, recordId, field, `${field} must be at most ${def.max}.`);
          }
        } else if (def.type === "array") {
          if (!Array.isArray(value)) {
            add("INVALID_TYPE", collectionName, recordId, field, `${field} must be an array.`);
            continue;
          }
          if (def.maxItems !== undefined && value.length > def.maxItems) {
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
                `${collectionName}.${field} references "${item}", which does not exist in the referenced collection.`,
              );
            }
          }
        } else if (def.type === "boolean" && typeof value !== "boolean") {
          add("INVALID_TYPE", collectionName, recordId, field, `${field} must be true or false.`);
        }

        // Enum, reference, uniqueness and date order.
        if (def.enum && !def.enum.includes(value)) {
          add(
            "INVALID_VALUE",
            collectionName,
            recordId,
            field,
            `${collectionName}.${field} value "${value}" is not allowed. Allowed: ${def.enum.join(", ")}.`,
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
            `${collectionName}.${field} references "${value}", which does not exist in ${targetCollection}.${targetField}.`,
          );
        }
        if (def.unique === true && typeof value === "string" && value.length > 0) {
          if (!uniqueSeen.has(field)) uniqueSeen.set(field, new Map());
          const seen = uniqueSeen.get(field);
          if (seen.has(value)) {
            add(
              "DUPLICATE_VALUE",
              collectionName,
              recordId,
              field,
              `${collectionName}.${field} value "${value}" is duplicated; it was first used by ${seen.get(value)}.`,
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
              `${field} (${value}) is before ${def.notBefore} (${earlier}).`,
            );
          }
        }
      }
    }

    for (const checkId of list(collectionDef.checks)) {
      const check = CUSTOM_CHECKS[checkId];
      if (typeof check !== "function") {
        throw new Error(`Unknown check "${checkId}" on ${collectionName}.`);
      }
      issues.push(...check(collections, collectionName));
    }
  }
  return issues;
}

/**
 * Build the mapped target collections, digest and totals under a mapping and exclusions.
 */
export async function buildPlan({ pack, batch, mapping = {}, mappingVersion = 1, exclusions = {} }) {
  const { includedBatch, excluded } = applyExclusions(pack, batch, exclusions);
  const transformed = await pack.transform(includedBatch, mapping, pack);
  const collections = { ...(transformed.collections || {}) };
  for (const collectionName of Object.keys(pack.rules.collections)) {
    if (!Array.isArray(collections[collectionName])) collections[collectionName] = [];
  }
  const digestValue = { packId: pack.id, collections };
  const stagedDigest = await sha256Hex(canonicalJson(digestValue));
  const targetCounts = Object.fromEntries(
    Object.keys(pack.rules.collections).map((name) => [name, collections[name].length]),
  );
  const sourceCounts = Object.fromEntries(
    Object.entries(batch.collections || {}).map(([name, records]) => [name, list(records).length]),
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
    transformIssues: list(transformed.issues),
    totals: {
      source: sourceCounts,
      target: targetCounts,
      targetTotal,
      excluded: excluded.length,
    },
  };
}

/**
 * Validate the included batch under a mapping and exclusions. Never throws for data
 * problems: they become named exceptions. Only a fully verified plan may be staged.
 */
export async function validate({ pack, batch, mapping = {}, mappingVersion = 1, exclusions = {} }) {
  const plan = await buildPlan({ pack, batch, mapping, mappingVersion, exclusions });
  const { includedBatch } = applyExclusions(pack, batch, exclusions);
  const mappingEnum = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field].enum;
  const mappingSource = new Map(
    list(includedBatch.collections[pack.mapping.collection]).map((record) => [record.id, record]),
  );

  const rawIssues = [
    ...plan.transformIssues,
    ...validatePayload(pack.rules, plan.collections),
  ];

  // Replace generic "missing field"/"invalid value" noise on the mapping field with a
  // clear unmapped-value exception, so the visitor knows a mapping decision is needed.
  const issues = rawIssues.map((issue) => {
    if (
      issue.collection === pack.mapping.collection &&
      issue.field === pack.mapping.field &&
      (issue.code === "MISSING_FIELD" || issue.code === "INVALID_VALUE")
    ) {
      const sourceRecord = mappingSource.get(issue.recordId);
      const sourceValue = sourceRecord?.[pack.mapping.field];
      const targetValue = mapping?.[sourceValue];
      if (!(typeof targetValue === "string" && mappingEnum.includes(targetValue))) {
        return {
          ...issue,
          code: "UNMAPPED_VALUE",
          message: `Source ${pack.mapping.label.toLowerCase()} "${String(sourceValue)}" has no confirmed destination value yet.`,
          sourceValue,
        };
      }
    }
    return issue;
  });

  // Deduplicate identical issues (same code, record and field) while preserving order.
  const seen = new Set();
  const uniqueIssues = [];
  for (const issue of issues) {
    const signature = `${issue.code}|${issue.collection}|${issue.recordId}|${issue.field}|${issue.message}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    uniqueIssues.push(issue);
  }

  // Missing mapping decisions, grouped by source value.
  const missingMappings = [];
  const byValue = new Map();
  for (const record of list(includedBatch.collections[pack.mapping.collection])) {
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
      recordIds,
    });
  }

  const sourceRecordsByKey = new Map();
  for (const [collection, records] of Object.entries(includedBatch.collections)) {
    for (const record of list(records)) {
      sourceRecordsByKey.set(recordKey(collection, record.id), record);
    }
  }

  const exceptions = uniqueIssues.map((issue) => {
    const key = recordKey(issue.collection, issue.recordId);
    const sourceRecord = sourceRecordsByKey.get(key);
    return {
      ...issue,
      key,
      recordLabel: sourceRecord ? recordLabel(issue.collection, sourceRecord) : issue.recordId,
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
      excluded: plan.excluded.length,
    },
    exceptions,
    excluded: plan.excluded,
    missingMappings,
    totals: plan.totals,
    plan,
  };
}

/**
 * Build the verification receipt handed to the destination's finalise action. It is only
 * "verified" when local validation passed and the staging receipt matches the plan.
 */
export function buildVerificationReceipt({ validation, stagedReceipt, batchId }) {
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
      exceptions: ok
        ? []
        : [
            {
              code: "STAGED_STATE_MISMATCH",
              collection: "-",
              recordId: "-",
              field: "staged",
              message: mismatch.join(" ") || "Validation has not passed.",
            },
          ],
    },
    ok,
    mismatch,
  };
}

export { canonicalJson, digestCanonical };
