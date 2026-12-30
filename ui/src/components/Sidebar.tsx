import type {
  LogEntry,
  NotaryConfig,
  PackDefinition,
  PeerConfig,
  SessionState,
  ValidationResult,
  VerificationResult,
} from "../types";
import { hostLabel } from "../lib/peers";
import { CheckIcon, ShieldCheckIcon } from "./Icons";

interface SidebarProps {
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  verification: VerificationResult | null;
  stagedCurrent: boolean;
  mappingReady: boolean;
  log: LogEntry[];
  peers: { source: PeerConfig; target: PeerConfig; notary: NotaryConfig; local: boolean };
}

function outcomeLabel(outcome: LogEntry["outcome"]): string {
  switch (outcome) {
    case "ok":
      return "ok";
    case "refused":
      return "refused";
    case "cancelled":
      return "cancelled";
    case "unknown":
      return "unknown";
    default:
      return "error";
  }
}

function timeLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return iso;
  }
}

export function Sidebar({
  pack,
  session,
  validation,
  verification,
  stagedCurrent,
  mappingReady,
  log,
  peers,
}: SidebarProps) {
  const hasBatch = Boolean(session.batch);
  const hasRules = Boolean(session.rules);
  const finalised = Boolean(session.finalised?.ok);
  const verified = Boolean(validation?.verified);
  const approved = Boolean(session.approved && verification?.ok && stagedCurrent);

  const checklist = [
    { label: "Read source batch", done: hasBatch },
    { label: "Read destination rules", done: hasRules },
    { label: "Confirm mapping", done: mappingReady },
    { label: "Resolve all exceptions", done: verified },
    { label: "Stage current plan", done: stagedCurrent },
    { label: "Verify and approve", done: approved },
    { label: "Finalise and take proof", done: finalised },
  ];

  const digest = validation?.plan.stagedDigest ?? null;
  const recentLog = [...log].reverse().slice(0, 14);

  return (
    <aside className="sidebar" aria-label="Run summary">
      <section className="side-card summary-card">
        <div className="side-card-head">
          <span className="side-icon">
            <ShieldCheckIcon size={18} />
          </span>
          <div>
            <h3>Run summary</h3>
            <p>{pack.name} · {pack.batchId}</p>
          </div>
        </div>

        <div className="summary-grid">
          <div>
            <span>Target records</span>
            <strong>{validation ? validation.counts.total : "—"}</strong>
          </div>
          <div>
            <span>Verified</span>
            <strong className={validation?.verified ? "good-text" : ""}>
              {validation ? validation.counts.verified : "—"}
            </strong>
          </div>
          <div>
            <span>Open issues</span>
            <strong className={validation && validation.exceptions.length > 0 ? "bad-text" : ""}>
              {validation ? validation.exceptions.length : "—"}
            </strong>
          </div>
          <div>
            <span>Excluded</span>
            <strong>{validation ? validation.excluded.length : "—"}</strong>
          </div>
        </div>

        <dl className="summary-facts">
          <div>
            <dt>Mapping</dt>
            <dd>v{session.mappingVersion}</dd>
          </div>
          <div>
            <dt>Staged</dt>
            <dd>
              {stagedCurrent && session.staged
                ? `${session.staged.stagedCount} records`
                : session.staged
                  ? "out of date"
                  : "not yet"}
            </dd>
          </div>
          <div>
            <dt>Finalised</dt>
            <dd>{finalised ? `${session.finalised?.finalisedCount} records` : "not yet"}</dd>
          </div>
          <div>
            <dt>Plan digest</dt>
            <dd>
              <code className="digest">{digest ? `${digest.slice(0, 20)}…` : "—"}</code>
            </dd>
          </div>
        </dl>

        <ul className="checklist">
          {checklist.map((item) => (
            <li key={item.label} className={item.done ? "done" : ""}>
              <span className="check-dot" aria-hidden="true">
                {item.done ? <CheckIcon size={12} /> : null}
              </span>
              {item.label}
            </li>
          ))}
        </ul>
      </section>

      <section className="side-card log-card">
        <div className="side-card-head">
          <div>
            <h3>Activity log</h3>
            <p>Every contact with a demo desk</p>
          </div>
        </div>
        {recentLog.length === 0 ? (
          <p className="log-empty">
            No desk has been contacted yet. Requests appear here only after you allow an origin and
            click a read or write action.
          </p>
        ) : (
          <ol className="log-list" data-testid="activity-log">
            {recentLog.map((entry) => (
              <li key={entry.id} className={`log-${entry.outcome}`}>
                <div className="log-top">
                  <span className="log-time">{timeLabel(entry.at)}</span>
                  <span className={`log-outcome ${entry.outcome}`}>{outcomeLabel(entry.outcome)}</span>
                </div>
                <div className="log-action">
                  <strong>{entry.action}</strong>
                  <span> · {entry.desk}</span>
                </div>
                <p>{entry.detail}</p>
              </li>
            ))}
          </ol>
        )}
        <div className="desk-origins">
          <p>
            <span className="dot source" /> SourceSuite: <code>{hostLabel(peers.source.origin)}</code>
          </p>
          <p>
            <span className="dot target" /> TargetSuite: <code>{hostLabel(peers.target.origin)}</code>
          </p>
          <p>
            <span className="dot notary" /> Optional notary: <code>{hostLabel(peers.notary.origin)}</code>
          </p>
        </div>
      </section>

      <p className="sidebar-note">
        State lives in this browser only. No account, no analytics, no SwitchProof server storing
        your run. The optional notary receives receipt metadata only after you confirm in the
        console. This is a synthetic demo; receipts are consistency checks between the demo desks,
        not real-world compliance certificates.
      </p>
    </aside>
  );
}
