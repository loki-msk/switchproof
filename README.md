# SwitchProof

**Move your business data. Prove nothing was lost.**

SwitchProof is an independent, consent-gated migration-proof console for moving record-based business data between separate SaaS-style platforms. A source desk owns its data and exposes read-only actions; a destination desk owns its import rules and accepts writes only after a person confirms in its own window; SwitchProof sits between them, asks for consent per origin, maps and validates every record, names every exception, and produces a proof receipt with an optional signed notary attestation.

Built for the **Cognizant Open Agentic Web Challenge 2027**.

> Status: demo product built and verified locally; free-tier deployment steps are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). All data is synthetic and the demo platforms are fictional.

## Live demo

Status on 31 December 2026:

- **Console (React UI):** `https://loki-msk.github.io/switchproof/` — deployed by `.github/workflows/pages.yml` from `main`; passes the official Stage 1 page and file check.
- **Demo desks and notary:** defined in `render.yaml` as three free Render services (`switchproof-source` → `https://switchproof-source.onrender.com/`, `switchproof-target` → `https://switchproof-target.onrender.com/`, `switchproof-notary` → `https://switchproof-notary.onrender.com/`). **They are not created yet** because applying the Blueprint needs a Render dashboard login. The Pages workflow already builds the console with those three hostnames, so the live five-pack run starts working as soon as the Blueprint is applied under those names — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
- **Until then:** the local demo is complete and verified, and the live console passes Stage 1, but a live migration run cannot reach the demo desks. Pinned githack copies were tried as an interim host and rejected: githack shows an "External Content Notice" page on top-level popup navigations in a fresh browser, so TargetSuite's own confirmation window could not open.
- **Optional .NET notary:** once deployed, if it is asleep or unreachable the notary step reports an honest failure and the proof report says "No notary signature is attached". The notary itself is implemented and verified locally (tests and live checks below).

No account, AI key or payment is needed to run the demo. The console runs the whole five-pack demo by itself; the optional assistant at the bottom of the console only works if a visitor adds their own AI provider key. A Render free web service sleeps when idle, so once the notary is deployed the first notary request may take up to a minute to wake; the console waits up to 90 seconds and keeps a complete local proof if the notary is unavailable.

## What is in this repository

| Area | Purpose |
|---|---|
| `shared/` | Deterministic, domain-neutral engine: canonical JSON, SHA-256, five domain packs, synthetic source batches, validation and receipt logic |
| `desks/source/` | **SourceSuite** — fictional, read-only source platform and agent site with published bridge actions for every pack |
| `desks/target/` | **TargetSuite** — fictional destination platform and agent site with import rules, staged writes, own-window confirmation and finalisation checks |
| `ui/` | React 19 + TypeScript migration console (Vite, base `/switchproof/`) with the public agent files and optional BYOK assistant |
| `notary/` | .NET 10 minimal API (Core, Api, Tests) that optionally signs finalised receipt metadata; Dockerfile for Render |
| `tools/` | Browser evidence driver, live notary check, local static server for conformance runs |
| `render.yaml`, `.github/workflows/pages.yml` | Free-tier deployment blueprint for Render and GitHub Pages workflow |
| `docs/` | Architecture and deployment notes; `docs/evidence/` holds recorded local check results |

## Five domain packs

The engine is generic. Each pack supplies synthetic records, destination rules and deterministic checks.

| Pack | Batch | Records | Deliberate defects the demo surfaces |
|---|---|---|---|
| Support desk | `SUP-001` | customers, tickets, comments, attachments | unmapped status `Pending - Customer`; missing attachment content for `T-1003` |
| CRM | `CRM-001` | owners, companies, contacts, deals | unmapped stage `Verbal Yes`; `D-04` has a missing company and disallowed currency |
| Invoicing | `INV-001` | customers, tax codes, invoices, invoice lines | unmapped status `Awaiting payment`; total mismatch, duplicate invoice number, unknown tax code; cascading exclusion of invoice lines |
| Projects & tasks | `PRJ-001` | assignees, projects, tasks | unmapped status `Blocked - External`; missing assignee and due date before start; a two-task dependency cycle |
| E-commerce catalog | `ECM-001` | categories, products, variants, orders, order lines | unmapped status `Part-paid`; duplicate SKU, missing product, unknown SKU, order total mismatch; cascading exclusion of order lines |

## How the demo works

1. Pick a pack in the console. The first read of a desk asks for consent by naming the origin, the actions and what is sent.
2. Read the source schema and synthetic batch from SourceSuite and the import rules from TargetSuite. Reads run through the copied agent runtime's `ActionBridgeClient` in a hidden frame on the desk's origin.
3. Map the one free-text value the destination does not accept, and exclude defect records only by recording a reason. Dependent records cascade with the parent.
4. Validation runs in the browser against the destination's published rules (types, required fields, lengths, patterns, enums, references, uniqueness, date order) plus pack checks in `shared/checks.js`.
5. Staging opens a popup on TargetSuite's origin. TargetSuite shows the exact batch, stores it in its own origin storage and returns an idempotent receipt with a SHA-256 digest over canonical JSON.
6. The console recomputes the digest and checks the receipt before unlocking approval. Finalisation opens a second TargetSuite popup for an irreversible confirmation and returns its own receipt.
7. Optionally, a consent dialog names the exact receipt metadata fields before contacting the .NET notary. The browser verifies the returned ES256 signature with WebCrypto against the notary's public key, the statement digest and the expected receipt values before attaching the attestation.
8. Download the proof report as JSON. If the notary step was skipped or failed, the report is still complete and says no notary signature is attached.

## What the proof means, and what it does not

- SourceSuite and TargetSuite are **fictional demo platforms**; every record, customer, attachment, invoice, task and order is **synthetic**.
- TargetSuite returns staging and finalisation receipts. The browser checks that the staged digest, counts, mapping version, pack and batch match its own plan before finalising and before showing the proof.
- The optional notary is a separate .NET 10 service on its own origin. It signs **receipt metadata only**: kind, pack, batch, mapping version, staged digest, finalisation receipt, finalised count, excluded count and console origin. It has no database, receives no record content and cannot see either desk's data. The signature is ECDSA P-256 (ES256) in raw IEEE P1363 format; the key id is the RFC 7638 JWK thumbprint.
- A notary attestation records that the notary saw those metadata values at the stated time. It is **not** a third-party audit, a compliance certificate, or evidence that either platform's data was truthful or complete.
- The console works for record-based moves that follow this action-bridge pattern. It is **not** an "any migration" product, an ETL suite, a warehouse loader, a continuous sync tool, or an identity-merge product.

## Open Agentic Web

Each of the three origins publishes the official agent files and the unchanged reference runtime (copied into `ui/public/runtime/`, `desks/source/runtime/` and `desks/target/runtime/`). The console is the Stage 1 conformant agent site (its page mounts the optional assistant, and `check_site.mjs` passes on it). The two desks are partner sites: their networks and bridges are checked with `check_partner.mjs`, and their own pages do not mount a chat UI.

- **Console network `switchproof`** (`ui/public/agent-manifest.json`, built from `ui/public/switchproof.hocon` with `build_network.mjs`):
  - front agent `switchproof_assistant` with one read-only website action, `website_get_console_status` (`ui/public/site-actions.js`);
  - the action reads `localStorage["switchproof.console.v1"]` and returns per-pack console metadata: counts, digests, mapping choices, exclusion reasons and notary status. It never returns record contents, never writes and never contacts a desk or the notary;
  - the network calls no partner from chat (`allowed_peers: []`) and its bridge shares no actions, so another agent site calling it gets grounded answers that point visitors to the console;
  - generated files: `switchproof.network.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`, `bridge/action-bridge.html`, `bridge/agent-manifest.json`.
- **SourceSuite network `sourcesuite-source`** shares `describe_source` and `export_batch`, both read-only.
- **TargetSuite network `targetsuite-target`** shares `get_import_rules` (read), `stage_import` (write) and `finalise_import` (irreversible).
- Both desks restrict bridge callers to exact origins: `https://loki-msk.github.io` and the loopback development ports 5173, 4173 and 8080 (`localhost` and `127.0.0.1`).
- The optional chat in `ui/public/site.js` boots the runtime into the React-rendered `#agent-app` slots after mount. Its status line stays honest if the runtime or a key is missing, and the console does not depend on it.

## Honest scope and limitations

- **Five packs, synthetic only.** No real helpdesk, CRM, billing, project or store platform is connected.
- **Demo desks are static sites.** Their staged and finalised state lives in each desk's own browser `localStorage` on its own origin. Clearing site data resets them.
- **The assistant is optional and read-only.** It needs the visitor's own AI provider key, sends the visitor's messages and the console status it reads to the provider they choose, and cannot stage, finalise, notarise or contact the desks or notary.
- **Free-tier notary sleeps.** The first notary call after about 15 idle minutes can take up to a minute; the console reports an honest failure and keeps the local proof if it cannot be reached in 90 seconds, and offers a retry.
- **Trust boundary.** The proof shows consistency of the receipts, the canonical digests and (when attached) the notary's signature over that metadata. A party that controlled a desk's origin could change that desk's code; the demo does not claim otherwise.
- **Not a legal or compliance product.** No audit, certification, PII handling or production data is claimed. Do not enter real personal data into the demo.

## Stack

- React 19 + TypeScript + Vite console (`ui/`), built to GitHub Pages under `/switchproof/`
- Plain ES modules for the shared engine and the two static desks (no build step for desks)
- .NET 10 minimal API for the optional notary (Core library, API, xUnit tests, Dockerfile)
- GitHub Pages (console) and Render free tier (two static desks + one Docker web service for the notary)

## Run locally

```powershell
# From switchproof/
npm ci
npm test                                      # shared engine: 24 tests
dotnet test notary\SwitchProof.Notary.sln     # notary: 64 tests

# Terminal 1: SourceSuite on http://127.0.0.1:8091/
node C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\skills\agentify-website\scripts\serve_site.mjs desks\source --port 8091 --host 127.0.0.1
# Terminal 2: TargetSuite on http://127.0.0.1:8092/
node C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\skills\agentify-website\scripts\serve_site.mjs desks\target --port 8092 --host 127.0.0.1
# Terminal 3: notary on http://127.0.0.1:8093/ (Development profile)
dotnet run --project notary\SwitchProof.Notary.Api --launch-profile http
# Terminal 4: console on http://127.0.0.1:5173/
npm run dev --workspace ui
```

Production builds read `VITE_SOURCE_DESK_URL`, `VITE_TARGET_DESK_URL` and `VITE_NOTARY_URL` at build time and otherwise fall back to the Render hostnames above. Loopback pages default to ports 8091, 8092 and 8093.

Verification helpers:

- `node tools\product-browser-test.mjs` — headless Chrome run through all five packs (set `UI_URL`, `NOTARY_URL`, `TARGET_ORIGIN`, `PRODUCT_NOTARY_MODE=down` for the unreachable-notary path, `CHROME_PATH`/`CDP_PORT`/`PRODUCT_RESULT` as needed);
- `node tools\notary-live-test.mjs` — live notary checks (set `NOTARY_URL`, `NOTARY_RESULT`);
- `node tools\local-site-server.mjs logs\local-site --port 8080` — serves the built UI under `/switchproof/` with `Access-Control-Allow-Origin: *` for official conformance checks;
- official checks: `conformance\check_site.mjs <url>` and `skills\agentify-website\scripts\check_partner.mjs <network url> [--origin <origin>]` from the agentic-web toolkit.

Deployment, hostname fallbacks and live verification commands are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Design notes are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Verification recorded

Live and local evidence files are in `docs/evidence/` (recorded 30–31 December 2026, synthetic data):

- **live console on GitHub Pages** (`https://loki-msk.github.io/switchproof/`): official `check_site.mjs` PASS, 28 checks — files and page meet Stage 1 criteria (the real-model request is skipped without a key; no warnings on HTTPS); official `check_partner.mjs` confirms the console network can be called from other sites;
- **live migration run on the public endpoints: BLOCKED** until the Render Blueprint services exist (see "Live demo" above); the desks are not reachable at their production hostnames yet.

Local evidence (loopback servers, fresh browser profiles):

- shared engine tests: 24 passed, 0 failed (`npm test`);
- notary tests: 64 passed, 0 failed (`dotnet test notary\SwitchProof.Notary.sln`);
- five-pack browser run, Chrome, production build served under `/switchproof/`: 70 of 70 steps (consent and popup cancel paths, mapping, exclusions, validation, staging, verification, finalisation, notary consent cancel, signed attestation verified independently in Node, proof report contents, zero console errors);
- five-pack browser run, Edge (recorded before the assistant files were added): 70 of 70 steps;
- unreachable-notary run: 70 of 70 steps, local proof intact, failure reason shown, report labelled "No notary signature is attached";
- notary live check in Production mode on a custom `PORT` with a persistent P-256 key and `https://loki-msk.github.io` as the only allowed origin: 11 of 11 checks;
- official `check_site.mjs` on the local production build: PASS (28 checks; the real-model request is skipped without a key, and the only warning is that the local site uses HTTP);
- `check_partner.mjs`: the console network and both desk networks can be called from other sites.

Live-deployment evidence is added to `docs/evidence/` after the public endpoints are verified.

## License

MIT — see [LICENSE](LICENSE).
