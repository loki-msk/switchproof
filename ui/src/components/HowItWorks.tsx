import { CheckIcon, ShieldCheckIcon, SourceIcon, TargetIcon } from "./Icons";

const PILLARS = [
  {
    icon: <ShieldCheckIcon size={20} />,
    title: "Consent before contact",
    body: "SwitchProof is static and has no server holding your run. You allow each demo desk origin separately. Declining sends nothing, and every contact is written to the activity log.",
  },
  {
    icon: <SourceIcon size={20} />,
    title: "Exceptions have names",
    body: "A deterministic engine checks types, required fields, allowed values, references, uniqueness, date order, line totals and dependency cycles. A broken record is named with its field and a plain-language reason.",
  },
  {
    icon: <TargetIcon size={20} />,
    title: "Receipts before go-live",
    body: "Staging is idempotent and opens TargetSuite's own confirmation window. Finalisation is refused without a passing verification receipt, matching digest and your explicit approval — then TargetSuite asks again.",
  },
  {
    icon: <CheckIcon size={20} />,
    title: "Five packs, one engine",
    body: "Support, CRM, invoicing, projects and e-commerce each bring synthetic data, destination rules and deliberate defects. The engine itself knows nothing about any one domain.",
  },
];

export function HowItWorks() {
  return (
    <section className="how-section" id="how-it-works">
      <div className="wrap">
        <div className="section-heading">
          <p className="section-kicker">How it works</p>
          <h2>A migration console that shows its work</h2>
          <p>
            Most importers say &ldquo;done&rdquo; and leave you to find what was dropped. SwitchProof
            makes the awkward parts visible before anything goes live.
          </p>
        </div>
        <div className="pillar-grid">
          {PILLARS.map((pillar) => (
            <article className="pillar" key={pillar.title}>
              <span className="pillar-icon">{pillar.icon}</span>
              <h3>{pillar.title}</h3>
              <p>{pillar.body}</p>
            </article>
          ))}
        </div>

        <div className="honesty-box">
          <div>
            <p className="section-kicker">Honest scope</p>
            <h3>What this demo is — and is not</h3>
          </div>
          <ul>
            <li>
              <strong>It is a working synthetic demo.</strong> SourceSuite and TargetSuite are
              fictional platforms on separate origins, built for this challenge. Every record is
              synthetic.
            </li>
            <li>
              <strong>It is not a universal migrator.</strong> The engine is domain-agnostic and
              five packs ship today. Real vendor importers are not replaced, and no real customer
              data is processed.
            </li>
            <li>
              <strong>Receipts are demo receipts.</strong> TargetSuite returns its own staging and
              finalisation receipts and SwitchProof checks the digest and counts before
              finalising. Those receipts are browser-local consistency records, not third-party
              audit certificates.
            </li>
            <li>
              <strong>No key is needed.</strong> The console runs without an AI model. An optional
              bring-your-own-key assistant is separate; the full migration flow never depends on
              it.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
