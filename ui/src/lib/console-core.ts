// Shared, framework-free operations for the SwitchProof page.
//
// The React Guided console and the agent's website_* actions both call these functions,
// so a click and a chat request follow exactly the same rules, change the same browser
// state and return the same receipts. State lives in localStorage
// ("switchproof.console.v1"); every change is announced with the CONSOLE_EVENT window
// event so any copy of this module on the page re-renders from fresh state.
//
// Nothing here imports React, Vite-only helpers or the action transport. The desk bridge
// and the peer URLs are injected with configureConsoleCore() by each entry point.

import type {
  DeskKey,
  FinalisedReceipt,
  LogEntry,
  Notarisation,
  NotaryConfig,
  PackDefinition,
  PackId,
  PeerConfig,
  PersistedState,
  SessionState,
  SourceBatch,
  SourceDescription,
  StagedReceipt,
  TargetRules,
  ValidationResult,
  VerificationResult,
} from "../types";
import {
  PACK_ID_LIST,
  getPackDefinition,
  makeVerificationReceipt,
  runValidation,
  startingMapping,
  valuesFor,
} from "./shared";
import { emptySession, loadState, saveState, STORAGE_KEY } from "./storage";
import {
  NotaryError,
  buildNotaryStatement,
  notariseProof as requestNotaryAttestation,
  requestNotaryConsent,
} from "./notary";

export const CONSOLE_EVENT = "switchproof:state";

export interface ActionCall {
  name: string;
  args: Record<string, unknown>;
}

export interface CoreBridge {
  callRead(
    peer: PeerConfig,
    actions: ActionCall[],
  ): Promise<{ catalog: { name: string; effect: string }[]; results: Record<string, unknown> }>;
  callWrite(peer: PeerConfig, name: string, args: Record<string, unknown>): Promise<unknown>;
}

export interface CorePeers {
  source: PeerConfig;
  target: PeerConfig;
  notary: NotaryConfig;
  local: boolean;
}

let coreConfig: { peers: CorePeers; bridge: CoreBridge } | null = null;
let deskWriteInFlight = false;

export function configureConsoleCore(config: { peers: CorePeers; bridge: CoreBridge }): void {
  coreConfig = config;
}

function core(): { peers: CorePeers; bridge: CoreBridge } {
  if (!coreConfig) throw new Error("SwitchProof console core is not configured.");
  return coreConfig;
}

export interface OpResult {
  ok: boolean;
  reason?: string;
  field?: string;
  cancelled?: boolean;
  unknown?: boolean;
  partial?: boolean;
  errors?: { desk: string; text: string }[];
  [key: string]: unknown;
}

// ------------------------------------------------------------------ errors

export function isUnknownOutcome(error: unknown): boolean {
  const text = String((error as Error)?.message || error);
  return /outcome unknown|Action bridge closed|timed out/i.test(text);
}

export function isCancellation(error: unknown): boolean {
  if ((error as Error)?.name === "ActionCancelledError") return true;
  return /Action window cancelled|action not started|User declined/i.test(
    String((error as Error)?.message || error),
  );
}

export function errorText(error: unknown): string {
  return String((error as Error)?.message || error || "Unknown error");
}

// ------------------------------------------------------------------ state helpers

function currentOrigin(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}

function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function addLogTo(draft: PersistedState, entry: Omit<LogEntry, "id" | "at">): void {
  draft.log = [...draft.log.slice(-249), { ...entry, id: newId(), at: new Date().toISOString() }];
}

/** Apply a change to fresh stored state, bump the page version, save and announce it. */
function change(mutator: (draft: PersistedState) => boolean | void): PersistedState {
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

/** Subscribe to changes made by this module copy, the React console or another tab. */
export function subscribeConsole(listener: (state: PersistedState) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onLocal = (event: Event) => {
    const detail = (event as CustomEvent<PersistedState>).detail;
    listener(detail && detail.version === 1 ? detail : loadState());
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener(loadState());
  };
  window.addEventListener(CONSOLE_EVENT, onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CONSOLE_EVENT, onLocal);
    window.removeEventListener("storage", onStorage);
  };
}

function sessionOf(state: PersistedState, packId: PackId): SessionState {
  return state.sessions[packId] ?? emptySession();
}

function sameMapping(a: Record<string, string | null>, b: Record<string, string | null>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? null) !== (b[key] ?? null)) return false;
  }
  return true;
}

function withInitialMapping(
  session: SessionState,
  pack: PackDefinition,
  batch?: SourceBatch,
  rules?: TargetRules,
): SessionState {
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
    finaliseUnknown: false,
  };
}

// A mapping or exclusion change invalidates approval and any later step state.
// `finalised` and `notarisation` stay tied to the stored finalisation receipt: the
// panels only show them while the current digest matches, and a new finalisation
// replaces both.
function clearDownstream(session: SessionState, exclusions?: Record<string, string>): SessionState {
  return {
    ...session,
    ...(exclusions ? { exclusions } : {}),
    approved: false,
    approvedAt: null,
    stageError: null,
    stageUnknown: null,
    finaliseError: null,
    finaliseUnknown: false,
  };
}

function totalRecords(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}

// ------------------------------------------------------------------ inspection

export interface InspectedPack {
  packId: PackId;
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  validationError: string | null;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  finalisedCurrent: boolean;
  notarisationCurrent: boolean;
  mappingReady: boolean;
  missingValues: { value: string; recordIds: string[]; options: string[] }[];
  allowedMappingValues: string[];
  phase: string;
  label: string;
  nextStep: string;
}

function isMappingReady(pack: PackDefinition, session: SessionState): boolean {
  if (!session.batch || !session.rules || !session.mapping) return false;
  const draft = session.draftMapping ?? session.mapping;
  if (!sameMapping(session.mapping, draft)) return false;
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowed = (fieldDef.enum ?? []).map(String);
  const sourceRecords = session.batch.collections[pack.mapping.collection] ?? [];
  return valuesFor(pack, session.batch).every((value) => {
    const included = sourceRecords.some(
      (record) =>
        record[pack.mapping.field] === value &&
        !Object.hasOwn(session.exclusions, `${pack.mapping.collection}:${String(record.id)}`),
    );
    if (!included) return true;
    const target = session.mapping?.[value];
    return typeof target === "string" && allowed.includes(target);
  });
}

function phaseLabel(phase: string): string {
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
      return "Staged · ready to finalise";
    case "finalised":
      return "Finalised";
    case "finalised-notarised":
      return "Finalised and notarised";
    default:
      return "Not started";
  }
}

function nextStepFor(
  state: PersistedState,
  pack: PackDefinition,
  session: SessionState,
  validation: ValidationResult | null,
  verification: VerificationResult | null,
  stagedCurrent: boolean,
  finalisedCurrent: boolean,
  notarisationCurrent: boolean,
): string {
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

export interface RunSummary {
  phase: string;
  label: string;
  nextStep: string;
  humanHint: string;
}

const HUMAN_HINTS: Record<string, string> = {
  "needs-read":
    "Allow both demo desks on the right, then ask the assistant to read them — or switch to the Guided console and press a button.",
  validating: "Checking the batch against the destination rules…",
  "needs-mapping":
    "Tell the assistant what the remaining source values should become. The allowed destination values are listed with each one.",
  "needs-exceptions":
    "Decide which flagged records stay out (with your reason) and which should be fixed at the source. Nothing is hidden.",
  "ready-to-stage":
    "Ask the assistant to stage the batch. TargetSuite opens its own window and asks you to confirm before anything is staged.",
  staged:
    "Ask the assistant to finalise. SwitchProof shows the exact counts first, then TargetSuite asks again in its own window.",
  finalised:
    "Download the proof report, or ask the assistant for an optional notary attestation. Only receipt metadata is sent.",
  "finalised-notarised":
    "This run is finalised and notarised. Download the proof report from Proof & limits, or start another pack.",
};

/** Synchronous run summary for the page's live panels (validation is run separately). */
export function summariseRun(input: {
  state: PersistedState;
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  finalisedCurrent: boolean;
  notarisationCurrent: boolean;
}): RunSummary {
  const { state, pack, session, validation, verification, stagedCurrent, finalisedCurrent, notarisationCurrent } = input;
  let phase: string;
  if (finalisedCurrent) phase = notarisationCurrent ? "finalised-notarised" : "finalised";
  else if (!session.batch || !session.rules || !session.mapping) phase = "needs-read";
  else if (!validation) phase = "validating";
  else if (validation.missingMappings.length > 0 || !isMappingReady(pack, session)) phase = "needs-mapping";
  else if (!validation.verified || validation.exceptions.length > 0) phase = "needs-exceptions";
  else if (!stagedCurrent) phase = "ready-to-stage";
  else if (!verification?.ok) phase = "ready-to-stage";
  else phase = "staged";
  return {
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
      notarisationCurrent,
    ),
    humanHint: HUMAN_HINTS[phase] ?? "",
  };
}

export async function inspectPack(state: PersistedState, packId: PackId): Promise<InspectedPack> {
  const pack = getPackDefinition(packId);
  const session = sessionOf(state, packId);
  let validation: ValidationResult | null = null;
  let validationError: string | null = null;
  if (session.batch && session.rules && session.mapping) {
    try {
      validation = await runValidation({
        pack,
        batch: session.batch,
        mapping: session.mapping,
        mappingVersion: session.mappingVersion,
        exclusions: session.exclusions,
      });
    } catch (error) {
      validationError = errorText(error);
    }
  }
  const stagedCurrent = Boolean(
    session.staged?.ok &&
      validation &&
      session.staged.packId === pack.id &&
      session.staged.batchId === pack.batchId &&
      session.staged.mappingVersion === session.mappingVersion &&
      session.staged.stagedDigest === validation.plan.stagedDigest,
  );
  const verification =
    validation && session.staged
      ? makeVerificationReceipt({ validation, stagedReceipt: session.staged, batchId: pack.batchId })
      : null;
  const finalisedCurrent = Boolean(
    session.finalised?.ok &&
      validation &&
      session.finalised.packId === pack.id &&
      session.finalised.batchId === pack.batchId &&
      session.finalised.mappingVersion === session.mappingVersion &&
      session.finalised.stagedDigest === validation.plan.stagedDigest,
  );
  const notarisationCurrent = Boolean(
    finalisedCurrent &&
      session.notarisation?.ok &&
      session.notarisation.verified &&
      session.notarisation.attestation?.statement?.finalisationReceipt === session.finalised?.finalisationReceipt,
  );
  const mappingReady = isMappingReady(pack, session);
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowedMappingValues = (fieldDef.enum ?? []).map(String);
  const missingValues = (validation?.missingMappings ?? []).map((entry) => ({
    value: entry.value,
    recordIds: entry.recordIds,
    options: allowedMappingValues,
  }));

  let phase: string;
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
      notarisationCurrent,
    ),
  };
}

export function validationSummary(validation: ValidationResult | null): Record<string, unknown> | null {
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
      message: entry.message,
    })),
    excluded: validation.excluded,
    plan: {
      packId: validation.plan.packId,
      batchId: validation.plan.batchId,
      mappingVersion: validation.plan.mappingVersion,
      stagedDigest: validation.plan.stagedDigest,
      targetTotal: validation.plan.totals.targetTotal,
    },
  };
}

// ------------------------------------------------------------------ consent and pack switching

export function setConsent(desk: DeskKey, allowed: boolean): void {
  change((draft) => {
    if (draft.consent[desk] === allowed) return false;
    draft.consent = { ...draft.consent, [desk]: allowed };
  });
}

export function selectPack(packId: PackId): OpResult {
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

// ------------------------------------------------------------------ reads from the two desks

function describeSourceLog(peers: CorePeers, info: SourceDescription): Omit<LogEntry, "id" | "at"> {
  return {
    desk: "SourceSuite",
    origin: peers.source.origin,
    action: "describe_source",
    effect: "read",
    outcome: "ok",
    detail: `Read-only source: ${info.batches?.length ?? 0} synthetic batches listed.`,
  };
}

function exportBatchLog(peers: CorePeers, batch: SourceBatch): Omit<LogEntry, "id" | "at"> {
  return {
    desk: "SourceSuite",
    origin: peers.source.origin,
    action: "export_batch",
    effect: "read",
    outcome: "ok",
    detail: `${batch.batchId}: ${totalRecords(batch.counts ?? {})} synthetic records exported.`,
  };
}

function rulesLog(peers: CorePeers, pack: PackDefinition, rules: TargetRules): Omit<LogEntry, "id" | "at"> {
  return {
    desk: "TargetSuite",
    origin: peers.target.origin,
    action: "get_import_rules",
    effect: "read",
    outcome: "ok",
    detail: `${rules.desk ?? pack.target.name}: rules ${rules.rulesVersion ?? "?"} with ${
      Object.keys(rules.collections ?? {}).length
    } target collection(s).`,
  };
}

/**
 * The runtime's hidden bridge frame gives a partner desk 10 seconds to load its action
 * module and answer. On a slow first visit that attempt has warmed the desk's files, so
 * one read-only retry succeeds. Only "Action bridge unavailable" is retried: it means
 * nothing was sent. Writes and irreversible actions never go through this helper.
 */
async function readWithBridgeWarmup<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!/Action bridge unavailable/i.test(errorText(error))) throw error;
    return await run();
  }
}

export async function readSource(packId: PackId): Promise<OpResult> {
  const { peers, bridge } = core();
  const before = loadState();
  if (!before.consent.source) {
    return {
      ok: false,
      field: "consent",
      reason: "SourceSuite permission is off. Turn on SourceSuite reads in the Permissions panel first.",
    };
  }
  const pack = getPackDefinition(packId);
  const logs: Omit<LogEntry, "id" | "at">[] = [];
  let info: SourceDescription | undefined;
  let batch: SourceBatch | undefined;
  let failure: { desk: string; text: string } | null = null;
  try {
    const { results } = await readWithBridgeWarmup(() =>
      bridge.callRead(peers.source, [
        { name: "describe_source", args: {} },
        { name: "export_batch", args: { batchId: pack.batchId } },
      ]),
    );
    const nextInfo = results.describe_source as SourceDescription;
    const nextBatch = results.export_batch as SourceBatch;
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
      detail: failure.text,
    });
  }
  change((draft) => {
    for (const entry of logs) addLogTo(draft, entry);
    const current = draft.sessions[packId] ?? emptySession();
    const nextSession = withInitialMapping(
      {
        ...current,
        ...(info ? { sourceInfo: info } : {}),
        ...(batch ? { batch } : {}),
      },
      pack,
      batch,
      undefined,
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
      version: after.rev,
    };
  }
  return { ok: true, packId, batchId: pack.batchId, version: loadState().rev };
}

export async function readTarget(packId: PackId): Promise<OpResult> {
  const { peers, bridge } = core();
  const before = loadState();
  if (!before.consent.target) {
    return {
      ok: false,
      field: "consent",
      reason: "TargetSuite permission is off. Turn on TargetSuite reads and confirmed writes in the Permissions panel first.",
    };
  }
  const pack = getPackDefinition(packId);
  let rules: TargetRules | undefined;
  let failure: { desk: string; text: string } | null = null;
  const logs: Omit<LogEntry, "id" | "at">[] = [];
  try {
    const { results } = await readWithBridgeWarmup(() =>
      bridge.callRead(peers.target, [
        { name: "get_import_rules", args: { packId: pack.id } },
      ]),
    );
    const nextRules = results.get_import_rules as TargetRules;
    if (!nextRules?.ok || nextRules.packId !== pack.id || !nextRules.collections) {
      throw new Error(
        String((nextRules as { reason?: string })?.reason || "TargetSuite returned unexpected import rules."),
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
      detail: failure.text,
    });
  }
  change((draft) => {
    for (const entry of logs) addLogTo(draft, entry);
    const current = draft.sessions[packId] ?? emptySession();
    const nextSession = withInitialMapping(
      { ...current, ...(rules ? { rules } : {}) },
      pack,
      undefined,
      rules,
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
      version: after.rev,
    };
  }
  return { ok: true, packId, batchId: pack.batchId, version: loadState().rev };
}

/** Read both demo desks for the active pack, after the visitor has allowed both origins. */
export async function readDesks(packId?: PackId): Promise<OpResult> {
  const before = loadState();
  const id = packId ?? before.activePackId;
  const missing: string[] = [];
  if (!before.consent.source) missing.push("SourceSuite");
  if (!before.consent.target) missing.push("TargetSuite");
  if (missing.length > 0) {
    return {
      ok: false,
      field: "consent",
      reason: `Reading the demo desks needs permission for ${missing.join(" and ")}. Turn it on in the Permissions panel, then ask again.`,
      version: before.rev,
    };
  }
  // Both desks are read-only and independent, so read them together: two hidden bridge
  // frames load in parallel and a slow link does not pay twice.
  const [sourceResult, targetResult] = await Promise.all([readSource(id), readTarget(id)]);
  const errors = [...(sourceResult.errors ?? []), ...(targetResult.errors ?? [])];
  const after = loadState();
  if (errors.length > 0) {
    return {
      ok: false,
      field: "desk",
      partial: Boolean(sourceResult.ok || targetResult.ok),
      errors,
      reason: errors.map((entry) => `${entry.desk}: ${entry.text}`).join(" "),
      version: after.rev,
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
    nextStep: inspected.nextStep,
  };
}

// ------------------------------------------------------------------ mapping and exclusions

/** Change the unsaved draft mapping shown in the Guided console. */
export function draftMapping(packId: PackId, sourceValue: string, targetValue: string): void {
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    const base = current.draftMapping ?? current.mapping ?? {};
    const nextValue = targetValue === "" ? null : targetValue;
    if ((base[sourceValue] ?? null) === nextValue) return false;
    draft.sessions = {
      ...draft.sessions,
      [packId]: { ...current, draftMapping: { ...base, [sourceValue]: nextValue } },
    };
  });
}

/** Confirm the draft mapping in the Guided console, bumping the mapping version. */
export function confirmMapping(packId: PackId): { ok: boolean; changed: boolean } {
  const before = loadState();
  const current = sessionOf(before, packId);
  if (!current.mapping || !current.draftMapping || sameMapping(current.mapping, current.draftMapping)) {
    return { ok: true, changed: false };
  }
  change((draft) => {
    const latest = draft.sessions[packId] ?? emptySession();
    if (!latest.mapping || !latest.draftMapping || sameMapping(latest.mapping, latest.draftMapping)) return false;
    draft.sessions = {
      ...draft.sessions,
      [packId]: clearDownstream({
        ...latest,
        mapping: { ...latest.draftMapping },
        mappingVersion: latest.mappingVersion + 1,
      }),
    };
  });
  return { ok: true, changed: true };
}

/** Set one source value's destination value and confirm it immediately (agent path). */
export async function setMappingConfirmed(
  packId: PackId,
  value: string,
  targetValue: string,
): Promise<OpResult> {
  const before = loadState();
  const pack = getPackDefinition(packId);
  const session = sessionOf(before, packId);
  if (!session.batch || !session.rules || !session.mapping) {
    return {
      ok: false,
      field: "state",
      reason:
        "No batch has been read for this pack yet. Call website_read_desks first so SwitchProof knows the source values and allowed destinations.",
      version: before.rev,
    };
  }
  const values = valuesFor(pack, session.batch);
  if (!values.includes(value)) {
    return {
      ok: false,
      field: "value",
      reason: `"${value}" is not a source value in batch ${pack.batchId}. Source values: ${values.join("; ")}.`,
      version: before.rev,
    };
  }
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowed = (fieldDef.enum ?? []).map(String);
  if (!allowed.includes(targetValue)) {
    return {
      ok: false,
      field: "targetValue",
      reason: `"${targetValue}" is not an allowed ${pack.mapping.label.toLowerCase()} on ${pack.target.name}. Allowed: ${allowed.join(", ")}.`,
      version: before.rev,
    };
  }
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    const base = current.draftMapping ?? current.mapping ?? {};
    const merged = { ...base, [value]: targetValue };
    const unchanged =
      current.mapping &&
      sameMapping(current.mapping, merged) &&
      sameMapping(current.draftMapping ?? current.mapping, merged);
    if (unchanged) return false;
    const nextVersion = current.mappingVersion + 1;
    draft.sessions = {
      ...draft.sessions,
      [packId]: clearDownstream({
        ...current,
        draftMapping: { ...merged },
        mapping: { ...merged },
        mappingVersion: nextVersion,
      }),
    };
    addLogTo(draft, {
      desk: "SwitchProof page",
      origin: currentOrigin(),
      action: "website_set_mapping",
      effect: "write",
      outcome: "ok",
      detail: `Mapped "${value}" to "${targetValue}" (mapping v${nextVersion}).`,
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
    nextStep: inspected.nextStep,
  };
}

function recordExists(batch: SourceBatch, key: string): boolean {
  const separator = key.indexOf(":");
  if (separator <= 0) return false;
  const collection = key.slice(0, separator);
  const id = key.slice(separator + 1);
  const records = batch.collections?.[collection];
  if (!Array.isArray(records)) return false;
  return records.some(
    (record) => String((record as Record<string, unknown> | null)?.id ?? "") === id,
  );
}

export async function excludeRecord(packId: PackId, key: string, reason: string): Promise<OpResult> {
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
      version: before.rev,
    };
  }
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    if (current.exclusions[key] === reasonText) return false;
    draft.sessions = {
      ...draft.sessions,
      [packId]: clearDownstream(current, { ...current.exclusions, [key]: reasonText }),
    };
    addLogTo(draft, {
      desk: "SwitchProof page",
      origin: currentOrigin(),
      action: "website_exclude_record",
      effect: "write",
      outcome: "ok",
      detail: `Excluded ${key}: ${reasonText}`,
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
    nextStep: inspected.nextStep,
  };
}

export async function restoreRecord(packId: PackId, key: string): Promise<OpResult> {
  const before = loadState();
  const session = sessionOf(before, packId);
  if (!Object.hasOwn(session.exclusions, key)) {
    return {
      ok: false,
      field: "key",
      reason: `"${key}" is not currently excluded in this pack.`,
      version: before.rev,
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
      detail: `Restored ${key} to the migration.`,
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
    nextStep: inspected.nextStep,
  };
}

// ------------------------------------------------------------------ staging

function idempotencyKeyFor(pack: PackDefinition, mappingVersion: number, digest: string): string {
  return `stage:${pack.batchId}:v${mappingVersion}:${digest}`;
}

function stageRefusalReason(inspected: InspectedPack): string {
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

/**
 * Stage the verified plan on TargetSuite. TargetSuite opens its own window and asks the
 * visitor to confirm there; this function never opens that window without consent.
 */
export async function stageImport(args: { expectedVersion?: number; actor?: "console" | "agent" } = {}): Promise<OpResult> {
  const { peers, bridge } = core();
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
        version: before.rev,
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
      version: before.rev,
    };
  }
  const validation = inspected.validation;
  const session = inspected.session;
  const packForVersion = pack;
  const idempotencyKey = idempotencyKeyFor(packForVersion, session.mappingVersion, validation.plan.stagedDigest);

  deskWriteInFlight = true;
  try {
    // Record that a staging attempt started, clearing any earlier approval or errors.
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
          finaliseUnknown: false,
        },
      };
    });
    try {
      // TargetSuite publishes one typed array per target collection, so the mapped
      // collections travel as top-level arguments next to the stage metadata.
      const result = (await bridge.callWrite(peers.target, "stage_import", {
        packId: pack.id,
        batchId: pack.batchId,
        mappingVersion: session.mappingVersion,
        idempotencyKey,
        ...validation.plan.collections,
      })) as Partial<StagedReceipt> & { ok?: boolean; reason?: string };
      if (result?.ok === true && result.stagedDigest) {
        const receipt = result as StagedReceipt;
        const after = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "stage_import",
            effect: "write",
            outcome: "ok",
            detail: `Staged ${receipt.stagedCount} records (mapping v${receipt.mappingVersion}, ${
              receipt.idempotentReplay ? "idempotent replay" : "first write"
            }). Digest ${String(receipt.stagedDigest).slice(0, 12)}.`,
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
              finaliseUnknown: false,
            },
          };
        });
        const finalInspected = await inspectPack(after, packId);
        return {
          ok: true,
          packId: pack.id,
          batchId: pack.batchId,
          mappingVersion: receipt.mappingVersion,
          stagedCount: receipt.stagedCount,
          stagedDigest: receipt.stagedDigest,
          idempotentReplay: Boolean(receipt.idempotentReplay),
          idempotencyKey: receipt.idempotencyKey,
          version: after.rev,
          validation: validationSummary(finalInspected.validation),
          nextStep: finalInspected.nextStep,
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
          detail: reason,
        });
        const current = draft.sessions[packId] ?? emptySession();
        draft.sessions = { ...draft.sessions, [packId]: { ...current, stageError: reason } };
      });
      return { ok: false, reason, field: "target", version: after.rev };
    } catch (error) {
      if (isCancellation(error)) {
        const reason = "Cancelled before TargetSuite staged anything. Nothing was written.";
        const after = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "stage_import",
            effect: "write",
            outcome: "cancelled",
            detail: reason,
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = { ...draft.sessions, [packId]: { ...current, stageError: reason } };
        });
        return { ok: false, cancelled: true, reason, field: "target", version: after.rev };
      }
      if (isUnknownOutcome(error)) {
        const message = errorText(error);
        const after = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "stage_import",
            effect: "write",
            outcome: "unknown",
            detail: `${message} Retry with the same idempotency key.`,
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = {
            ...draft.sessions,
            [packId]: {
              ...current,
              stageUnknown: { key: idempotencyKey, message, at: new Date().toISOString() },
            },
          };
        });
        return {
          ok: false,
          unknown: true,
          field: "target",
          reason: `${message} The outcome is unknown; retrying staging with the same plan is idempotent.`,
          version: after.rev,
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
          detail: message,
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

// ------------------------------------------------------------------ approval and finalisation

export function setApproval(packId: PackId, approved: boolean): void {
  change((draft) => {
    const current = draft.sessions[packId] ?? emptySession();
    if (Boolean(current.approved) === approved) return false;
    draft.sessions = {
      ...draft.sessions,
      [packId]: {
        ...current,
        approved,
        approvedAt: approved ? new Date().toISOString() : null,
      },
    };
  });
}

export interface IrreversibleCheck {
  ok: boolean;
  reason?: string;
  field?: string;
  details?: Record<string, string>;
  validation?: ValidationResult | null;
  verification?: VerificationResult | null;
}

function expectedVersionReason(expectedVersion: unknown, current: number): string | null {
  if (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion)) {
    return "expectedVersion must be the integer page version from website_get_status.";
  }
  if (expectedVersion !== current) {
    return `The page changed since version ${expectedVersion}. Call website_get_status again and pass version ${current}.`;
  }
  return null;
}

/** Read-only check used by website_finalise_import and its confirmation dialog. */
export async function checkFinalise(
  state: PersistedState,
  packId: PackId,
  expectedVersion?: unknown,
  actor: "console" | "agent" = "agent",
): Promise<IrreversibleCheck> {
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
      reason: "Nothing staged matches the current validated plan. Stage the batch on TargetSuite first with website_stage_import.",
    };
  }
  if (!inspected.verification?.ok) {
    return {
      ok: false,
      field: "state",
      reason: "The verification receipt does not match the current staging receipt. Stage the batch again.",
    };
  }
  if (!state.consent.target) {
    return {
      ok: false,
      field: "consent",
      reason: "TargetSuite permission is off. Turn on TargetSuite reads and confirmed writes in the Permissions panel first.",
    };
  }
  if (actor === "console" && !session.approved) {
    return { ok: false, field: "approval", reason: "Tick the approval box in step 5 of the Guided console first." };
  }
  const v = inspected.validation;
  const details: Record<string, string> = {
    Pack: `${inspected.pack.name} (${inspected.pack.id})`,
    Batch: inspected.pack.batchId,
    "Mapping version": `v${session.mappingVersion}`,
    "Records going live": `${v.plan.totals.targetTotal} synthetic records`,
    "Excluded with reasons": `${v.excluded.length} record(s)`,
    "Staged on TargetSuite": `${session.staged.stagedCount} record(s), digest ${session.staged.stagedDigest.slice(0, 16)}…`,
    "Plan digest": v.plan.stagedDigest,
    "What happens next": "TargetSuite opens its own window and asks you to confirm again. Finalising makes these synthetic records live in the demo and cannot be undone on the page.",
  };
  return { ok: true, details, validation: v, verification: inspected.verification };
}

/**
 * Finalise the staged plan on TargetSuite. For agent calls the runtime has already shown
 * SwitchProof's confirmation dialog and checked checkFinalise(); console calls pass no
 * expectedVersion because the page reloads current state itself.
 */
export async function finaliseImport(
  args: { expectedVersion?: number; actor?: "console" | "agent" } = {},
): Promise<OpResult> {
  const { peers, bridge } = core();
  const actor = args.actor ?? "console";
  if (deskWriteInFlight) {
    return { ok: false, field: "state", reason: "Another desk write is already in progress. Wait for it to finish." };
  }
  const before = loadState();
  const packId = before.activePackId;
  const pack = getPackDefinition(packId);
  const check = await checkFinalise(before, packId, actor === "agent" ? args.expectedVersion : undefined, actor);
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
        [packId]: { ...current, finaliseError: null, finaliseUnknown: false },
      };
    });
    try {
      const result = (await bridge.callWrite(peers.target, "finalise_import", {
        batchId: pack.batchId,
        verification: verificationReceipt,
      })) as Partial<FinalisedReceipt> & { ok?: boolean; reason?: string };
      if (result?.ok === true && result.finalisationReceipt) {
        const receipt = result as FinalisedReceipt;
        const after = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "finalise_import",
            effect: "irreversible",
            outcome: "ok",
            detail: `Finalised ${receipt.finalisedCount} records (mapping v${receipt.mappingVersion}, ${
              receipt.idempotentReplay ? "idempotent replay" : "first finalisation"
            }). Receipt ${receipt.finalisationReceipt.slice(0, 12)}.`,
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
              ...(actor === "agent" && !current.approved
                ? { approved: true, approvedAt: new Date().toISOString() }
                : {}),
            },
          };
        });
        const finalInspected = await inspectPack(after, packId);
        return {
          ok: true,
          packId: pack.id,
          batchId: pack.batchId,
          mappingVersion: receipt.mappingVersion,
          finalisedCount: receipt.finalisedCount,
          stagedDigest: receipt.stagedDigest,
          finalisationReceipt: receipt.finalisationReceipt,
          idempotentReplay: Boolean(receipt.idempotentReplay),
          version: after.rev,
          validation: validationSummary(finalInspected.validation),
          nextStep: finalInspected.nextStep,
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
          detail: reason,
        });
        const current = draft.sessions[packId] ?? emptySession();
        draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseError: reason } };
      });
      return { ok: false, reason, field: "target", version: after.rev };
    } catch (error) {
      if (isCancellation(error)) {
        const reason = "Cancelled before TargetSuite finalised anything. Nothing went live.";
        const after = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "finalise_import",
            effect: "irreversible",
            outcome: "cancelled",
            detail: reason,
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseError: reason } };
        });
        return { ok: false, cancelled: true, reason, field: "target", version: after.rev };
      }
      if (isUnknownOutcome(error)) {
        const message = errorText(error);
        const after = change((draft) => {
          addLogTo(draft, {
            desk: "TargetSuite",
            origin: peers.target.origin,
            action: "finalise_import",
            effect: "irreversible",
            outcome: "unknown",
            detail: `${message} Retry is safe; finalisation is idempotent for this batch.`,
          });
          const current = draft.sessions[packId] ?? emptySession();
          draft.sessions = { ...draft.sessions, [packId]: { ...current, finaliseUnknown: true, finaliseError: message } };
        });
        return {
          ok: false,
          unknown: true,
          field: "target",
          reason: `${message} The outcome is unknown. Retrying is safe because finalisation is idempotent for this batch.`,
          version: after.rev,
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
          detail: message,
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

// ------------------------------------------------------------------ optional notarisation

export async function checkNotarise(
  state: PersistedState,
  packId: PackId,
  expectedVersion?: unknown,
  actor: "console" | "agent" = "agent",
): Promise<IrreversibleCheck> {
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
      reason: "Only a finalised batch with a current verified proof can be notarised. Finalise the batch first with website_finalise_import.",
    };
  }
  const finalised = session.finalised;
  const details: Record<string, string> = {
    Pack: `${inspected.pack.name} (${inspected.pack.id})`,
    Batch: inspected.pack.batchId,
    "Mapping version": `v${finalised.mappingVersion}`,
    "Finalised records": String(finalised.finalisedCount),
    "Excluded records (count only)": String(inspected.validation.excluded.length),
    "Staged digest": finalised.stagedDigest,
    "Finalisation receipt": finalised.finalisationReceipt,
    "Sent to": `${core().peers.notary.label} at ${core().peers.notary.origin}`,
    "What is not sent": "No record content, names, emails, ticket text or order lines leave this page.",
  };
  return { ok: true, details, validation: inspected.validation, verification: inspected.verification };
}

async function notariseFlow(
  packId: PackId,
  actor: "console" | "agent",
  statement: ReturnType<typeof buildNotaryStatement>,
  details: { finalised: FinalisedReceipt; excludedCount: number },
): Promise<OpResult> {
  const { peers } = core();
  const finalised = details.finalised;
  try {
    const notarisation: Notarisation = await requestNotaryAttestation(peers.notary, statement);
    const attestation = notarisation.attestation;
    const after = change((draft) => {
      addLogTo(draft, {
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "ok",
        detail: `Attestation received and verified in this browser with key ${String(
          attestation?.keyId ?? "",
        ).slice(0, 16)}. Statement ${String(attestation?.statementDigest ?? "").slice(0, 12)}.`,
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
      version: after.rev,
    };
  } catch (error) {
    const reason =
      error instanceof NotaryError
        ? error.message
        : "The notary request failed before a verified attestation could be attached.";
    const after = change((draft) => {
      addLogTo(draft, {
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "error",
        detail: reason,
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
              at: new Date().toISOString(),
            },
          },
        };
      }
    });
    return { ok: false, field: "notary", reason, version: after.rev };
  }
}

/** Console path: ask for explicit consent in its own dialog, then contact the notary. */
export async function notariseWithConsent(): Promise<OpResult> {
  const { peers } = core();
  if (deskWriteInFlight) {
    return { ok: false, field: "state", reason: "Another desk write is already in progress. Wait for it to finish." };
  }
  const before = loadState();
  const packId = before.activePackId;
  const check = await checkNotarise(before, packId, undefined, "console");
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
    consoleOrigin: currentOrigin(),
  });
  const allowed = await requestNotaryConsent(peers.notary, statement);
  if (!allowed) {
    change((draft) => {
      addLogTo(draft, {
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "cancelled",
        detail: "Notary consent declined. Nothing was sent.",
      });
    });
    return {
      ok: false,
      cancelled: true,
      reason: "Notary consent declined. Nothing was sent.",
      version: loadState().rev,
    };
  }
  deskWriteInFlight = true;
  try {
    return await notariseFlow(packId, "console", statement, {
      finalised,
      excludedCount: check.validation.excluded.length,
    });
  } finally {
    deskWriteInFlight = false;
  }
}

/** Agent path: the runtime's SwitchProof dialog is the consent, so no second dialog. */
export async function notariseProofAction(args: { expectedVersion?: unknown } = {}): Promise<OpResult> {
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
    consoleOrigin: currentOrigin(),
  });
  deskWriteInFlight = true;
  try {
    return await notariseFlow(packId, "agent", statement, {
      finalised,
      excludedCount: check.validation.excluded.length,
    });
  } finally {
    deskWriteInFlight = false;
  }
}

// ------------------------------------------------------------------ reports and reset

export function resetPack(packId: PackId): void {
  change((draft) => {
    draft.sessions = { ...draft.sessions, [packId]: emptySession() };
  });
}

/** Build the browser-local proof report for a pack (same shape as reportVersion 1). */
export async function buildReport(packId?: PackId, stateOverride?: PersistedState): Promise<Record<string, unknown>> {
  const state = stateOverride ?? loadState();
  const id = packId ?? state.activePackId;
  const inspected = await inspectPack(state, id);
  const pack = inspected.pack;
  const session = inspected.session;
  const validation = inspected.validation;
  const verification = inspected.verification;
  const notarised = Boolean(
    session.notarisation?.ok && session.notarisation.verified && session.notarisation.attestation,
  );
  return {
    reportVersion: "switchproof-proof/1",
    generatedAt: new Date().toISOString(),
    notice: notarised
      ? "Synthetic demo. Browser-local consistency record assembled in the SwitchProof console from receipts returned by the fictional SourceSuite and TargetSuite demo desks. The optional SwitchProof notary signed only the finalisation metadata in the notarisation section; that signature records that the notary saw these receipt values at a stated time, not that it inspected either platform's records. Not a third-party audit or compliance certificate."
      : "Synthetic demo. Browser-local consistency record assembled in the SwitchProof console from receipts returned by the fictional SourceSuite and TargetSuite demo desks. No notary signature is attached. Not a third-party audit, not a server signature, and not a compliance certificate.",
    pack: { id: pack.id, name: pack.name, batchId: pack.batchId },
    source: {
      desk: session.sourceInfo?.source.name ?? pack.source.name,
      schemaVersion: session.sourceInfo?.source.schemaVersion ?? pack.source.schemaVersion,
      batchId: session.batch?.batchId ?? pack.batchId,
      exportedAt: session.batch?.exportedAt ?? null,
      note: session.batch?.note ?? null,
      counts: session.batch?.counts ?? null,
    },
    destination: {
      desk: session.rules?.desk ?? pack.target.name,
      rulesVersion: session.rules?.rulesVersion ?? pack.target.rulesVersion,
    },
    mapping: {
      version: session.mappingVersion,
      field: `${pack.mapping.collection}.${pack.mapping.field}`,
      decisions: session.mapping ?? {},
    },
    exclusions: validation?.excluded ?? [],
    validation: validation
      ? {
          verified: validation.verified,
          counts: validation.counts,
          totals: validation.totals,
          exceptions: validation.exceptions,
        }
      : null,
    staging: session.staged ?? null,
    verification: verification?.receipt ?? null,
    approval: {
      approvedByVisitor: Boolean(session.approved),
      approvedAt: session.approvedAt ?? null,
    },
    finalisation: session.finalised ?? null,
    notarisation: session.notarisation ?? null,
  };
}

/** Read-only details for the confirmation dialog; refuses before the dialog opens. */
export async function reviewIrreversible(
  action: string,
  args: Record<string, unknown>,
): Promise<{ refusal?: string; details?: Record<string, string> }> {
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
