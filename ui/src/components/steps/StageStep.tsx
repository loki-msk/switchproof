import type { SessionState, ValidationResult } from "../../types";
import { AlertIcon, CheckIcon, LockIcon, SpinnerIcon, TargetIcon } from "../Icons";
import { StepCard } from "../StepCard";

interface StageStepProps {
  session: SessionState;
  validation: ValidationResult | null;
  validationPending: boolean;
  stagedCurrent: boolean;
  busy: string | null;
  onStage: (retryKey?: string) => void;
}

export function StageStep({
  session,
  validation,
  validationPending,
  stagedCurrent,
  busy,
  onStage,
}: StageStepProps) {
  const staged = session.staged;
  const canStage = Boolean(validation?.verified) && !validationPending && busy === null;
  const isStaging = busy === "stage";
  const status = stagedCurrent
    ? "done"
    : validation?.verified
      ? "active"
      : "locked";
  const badge = stagedCurrent
    ? "Staged"
    : validation?.verified
      ? "Ready to stage"
      : staged
        ? "Out of date"
        : "Locked";

  return (
    <StepCard
      id="step-stage"
      number={4}
      title="Stage on TargetSuite"
      subtitle="Write the verified plan to TargetSuite's staging area. Nothing is live yet."
      status={status}
      badge={badge}
    >
      <div className="stage-grid">
        <div className="stage-main">
          {!validation?.verified ? (
            <p className="locked-note">
              <LockIcon size={15} /> Resolve every open exception in step 3 first. TargetSuite also
              validates the payload again when it receives it and refuses anything that breaks its
              rules.
            </p>
          ) : (
            <p className="stage-explain">
              TargetSuite opens its own confirmation window showing the pack, batch, mapping
              version, record counts and batch digest. Staging is idempotent by an idempotency key
              derived from this exact plan, so a retry after an unknown outcome cannot create a
              duplicate.
            </p>
          )}

          {staged && !stagedCurrent ? (
            <div className="callout warn">
              <AlertIcon size={18} />
              <div>
                <strong>The staged batch on TargetSuite is out of date.</strong>
                <p>
                  It was staged as mapping v{staged.mappingVersion} with digest{" "}
                  <code>{staged.stagedDigest.slice(0, 16)}…</code>. The current plan is mapping v
                  {session.mappingVersion}
                  {validation ? (
                    <>
                      {" "}
                      with digest <code>{validation.plan.stagedDigest.slice(0, 16)}…</code>
                    </>
                  ) : null}
                  . Stage the current plan before verifying and finalising.
                </p>
              </div>
            </div>
          ) : null}

          {session.stageError ? (
            <div className="callout error" role="alert">
              <AlertIcon size={18} />
              <div>
                <strong>TargetSuite did not stage this batch.</strong>
                <p>{session.stageError}</p>
              </div>
            </div>
          ) : null}

          {session.stageUnknown ? (
            <div className="callout warn" role="alert">
              <AlertIcon size={18} />
              <div>
                <strong>The staging outcome is unknown.</strong>
                <p>{session.stageUnknown.message}</p>
                <p>
                  TargetSuite may or may not have stored this batch. Retrying with the same
                  idempotency key <code>{session.stageUnknown.key}</code> is safe: if it already
                  stored the batch, it returns the existing receipt and creates no duplicate.
                </p>
              </div>
            </div>
          ) : null}

          <div className="stage-actions">
            {session.stageUnknown ? (
              <button
                type="button"
                className="btn primary"
                data-testid="stage-retry"
                disabled={!canStage}
                onClick={() => onStage(session.stageUnknown?.key)}
              >
                {isStaging ? <SpinnerIcon size={16} /> : null}
                {isStaging ? "Waiting for TargetSuite…" : "Retry staging with the same key"}
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                data-testid="stage-button"
                disabled={!canStage || stagedCurrent}
                onClick={() => onStage()}
              >
                {isStaging ? <SpinnerIcon size={16} /> : <TargetIcon size={16} />}
                {isStaging
                  ? "Waiting for TargetSuite confirmation…"
                  : staged && !stagedCurrent
                    ? `Stage updated plan (${validation?.counts.total ?? 0} records)`
                    : stagedCurrent
                      ? `Staged (${staged?.stagedCount ?? 0} records)`
                      : `Stage ${validation?.counts.total ?? 0} records on TargetSuite`}
              </button>
            )}
            <span className="stage-actions-note">
              A popup opens on TargetSuite&rsquo;s origin. Review the details there and confirm or
              cancel. Nothing is written until you confirm in that window.
            </span>
          </div>
        </div>

        {stagedCurrent && staged ? (
          <aside className="receipt-card success" aria-label="Staging receipt">
            <div className="receipt-head">
              <span className="receipt-icon">
                <CheckIcon size={17} />
              </span>
              <div>
                <strong>Staged on TargetSuite (demo)</strong>
                <p>{staged.message}</p>
              </div>
            </div>
            <dl className="receipt-facts">
              <div>
                <dt>Records staged</dt>
                <dd>{staged.stagedCount}</dd>
              </div>
              <div>
                <dt>Mapping version</dt>
                <dd>v{staged.mappingVersion}</dd>
              </div>
              <div>
                <dt>Idempotent replay</dt>
                <dd>{staged.idempotentReplay ? "Yes — existing receipt returned" : "No — first write"}</dd>
              </div>
              <div>
                <dt>Batch digest</dt>
                <dd>
                  <code className="digest">{staged.stagedDigest}</code>
                </dd>
              </div>
              <div>
                <dt>Idempotency key</dt>
                <dd>
                  <code>{staged.idempotencyKey}</code>
                </dd>
              </div>
            </dl>
            <p className="fine-print">
              Staged records are not live. They become live only after verification, your approval
              and a separate finalisation confirmed in TargetSuite&rsquo;s window.
            </p>
          </aside>
        ) : (
          <aside className="receipt-card placeholder" aria-label="Staging receipt placeholder">
            <span className="placeholder-icon">
              <TargetIcon size={20} />
            </span>
            <strong>No current staging receipt</strong>
            <p>
              TargetSuite returns the staged count and digest after you confirm in its window. The
              receipt is checked against SwitchProof&rsquo;s locally computed digest before
              finalisation is allowed.
            </p>
          </aside>
        )}
      </div>
    </StepCard>
  );
}
