import type { SessionState, ValidationResult, VerificationResult } from "../../types";
import { AlertIcon, CheckIcon, LockIcon } from "../Icons";
import { StepCard } from "../StepCard";

interface ApproveStepProps {
  session: SessionState;
  validation: ValidationResult | null;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  onApprove: (approved: boolean) => void;
}

export function ApproveStep({ session, validation, verification, stagedCurrent, onApprove }: ApproveStepProps) {
  const receipt = verification?.receipt;
  const canReview = Boolean(stagedCurrent && verification?.ok && receipt && validation?.verified);
  const approved = Boolean(session.approved);
  const status = canReview ? (approved ? "done" : "active") : stagedCurrent && verification ? "attention" : "locked";
  const badge = canReview ? (approved ? "Approved" : "Awaiting your approval") : stagedCurrent ? "Check failed" : "Locked";

  return (
    <StepCard
      id="step-approve"
      number={5}
      title="Verify and approve"
      subtitle="Check the verification receipt against the staged digest before anything goes live."
      status={status}
      badge={badge}
    >
      {!stagedCurrent || !receipt || !validation ? (
        <p className="locked-note">
          <LockIcon size={15} /> Stage a current, verified plan on TargetSuite in step 4 to unlock
          verification.
        </p>
      ) : !verification?.ok ? (
        <div className="callout error" role="alert">
          <AlertIcon size={18} />
          <div>
            <strong>Verification did not pass.</strong>
            <p>{verification?.mismatch.join(" ") || "The staged batch does not match the verified plan."}</p>
          </div>
        </div>
      ) : (
        <div className="approve-grid">
          <aside className="receipt-card success" aria-label="Verification receipt">
            <div className="receipt-head">
              <span className="receipt-icon">
                <CheckIcon size={17} />
              </span>
              <div>
                <strong>Verification receipt passed</strong>
                <p>
                  {receipt.counts.verified} of {receipt.counts.total} staged records verified · 0
                  exceptions
                </p>
              </div>
            </div>
            <dl className="receipt-facts">
              <div>
                <dt>Pack / batch</dt>
                <dd>
                  {receipt.packId} · {receipt.batchId}
                </dd>
              </div>
              <div>
                <dt>Mapping version</dt>
                <dd>v{receipt.mappingVersion}</dd>
              </div>
              <div>
                <dt>Verified</dt>
                <dd>{receipt.verified ? "true" : "false"}</dd>
              </div>
              <div>
                <dt>Exceptions</dt>
                <dd>{receipt.exceptions.length}</dd>
              </div>
              <div>
                <dt>Staged digest</dt>
                <dd>
                  <code className="digest">{receipt.stagedDigest}</code>
                </dd>
              </div>
            </dl>
            <p className="fine-print">
              This receipt is a browser-local consistency check: it confirms the validation passed
              and the staged count and digest returned by TargetSuite match the plan SwitchProof
              computed. It is not a server signature.
            </p>
          </aside>

          <div className="approve-action">
            <h4>Your explicit approval</h4>
            <p>
              Finalising makes the {receipt.counts.total} staged synthetic records live on
              TargetSuite (demo). It is irreversible in the demo and requires a second confirmation
              in TargetSuite&rsquo;s own window.
            </p>
            <label className={`approve-check${approved ? " checked" : ""}`}>
              <input
                type="checkbox"
                data-testid="approve-checkbox"
                checked={approved}
                onChange={(event) => onApprove(event.target.checked)}
              />
              <span>
                I reviewed the exceptions, exclusions and verification receipt, and I approve
                finalising this batch.
              </span>
            </label>
            <p className="fine-print">
              {approved
                ? "Approval recorded for this exact plan. Changing the mapping or exclusions clears it."
                : "Step 6 stays locked until you tick this box."}
            </p>
          </div>
        </div>
      )}
    </StepCard>
  );
}
