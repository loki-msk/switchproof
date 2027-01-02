import type {
  NotaryConfig,
  PackDefinition,
  PackId,
  PeerConfig,
  PersistedState,
} from "../types";
import { HowItWorks } from "./HowItWorks";
import { CheckIcon, CopyIcon, DownloadIcon, ShieldCheckIcon } from "./Icons";
import { PartnerLinks } from "./PartnerLinks";

interface ProofViewProps {
  state: PersistedState;
  packs: PackDefinition[];
  peers: { source: PeerConfig; target: PeerConfig; notary: NotaryConfig; local: boolean };
  activePackId: PackId;
  copied: boolean;
  busy: string | null;
  onDownloadReport: (packId: PackId) => void;
  onCopyDigest: () => void;
  onOpenConsole: () => void;
  onOpenAgent: () => void;
}

export function ProofView({
  state,
  packs,
  peers,
  activePackId,
  copied,
  busy,
  onDownloadReport,
  onCopyDigest,
  onOpenConsole,
  onOpenAgent,
}: ProofViewProps) {
  const finalisedPacks = packs.filter((pack) => state.sessions[pack.id]?.finalised?.ok);
  return (
    <div className="proof-view">
      <section className="proof-section" id="proof">
        <div className="wrap">
          <div className="section-heading">
            <p className="section-kicker">Proof &amp; limits</p>
            <h2>What you can take away</h2>
            <p>
              Each finalised pack leaves a browser-local proof report: the mapping decisions, every
              named exclusion with its reason, the staging and finalisation receipts returned by
              TargetSuite, and — if you asked for it — a notary attestation verified in this
              browser. Reports are consistency records for a synthetic demo, not third-party audits
              or compliance certificates.
            </p>
          </div>

          {finalisedPacks.length === 0 ? (
            <div className="panel proof-empty">
              <h3>No finalised run yet</h3>
              <p>
                Finish a pack in the <strong>Agent</strong> or the <strong>Guided console</strong>.
                Once TargetSuite has finalised the verified batch, its proof report appears here for
                download.
              </p>
              <div className="proof-empty-actions">
                <button type="button" className="btn primary small" onClick={onOpenAgent}>
                  Go to the Agent
                </button>
                <button type="button" className="btn secondary small" onClick={onOpenConsole}>
                  Open the Guided console
                </button>
              </div>
            </div>
          ) : (
            <div className="proof-card-grid">
              {finalisedPacks.map((pack) => {
                const session = state.sessions[pack.id];
                const finalised = session?.finalised;
                if (!session || !finalised?.ok) return null;
                const notarisation = session.notarisation;
                const notarised = Boolean(
                  notarisation?.ok &&
                    notarisation.verified &&
                    notarisation.attestation?.statement?.finalisationReceipt ===
                      finalised.finalisationReceipt,
                );
                const isActive = pack.id === activePackId;
                return (
                  <article
                    key={pack.id}
                    className={`panel proof-card${isActive ? " active" : ""}`}
                    data-testid={`proof-card-${pack.id}`}
                  >
                    <div className="panel-heading">
                      <div>
                        <p className="section-kicker">
                          Proof report · synthetic demo{isActive ? " · active pack" : ""}
                        </p>
                        <h3>
                          {pack.name}{" "}
                          <span className="mono muted">· batch {pack.batchId}</span>
                        </h3>
                      </div>
                      <span className={`pill ${notarised ? "success" : "info"}`}>
                        {notarised ? (
                          <>
                            <ShieldCheckIcon size={13} /> Notarised
                          </>
                        ) : (
                          "Not notarised"
                        )}
                      </span>
                    </div>

                    <dl className="receipt-facts proof-facts">
                      <div>
                        <dt>Records finalised</dt>
                        <dd>{finalised.finalisedCount}</dd>
                      </div>
                      <div>
                        <dt>Mapping version</dt>
                        <dd>v{finalised.mappingVersion}</dd>
                      </div>
                      <div>
                        <dt>Staged digest</dt>
                        <dd>
                          <code className="digest">{finalised.stagedDigest}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>Finalisation receipt</dt>
                        <dd>
                          <code className="digest">{finalised.finalisationReceipt}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>Notary attestation</dt>
                        <dd>
                          {notarised && notarisation?.attestation
                            ? `Signed · ${notarisation.attestation.issuedAt}`
                            : "Not attached"}
                        </dd>
                      </div>
                      {notarised && notarisation?.attestation ? (
                        <div>
                          <dt>Notary key</dt>
                          <dd>
                            <code className="digest">{notarisation.attestation.keyId}</code>
                          </dd>
                        </div>
                      ) : null}
                    </dl>

                    <div className="proof-card-actions">
                      <button
                        type="button"
                        className="btn primary small"
                        data-testid={`download-report-${pack.id}`}
                        disabled={busy !== null}
                        onClick={() => onDownloadReport(pack.id)}
                      >
                        <DownloadIcon size={15} /> Download JSON
                      </button>
                      {isActive ? (
                        <button type="button" className="btn secondary small" onClick={onCopyDigest}>
                          {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                          {copied ? "Digest copied" : "Copy digest"}
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="proof-notes">
            <div className="panel proof-meaning">
              <h3>How to read a proof report</h3>
              <ul className="proof-list">
                <li>
                  <strong>Receipts come from TargetSuite.</strong> Staging and finalisation receipts
                  are returned by the destination desk for this synthetic batch. SwitchProof checks
                  the staged digest and counts before it lets a finalisation call through.
                </li>
                <li>
                  <strong>Exclusions are explicit.</strong> Every excluded record has a key, a reason
                  and, where a pack declares a cascade, the dependent records that follow it.
                </li>
                <li>
                  <strong>Notarisation is optional and metadata-only.</strong> The .NET notary signs
                  the pack, batch, mapping version, digests, record counts and page origin. It never
                  receives record content and does not inspect either platform.
                </li>
                <li>
                  <strong>The report is assembled in your browser.</strong> It is not a server
                  signature and not a compliance certificate.
                </li>
              </ul>
            </div>
            <PartnerLinks source={peers.source} target={peers.target} />
          </div>
        </div>
      </section>
      <HowItWorks />
    </div>
  );
}
