import type { NotaryConfig, PeerConfig } from "../types";
import { hostLabel } from "../lib/peers";

interface FooterProps {
  source: PeerConfig;
  target: PeerConfig;
  notary: NotaryConfig;
}

export function Footer({ source, target, notary }: FooterProps) {
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <p className="footer-brand">SwitchProof</p>
          <p>
            An independent migration proof console built for the Cognizant Open Agentic Web
            Challenge. Not affiliated with or endorsed by Cognizant.
          </p>
        </div>
        <div>
          <p className="footer-label">Demo desks</p>
          <p>
            <a href={source.base} target="_blank" rel="noreferrer">
              SourceSuite (source desk)
            </a>{" "}
            on <code>{hostLabel(source.origin)}</code>
          </p>
          <p>
            <a href={target.base} target="_blank" rel="noreferrer">
              TargetSuite (destination desk)
            </a>{" "}
            on <code>{hostLabel(target.origin)}</code>
          </p>
          <p>
            <a href={`${notary.base}api/public-key`} target="_blank" rel="noreferrer">
              Optional notary public key
            </a>{" "}
            on <code>{hostLabel(notary.origin)}</code>
          </p>
        </div>
        <div>
          <p className="footer-label">Project</p>
          <p>
            <a href="https://github.com/loki-msk/switchproof" target="_blank" rel="noreferrer">
              Source code on GitHub
            </a>
          </p>
          <p>Synthetic data only · MIT licence · Working title</p>
        </div>
      </div>
    </footer>
  );
}
