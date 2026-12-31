import { useCallback, useEffect, useMemo, useState } from "react";

import { AssistantSection } from "./components/AssistantSection";
import { ConsentPanel } from "./components/ConsentPanel";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { HowItWorks } from "./components/HowItWorks";
import { PackPicker } from "./components/PackPicker";
import { Sidebar } from "./components/Sidebar";
import { Workflow } from "./components/Workflow";
import {
  callRead,
  callWrite,
  errorText,
  installActionWindowPrompt,
  isCancellation,
  isUnknownOutcome,
} from "./lib/bridge";
import { NotaryError, buildNotaryStatement, notariseProof, requestNotaryConsent } from "./lib/notary";
import { getPeers } from "./lib/peers";
import {
  PACK_LIST,
  getPackDefinition,
  makeVerificationReceipt,
  runValidation,
  shortDigest,
  startingMapping,
  valuesFor,
} from "./lib/shared";
import { emptySession, loadState, saveState } from "./lib/storage";
import type {
  DeskKey,
  FinalisedReceipt,
  LogEntry,
  PackDefinition,
  PackId,
  PersistedState,
  SessionState,
  SourceBatch,
  SourceDescription,
  StagedReceipt,
  TargetRules,
  ValidationResult,
  VerificationResult,
} from "./types";

interface ValidationState {
  key: string;
  result: ValidationResult;
}

interface ReadError {
  desk: string;
  text: string;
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

function totalRecords(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}

// A mapping or exclusion change invalidates approval and any later step state.
// `finalised` and `notarisation` stay tied to the stored finalisation receipt: the
// panel only shows them while the current digest matches, and a new finalisation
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

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const peers = useMemo(() => getPeers(), []);
  const [state, setState] = useState<PersistedState>(() => loadState());
  const [validationState, setValidationState] = useState<ValidationState | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // validationPending is derived below from the current plan key, not stored separately.
  const [readError, setReadError] = useState<ReadError | null>(null);
  const [copied, setCopied] = useState(false);

  const pack = useMemo(() => getPackDefinition(state.activePackId), [state.activePackId]);
  const session = state.sessions[pack.id] ?? emptySession();
  const consent = state.consent;

  useEffect(() => {
    installActionWindowPrompt();
  }, []);

  useEffect(() => {
    saveState(state);
  }, [state]);

  const updateSession = useCallback((packId: PackId, updater: (current: SessionState) => SessionState) => {
    setState((previous) => {
      const current = previous.sessions[packId] ?? emptySession();
      return {
        ...previous,
        sessions: { ...previous.sessions, [packId]: updater(current) },
      };
    });
  }, []);

  const addLog = useCallback((entry: Omit<LogEntry, "id" | "at">) => {
    setState((previous) => ({
      ...previous,
      log: [
        ...previous.log.slice(-249),
        { ...entry, id: crypto.randomUUID(), at: new Date().toISOString() },
      ],
    }));
  }, []);

  // ------------------------------------------------------------------ validation

  const validationKey =
    session.batch && session.rules && session.mapping
      ? JSON.stringify([
          pack.id,
          session.batch.batchId,
          session.mappingVersion,
          session.mapping,
          session.exclusions,
        ])
      : null;

  useEffect(() => {
    if (!validationKey || !session.batch || !session.rules || !session.mapping) {
      setValidationError(null);
      return;
    }
    let cancelled = false;
    setValidationError(null);
    runValidation({
      pack,
      batch: session.batch,
      mapping: session.mapping,
      mappingVersion: session.mappingVersion,
      exclusions: session.exclusions,
    })
      .then((result) => {
        if (!cancelled) setValidationState({ key: validationKey, result });
      })
      .catch((error) => {
        if (!cancelled) setValidationError(errorText(error));
      });
    return () => {
      cancelled = true;
    };
  }, [validationKey, pack, session.batch, session.rules, session.mapping, session.mappingVersion, session.exclusions]);

  const validation =
    validationKey && validationState?.key === validationKey ? validationState.result : null;
  const validationPending = Boolean(validationKey && !validation && !validationError);

  const mappingReady = useMemo(() => {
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
  }, [pack, session.batch, session.rules, session.mapping, session.draftMapping, session.exclusions]);

  const stagedCurrent = Boolean(
    session.staged?.ok &&
      validation &&
      session.staged.packId === pack.id &&
      session.staged.batchId === pack.batchId &&
      session.staged.mappingVersion === session.mappingVersion &&
      session.staged.stagedDigest === validation.plan.stagedDigest,
  );

  const verification = useMemo<VerificationResult | null>(() => {
    if (!validation || !session.staged) return null;
    return makeVerificationReceipt({
      validation,
      stagedReceipt: session.staged,
      batchId: pack.batchId,
    });
  }, [validation, session.staged, pack.batchId]);

  // ------------------------------------------------------------------ consent and pack switching

  const handleAllow = (desk: DeskKey) => {
    setState((previous) => ({ ...previous, consent: { ...previous.consent, [desk]: true } }));
  };

  const handleRevoke = (desk: DeskKey) => {
    setState((previous) => ({ ...previous, consent: { ...previous.consent, [desk]: false } }));
  };

  const handleSelectPack = (packId: PackId) => {
    if (busy) return;
    setReadError(null);
    setState((previous) => ({ ...previous, activePackId: packId }));
  };

  // ------------------------------------------------------------------ reads

  const describeSourceLog = (info: SourceDescription) => ({
    desk: "SourceSuite",
    origin: peers.source.origin,
    action: "describe_source",
    effect: "read",
    outcome: "ok" as const,
    detail: `Read-only source: ${info.batches?.length ?? 0} synthetic batches listed.`,
  });

  const exportBatchLog = (batch: SourceBatch) => ({
    desk: "SourceSuite",
    origin: peers.source.origin,
    action: "export_batch",
    effect: "read",
    outcome: "ok" as const,
    detail: `${batch.batchId}: ${totalRecords(batch.counts ?? {})} synthetic records exported.`,
  });

  const rulesLog = (rules: TargetRules) => ({
    desk: "TargetSuite",
    origin: peers.target.origin,
    action: "get_import_rules",
    effect: "read",
    outcome: "ok" as const,
    detail: `${rules.desk ?? pack.target.name}: rules ${rules.rulesVersion ?? "?"} with ${
      Object.keys(rules.collections ?? {}).length
    } target collection(s).`,
  });

  const handleReadSource = async () => {
    if (!consent.source || busy) return;
    setBusy("read-source");
    setReadError(null);
    try {
      const { results } = await callRead(peers.source, [
        { name: "describe_source", args: {} },
        { name: "export_batch", args: { batchId: pack.batchId } },
      ]);
      const info = results.describe_source as SourceDescription;
      const batch = results.export_batch as SourceBatch;
      if (!info?.ok || !Array.isArray(info.batches)) throw new Error("SourceSuite returned an unexpected description response.");
      if (!batch?.batchId || batch.packId !== pack.id) {
        throw new Error(`SourceSuite returned batch ${String(batch?.batchId)} instead of ${pack.batchId}.`);
      }
      addLog(describeSourceLog(info));
      addLog(exportBatchLog(batch));
      updateSession(pack.id, (current) =>
        withInitialMapping({ ...current, sourceInfo: info, batch }, pack, batch),
      );
    } catch (error) {
      addLog({
        desk: "SourceSuite",
        origin: peers.source.origin,
        action: "export_batch",
        effect: "read",
        outcome: "error",
        detail: errorText(error),
      });
      setReadError({ desk: "SourceSuite", text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleReadTarget = async () => {
    if (!consent.target || busy) return;
    setBusy("read-target");
    setReadError(null);
    try {
      const { results } = await callRead(peers.target, [
        { name: "get_import_rules", args: { packId: pack.id } },
      ]);
      const rules = results.get_import_rules as TargetRules;
      if (!rules?.ok || rules.packId !== pack.id || !rules.collections) {
        throw new Error(String((rules as { reason?: string })?.reason || "TargetSuite returned unexpected import rules."));
      }
      addLog(rulesLog(rules));
      updateSession(pack.id, (current) =>
        withInitialMapping({ ...current, rules }, pack, undefined, rules),
      );
    } catch (error) {
      addLog({
        desk: "TargetSuite",
        origin: peers.target.origin,
        action: "get_import_rules",
        effect: "read",
        outcome: "error",
        detail: errorText(error),
      });
      setReadError({ desk: "TargetSuite", text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleReadBoth = async () => {
    if (!consent.source || !consent.target || busy) return;
    setBusy("read-both");
    setReadError(null);
    let info: SourceDescription | undefined;
    let batch: SourceBatch | undefined;
    let rules: TargetRules | undefined;
    const errors: ReadError[] = [];

    try {
      const { results } = await callRead(peers.source, [
        { name: "describe_source", args: {} },
        { name: "export_batch", args: { batchId: pack.batchId } },
      ]);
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
      addLog(describeSourceLog(nextInfo));
      addLog(exportBatchLog(nextBatch));
    } catch (error) {
      addLog({
        desk: "SourceSuite",
        origin: peers.source.origin,
        action: "describe_source / export_batch",
        effect: "read",
        outcome: "error",
        detail: errorText(error),
      });
      errors.push({ desk: "SourceSuite", text: errorText(error) });
    }

    try {
      const { results } = await callRead(peers.target, [
        { name: "get_import_rules", args: { packId: pack.id } },
      ]);
      const nextRules = results.get_import_rules as TargetRules;
      if (!nextRules?.ok || nextRules.packId !== pack.id || !nextRules.collections) {
        throw new Error(String((nextRules as { reason?: string })?.reason || "TargetSuite returned unexpected import rules."));
      }
      rules = nextRules;
      addLog(rulesLog(nextRules));
    } catch (error) {
      addLog({
        desk: "TargetSuite",
        origin: peers.target.origin,
        action: "get_import_rules",
        effect: "read",
        outcome: "error",
        detail: errorText(error),
      });
      errors.push({ desk: "TargetSuite", text: errorText(error) });
    }

    if (info || batch || rules) {
      updateSession(pack.id, (current) =>
        withInitialMapping(
          { ...current, ...(info ? { sourceInfo: info } : {}), ...(batch ? { batch } : {}), ...(rules ? { rules } : {}) },
          pack,
          batch,
          rules,
        ),
      );
    }
    if (errors.length > 0) {
      setReadError({ desk: errors.map((entry) => entry.desk).join(" and "), text: errors.map((entry) => entry.text).join(" ") });
    }
    setBusy(null);
  };

  // ------------------------------------------------------------------ mapping and exclusions

  const handleDraftMapping = (sourceValue: string, targetValue: string) => {
    updateSession(pack.id, (current) => {
      const base = current.draftMapping ?? current.mapping ?? {};
      return {
        ...current,
        draftMapping: { ...base, [sourceValue]: targetValue === "" ? null : targetValue },
      };
    });
  };

  const handleConfirmMapping = () => {
    updateSession(pack.id, (current) => {
      if (!current.mapping || !current.draftMapping || sameMapping(current.mapping, current.draftMapping)) {
        return current;
      }
      return clearDownstream({
        ...current,
        mapping: { ...current.draftMapping },
        mappingVersion: current.mappingVersion + 1,
      });
    });
  };

  const handleExclude = (key: string, reason: string) => {
    updateSession(pack.id, (current) =>
      clearDownstream(current, { ...current.exclusions, [key]: reason }),
    );
  };

  const handleRestore = (key: string) => {
    updateSession(pack.id, (current) => {
      const next = { ...current.exclusions };
      delete next[key];
      return clearDownstream(current, next);
    });
  };

  // ------------------------------------------------------------------ writes

  const handleStage = async (retryKey?: string) => {
    if (busy || !validation?.verified || !validation.plan) return;
    const idempotencyKey =
      retryKey ?? `stage:${pack.batchId}:v${session.mappingVersion}:${validation.plan.stagedDigest}`;
    setBusy("stage");
    updateSession(pack.id, (current) => ({
      ...current,
      stageError: null,
      stageUnknown: null,
      approved: false,
      approvedAt: null,
      finaliseError: null,
      finaliseUnknown: false,
    }));
    try {
      // TargetSuite publishes one typed array per target collection, so the mapped
      // collections travel as top-level arguments next to the stage metadata.
      const result = (await callWrite(peers.target, "stage_import", {
        packId: pack.id,
        batchId: pack.batchId,
        mappingVersion: session.mappingVersion,
        idempotencyKey,
        ...validation.plan.collections,
      })) as Partial<StagedReceipt> & { ok?: boolean; reason?: string };
      if (result?.ok === true && result.stagedDigest) {
        const receipt = result as StagedReceipt;
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "ok",
          detail: `Staged ${receipt.stagedCount} records (mapping v${receipt.mappingVersion}, ${
            receipt.idempotentReplay ? "idempotent replay" : "first write"
          }). Digest ${shortDigest(receipt.stagedDigest)}.`,
        });
        updateSession(pack.id, (current) => ({
          ...current,
          staged: receipt,
          stageError: null,
          stageUnknown: null,
          approved: false,
          approvedAt: null,
          finaliseError: null,
          finaliseUnknown: false,
        }));
      } else {
        const reason = String(result?.reason || "TargetSuite refused the batch without a reason.");
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "refused",
          detail: reason,
        });
        updateSession(pack.id, (current) => ({ ...current, stageError: reason }));
      }
    } catch (error) {
      if (isCancellation(error)) {
        const reason = "Cancelled before TargetSuite staged anything. Nothing was written.";
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "cancelled",
          detail: reason,
        });
        updateSession(pack.id, (current) => ({ ...current, stageError: reason }));
      } else if (isUnknownOutcome(error)) {
        const message = errorText(error);
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "unknown",
          detail: `${message} Retry with the same idempotency key.`,
        });
        updateSession(pack.id, (current) => ({
          ...current,
          stageUnknown: { key: idempotencyKey, message, at: new Date().toISOString() },
        }));
      } else {
        const message = errorText(error);
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "stage_import",
          effect: "write",
          outcome: "error",
          detail: message,
        });
        updateSession(pack.id, (current) => ({ ...current, stageError: message }));
      }
    } finally {
      setBusy(null);
    }
  };

  const handleApprove = (approved: boolean) => {
    updateSession(pack.id, (current) => ({
      ...current,
      approved,
      approvedAt: approved ? new Date().toISOString() : null,
    }));
  };

  const handleFinalise = async () => {
    if (busy || !validation?.verified || !stagedCurrent || !verification?.ok || !session.approved) return;
    setBusy("finalise");
    updateSession(pack.id, (current) => ({
      ...current,
      finaliseError: null,
      finaliseUnknown: false,
    }));
    try {
      const result = (await callWrite(peers.target, "finalise_import", {
        batchId: pack.batchId,
        verification: verification.receipt,
      })) as Partial<FinalisedReceipt> & { ok?: boolean; reason?: string };
      if (result?.ok === true && result.finalisationReceipt) {
        const receipt = result as FinalisedReceipt;
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "ok",
          detail: `Finalised ${receipt.finalisedCount} records (mapping v${receipt.mappingVersion}, ${
            receipt.idempotentReplay ? "idempotent replay" : "first finalisation"
          }). Receipt ${shortDigest(receipt.finalisationReceipt)}.`,
        });
        updateSession(pack.id, (current) => ({
          ...current,
          finalised: receipt,
          finaliseError: null,
          finaliseUnknown: false,
          notarisation: null,
        }));
      } else {
        const reason = String(result?.reason || "TargetSuite refused to finalise the batch.");
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "refused",
          detail: reason,
        });
        updateSession(pack.id, (current) => ({ ...current, finaliseError: reason }));
      }
    } catch (error) {
      if (isCancellation(error)) {
        const reason = "Cancelled before TargetSuite finalised anything. Nothing went live.";
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "cancelled",
          detail: reason,
        });
        updateSession(pack.id, (current) => ({ ...current, finaliseError: reason }));
      } else if (isUnknownOutcome(error)) {
        const message = errorText(error);
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "unknown",
          detail: `${message} Retry is safe; finalisation is idempotent for this batch.`,
        });
        updateSession(pack.id, (current) => ({ ...current, finaliseUnknown: true, finaliseError: message }));
      } else {
        const message = errorText(error);
        addLog({
          desk: "TargetSuite",
          origin: peers.target.origin,
          action: "finalise_import",
          effect: "irreversible",
          outcome: "error",
          detail: message,
        });
        updateSession(pack.id, (current) => ({ ...current, finaliseError: message }));
      }
    } finally {
      setBusy(null);
    }
  };

  const handleNotarise = async () => {
    if (busy || !session.finalised?.ok || !validation) return;
    const finalised = session.finalised;
    const statement = buildNotaryStatement({
      packId: pack.id,
      batchId: pack.batchId,
      finalised,
      excludedCount: validation.excluded.length,
      consoleOrigin: window.location.origin,
    });

    // Consent is asked in the console before any contact with the notary origin.
    const allowed = await requestNotaryConsent(peers.notary, statement);
    if (!allowed) {
      addLog({
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "cancelled",
        detail: "Notary consent declined. Nothing was sent.",
      });
      return;
    }

    setBusy("notarise");
    try {
      const notarisation = await notariseProof(peers.notary, statement);
      const attestation = notarisation.attestation;
      addLog({
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "ok",
        detail: `Attestation received and verified in this browser with key ${String(
          attestation?.keyId ?? "",
        ).slice(0, 16)}… Statement ${shortDigest(attestation?.statementDigest)}.`,
      });
      updateSession(pack.id, (current) =>
        current.finalised?.finalisationReceipt === finalised.finalisationReceipt
          ? { ...current, notarisation }
          : current,
      );
    } catch (error) {
      const reason =
        error instanceof NotaryError
          ? error.message
          : "The notary request failed before a verified attestation could be attached.";
      addLog({
        desk: "SwitchProof notary",
        origin: peers.notary.origin,
        action: "POST /api/notarise",
        effect: "attest",
        outcome: "error",
        detail: reason,
      });
      updateSession(pack.id, (current) =>
        current.finalised?.finalisationReceipt === finalised.finalisationReceipt
          ? {
              ...current,
              notarisation: {
                ok: false,
                verified: false,
                reason,
                notaryUrl: peers.notary.base,
                at: new Date().toISOString(),
              },
            }
          : current,
      );
    } finally {
      setBusy(null);
    }
  };

  // ------------------------------------------------------------------ report and reset

  const handleReset = () => {
    updateSession(pack.id, () => emptySession());
    setCopied(false);
    setReadError(null);
  };

  const buildReport = () => {
    const notarised = Boolean(
      session.notarisation?.ok && session.notarisation.verified && session.notarisation.attestation,
    );
    const report: Record<string, unknown> = {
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
    return report;
  };

  const handleDownloadReport = () => {
    if (!session.finalised?.ok) return;
    const report = buildReport();
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `switchproof-proof-${pack.id}-${pack.batchId}-${session.finalised.finalisationReceipt.slice(0, 8)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyDigest = async () => {
    if (!session.finalised?.ok) return;
    const ok = await copyToClipboard(session.finalised.stagedDigest);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2200);
  };

  // ------------------------------------------------------------------ render

  return (
    <div className="app-shell">
      <Header />
      <main>
        <Hero />

        <section className="console-section" id="console">
          <div className="wrap">
            <div className="console-intro">
              <div>
                <p className="section-kicker">Migration console</p>
                <h2>Run a migration from read to receipt</h2>
              </div>
              <p>
                Choose a pack, allow the two demo desk origins, then work through six steps. No
                sign-in, no payment method, no AI key. Everything you see here runs in your browser
                against synthetic data.
              </p>
            </div>

            <PackPicker
              packs={PACK_LIST}
              activePackId={state.activePackId}
              sessions={state.sessions}
              disabled={busy !== null}
              onSelect={handleSelectPack}
            />

            <ConsentPanel
              consent={consent}
              source={peers.source}
              target={peers.target}
              onAllow={handleAllow}
              onRevoke={handleRevoke}
            />

            {readError ? (
              <div className="callout error read-error" role="alert">
                <div>
                  <strong>{readError.desk} read failed.</strong>
                  <p>{readError.text}</p>
                  <p className="fine-print">
                    Nothing was written. Check that the demo desk is deployed and reachable, that
                    this console origin is allowed by the desk, and whether your browser blocked the
                    request. Then try again.
                  </p>
                </div>
              </div>
            ) : null}

            <div className="console-layout">
              <Workflow
                pack={pack}
                session={session}
                consent={consent}
                peers={peers}
                notary={peers.notary}
                validation={validation}
                validationPending={validationPending}
                verification={verification}
                stagedCurrent={stagedCurrent}
                busy={busy}
                copied={copied}
                onReadSource={handleReadSource}
                onReadTarget={handleReadTarget}
                onReadBoth={handleReadBoth}
                onDraftMapping={handleDraftMapping}
                onConfirmMapping={handleConfirmMapping}
                onExclude={handleExclude}
                onRestore={handleRestore}
                onStage={handleStage}
                onApprove={handleApprove}
                onFinalise={handleFinalise}
                onNotarise={handleNotarise}
                onDownloadReport={handleDownloadReport}
                onCopyDigest={handleCopyDigest}
                onReset={handleReset}
              />

              <Sidebar
                pack={pack}
                session={session}
                validation={validation}
                verification={verification}
                stagedCurrent={stagedCurrent}
                mappingReady={mappingReady}
                log={state.log}
                peers={peers}
              />
            </div>

            {validationError ? (
              <div className="callout error" role="alert">
                <div>
                  <strong>Validation could not run.</strong>
                  <p>{validationError}</p>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <HowItWorks />
        <AssistantSection />
      </main>
      <Footer source={peers.source} target={peers.target} notary={peers.notary} />
    </div>
  );
}
