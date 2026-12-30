import type { PackDefinition, SessionState, ValidationResult } from "../../types";
import { valuesFor } from "../../lib/shared";
import { ArrowRightIcon, CheckIcon } from "../Icons";
import { StepCard } from "../StepCard";

interface MappingStepProps {
  pack: PackDefinition;
  session: SessionState;
  validation: ValidationResult | null;
  onDraftMapping: (sourceValue: string, targetValue: string) => void;
  onConfirmMapping: () => void;
}

function sameMapping(a: Record<string, string | null>, b: Record<string, string | null>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? null) !== (b[key] ?? null)) return false;
  }
  return true;
}

export function MappingStep({ pack, session, validation, onDraftMapping, onConfirmMapping }: MappingStepProps) {
  const ready = Boolean(session.batch && session.rules && session.mapping);
  const fieldDef = pack.rules.collections[pack.mapping.collection].fields[pack.mapping.field];
  const allowed = (fieldDef.enum ?? []).map(String);
  const values = ready && session.batch ? valuesFor(pack, session.batch) : [];
  const mapping = session.mapping ?? {};
  const draft = session.draftMapping ?? mapping;
  const draftDirty = ready && !sameMapping(mapping, draft);
  const sourceRecords = session.batch?.collections[pack.mapping.collection] ?? [];
  const excludedKeys = new Set((validation?.excluded ?? []).map((entry) => entry.key));

  const rows = values.map((value) => {
    const records = sourceRecords.filter((record) => record[pack.mapping.field] === value);
    const includedCount = records.filter(
      (record) => !excludedKeys.has(`${pack.mapping.collection}:${String(record.id)}`),
    ).length;
    const exact = allowed.includes(value);
    const chosen = draft[value] ?? null;
    const valid = typeof chosen === "string" && allowed.includes(chosen);
    return {
      value,
      total: records.length,
      includedCount,
      excludedCount: records.length - includedCount,
      exact,
      chosen,
      valid,
      needsDecision: !exact && includedCount > 0 && !valid,
    };
  });

  const requiredUnmapped = rows.filter((row) => row.needsDecision);
  const canConfirm = ready && draftDirty && requiredUnmapped.length === 0;

  const status = !ready
    ? "locked"
    : draftDirty || requiredUnmapped.length > 0
      ? "attention"
      : "done";
  const badge = !ready
    ? "Locked"
    : draftDirty
      ? "Unsaved changes"
      : requiredUnmapped.length > 0
        ? `${requiredUnmapped.length} value${requiredUnmapped.length === 1 ? "" : "s"} to map`
        : `Mapping v${session.mappingVersion} confirmed`;

  return (
    <StepCard
      id="step-map"
      number={2}
      title={`Map ${pack.mapping.label.toLowerCase()} values`}
      subtitle={pack.mapping.help}
      status={status}
      badge={badge}
    >
      {!ready ? (
        <p className="locked-note">
          Read both the source batch and TargetSuite rules in step 1 to unlock mapping.
        </p>
      ) : (
        <>
          <div className="mapping-topline">
            <p>
              Source field <code>{pack.mapping.collection}.{pack.mapping.field}</code> has{" "}
              <strong>{rows.length}</strong> distinct value{rows.length === 1 ? "" : "s"}. Exact
              matches are kept; every other value needs your decision.
            </p>
            <div className="allowed-values">
              <span>Destination accepts</span>
              {allowed.map((value) => (
                <code key={value}>{value}</code>
              ))}
            </div>
          </div>

          <div className="mapping-table" role="table" aria-label="Status mapping">
            <div className="mapping-row mapping-header" role="row">
              <span role="columnheader">Source value</span>
              <span role="columnheader">Records</span>
              <span role="columnheader">Destination value</span>
              <span role="columnheader">State</span>
            </div>
            {rows.map((row, index) => (
              <div className="mapping-row" role="row" key={row.value}>
                <span className="mapping-source" role="cell">
                  <code>{row.value}</code>
                </span>
                <span className="mapping-count" role="cell">
                  {row.includedCount} included
                  {row.excludedCount > 0 ? <em> · {row.excludedCount} excluded</em> : null}
                </span>
                <span className="mapping-target" role="cell">
                  {row.exact ? (
                    <span className="exact-map">
                      <ArrowRightIcon size={15} /> <code>{row.value}</code>
                    </span>
                  ) : (
                    <label className="select-wrap">
                      <span className="sr-only">Destination value for {row.value}</span>
                      <select
                        data-testid={`mapping-select-${index}`}
                        data-source-value={row.value}
                        value={row.chosen ?? ""}
                        onChange={(event) => onDraftMapping(row.value, event.target.value)}
                      >
                        <option value="">Choose destination…</option>
                        {allowed.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </span>
                <span role="cell">
                  {row.exact ? (
                    <span className="pill success">
                      <CheckIcon size={12} /> Exact match
                    </span>
                  ) : row.includedCount === 0 ? (
                    <span className="pill neutral">All records excluded</span>
                  ) : row.valid ? (
                    <span className="pill success">
                      <CheckIcon size={12} /> Chosen
                    </span>
                  ) : (
                    <span className="pill warn">Needs decision</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className="mapping-footer">
            <div className="mapping-footer-text">
              {requiredUnmapped.length > 0 ? (
                <p className="inline-warning">
                  Choose a destination for:{" "}
                  {requiredUnmapped.map((row) => (
                    <code key={row.value}>{row.value}</code>
                  ))}
                  . Or exclude every record with that value in step 3.
                </p>
              ) : draftDirty ? (
                <p>
                  Confirm to bump the mapping version from v{session.mappingVersion} to v
                  {session.mappingVersion + 1}. Any staged batch from an earlier plan becomes out
                  of date.
                </p>
              ) : (
                <p>
                  Mapping <strong>v{session.mappingVersion}</strong> is confirmed. Changing a
                  choice later bumps the version and requires a fresh stage.
                </p>
              )}
            </div>
            <button
              type="button"
              className="btn primary"
              data-testid="confirm-mapping"
              disabled={!canConfirm}
              onClick={onConfirmMapping}
            >
              {draftDirty ? `Confirm mapping v${session.mappingVersion + 1}` : `Mapping v${session.mappingVersion} confirmed`}
            </button>
          </div>
        </>
      )}
    </StepCard>
  );
}
