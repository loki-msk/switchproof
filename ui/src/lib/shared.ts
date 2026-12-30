// Typed facade over the plain-ESM shared modules.
//
// The engine, checks, packs and canonical helpers live at the repository root and are
// shared with the demo desks and the Node test suite. The UI imports those same files so
// there is one implementation of validation, digests and receipts.

// @ts-ignore - plain ESM JavaScript shared with the desks and Node tests
import { PACKS, PACK_IDS, getPack, packSummary } from "../../../shared/packs.js";
// @ts-ignore - plain ESM JavaScript shared with the desks and Node tests
import {
  applyExclusions,
  buildPlan,
  buildVerificationReceipt,
  initialMapping,
  mappingComplete,
  recordLabel,
  sourceValues,
  validate,
  validatePayload,
} from "../../../shared/engine.js";
// @ts-ignore - plain ESM JavaScript shared with the desks and Node tests
import { canonicalJson, digestCanonical, sha256Hex, shortDigest, utf8Bytes } from "../../../shared/canonical.js";

import type {
  PackDefinition,
  PackId,
  ValidationResult,
  VerificationResult,
  VerificationReceipt,
} from "../types";

export const PACK_LIST = PACKS as unknown as PackDefinition[];
export const PACK_ID_LIST = PACK_IDS as PackId[];

export function getPackDefinition(packId: PackId): PackDefinition {
  return getPack(packId) as unknown as PackDefinition;
}

export { packSummary };

export function valuesFor(pack: PackDefinition, batch: { collections: Record<string, unknown[]> }): string[] {
  return sourceValues(pack, batch) as string[];
}

export function startingMapping(
  pack: PackDefinition,
  batch: { collections: Record<string, unknown[]> },
): Record<string, string | null> {
  return initialMapping(pack, batch) as Record<string, string | null>;
}

export function isMappingComplete(
  pack: PackDefinition,
  batch: { collections: Record<string, unknown[]> },
  mapping: Record<string, string | null>,
): boolean {
  return Boolean(mappingComplete(pack, batch, mapping));
}

export async function runValidation(args: {
  pack: PackDefinition;
  batch: unknown;
  mapping: Record<string, string | null>;
  mappingVersion: number;
  exclusions: Record<string, string>;
}): Promise<ValidationResult> {
  return (await validate(args)) as ValidationResult;
}

export function makeVerificationReceipt(args: {
  validation: ValidationResult;
  stagedReceipt: unknown;
  batchId: string;
}): VerificationResult {
  return buildVerificationReceipt(args) as VerificationResult;
}

export function labelFor(collection: string, record: unknown): string {
  return recordLabel(collection, record) as string;
}

export { applyExclusions, buildPlan, canonicalJson, digestCanonical, sha256Hex, shortDigest, utf8Bytes, validatePayload };
export type { VerificationReceipt };
