import { ArrowRightIcon, CheckIcon, ShieldCheckIcon, SourceIcon, TargetIcon } from "./Icons";

export function Hero() {
  return (
    <section className="hero" id="top">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow">Independent migration proof layer</p>
          <h1>
            Move the data.
            <br />
            Keep the proof.
          </h1>
          <p className="hero-lede">
            SwitchProof sits between two independent agent sites. It reads a synthetic source batch
            with your consent, maps it to the destination&rsquo;s published rules, names every
            exception, and stages and finalises only after a passing verification receipt.
          </p>
          <div className="hero-badges" aria-label="Demo facts">
            <span className="hero-badge">
              <CheckIcon size={14} /> Synthetic demo data
            </span>
            <span className="hero-badge">
              <CheckIcon size={14} /> No sign-in
            </span>
            <span className="hero-badge">
              <CheckIcon size={14} /> No AI key needed
            </span>
          </div>
          <div className="hero-actions">
            <a className="btn primary light" href="#console">
              Open the console <ArrowRightIcon size={16} />
            </a>
            <a className="btn ghost light" href="#how-it-works">
              See how it works
            </a>
          </div>
        </div>

        <div className="hero-visual" aria-label="SwitchProof flow: read, resolve, prove">
          <div className="proof-card">
            <div className="proof-card-head">
              <span className="proof-card-icon">
                <ShieldCheckIcon size={18} />
              </span>
              <div>
                <strong>Proof chain</strong>
                <span>three separate origins</span>
              </div>
              <span className="pill pill-dark">demo</span>
            </div>
            <ol className="proof-steps">
              <li>
                <span className="proof-num">01</span>
                <div>
                  <strong>Read with consent</strong>
                  <p>SourceSuite exports one synthetic batch. It is read-only.</p>
                </div>
              </li>
              <li>
                <span className="proof-num">02</span>
                <div>
                  <strong>Resolve every exception</strong>
                  <p>Map free-text values, exclude defective records with a reason, or stop.</p>
                </div>
              </li>
              <li>
                <span className="proof-num">03</span>
                <div>
                  <strong>Stage, verify, finalise</strong>
                  <p>TargetSuite confirms in its own window and returns a receipt.</p>
                </div>
              </li>
            </ol>
            <div className="proof-origins">
              <span>
                <SourceIcon size={15} /> SourceSuite
              </span>
              <span className="proof-arrow" aria-hidden="true">
                →
              </span>
              <span className="proof-origin-main">
                <ShieldCheckIcon size={15} /> SwitchProof
              </span>
              <span className="proof-arrow" aria-hidden="true">
                →
              </span>
              <span>
                <TargetIcon size={15} /> TargetSuite
              </span>
            </div>
          </div>
          <p className="hero-footnote">
            Fictional desks, synthetic records. Nothing here is a real helpdesk, CRM, billing tool,
            project tracker or store.
          </p>
        </div>
      </div>
    </section>
  );
}
