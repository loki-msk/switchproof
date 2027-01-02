export type PackId = "support" | "crm" | "invoicing" | "projects" | "ecommerce";

export type DeskKey = "source" | "target";

export interface PackDefinition {
  id: PackId;
  name: string;
  shortName: string;
  batchId: string;
  glyph: string;
  accent: string;
  tagline: string;
  description: string;
  source: { name: string; schemaVersion: string };
  target: { name: string; rulesVersion: string };
  sourceCollections: { name: string; label: string }[];
  mapping: { collection: string; field: string; label: string; help: string };
  cascade: { parent: string; child: string; foreignKey: string }[];
  rules: {
    desk: string;
    rulesVersion: string;
    note: string;
    collections: Record<
      string,
      {
        label: string;
        primaryKey: string;
        fields: Record<string, FieldRule>;
        checks?: string[];
      }
    >;
  };
}

export interface FieldRule {
  type: "string" | "integer" | "number" | "array" | "boolean";
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  enum?: (string | number)[];
  min?: number;
  max?: number;
  unique?: boolean;
  ref?: string | { collection: string; field: string };
  notBefore?: string;
  maxItems?: number;
  items?: FieldRule;
}

export interface SourceBatch {
  batchId: string;
  packId: PackId;
  source: { name: string; schemaVersion: string };
  exportedAt: string;
  note: string;
  collections: Record<string, Record<string, unknown>[]>;
  counts: Record<string, number>;
}

export interface SourceDescription {
  ok: boolean;
  source: { name: string; schemaVersion: string; note?: string };
  batches: {
    batchId: string;
    packId: PackId;
    source: string;
    collections: Record<string, number>;
  }[];
  batchIds: string[];
  capabilities: { readOnly: boolean; exportBatch: boolean; writes: boolean };
  notes: string[];
}

export interface TargetRules {
  ok: boolean;
  packId: PackId;
  packName: string;
  desk: string;
  rulesVersion: string;
  note: string;
  collections: Record<string, { label: string; primaryKey: string; fields: Record<string, FieldRule>; checks?: string[] }>;
  staging: {
    idempotent: boolean;
    liveOnlyAfter: string;
    storage: string;
    supportedPacks: PackId[];
  };
}

export interface ValidationIssue {
  code: string;
  collection: string;
  recordId: string;
  field: string;
  message: string;
  key: string;
  recordLabel: string;
  sourceValue?: string;
}

export interface MissingMapping {
  value: string;
  field: string;
  collection: string;
  recordIds: string[];
}

export interface ExcludedEntry {
  key: string;
  collection: string;
  recordId: string;
  label: string;
  reason: string;
  cascaded: boolean;
}

export interface Plan {
  packId: PackId;
  batchId: string;
  mappingVersion: number;
  collections: Record<string, Record<string, unknown>[]>;
  stagedDigest: string;
  excluded: ExcludedEntry[];
  totals: {
    source: Record<string, number>;
    target: Record<string, number>;
    targetTotal: number;
    excluded: number;
  };
}

export interface ValidationResult {
  verified: boolean;
  packId: PackId;
  batchId: string;
  mappingVersion: number;
  counts: { total: number; verified: number; exceptions: number; excluded: number };
  exceptions: ValidationIssue[];
  excluded: ExcludedEntry[];
  missingMappings: MissingMapping[];
  totals: Plan["totals"];
  plan: Plan;
}

export interface StagedReceipt {
  ok: true;
  packId: PackId;
  batchId: string;
  mappingVersion: number;
  stagedCount: number;
  stagedDigest: string;
  idempotencyKey: string;
  idempotentReplay: boolean;
  message: string;
}

export interface VerificationReceipt {
  packId: PackId;
  batchId: string;
  mappingVersion: number;
  stagedDigest: string;
  verified: boolean;
  counts: { total: number; verified: number };
  exceptions: {
    code: string;
    collection: string;
    recordId: string;
    field: string;
    message: string;
  }[];
}

export interface VerificationResult {
  receipt: VerificationReceipt;
  ok: boolean;
  mismatch: string[];
}

export interface FinalisedReceipt {
  ok: true;
  packId: PackId;
  batchId: string;
  mappingVersion: number;
  finalisedCount: number;
  stagedDigest: string;
  finalisationReceipt: string;
  idempotentReplay: boolean;
  message: string;
}

export interface NotaryStatement {
  kind: "switchproof.finalisation";
  packId: PackId;
  batchId: string;
  mappingVersion: number;
  stagedDigest: string;
  finalisationReceipt: string;
  finalisedCount: number;
  excludedCount: number;
  consoleOrigin: string;
}

export interface NotaryAttestation {
  version: number;
  algorithm: string;
  keyId: string;
  issuedAt: string;
  statement: NotaryStatement;
  statementDigest: string;
  signature: string;
}

export interface NotaryPublicKey {
  keyId: string;
  algorithm: string;
  jwk: { kty: string; crv: string; x: string; y: string };
  pem: string;
}

export interface Notarisation {
  ok: boolean;
  verified?: boolean;
  attestation?: NotaryAttestation;
  publicKey?: NotaryPublicKey;
  reason?: string;
  notaryUrl?: string;
  at: string;
}

export interface NotaryConfig {
  base: string;
  origin: string;
  local: boolean;
  label: string;
}

export interface SessionState {
  sourceInfo?: SourceDescription;
  batch?: SourceBatch;
  rules?: TargetRules;
  mapping?: Record<string, string | null>;
  draftMapping?: Record<string, string | null>;
  mappingVersion: number;
  exclusions: Record<string, string>;
  staged?: StagedReceipt | null;
  stageError?: string | null;
  stageUnknown?: { key: string; message: string; at: string } | null;
  approved?: boolean;
  approvedAt?: string | null;
  finaliseError?: string | null;
  finaliseUnknown?: boolean;
  finalised?: FinalisedReceipt | null;
  notarisation?: Notarisation | null;
}

export interface ConsentState {
  source: boolean;
  target: boolean;
}

export interface LogEntry {
  id: string;
  at: string;
  desk: string;
  origin: string;
  action: string;
  effect: string;
  outcome: "ok" | "refused" | "cancelled" | "error" | "unknown";
  detail: string;
}

export interface PersistedState {
  version: 1;
  /** Page state version. Incremented on every change so irreversible actions can refuse stale calls. */
  rev: number;
  activePackId: PackId;
  consent: ConsentState;
  sessions: Partial<Record<PackId, SessionState>>;
  log: LogEntry[];
}

export interface PeerConfig {
  key: DeskKey;
  label: string;
  brand: string;
  origin: string;
  base: string;
  local: boolean;
}
