import type {
  ConsentState,
  NotaryConfig,
  PackDefinition,
  PeerConfig,
  SessionState,
  ValidationResult,
  VerificationResult,
} from "../types";
import { RefreshIcon } from "./Icons";
import { ApproveStep } from "./steps/ApproveStep";
import { ExceptionsStep } from "./steps/ExceptionsStep";
import { FinaliseStep } from "./steps/FinaliseStep";
import { MappingStep } from "./steps/MappingStep";
import { ReadStep } from "./steps/ReadStep";
import { StageStep } from "./steps/StageStep";

interface WorkflowProps {
  pack: PackDefinition;
  session: SessionState;
  consent: ConsentState;
  peers: { source: PeerConfig; target: PeerConfig; local: boolean };
  notary: NotaryConfig;
  validation: ValidationResult | null;
  validationPending: boolean;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  busy: string | null;
  copied: boolean;
  onReadSource: () => void;
  onReadTarget: () => void;
  onReadBoth: () => void;
  onDraftMapping: (sourceValue: string, targetValue: string) => void;
  onConfirmMapping: () => void;
  onExclude: (key: string, reason: string) => void;
  onRestore: (key: string) => void;
  onStage: (retryKey?: string) => void;
  onApprove: (approved: boolean) => void;
  onFinalise: () => void;
  onNotarise: () => void;
  onDownloadReport: () => void;
  onCopyDigest: () => void;
  onReset: () => void;
}

export function Workflow({
  pack,
  session,
  consent,
  peers,
  notary,
  validation,
  validationPending,
  verification,
  stagedCurrent,
  busy,
  copied,
  onReadSource,
  onReadTarget,
  onReadBoth,
  onDraftMapping,
  onConfirmMapping,
  onExclude,
  onRestore,
  onStage,
  onApprove,
  onFinalise,
  onNotarise,
  onDownloadReport,
  onCopyDigest,
  onReset,
}: WorkflowProps) {
  const started = Boolean(session.batch || session.rules || session.finalised);
  return (
    <div className="workflow" aria-label={`${pack.name} migration workflow`}>
      <div className="pack-banner" style={{ ["--pack-accent" as string]: pack.accent }}>
        <span className="pack-glyph large" aria-hidden="true">
          {pack.glyph}
        </span>
        <div className="pack-banner-copy">
          <p className="section-kicker">Active pack · batch {pack.batchId}</p>
          <h2>{pack.name}</h2>
          <p>{pack.description}</p>
          <div className="pack-banner-meta">
            <span>
              Source: <strong>{pack.source.name}</strong>
            </span>
            <span>
              Destination: <strong>{pack.target.name}</strong>
            </span>
            <span>
              Rules: <code>{pack.target.rulesVersion}</code>
            </span>
          </div>
        </div>
        {started && !session.finalised?.ok ? (
          <button type="button" className="btn ghost small pack-reset" onClick={onReset}>
            <RefreshIcon size={14} /> Clear run
          </button>
        ) : null}
      </div>

      <ReadStep
        pack={pack}
        session={session}
        consent={consent}
        peers={peers}
        busy={busy}
        onReadSource={onReadSource}
        onReadTarget={onReadTarget}
        onReadBoth={onReadBoth}
      />
      <MappingStep
        pack={pack}
        session={session}
        validation={validation}
        onDraftMapping={onDraftMapping}
        onConfirmMapping={onConfirmMapping}
      />
      <ExceptionsStep
        pack={pack}
        session={session}
        validation={validation}
        validationPending={validationPending}
        onExclude={onExclude}
        onRestore={onRestore}
      />
      <StageStep
        session={session}
        validation={validation}
        validationPending={validationPending}
        stagedCurrent={stagedCurrent}
        busy={busy}
        onStage={onStage}
      />
      <ApproveStep
        session={session}
        validation={validation}
        verification={verification}
        stagedCurrent={stagedCurrent}
        onApprove={onApprove}
      />
      <FinaliseStep
        pack={pack}
        session={session}
        validation={validation}
        verification={verification}
        stagedCurrent={stagedCurrent}
        approved={Boolean(session.approved)}
        busy={busy}
        copied={copied}
        notary={notary}
        onFinalise={onFinalise}
        onNotarise={onNotarise}
        onDownloadReport={onDownloadReport}
        onCopyDigest={onCopyDigest}
        onReset={onReset}
      />
    </div>
  );
}
