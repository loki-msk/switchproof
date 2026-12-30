import type { ConsentState, DeskKey, PeerConfig } from "../types";
import { hostLabel } from "../lib/peers";
import { CheckIcon, LockIcon, ShieldCheckIcon, SourceIcon, TargetIcon } from "./Icons";

interface ConsentPanelProps {
  consent: ConsentState;
  source: PeerConfig;
  target: PeerConfig;
  onAllow: (desk: DeskKey) => void;
  onRevoke: (desk: DeskKey) => void;
}

export function ConsentPanel({ consent, source, target, onAllow, onRevoke }: ConsentPanelProps) {
  const both = consent.source && consent.target;
  return (
    <section className="panel consent-panel" aria-labelledby="consent-heading">
      <div className="panel-heading">
        <div>
          <p className="section-kicker">Consent gate</p>
          <h2 id="consent-heading">You decide which origins SwitchProof may contact</h2>
        </div>
        <span className={`pill ${both ? "success" : "warn"}`}>
          {both ? (
            <>
              <CheckIcon size={13} /> Both origins allowed
            </>
          ) : (
            <>
              <LockIcon size={13} /> {consent.source || consent.target ? "One origin allowed" : "No contact yet"}
            </>
          )}
        </span>
      </div>
      <p className="panel-intro">
        SwitchProof is a static page. It has no server that stores your data. Before any request is
        sent to a demo desk, you allow that desk&rsquo;s origin here. Declining sends nothing.
      </p>

      <div className="consent-grid">
        <article className={`consent-card${consent.source ? " allowed" : ""}`}>
          <div className="consent-card-head">
            <span className="desk-icon source">
              <SourceIcon size={20} />
            </span>
            <div>
              <h3>SourceSuite</h3>
              <p className="mono muted">{hostLabel(source.origin)}</p>
            </div>
            <span className={`pill ${consent.source ? "success" : "neutral"}`}>
              {consent.source ? "Allowed" : "Not allowed"}
            </span>
          </div>
          <p className="consent-role">Read-only demo source desk</p>
          <ul className="consent-list">
            <li>
              <code>describe_source</code> and <code>export_batch</code> read synthetic batches.
            </li>
            <li>SourceSuite never receives writes and has no write action.</li>
            <li>No visitor data or AI key is sent to it.</li>
          </ul>
          {consent.source ? (
            <button type="button" className="btn ghost small" data-testid="revoke-source" onClick={() => onRevoke("source")}>
              Revoke source access
            </button>
          ) : (
            <button type="button" className="btn primary small" data-testid="allow-source" onClick={() => onAllow("source")}>
              Allow read from SourceSuite
            </button>
          )}
        </article>

        <article className={`consent-card${consent.target ? " allowed" : ""}`}>
          <div className="consent-card-head">
            <span className="desk-icon target">
              <TargetIcon size={20} />
            </span>
            <div>
              <h3>TargetSuite</h3>
              <p className="mono muted">{hostLabel(target.origin)}</p>
            </div>
            <span className={`pill ${consent.target ? "success" : "neutral"}`}>
              {consent.target ? "Allowed" : "Not allowed"}
            </span>
          </div>
          <p className="consent-role">Demo destination desk · own-window confirmation</p>
          <ul className="consent-list">
            <li>
              <code>get_import_rules</code> reads the destination rules for the chosen pack.
            </li>
            <li>
              <code>stage_import</code> and <code>finalise_import</code> run only when you click
              and then confirm inside TargetSuite&rsquo;s own popup window.
            </li>
            <li>Every write is validated by TargetSuite and returns its own receipt.</li>
          </ul>
          {consent.target ? (
            <button type="button" className="btn ghost small" data-testid="revoke-target" onClick={() => onRevoke("target")}>
              Revoke destination access
            </button>
          ) : (
            <button type="button" className="btn primary small" data-testid="allow-target" onClick={() => onAllow("target")}>
              Allow reads and confirmed writes
            </button>
          )}
        </article>
      </div>

      <p className="consent-foot">
        <ShieldCheckIcon size={15} /> Both desks are fictional demo platforms holding synthetic data
        only. If you revoke access, SwitchProof stops contacting that origin; data already read stays
        in this browser until you clear it.
      </p>
    </section>
  );
}
