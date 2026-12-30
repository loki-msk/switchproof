import { ShieldCheckIcon } from "./Icons";

export function Header() {
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <a className="brand" href="#top" aria-label="SwitchProof home">
          <span className="brand-mark" aria-hidden="true">
            <ShieldCheckIcon size={22} />
          </span>
          <span className="brand-text">
            <strong>SwitchProof</strong>
            <span>proof before go-live</span>
          </span>
        </a>
        <nav className="site-nav" aria-label="Primary">
          <a href="#console">Console</a>
          <a href="#how-it-works">How it works</a>
          <a href="#assistant">Assistant</a>
          <a href="https://github.com/loki-msk/switchproof" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </div>
    </header>
  );
}
