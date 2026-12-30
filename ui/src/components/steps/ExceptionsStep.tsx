import { useMemo, useState } from "react";
import type { PackDefinition, SessionState, ValidationIssue, ValidationResult } from "../../types";
import { AlertIcon, CheckIcon, SpinnerIcon } from "../Icons";
import { StepCard } from "../StepCard";

interface ExceptionsStepProps {
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  validationPending: boolean;
  onExclude: (key: string, reason: string) => void;
  onRestore: (key: string) => void;
}

interface ExceptionGroup {
  key: string;
  collection: string;
  recordId: string;
  recordLabel: string;
  issues: ValidationIssue[];
}

const DEFAULT_REASONS: Record<string, string> = {
  MISSING_ATTACHMENT: "Attachment content missing in source - migrate after restoring the file",
  UNMAPPED_VALUE: "No confirmed destination value - migrate after the mapping decision",
  INVALID_VALUE: "Source value not accepted by destination rules - migrate after correction",
  ORPHAN_REF: "Referenced record missing from source export - migrate after restoring it",
  DUPLICATE_VALUE: "Duplicate value conflicts with destination uniqueness - migrate after cleanup",
  DATE_ORDER: "Date order is invalid in source - migrate after correcting the dates",
  DEPENDENCY_CYCLE: "Part of a dependency cycle - migrate after breaking the cycle",
  INVOICE_TOTAL_MISMATCH: "Invoice total does not match its lines and tax - migrate after correction",
  ORDER_TOTAL_MISMATCH: "Order total does not match its lines - migrate after correction",
  INVALID_TYPE: "Value has the wrong type for the destination - migrate after correction",
  OUT_OF_RANGE: "Value is outside the destination range - migrate after correction",
  INVALID_FORMAT: "Value does not match the destination format - migrate after correction",
  INVALID_LENGTH: "Value length is outside the destination limits - migrate after correction",
};

function defaultReason(issues: ValidationIssue[]): string {
  const first = issues[0];
  if (!first) return "Needs correction before migration";
  return DEFAULT_REASONS[first.code] ?? "Needs correction before migration";
}

function collectionLabel(pack: PackDefinition, collection: string): string {
  return pack.rules.collections[collection]?.label ?? collection;
}

export function ExceptionsStep({
  pack,
  session,
  validation,
  validationPending,
  onExclude,
  onRestore,
}: ExceptionsStepProps) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const groups = useMemo<ExceptionGroup[]>(() => {
    const byKey = new Map<string, ExceptionGroup>();
    for (const issue of validation?.exceptions ?? []) {
      let group = byKey.get(issue.key);
      if (!group) {
        group = {
          key: issue.key,
          collection: issue.collection,
          recordId: issue.recordId,
          recordLabel: issue.recordLabel,
          issues: [],
        };
        byKey.set(issue.key, group);
      }
      group.issues.push(issue);
    }
    return [...byKey.values()];
  }, [validation]);

  const ready = Boolean(session.batch && session.rules && session.mapping);
  const excluded = validation?.excluded ?? [];
  const explicitExcluded = excluded.filter((entry) => !entry.cascaded);
  const cascadedExcluded = excluded.filter((entry) => entry.cascaded);

  const cascadePreview = (group: ExceptionGroup): string[] => {
    if (!validation) return [];
    const notes: string[] = [];
    for (const rule of pack.cascade) {
      if (rule.parent !== group.collection) continue;
      const children = validation.plan.collections[rule.child] ?? [];
      const affected = children.filter((child) => child[rule.foreignKey] === group.recordId);
      if (affected.length > 0) {
        const labels = affected.map((child) => String(child.id)).join(", ");
        notes.push(
          `Excluding ${group.recordId} also removes ${affected.length} ${collectionLabel(pack, rule.child).toLowerCase()} from this migration: ${labels}.`,
        );
      }
    }
    return notes;
  };

  let status: "done" | "active" | "locked" | "attention" = "locked";
  let badge = "Locked";
  if (ready && validationPending && !validation) {
    status = "active";
    badge = "Checking";
  } else if (validation) {
    if (validation.verified) {
      status = "done";
      badge = "No open exceptions";
    } else if (validation.exceptions.length > 0) {
      status = "attention";
      badge = `${validation.exceptions.length} open issue${validation.exceptions.length === 1 ? "" : "s"}`;
    } else {
      status = "attention";
      badge = "Nothing to migrate";
    }
  } else if (ready) {
    status = "active";
    badge = "Checking";
  }

  const openExclude = (group: ExceptionGroup) => {
    setOpenKey(group.key);
    setReason(defaultReason(group.issues));
  };

  const confirmExclude = (group: ExceptionGroup) => {
    const finalReason = reason.trim() || defaultReason(group.issues);
    onExclude(group.key, finalReason);
    setOpenKey(null);
    setReason("");
  };

  return (
    <StepCard
      id="step-exceptions"
      number={3}
      title="Resolve named exceptions"
      subtitle="Every rule break is listed against a record and a field. Fix the source, or exclude the record with a recorded reason."
      status={status}
      badge={badge}
    >
      {!ready ? (
        <p className="locked-note">
          Read both desks and confirm a mapping in steps 1 and 2 to run validation.
        </p>
      ) : validationPending && !validation ? (
        <p className="checking-line">
          <SpinnerIcon size={16} /> Running deterministic checks on the mapped batch…
        </p>
      ) : validation ? (
        <>
          <div className="metric-row" aria-label="Validation summary">
            <div className="metric">
              <span className="metric-label">Target records</span>
              <strong>{validation.counts.total}</strong>
              <span className="metric-note">after exclusions</span>
            </div>
            <div className="metric good">
              <span className="metric-label">Records verified</span>
              <strong>{validation.counts.verified}</strong>
              <span className="metric-note">of {validation.counts.total} included</span>
            </div>
            <div className={`metric ${validation.exceptions.length > 0 ? "bad" : "good"}`}>
              <span className="metric-label">Open issues</span>
              <strong>{validation.exceptions.length}</strong>
              <span className="metric-note">
                on {groups.length} record{groups.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="metric">
              <span className="metric-label">Excluded</span>
              <strong>{validation.excluded.length}</strong>
              <span className="metric-note">with recorded reasons</span>
            </div>
          </div>

          {validation.verified ? (
            <div className="callout success">
              <CheckIcon size={18} />
              <div>
                <strong>All {validation.counts.total} included records pass TargetSuite&rsquo;s rules.</strong>
                <p>
                  No open exceptions. You can stage this plan on TargetSuite in step 4. Excluded
                  records stay behind in the source.
                </p>
              </div>
            </div>
          ) : validation.exceptions.length === 0 ? (
            <div className="callout warn">
              <AlertIcon size={18} />
              <div>
                <strong>There is nothing to verify yet.</strong>
                <p>Every source record is excluded. Restore at least one record before staging.</p>
              </div>
            </div>
          ) : (
            <div className="exception-list">
              {groups.map((group) => {
                const preview = cascadePreview(group);
                const isOpen = openKey === group.key;
                return (
                  <article className="exception-card" key={group.key}>
                    <div className="exception-head">
                      <div>
                        <span className="record-key">{group.key}</span>
                        <span className="record-label">{group.recordLabel}</span>
                      </div>
                      <span className="pill warn">
                        {group.issues.length} issue{group.issues.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <ul className="issue-list">
                      {group.issues.map((issue, index) => (
                        <li key={`${issue.code}-${issue.field}-${index}`}>
                          <code className="issue-code">{issue.code}</code>
                          <span className="issue-field">
                            {collectionLabel(pack, issue.collection)}.{issue.field}
                          </span>
                          <p>{issue.message}</p>
                        </li>
                      ))}
                    </ul>
                    {preview.map((note) => (
                      <p className="cascade-note" key={note}>
                        <AlertIcon size={14} /> {note}
                      </p>
                    ))}
                    {isOpen ? (
                      <div className="exclude-form">
                        <label htmlFor={`reason-${group.key}`}>Recorded reason for excluding {group.key}</label>
                        <textarea
                          id={`reason-${group.key}`}
                          data-testid="exclude-reason"
                          value={reason}
                          rows={2}
                          onChange={(event) => setReason(event.target.value)}
                        />
                        <div className="exclude-form-actions">
                          <button
                            type="button"
                            className="btn danger small"
                            data-testid="confirm-exclude"
                            onClick={() => confirmExclude(group)}
                          >
                            Exclude {group.recordId} from this migration
                          </button>
                          <button
                            type="button"
                            className="btn ghost small"
                            onClick={() => {
                              setOpenKey(null);
                              setReason("");
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                        <p className="fine-print">
                          Excluding is a migration decision, not a delete. The record remains on the
                          source desk. A cascade, if any, is applied automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="exception-actions">
                        <button
                          type="button"
                          className="btn secondary small"
                          data-testid={`exclude-${group.recordId}`}
                          onClick={() => openExclude(group)}
                        >
                          Exclude {group.recordId} with a reason
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {excluded.length > 0 ? (
            <div className="excluded-block">
              <h4>
                Excluded from this migration <span className="count-badge">{excluded.length}</span>
              </h4>
              <ul className="excluded-list">
                {explicitExcluded.map((entry) => (
                  <li key={entry.key}>
                    <div className="excluded-main">
                      <span className="record-key">{entry.key}</span>
                      <span className="record-label">{entry.label}</span>
                      <p>{entry.reason}</p>
                    </div>
                    <button
                      type="button"
                      className="btn ghost small"
                      data-testid={`restore-${entry.recordId}`}
                      onClick={() => onRestore(entry.key)}
                    >
                      Restore
                    </button>
                  </li>
                ))}
                {cascadedExcluded.map((entry) => (
                  <li key={entry.key} className="cascaded">
                    <div className="excluded-main">
                      <span className="record-key">{entry.key}</span>
                      <span className="record-label">{entry.label}</span>
                      <p>{entry.reason}</p>
                    </div>
                    <span className="pill neutral">Automatic cascade</span>
                  </li>
                ))}
              </ul>
              <p className="fine-print">
                Cascaded records return automatically when their parent is restored. Exclusion
                decisions are kept in the proof report.
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <p className="locked-note">Validation could not be prepared for this pack.</p>
      )}
    </StepCard>
  );
}
