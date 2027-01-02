import type {
  PackDefinition,
  PersistedState,
  SessionState,
  ValidationResult,
  VerificationResult,
} from "../types";
import { summariseRun } from "../lib/console-core";
import { CheckIcon } from "./Icons";

interface RunSummaryProps {
  state: PersistedState;
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  finalisedCurrent: boolean;
  notarisationCurrent: boolean;
  onOpenConsole: () => void;
}

export function RunSummary({
  state,
  pack,
  session,
  validation,
  verification,
  stagedCurrent,
  finalisedCurrent,
  notarisationCurrent,
  onOpenConsole,
}: RunSummaryProps) {
  const summary = summariseRun({
    state,
    pack,
    session,
    validation,
    verification,
    stagedCurrent,
    finalisedCurrent,
    notarisationCurrent,
  });
  const read = Boolean(session.batch && session.rules);
  const mapped = summary.phase !== "needs-read" && summary.phase !== "validating" && summary.phase !== "needs-mapping";
  const resolved = Boolean(validation?.verified);
  const staged = stagedCurrent && Boolean(verification?.ok);
  const finalised = finalisedCurrent;
  const steps = [
    { label: "Read desks", done: read },
    { label: "Map values", done: mapped },
    { label: "Resolve exceptions", done: resolved },
    { label: "Stage on TargetSuite", done: staged },
    { label: "Finalise", done: finalised },
    { label: "Notarise (optional)", done: notarisationCurrent },
  ];
  return (
    <section className="panel run-summary" aria-labelledby="run-summary-heading">
      <div className="panel-heading">
        <div>
          <p className="section-kicker">Live run</p>
          <h2 id="run-summary-heading">
            {pack.name} <span className="mono muted">· {pack.batchId}</span>
          </h2>
        </div>
        <span className={`pill ${finalised ? "success" : "warn"}`}>{summary.label}</span>
      </div>

      <ol className="run-steps">
        {steps.map((step) => (
          <li key={step.label} className={step.done ? "done" : ""}>
            <span className="run-step-mark" aria-hidden="true">
              {step.done ? <CheckIcon size={12} /> : null}
            </span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>

      {validation ? (
        <dl className="run-facts">
          <div>
            <dt>Records in plan</dt>
            <dd>{validation.counts.total}</dd>
          </div>
          <div>
            <dt>Verified</dt>
            <dd>{validation.counts.verified}</dd>
          </div>
          <div>
            <dt>Excluded with reasons</dt>
            <dd>{validation.excluded.length}</dd>
          </div>
          <div>
            <dt>Open exceptions</dt>
            <dd>{validation.exceptions.length}</dd>
          </div>
        </dl>
      ) : null}

      <div className="run-next">
        <p className="section-kicker">What happens next</p>
        <p>{summary.humanHint}</p>
      </div>

      <button type="button" className="btn ghost small" onClick={onOpenConsole}>
        Open in the Guided console
      </button>
    </section>
  );
}
