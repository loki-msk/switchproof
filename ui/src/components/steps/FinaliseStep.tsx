import type {
  NotaryConfig,
  PackDefinition,
  SessionState,
  ValidationResult,
  VerificationResult,
} from "../../types";
import { shortDigest } from "../../lib/shared";
import {
  AlertIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  LockIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SpinnerIcon,
} from "../Icons";
import { StepCard } from "../StepCard";

interface FinaliseStepProps {
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  approved: boolean;
  busy: string | null;
  copied: boolean;
  notary: NotaryConfig;
  onFinalise: () => void;
  onNotarise: () => void;
  onDownloadReport: () => void;
  onCopyDigest: () => void;
  onReset: () => void;
}

export function FinaliseStep({
  pack,
  session,
  validation,
  verification,
  stagedCurrent,
  approved,
  busy,
  copied,
  notary,
  onFinalise,
  onNotarise,
  onDownloadReport,
  onCopyDigest,
  onReset,
}: FinaliseStepProps) {
  const finalised = session.finalised;
  const notarisation = session.notarisation;
  const attestation = notarisation?.ok && notarisation.verified ? notarisation.attestation : undefined;
  const publicKey = notarisation?.ok && notarisation.verified ? notarisation.publicKey : undefined;
  const notarised = Boolean(attestation && publicKey);
  const notarising = busy === "notarise";
  const finalisedCurrent = Boolean(
    finalised?.ok &&
      validation &&
      finalised.packId === pack.id &&
      finalised.stagedDigest === validation.plan.stagedDigest,
  );
  const canFinalise = Boolean(
    stagedCurrent && verification?.ok && approved && validation?.verified && busy === null && !finalisedCurrent,
  );
  const isFinalising = busy === "finalise";
  const status = finalisedCurrent ? "done" : canFinalise ? "active" : "locked";
  const badge = finalisedCurrent
    ? "Finalised"
    : canFinalise
      ? "Ready to finalise"
      : "Locked";

  return (
    <StepCard
      id="step-finalise"
      number={6}
      title="Finalise and take the proof"
      subtitle="Make the verified batch live, then download the receipt bundle."
      status={status}
      badge={badge}
    >
      {finalisedCurrent && finalised && validation ? (
        <div className="finalised-wrap">
          <div className="finalised-banner">
            <span className="finalised-check">
              <CheckIcon size={24} />
            </span>
            <div>
              <p className="section-kicker">Migration complete · synthetic demo</p>
              <h4>
                {finalised.finalisedCount} {pack.name.toLowerCase()} records are live on TargetSuite
                (demo)
              </h4>
              <p>
                {finalised.message}
                {finalised.idempotentReplay ? " This was an idempotent replay of an earlier finalisation." : ""}
              </p>
            </div>
          </div>

          <div className="proof-report">
            <div className="proof-report-head">
              <div>
                <h4>Proof report</h4>
                <p>
                  Pack <strong>{pack.name}</strong> · batch <code>{pack.batchId}</code> · mapping v
                  {finalised.mappingVersion}
                </p>
              </div>
              <div className="proof-report-actions">
                <button type="button" className="btn primary small" data-testid="download-report" onClick={onDownloadReport}>
                  <DownloadIcon size={15} /> Download JSON
                </button>
                <button type="button" className="btn secondary small" onClick={onCopyDigest}>
                  {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                  {copied ? "Digest copied" : "Copy digest"}
                </button>
              </div>
            </div>

            <dl className="receipt-facts proof-facts">
              <div>
                <dt>Records finalised</dt>
                <dd>{finalised.finalisedCount}</dd>
              </div>
              <div>
                <dt>Records verified</dt>
                <dd>
                  {validation.counts.verified} of {validation.counts.total} included
                </dd>
              </div>
              <div>
                <dt>Excluded with reasons</dt>
                <dd>{validation.excluded.length}</dd>
              </div>
              <div>
                <dt>Open exceptions</dt>
                <dd>{validation.exceptions.length}</dd>
              </div>
              <div>
                <dt>Staged digest</dt>
                <dd>
                  <code className="digest">{finalised.stagedDigest}</code>
                </dd>
              </div>
              <div>
                <dt>Finalisation receipt</dt>
                <dd>
                  <code className="digest">{finalised.finalisationReceipt}</code>
                </dd>
              </div>
              <div>
                <dt>Notary attestation</dt>
                <dd data-testid="notary-fact">
                  {notarised && attestation ? `Signed · ${attestation.issuedAt}` : "Not attached"}
                </dd>
              </div>
            </dl>

            <div className="proof-report-grid">
              <div>
                <h5>Decisions recorded</h5>
                <ul className="proof-list">
                  <li>
                    <strong>Mapping v{finalised.mappingVersion}:</strong>{" "}
                    {Object.entries(session.mapping ?? {})
                      .map(([from, to]) => `${from} → ${to ?? "(unmapped)"}`)
                      .join(" · ")}
                  </li>
                  {validation.excluded.length === 0 ? (
                    <li>No records excluded.</li>
                  ) : (
                    validation.excluded.map((entry) => (
                      <li key={entry.key}>
                        <strong>{entry.key}</strong>
                        {entry.cascaded ? " (cascade)" : ""}: {entry.reason}
                      </li>
                    ))
                  )}
                </ul>
              </div>
              <div>
                <h5>What this proof means</h5>
                <p className="fine-print">
                  TargetSuite returned its own staging and finalisation receipts for this batch.
                  SwitchProof checked the staged digest, counts and rule validation before
                  finalising. This JSON report is assembled in your browser from those receipts.{" "}
                  {notarised
                    ? "The optional SwitchProof notary signed the finalisation metadata in the notarisation section; that signature records that the notary saw these receipt values at a stated time. It is not a third-party audit or a compliance certificate, and the notary did not inspect either platform's records."
                    : "It is a consistency record for the synthetic demo, not a third-party audit or a server signature."}
                </p>
              </div>
            </div>
          </div>

          <div className={`notary-panel${notarised ? " is-notarised" : ""}`} data-testid="notary-panel">
            <div className="notary-panel-head">
              <div>
                <p className="section-kicker">Optional attestation</p>
                <h4>{notarised ? "Receipt metadata is notarised" : "Add a signed notary attestation"}</h4>
              </div>
              <span className={`pill ${notarised ? "success" : notarisation ? "warn" : "neutral"}`} data-testid="notary-status">
                {notarised ? "Notarised" : notarisation ? "Not notarised" : "Not attached"}
              </span>
            </div>

            {notarised && attestation && publicKey ? (
              <>
                <dl className="receipt-facts notary-facts">
                  <div>
                    <dt>Notary key</dt>
                    <dd>
                      <code className="digest">{attestation.keyId}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Attested at</dt>
                    <dd>{attestation.issuedAt}</dd>
                  </div>
                  <div>
                    <dt>Statement digest</dt>
                    <dd>
                      <code className="digest">{attestation.statementDigest}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Signature (ES256)</dt>
                    <dd>
                      <code className="digest">{shortDigest(attestation.signature, 32)}</code>
                    </dd>
                  </div>
                </dl>
                <p className="fine-print">
                  This browser checked the notary&rsquo;s ECDSA P-256 signature against the public
                  key and against the receipt values above before attaching it. The full
                  attestation, public key and verification method are included in the downloaded
                  proof report. Only metadata was sent: pack, batch, mapping version, both digests,
                  record counts and this console origin.
                </p>
              </>
            ) : (
              <>
                {notarisation && !notarisation.ok ? (
                  <div className="callout warn" role="alert" data-testid="notary-error">
                    <AlertIcon size={18} />
                    <div>
                      <strong>Notarisation did not complete.</strong>
                      <p>{notarisation.reason || "The notary did not return a verified attestation."}</p>
                      <p className="fine-print">
                        Nothing about your proof report is lost: it is still a browser-verified
                        consistency record, it simply has no notary signature attached.
                      </p>
                    </div>
                  </div>
                ) : null}
                <p className="notary-copy">
                  Optionally attach a timestamped, signed attestation over receipt metadata only.
                  You will see exactly which fields are sent and confirm before this page contacts{" "}
                  <code>{notary.origin}</code>. No record content is ever sent. The free-tier
                  notary may take up to a minute to wake.
                </p>
                <div className="notary-actions">
                  <button
                    type="button"
                    className="btn secondary small"
                    data-testid="notarise-button"
                    disabled={busy !== null}
                    onClick={onNotarise}
                  >
                    {notarising ? <SpinnerIcon size={15} /> : <ShieldCheckIcon size={15} />}
                    {notarising
                      ? "Waiting for the notary (up to 90s)…"
                      : notarisation
                        ? "Try the notary again"
                        : "Notarise proof (optional)"}
                  </button>
                  <span className="fine-print">
                    Calls the optional .NET notary on <code>{notary.origin}</code>. Skipping this
                    step still leaves a complete local proof report.
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="finalised-actions">
            <button type="button" className="btn ghost small" data-testid="reset-pack" onClick={onReset}>
              <RefreshIcon size={15} /> Start a new run for this pack
            </button>
            <span className="fine-print">
              Starts this pack from an empty console. Consent stays as you set it. TargetSuite keeps
              its demo state until the next stage replaces it.
            </span>
          </div>
        </div>
      ) : (
        <>
          {!canFinalise && !session.finaliseError && !session.finaliseUnknown ? (
            <p className="locked-note">
              <LockIcon size={15} /> Finalisation unlocks after a current staged batch, a passing
              verification receipt and your approval in step 5.
            </p>
          ) : null}

          {session.finaliseError ? (
            <div className="callout error" role="alert">
              <AlertIcon size={18} />
              <div>
                <strong>TargetSuite did not finalise this batch.</strong>
                <p>{session.finaliseError}</p>
              </div>
            </div>
          ) : null}

          {session.finaliseUnknown ? (
            <div className="callout warn" role="alert">
              <AlertIcon size={18} />
              <div>
                <strong>The finalisation outcome is unknown.</strong>
                <p>
                  TargetSuite may already have made this batch live. Retrying is safe: finalisation
                  is idempotent for the same batch, mapping version and digest, so TargetSuite
                  returns the same receipt and does not duplicate anything.
                </p>
              </div>
            </div>
          ) : null}

          <div className="stage-actions">
            <button
              type="button"
              className="btn primary large"
              data-testid="finalise-button"
              disabled={!canFinalise}
              onClick={onFinalise}
            >
              {isFinalising ? <SpinnerIcon size={17} /> : <CheckIcon size={17} />}
              {isFinalising
                ? "Waiting for TargetSuite confirmation…"
                : `Finalise ${validation?.counts.total ?? 0} records on TargetSuite`}
            </button>
            <span className="stage-actions-note">
              A second popup opens on TargetSuite&rsquo;s origin. Finalising makes the synthetic
              records live there and cannot be undone from the demo.
            </span>
          </div>
        </>
      )}
    </StepCard>
  );
}
