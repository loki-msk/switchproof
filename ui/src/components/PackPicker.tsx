import type { PackDefinition, PackId, SessionState } from "../types";

interface PackPickerProps {
  packs: PackDefinition[];
  activePackId: PackId;
  sessions: Partial<Record<PackId, SessionState>>;
  disabled?: boolean;
  onSelect: (packId: PackId) => void;
}

export function packStatus(session: SessionState | undefined): { label: string; tone: string } {
  if (!session) return { label: "Not started", tone: "neutral" };
  if (session.finalised?.ok) return { label: "Finalised", tone: "success" };
  if (session.staged?.ok) return { label: "Staged", tone: "info" };
  if (session.batch && session.rules) return { label: "Mapping", tone: "warn" };
  if (session.batch || session.rules) return { label: "Reading", tone: "warn" };
  return { label: "Not started", tone: "neutral" };
}

export function PackPicker({ packs, activePackId, sessions, disabled = false, onSelect }: PackPickerProps) {
  return (
    <section className="panel pack-panel" aria-labelledby="pack-heading">
      <div className="panel-heading">
        <div>
          <p className="section-kicker">Step 0 · Choose a migration</p>
          <h2 id="pack-heading">Five domain packs, one engine</h2>
        </div>
        <p className="panel-heading-note">
          Each pack is a complete synthetic migration with deliberate defects. Pick one; your
          progress in every pack stays in this browser.
        </p>
      </div>
      <div className="pack-grid" role="list">
        {packs.map((pack) => {
          const active = pack.id === activePackId;
          const status = packStatus(sessions[pack.id]);
          return (
            <button
              key={pack.id}
              type="button"
              role="listitem"
              className={`pack-card${active ? " active" : ""}`}
              data-pack-id={pack.id}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onSelect(pack.id)}
              style={{ ["--pack-accent" as string]: pack.accent }}
            >
              <span className="pack-glyph" aria-hidden="true">
                {pack.glyph}
              </span>
              <span className="pack-body">
                <span className="pack-name">{pack.name}</span>
                <span className="pack-tagline">{pack.tagline}</span>
                <span className="pack-meta">
                  <code>{pack.batchId}</code>
                  <span className={`pill ${status.tone}`}>{status.label}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
