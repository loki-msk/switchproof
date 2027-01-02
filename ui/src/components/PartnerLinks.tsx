import type { PeerConfig } from "../types";
import { hostLabel } from "../lib/peers";

interface PartnerLinksProps {
  source: PeerConfig;
  target: PeerConfig;
  compact?: boolean;
}

/** The two partner agent sites this page is linked to. Hrefs match website_get_status.partnerLinks. */
export function PartnerLinks({ source, target, compact = false }: PartnerLinksProps) {
  const links = [
    {
      key: "source",
      name: "SourceSuite",
      href: new URL("sourcesuite-source", source.base).href,
      origin: source.origin,
      role: "Partner source desk. Ask its agent about its read-only synthetic batches.",
    },
    {
      key: "target",
      name: "TargetSuite",
      href: new URL("targetsuite-target", target.base).href,
      origin: target.origin,
      role: "Partner destination desk. Ask its agent about its published import rules.",
    },
  ];
  return (
    <section className={compact ? "partner-links compact" : "panel partner-links"} aria-labelledby="partner-links-heading">
      <div className="panel-heading">
        <div>
          <p className="section-kicker">Connected sites</p>
          <h2 id="partner-links-heading">Two partner agents on their own origins</h2>
        </div>
      </div>
      {compact ? null : (
        <p className="panel-intro">
          SourceSuite and TargetSuite are separate agent sites. You can open either one directly. If
          you ask this page&rsquo;s assistant to hand a question to a partner, the browser first
          shows a consent card with the request and the partner&rsquo;s address; the partner cannot
          see this chat. Staging and finalising stay on this page and in TargetSuite&rsquo;s own
          confirmation window.
        </p>
      )}
      <ul className="partner-link-list">
        {links.map((link) => (
          <li key={link.key}>
            <div>
              <strong>{link.name}</strong>
              <span className="mono muted"> · {hostLabel(link.origin)}</span>
              {compact ? null : <p className="fine-print">{link.role}</p>}
            </div>
            <a className="btn ghost small" href={link.href} target="_blank" rel="noreferrer">
              Open {link.name} agent
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
