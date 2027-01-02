import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AssistantSection } from "./components/AssistantSection";
import { ConsentPanel } from "./components/ConsentPanel";
import { Footer } from "./components/Footer";
import { Header, type PageView } from "./components/Header";
import { PackPicker } from "./components/PackPicker";
import { PartnerLinks } from "./components/PartnerLinks";
import { ProofView } from "./components/ProofView";
import { RunSummary } from "./components/RunSummary";
import { Sidebar } from "./components/Sidebar";
import { Workflow } from "./components/Workflow";
import { errorText } from "./lib/bridge";
import {
  buildReport,
  confirmMapping,
  draftMapping,
  excludeRecord,
  finaliseImport,
  notariseWithConsent,
  readDesks,
  readSource,
  readTarget,
  resetPack,
  restoreRecord,
  selectPack,
  setApproval,
  setConsent,
  stageImport,
  subscribeConsole,
} from "./lib/console-core";
import { ensureCoreConfigured } from "./lib/core";
import { getPeers } from "./lib/peers";
import {
  PACK_LIST,
  getPackDefinition,
  makeVerificationReceipt,
  runValidation,
  valuesFor,
} from "./lib/shared";
import { emptySession, loadState } from "./lib/storage";
import type {
  DeskKey,
  PackId,
  PersistedState,
  ValidationResult,
  VerificationResult,
} from "./types";

ensureCoreConfigured();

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

function viewFromHash(): PageView {
  const hash = window.location.hash.replace(/^#/, "").toLowerCase();
  if (hash === "console" || hash === "guided-console") return "console";
  if (hash === "proof" || hash === "how-it-works") return "proof";
  return "agent";
}

export default function App() {
  const peers = useMemo(() => getPeers(), []);
  const [state, setState] = useState<PersistedState>(() => loadState());
  const [view, setView] = useState<PageView>(() => viewFromHash());
  const [validationState, setValidationState] = useState<ValidationState | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [readError, setReadError] = useState<ReadError | null>(null);
  const [copied, setCopied] = useState(false);
  const busyRef = useRef(false);

  const pack = useMemo(() => getPackDefinition(state.activePackId), [state.activePackId]);
  const session = state.sessions[pack.id] ?? emptySession();
  const consent = state.consent;

  // Every change — a button here, an agent website_* action, or another tab — is saved
  // by the shared core and announced with the CONSOLE_EVENT window event.
  useEffect(() => subscribeConsole(setState), []);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const changeView = useCallback((next: PageView) => {
    setView(next);
    const hash = next === "console" ? "#console" : next === "proof" ? "#proof" : "#agent";
    try {
      window.history.replaceState(null, "", hash);
    } catch {
      // Ignore history restrictions (for example in a sandboxed frame).
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const runBusy = useCallback(async (label: string, work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(label);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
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
      session.notarisation.attestation?.statement?.finalisationReceipt ===
        session.finalised?.finalisationReceipt,
  );

  // ------------------------------------------------------------------ consent and pack switching

  const handleAllow = (desk: DeskKey) => setConsent(desk, true);
  const handleRevoke = (desk: DeskKey) => setConsent(desk, false);

  const handleSelectPack = (packId: PackId) => {
    if (busyRef.current) return;
    setReadError(null);
    selectPack(packId);
  };

  // ------------------------------------------------------------------ reads

  const handleReadSource = () =>
    runBusy("read-source", async () => {
      setReadError(null);
      const result = await readSource(pack.id);
      if (!result.ok) {
        setReadError({ desk: "SourceSuite", text: result.reason ?? "SourceSuite read failed." });
      }
    });

  const handleReadTarget = () =>
    runBusy("read-target", async () => {
      setReadError(null);
      const result = await readTarget(pack.id);
      if (!result.ok) {
        setReadError({ desk: "TargetSuite", text: result.reason ?? "TargetSuite read failed." });
      }
    });

  const handleReadBoth = () =>
    runBusy("read-both", async () => {
      setReadError(null);
      const result = await readDesks(pack.id);
      if (!result.ok) {
        const errors = result.errors ?? [];
        setReadError({
          desk: errors.length > 0 ? errors.map((entry) => entry.desk).join(" and ") : "Demo desks",
          text: result.reason ?? "Reading the demo desks failed.",
        });
      }
    });

  // ------------------------------------------------------------------ mapping and exclusions

  const handleDraftMapping = (sourceValue: string, targetValue: string) => {
    draftMapping(pack.id, sourceValue, targetValue);
  };

  const handleConfirmMapping = () => {
    confirmMapping(pack.id);
  };

  const handleExclude = (key: string, reason: string) => {
    setReadError(null);
    void excludeRecord(pack.id, key, reason).then((result) => {
      if (!result.ok) {
        setReadError({ desk: "Exclusions", text: result.reason ?? "Could not exclude that record." });
      }
    });
  };

  const handleRestore = (key: string) => {
    setReadError(null);
    void restoreRecord(pack.id, key).then((result) => {
      if (!result.ok) {
        setReadError({ desk: "Exclusions", text: result.reason ?? "Could not restore that record." });
      }
    });
  };

  // ------------------------------------------------------------------ writes

  const handleStage = (retryKey?: string) => {
    void retryKey;
    void runBusy("stage", async () => {
      await stageImport({ actor: "console" });
    });
  };

  const handleApprove = (approved: boolean) => setApproval(pack.id, approved);

  const handleFinalise = () =>
    runBusy("finalise", async () => {
      await finaliseImport({ actor: "console" });
    });

  const handleNotarise = () =>
    runBusy("notarise", async () => {
      await notariseWithConsent();
    });

  // ------------------------------------------------------------------ report and reset

  const handleReset = () => {
    resetPack(pack.id);
    setCopied(false);
    setReadError(null);
  };

  const handleDownloadReport = (packId: PackId) => {
    void (async () => {
      const stored = loadState();
      const storedSession = stored.sessions[packId];
      if (!storedSession?.finalised?.ok) return;
      const report = await buildReport(packId, stored);
      const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `switchproof-proof-${packId}-${getPackDefinition(packId).batchId}-${storedSession.finalised.finalisationReceipt.slice(0, 8)}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    })();
  };

  const handleCopyDigest = () => {
    void (async () => {
      const stored = loadState();
      const latest = stored.sessions[stored.activePackId]?.finalised;
      if (!latest?.ok) return;
      const ok = await copyToClipboard(latest.stagedDigest);
      setCopied(ok);
      if (ok) setTimeout(() => setCopied(false), 2200);
    })();
  };

  // ------------------------------------------------------------------ render

  return (
    <div className="app-shell">
      <Header view={view} onChange={changeView} />
      <main>
        <div className="view-panel" hidden={view !== "agent"}>
          <section className="agent-section" id="top">
            <div className="wrap">
              <div className="agent-hero">
                <p className="eyebrow">Independent migration proof layer · agent-first</p>
                <h1>
                  Ask. Check. Prove.
                  <br />
                  Then go live.
                </h1>
                <p className="hero-lede">
                  SwitchProof sits between two independent agent sites. Its page agent reads a
                  synthetic source batch with your consent, maps it to the destination&rsquo;s
                  published rules, names every exception, and stages and finalises only after a
                  passing verification receipt. Every step is also available as a plain button in
                  the Guided console.
                </p>
                <div className="hero-badges" aria-label="Demo facts">
                  <span className="hero-badge">Synthetic demo data</span>
                  <span className="hero-badge">No sign-in</span>
                  <span className="hero-badge">Five domain packs</span>
                  <span className="hero-badge">No AI key needed for the Guided console</span>
                </div>
              </div>

              <div className="agent-layout">
                <AssistantSection onOpenConsole={() => changeView("console")} />
                <aside className="agent-side" aria-label="Run controls and connected sites">
                  <ConsentPanel
                    consent={consent}
                    source={peers.source}
                    target={peers.target}
                    onAllow={handleAllow}
                    onRevoke={handleRevoke}
                  />
                  <RunSummary
                    state={state}
                    pack={pack}
                    session={session}
                    validation={validation}
                    verification={verification}
                    stagedCurrent={stagedCurrent}
                    finalisedCurrent={finalisedCurrent}
                    notarisationCurrent={notarisationCurrent}
                    onOpenConsole={() => changeView("console")}
                  />
                  <PartnerLinks source={peers.source} target={peers.target} />
                </aside>
              </div>
            </div>
          </section>
        </div>

        <div className="view-panel" hidden={view !== "console"}>
          <section className="console-section" id="console">
            <div className="wrap">
              <div className="console-intro">
                <div>
                  <p className="section-kicker">Guided console · keyless fallback</p>
                  <h2>Run a migration from read to receipt</h2>
                </div>
                <p>
                  Choose a pack, allow the two demo desk origins, then work through six steps with
                  plain buttons. No sign-in, no payment method, no AI key. These are the same page
                  operations the agent uses, so work started in chat continues here and back again.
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
                      Nothing else was written. Check that the demo desk is deployed and reachable,
                      that this console origin is allowed by the desk, and whether your browser
                      blocked the request. Then try again.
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
                  onDownloadReport={() => handleDownloadReport(pack.id)}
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
        </div>

        <div className="view-panel" hidden={view !== "proof"}>
          <ProofView
            state={state}
            packs={PACK_LIST}
            peers={peers}
            activePackId={state.activePackId}
            copied={copied}
            busy={busy}
            onDownloadReport={handleDownloadReport}
            onCopyDigest={handleCopyDigest}
            onOpenConsole={() => changeView("console")}
            onOpenAgent={() => changeView("agent")}
          />
        </div>
      </main>
      <Footer source={peers.source} target={peers.target} notary={peers.notary} />
    </div>
  );
}
