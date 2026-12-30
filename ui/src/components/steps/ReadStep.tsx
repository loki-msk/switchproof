import type { ConsentState, PackDefinition, PeerConfig, SessionState } from "../../types";
import { hostLabel } from "../../lib/peers";
import { CheckIcon, SourceIcon, SpinnerIcon, TargetIcon } from "../Icons";
import { StepCard } from "../StepCard";

interface ReadStepProps {
  pack: PackDefinition;
  session: SessionState;
  consent: ConsentState;
  peers: { source: PeerConfig; target: PeerConfig };
  busy: string | null;
  onReadSource: () => void;
  onReadTarget: () => void;
  onReadBoth: () => void;
}

export function ReadStep({
  pack,
  session,
  consent,
  peers,
  busy,
  onReadSource,
  onReadTarget,
  onReadBoth,
}: ReadStepProps) {
  const hasBatch = Boolean(session.batch);
  const hasRules = Boolean(session.rules);
  const done = hasBatch && hasRules;
  const status = done ? "done" : consent.source || consent.target ? "active" : "locked";
  const badge = done ? "Both read" : hasBatch || hasRules ? "Partly read" : "Not started";
  const sourceBusy = busy === "read-source" || busy === "read-both";
  const targetBusy = busy === "read-target" || busy === "read-both";

  return (
    <StepCard
      id="step-read"
      number={1}
      title="Read from both desks"
      subtitle="One synthetic batch from the source, and the destination's published import rules."
      status={status}
      badge={badge}
    >
      <div className="read-actions">
        <button
          type="button"
          className="btn primary"
          data-testid="read-both"
          disabled={!consent.source || !consent.target || busy !== null || done}
          onClick={onReadBoth}
        >
          {busy === "read-both" ? <SpinnerIcon size={16} /> : null}
          {busy === "read-both" ? "Reading both desks…" : done ? "Both desks read" : "Read both desks"}
        </button>
        <span className="read-actions-note">
          Two read-only calls, each in a hidden frame on its own origin. Nothing changes on either
          desk.
        </span>
      </div>

      <div className="desk-read-grid">
        <article className={`desk-read-card${hasBatch ? " complete" : ""}`}>
          <div className="desk-read-head">
            <span className="desk-icon source">
              <SourceIcon size={19} />
            </span>
            <div>
              <h4>SourceSuite · batch {pack.batchId}</h4>
              <p className="mono muted">{hostLabel(peers.source.origin)}</p>
            </div>
            {hasBatch ? (
              <span className="pill success">
                <CheckIcon size={12} /> Read
              </span>
            ) : null}
          </div>
          {hasBatch && session.batch ? (
            <div className="read-result">
              <p>{session.batch.note}</p>
              <div className="count-chips">
                {Object.entries(session.batch.counts).map(([name, count]) => (
                  <span className="count-chip" key={name}>
                    <strong>{count}</strong> {name}
                  </span>
                ))}
              </div>
              <p className="fine-print">
                Source: {session.batch.source.name} · schema {session.batch.source.schemaVersion}
              </p>
            </div>
          ) : (
            <p className="locked-note">
              {consent.source
                ? "Allowed. Read the batch to see its collections and record counts."
                : "Allow SourceSuite in the consent gate above before reading."}
            </p>
          )}
          {!hasBatch ? (
            <button
              type="button"
              className="btn secondary small"
              data-testid="read-source"
              disabled={!consent.source || busy !== null}
              onClick={onReadSource}
            >
              {sourceBusy ? <SpinnerIcon size={15} /> : null}
              {sourceBusy ? "Reading batch…" : `Read batch ${pack.batchId}`}
            </button>
          ) : null}
        </article>

        <article className={`desk-read-card${hasRules ? " complete" : ""}`}>
          <div className="desk-read-head">
            <span className="desk-icon target">
              <TargetIcon size={19} />
            </span>
            <div>
              <h4>TargetSuite · {pack.name} rules</h4>
              <p className="mono muted">{hostLabel(peers.target.origin)}</p>
            </div>
            {hasRules ? (
              <span className="pill success">
                <CheckIcon size={12} /> Read
              </span>
            ) : null}
          </div>
          {hasRules && session.rules ? (
            <div className="read-result">
              <p>
                {session.rules.desk} publishes rules version{" "}
                <code>{session.rules.rulesVersion}</code>.
              </p>
              <div className="rules-collection-list">
                {Object.entries(session.rules.collections).map(([name, collection]) => (
                  <span className="count-chip" key={name}>
                    <strong>{collection.label}</strong> · {Object.keys(collection.fields).length} fields
                  </span>
                ))}
              </div>
              <p className="fine-print">
                Staging is idempotent. Records become live only after a separate finalise with a
                passing verification receipt and confirmation in TargetSuite&rsquo;s window.
              </p>
            </div>
          ) : (
            <p className="locked-note">
              {consent.target
                ? "Allowed. Read the rules to learn what the destination accepts."
                : "Allow TargetSuite in the consent gate above before reading."}
            </p>
          )}
          {!hasRules ? (
            <button
              type="button"
              className="btn secondary small"
              data-testid="read-target"
              disabled={!consent.target || busy !== null}
              onClick={onReadTarget}
            >
              {targetBusy ? <SpinnerIcon size={15} /> : null}
              {targetBusy ? "Reading rules…" : "Read TargetSuite rules"}
            </button>
          ) : null}
        </article>
      </div>
    </StepCard>
  );
}
