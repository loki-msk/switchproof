import { ShieldCheckIcon } from "./Icons";

export type PageView = "agent" | "console" | "proof";

interface HeaderProps {
  view: PageView;
  onChange: (view: PageView) => void;
}

const TABS: { id: PageView; label: string }[] = [
  { id: "agent", label: "Agent" },
  { id: "console", label: "Guided console" },
  { id: "proof", label: "Proof & limits" },
];

export function Header({ view, onChange }: HeaderProps) {
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <button
          type="button"
          className="brand brand-button"
          aria-label="SwitchProof — Agent"
          onClick={() => onChange("agent")}
        >
          <span className="brand-mark" aria-hidden="true">
            <ShieldCheckIcon size={22} />
          </span>
          <span className="brand-text">
            <strong>SwitchProof</strong>
            <span>proof before go-live</span>
          </span>
        </button>
        <nav className="site-nav view-tabs" aria-label="Primary">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`view-tab${view === tab.id ? " active" : ""}`}
              aria-current={view === tab.id ? "page" : undefined}
              data-testid={`nav-${tab.id}`}
              onClick={() => onChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
          <a href="https://github.com/loki-msk/switchproof" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </div>
    </header>
  );
}
