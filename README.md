# SwitchProof

**Move your business data. Prove nothing was lost.**

SwitchProof is an independent, consent-gated migration-proof site for moving record-based business data between separate SaaS-style platforms. A source desk owns its data and exposes read-only actions; a destination desk owns its import rules and accepts writes only after a person confirms in its own window; SwitchProof sits between them, asks for permission per origin, maps and validates every record, names every exception, and produces a proof receipt with an optional signed notary attestation.

Built for the **Cognizant Open Agentic Web Challenge 2027**.

> Status (2 January 2027): live on free plans with no payment card. The page's assistant is the primary interface: it is a published agent network with nine grounded `website_*` actions, and it calls the two partner agent sites (SourceSuite and TargetSuite). A keyless Guided console runs the same operations, and a Proof & limits view shows receipts and downloads the proof report. Live evidence from 2 January 2027 is recorded in [docs/evidence](docs/evidence): five-pack browser run 70 of 70 steps, agent-first browser run 28 of 28 steps, official `check_site.mjs` PASS (28 checks), `check_partner.mjs` OK for all three networks. All data is synthetic and the demo platforms are fictional. Deployment notes are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

![SwitchProof Agent view on the live site](docs/evidence/screenshots-live/agent-home.png)

## Live demo

Live on 2 January 2027, on free plans with no payment card:

- **SwitchProof (React UI + page agent):** `https://loki-msk.github.io/switchproof/` — GitHub Pages, deployed by `.github/workflows/pages.yml` from `main`. Opens on the **Agent** view; tabs switch to **Guided console** and **Proof & limits**. Passes the official Stage 1 page and file check (28 checks).
- **SourceSuite (demo source desk + partner agent site):** `https://switchproof-source.onrender.com/` — Render static site from `desks/source`; read-only. Its agent network is at `https://switchproof-source.onrender.com/sourcesuite-source`.
- **TargetSuite (demo destination desk + partner agent site):** `https://switchproof-target.onrender.com/` — Render static site from `desks/target`; staging and finalisation are confirmed in its own window. Its agent network is at `https://switchproof-target.onrender.com/targetsuite-target`.
- **Optional .NET notary:** `https://switchproof-notary.onrender.com/` — Render free Docker web service from `notary/`; metadata only, stateless.

No account, AI key or payment is needed to run the five-pack demo: the **Guided console** runs every step by itself. The **Agent** view uses the visitor's own AI provider key (bring your own key); without a key its status line says so and the Guided console keeps working. The Render free notary service sleeps when idle, so the first notary request after a quiet period can take up to a minute to wake; the page waits up to 90 seconds and, if the notary is unavailable, reports the failure honestly and keeps a complete local proof whose report says no notary signature is attached. The two static desks and the GitHub Pages site do not sleep.

## What is in this repository

| Area | Purpose |
|---|---|
| `shared/` | Deterministic, domain-neutral engine: canonical JSON, SHA-256, five domain packs, synthetic source batches, validation and receipt logic |
| `desks/source/` | **SourceSuite** — fictional, read-only source platform and partner agent site with published bridge actions for every pack |
| `desks/target/` | **TargetSuite** — fictional destination platform and partner agent site with import rules, staged writes, own-window confirmation and finalisation checks |
| `ui/` | React 19 + TypeScript page (Vite, base `/switchproof/`) plus the page agent: `ui/agent/site-actions.ts` (the nine `website_*` actions, bundled to `ui/public/site-actions.js`), `ui/public/switchproof.hocon` and generated agent files, the copied reference runtime, and `ui/public/site.js` which mounts the chat |
| `notary/` | .NET 10 minimal API (Core, Api, Tests) that optionally signs finalised receipt metadata; Dockerfile for Render |
| `tools/` | Browser evidence drivers (`product-browser-test.mjs` for the Guided console, `agent-site-test.mjs` for the agent-first flow), live notary check, local static server for conformance runs |
| `render.yaml`, `.github/workflows/pages.yml` | Free-tier deployment blueprint for Render and GitHub Pages workflow |
| `docs/` | Architecture and deployment notes; `docs/evidence/` holds recorded live and local check results from the current build, with earlier runs under `docs/evidence/archive-pre-redesign/` |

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

The page has three views that share one browser-local run state (`localStorage["switchproof.console.v1"]`):

1. **Agent (default).** A chat with the page assistant, a run summary beside it, permission switches for the two demo desks, and links to the partner sites. The assistant works only through the nine published `website_*` actions below; the same actions drive the RunSummary panel without a reload.
2. **Guided console (keyless).** The full step-by-step console with buttons: no AI key needed. It calls the same shared operations as the agent.
3. **Proof & limits.** Cards for finalised runs (facts, attestation, Copy digest, Download JSON), how to read a proof report, partner links and how it works.

Either interface runs the same migration:

1. Pick a pack. Reading the desks requires turning on permission for both origins (SourceSuite and TargetSuite). `website_read_desks` refuses before that without contacting either desk.
2. Read the source schema and synthetic batch from SourceSuite and the import rules from TargetSuite. Reads run through the copied agent runtime's `ActionBridgeClient` in a hidden frame on the desk's origin; the two desks are read together. Writes and finalisation open a popup on TargetSuite's own origin.
3. Map the one free-text value the destination does not accept, and exclude defect records only by recording a reason. Dependent records cascade with the parent.
4. Validation runs in the browser against the destination's published rules (types, required fields, lengths, patterns, enums, references, uniqueness, date order) plus pack checks in `shared/checks.js`.
5. Staging opens TargetSuite's own window from the chat's action card (Agent view) or from the console's action card (Guided console). TargetSuite shows the exact batch, stores it in its own origin storage and returns an idempotent receipt with a SHA-256 digest over canonical JSON.
6. The page recomputes the digest and checks the receipt before unlocking approval. Finalisation is marked irreversible: SwitchProof shows its own review dialog naming the exact pack, batch, mapping version, records, exclusions and digests, and only after you confirm there does TargetSuite open its own window for the irreversible confirmation and return its own receipt.
7. Optionally, a consent dialog names the exact receipt metadata fields before contacting the .NET notary. The browser verifies the returned ES256 signature with WebCrypto against the notary's public key, the statement digest and the expected receipt values before attaching the attestation.
8. Download the proof report as JSON from Proof & limits or the Guided console (not from chat). If the notary step was skipped or failed, the report is still complete and says no notary signature is attached.

## Open Agentic Web

Each of the three origins publishes the official agent files and the unchanged reference runtime (copied into `ui/public/runtime/`, `desks/source/runtime/` and `desks/target/runtime/`). The SwitchProof page is the Stage 1 conformant agent site: it mounts the runtime's chat in `#agent-app`, registers its own grounded actions, and lists the two partner agent sites as agent tools.

### SwitchProof network `switchproof`

Source of truth: `ui/public/switchproof.hocon`, built with `build_network.mjs` from `ui/public/agent-manifest.json` into `switchproof.network.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`, `bridge/action-bridge.html` and `bridge/agent-manifest.json`. The front agent is `switchproof_assistant` with one declared model (`alibaba/qwen3.8-flash`) and nine `website_*` actions registered by `ui/agent/site-actions.ts` (bundled to `ui/public/site-actions.js` by `npm run build:actions`, which `npm run build:ui` runs first):

| Action | Effect | What it does |
|---|---|---|
| `website_get_status` | read | Returns a compact status of the current pack: phase, version, mapping and allowed values, exclusions, validation summary, receipts and partner links. Never returns record contents. Call it before every write and pass its `version` as `expectedVersion`. |
| `website_read_desks` | read | Reads the active pack's synthetic batch from SourceSuite and import rules from TargetSuite. Refuses unless both desk permissions are on; nothing is sent before that. |
| `website_select_pack` | write | Switches the active pack; saved work on other packs is kept. |
| `website_set_mapping` | write | Records the visitor's chosen destination value for one unmapped source value; the page validates it against the destination rules. |
| `website_exclude_record` | write | Excludes one record from the plan only with a reason from the visitor (at least 3 non-blank characters, also enforced by the action schema). |
| `website_restore_record` | write | Puts an excluded record back in the plan. |
| `website_stage_import` | write | Stages the verified plan by opening TargetSuite's own window from the runtime's action card; returns the staging receipt and digest. |
| `website_finalise_import` | irreversible | After SwitchProof's review dialog is confirmed, opens TargetSuite's own window for the irreversible confirmation; returns the finalisation receipt. Requires consent, a current verified staged plan and the exact `expectedVersion`. |
| `website_notarise_proof` | irreversible | After SwitchProof's review dialog naming the metadata-only request is confirmed, sends the finalisation receipt metadata to the .NET notary and verifies the ES256 attestation in the browser. |

Safety properties enforced by the page (not left to the model):

- **Version guard.** Every page change bumps `version`. A write or irreversible action with a stale `expectedVersion` is refused before any dialog or partner window opens, and the reply tells the assistant to call `website_get_status` again.
- **Consent and permissions.** Desk reads need both permission switches, which only the visitor can toggle; the notary needs the consent dialog. Declining a dialog or cancelling a partner window sends nothing.
- **Irreversible review.** `website_finalise_import` and `website_notarise_proof` show SwitchProof's own dialog with plain-language terms (pack, batch, mapping version, records going live, exclusions with reasons, digests, metadata fields) and a technical-details block. The assistant is instructed never to ask for confirmation in chat and never to retry a cancellation.
- **Same operations as the console.** Both the React console and the agent actions call `ui/src/lib/console-core.ts`, so chat and buttons follow one set of rules, one activity log and one persisted state.

Partner agent tools and peer policy:

- The assistant lists two partner networks as tools: `sourcesuite_source` → `https://switchproof-source.onrender.com/sourcesuite-source` (label "SourceSuite demo desk") and `targetsuite_target` → `https://switchproof-target.onrender.com/targetsuite-target` (label "TargetSuite demo desk"), with `link_labels` for both. They answer questions about SourceSuite's batches and limits and TargetSuite's published import rules, not about this page's own run.
- `ui/public/agent-manifest.json` names both origins in `allowed_peers`, sets `peer_policy.mode` to `closed`, and sets `linking.imports` to `[]`: the SwitchProof bridge shares no actions, so another agent site calling this network gets grounded answers only and cannot drive the page.
- The two partner desks are agent sites too: SourceSuite serves `describe_source` and `export_batch` (both read-only); TargetSuite serves `get_import_rules` (read), `stage_import` (write) and `finalise_import` (irreversible, confirmed in its own window). Both restrict bridge callers to exact origins: `https://loki-msk.github.io` and the loopback development ports 5173, 4173 and 8080 (`localhost` and `127.0.0.1`).
- `ui/public/site.js` mounts the runtime into the React-rendered `#agent-app` slot; the Agent view stays mounted when you switch tabs, so the conversation is not lost. If the runtime or the visitor's key is missing, the status line says so and the Guided console is unaffected.

## What the proof means, and what it does not

- SourceSuite and TargetSuite are **fictional demo platforms**; every record, customer, attachment, invoice, task and order is **synthetic**.
- TargetSuite returns staging and finalisation receipts. The browser checks that the staged digest, counts, mapping version, pack and batch match its own plan before finalising and before showing the proof.
- The optional notary is a separate .NET 10 service on its own origin. It signs **receipt metadata only**: kind, pack, batch, mapping version, staged digest, finalisation receipt, finalised count, excluded count and console origin. It has no database, receives no record content and cannot see either desk's data. The signature is ECDSA P-256 (ES256) in raw IEEE P1363 format; the key id is the RFC 7638 JWK thumbprint.
- A notary attestation records that the notary saw those metadata values at the stated time. It is **not** a third-party audit, a compliance certificate, or evidence that either platform's data was truthful or complete.
- The proof report downloaded from the page is a **browser-local consistency record** built from the receipts, digests and (when present) attestation; it is not an audit or compliance certificate.
- SwitchProof is **not** an "any migration" product, an ETL suite, a warehouse loader, a continuous sync tool, or an identity-merge product.

## Honest scope and limitations

- **Five packs, synthetic only.** No real helpdesk, CRM, billing, project or store platform is connected. It has five built-in packs (support, CRM, invoicing, projects and tasks, e-commerce catalog): no arbitrary files, schemas or other domains, no editing source records, and no undoing a finalisation from the page.
- **Demo desks are static sites.** Their staged and finalised state lives in each desk's own browser `localStorage` on its own origin. Clearing site data resets them.
- **The assistant is bring-your-own-key.** It needs the visitor's own AI provider key. The key stays in the browser and the visitor's messages, the page status returned by the `website_*` actions and the key go to the AI router or provider they select. Chat sees status, mapping choices, record keys and exclusion reasons, validation summaries and receipts, never record contents, and it cannot download the proof report. No real-provider model call is recorded in this repository's evidence: the official conformance run skipped the real-model request without a key and checked the page and actions with a scripted model, and `tools/agent-site-test.mjs` calls the registered actions through the runtime harness. A real model's wording and tool choices depend on the model and provider chosen.
- **Slow first load is handled honestly.** On a slow connection the first hidden bridge frame on a desk can miss the runtime's 10-second handshake; the read-only desk reads are retried once (only when the runtime reports the bridge unavailable, which means nothing was sent), and the two desks are read together. Writes and irreversible actions are never retried automatically.
- **Free-tier notary sleeps.** The first notary call after about 15 idle minutes can take up to a minute; the page reports an honest failure and keeps the local proof if it cannot be reached in 90 seconds, and offers a retry.
- **Trust boundary.** The proof shows consistency of the receipts, the canonical digests and (when attached) the notary's signature over that metadata. A party that controlled a desk's origin could change that desk's code; the demo does not claim otherwise.
- **Not a legal or compliance product.** No audit, certification, PII handling or production data is claimed. Do not enter real personal data into the demo.

## Stack

- React 19 + TypeScript + Vite page (`ui/`), built to GitHub Pages under `/switchproof/`; esbuild bundles the page agent's actions (`ui/agent/site-actions.ts` → `ui/public/site-actions.js`)
- Plain ES modules for the shared engine and the two static desks (no build step for desks)
- .NET 10 minimal API for the optional notary (Core library, API, xUnit tests, Dockerfile)
- GitHub Pages (page + agent) and Render free tier (two static partner agent sites + one Docker web service for the notary)

## Run locally

```powershell
# From switchproof/
npm ci
npm test                                      # shared engine: 24 tests
dotnet test notary\SwitchProof.Notary.sln     # notary: 64 tests
npm run build:ui                              # bundles ui/agent/site-actions.ts, then builds the React page

# One-time: clone the official toolkit (https://github.com/cognizant-ai-labs/agentic-web)
# and point AGENTIC_WEB at its folder, for example:
#   git clone https://github.com/cognizant-ai-labs/agentic-web C:\tools\agentic-web
#   $env:AGENTIC_WEB = "C:\tools\agentic-web"

# Terminal 1: SourceSuite on http://127.0.0.1:8091/
node "$env:AGENTIC_WEB\skills\agentify-website\scripts\serve_site.mjs" desks\source --port 8091 --host 127.0.0.1
# Terminal 2: TargetSuite on http://127.0.0.1:8092/
node "$env:AGENTIC_WEB\skills\agentify-website\scripts\serve_site.mjs" desks\target --port 8092 --host 127.0.0.1
# Terminal 3: notary on http://127.0.0.1:8093/ (Development profile)
dotnet run --project notary\SwitchProof.Notary.Api --launch-profile http
# Terminal 4: page on http://127.0.0.1:5173/
npm run dev --workspace ui
```

Production builds read `VITE_SOURCE_DESK_URL`, `VITE_TARGET_DESK_URL` and `VITE_NOTARY_URL` at build time and otherwise fall back to the Render hostnames above. Loopback pages default to ports 8091, 8092 and 8093. `ui/agent/site-actions.ts` resolves the same loopback or Render URLs at runtime based on `location`.

Edit agent instructions or metadata in `ui/public/switchproof.hocon` and `ui/public/agent-manifest.json`, then regenerate the network files before building:

```powershell
cd ui\public
node "$env:AGENTIC_WEB\skills\agentify-website\scripts\build_network.mjs" switchproof.hocon --manifest agent-manifest.json --runtime runtime
node "$env:AGENTIC_WEB\skills\agentify-website\scripts\build_network.mjs" switchproof.hocon --manifest agent-manifest.json --runtime runtime --check
```

Verification helpers:

- `node tools\agent-site-test.mjs` — headless Chrome run of the agent-first flow (28 steps: runtime boots and registers nine actions, views, status, refused reads before permissions, mapping/exclusions, review dialogs declined and confirmed, TargetSuite popups, notary attestation, Proof view card, report download, Guided console parity, `#proof` deep link, phone layout, no console errors). Set `UI_URL`, `TARGET_ORIGIN`, `NOTARY_URL`, `AGENT_LABEL`, `AGENT_RESULT`, `AGENT_SCREENSHOT_PREFIX` for live runs;
- `node tools\product-browser-test.mjs` — headless Chrome run through all five packs in the Guided console (set `UI_URL`, `NOTARY_URL`, `TARGET_ORIGIN`, `PRODUCT_NOTARY_MODE=down` for the unreachable-notary path, `CHROME_PATH`/`CDP_PORT`/`PRODUCT_RESULT` as needed);
- `node tools\notary-live-test.mjs` — live notary checks (set `NOTARY_URL`, `NOTARY_RESULT`);
- `node tools\local-site-server.mjs logs\local-site --port 8080` — serves the built page under `/switchproof/` with `Access-Control-Allow-Origin: *` for official conformance checks (copy `ui\dist\*` into `logs\local-site\switchproof` first);
- official checks from the agentic-web toolkit (PowerShell, run from the toolkit root; the partner checks append each network name to its origin folder):

  ```powershell
  $console = "https://loki-msk.github.io/switchproof/"
  $source = "https://switchproof-source.onrender.com/"
  $target = "https://switchproof-target.onrender.com/"
  node conformance\check_site.mjs $console
  node skills\agentify-website\scripts\check_partner.mjs "$($console.TrimEnd('/'))/switchproof" --origin $console
  node skills\agentify-website\scripts\check_partner.mjs "$($source.TrimEnd('/'))/sourcesuite-source" --origin $console
  node skills\agentify-website\scripts\check_partner.mjs "$($target.TrimEnd('/'))/targetsuite-target" --origin $console
  ```

Deployment, hostname fallbacks and live verification commands are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Design notes are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Verification recorded

Evidence files are in `docs/evidence/` (current build, recorded 2 January 2027, synthetic data); the earlier 30–31 December 2026 evidence is kept in `docs/evidence/archive-pre-redesign/`. The live page was built by GitHub Pages from commit `1561934` (later commits on `main` change only the test driver and documentation); the desks and notary deployed from `f138a30`.

Live evidence (public HTTPS endpoints, fresh browser profile, logged out, Chrome 159):

- **official `check_site.mjs` on the live console: PASS, 28 checks** — 26 pass and 2 info (`page.model`: the real-model request is skipped without an Otari key; `page.asks`: the scripted check model did not complete the prerequisite steps, so it saw an error and nothing was sent for the two irreversible actions — the browser drivers below confirm both dialogs and both actions). See `check-site-live-console.json`.
- **agent-first browser run** (`tools/agent-site-test.mjs` against the live console, live TargetSuite and live notary): **28 of 28 steps**, zero console errors. It covers: the runtime boots and registers the nine `website_*` actions matching the manifest; Agent is the default view with the chat mounted and honest status without a key; tabs keep the same chat mounted; `get_status`; `read_desks` refused before permissions and after only one permission, without contacting either desk; `read_desks` reads both desks (3.1 s warm) and reports the unmapped value; `finalise_import` refused before validation passes; `set_mapping` refuses a disallowed destination value and accepts the visitor's choice, surfacing exception `tickets:T-1003`; `exclude_record` refuses a 2-character schema value and a blank reason, records the reason, `restore_record` brings the record back; RunSummary updates live to "Ready to stage"; stale `expectedVersion` refused before any prompt or dialog for `stage_import`, `finalise_import` and `notarise_proof`; the chat action card opens TargetSuite's own window and returns staging receipt `stagedCount: 6`, digest `0117493a…088e64`; the finalise review dialog names the exact terms (pack, batch, mapping version, records going live, exclusions with reasons, staged digest, what happens next), declining sends nothing and confirming opens TargetSuite's window and returns finalisation receipt `d66d9e26…0b6b`; the notary dialog declining sends nothing and confirming posts metadata only (2 notary requests) and the browser verifies the ES256 attestation with production key id `sp-u0DR5…KrU` at `2027-01-02T18:26:48Z`; `select_pack` switches to CRM and back keeping the support proof; the Proof & limits card shows the run's facts and attestation; Download JSON yields `switchproof-proof-support-SUP-001-d66d9e26.json` with matching receipts and metadata-only attestation keys; the Guided console shows the same finalised run; `#proof` deep link survives reload; at 390 px the Agent view has no sideways scrolling; zero console errors. See `agent-site-test-live.json` and `screenshots-live/agent-*.png`.
- **five-pack Guided console browser run** (Chrome 159; console on GitHub Pages, TargetSuite and notary on Render): **70 of 70 steps**, zero console errors — five packs finalised (53 records: 6, 13, 10, 8, 16), five proof reports, ten notary requests, consent and popup cancel paths, and live ES256 attestations verified in the browser and independently in Node; activity log 46 entries (39 ok, 6 cancelled, 1 refused). See `product-browser-test-live.json` and `screenshots-live/product-*.png`.
- **notary live check** (`tools/notary-live-test.mjs` against `https://switchproof-notary.onrender.com`): **11 of 11** — health, public key, attestation, CORS for the console origin, WebCrypto ES256, digest recompute, 64-byte signature encoding, `/api/verify`, tampered count rejected, disallowed origin refused with 403, oversized body rejected with 413; the key id matches the persistent production key. See `notary-live-test-render.txt`.
- **official `check_partner.mjs`**: OK for the console network `switchproof`, for SourceSuite `sourcesuite-source` and for TargetSuite `targetsuite-target` called from the console origin (`https://loki-msk.github.io`). See `check-partner-live-*.txt`.

Local evidence (loopback servers, production build served under `/switchproof/`, fresh browser profiles):

- shared engine tests: 24 passed, 0 failed (`npm test`, `shared-engine-tests.txt`);
- notary tests: 64 passed, 0 failed (`dotnet test notary\SwitchProof.Notary.sln`, `notary-tests.txt`);
- agent-first browser run on the local production build: **28 of 28 steps** (`agent-site-test-local-build.json`);
- five-pack Guided console browser run on the local production build: **70 of 70 steps** (`product-browser-test-chrome-local-build.json`);
- official `check_site.mjs` on the local production build: **PASS, 28 checks** — 25 pass, 1 warn (`site.https`, because the local server is HTTP) and 2 info (`page.model`, `page.asks`) (`check-site-local-build.json`).

The earlier 30–31 December 2026 evidence (pre-redesign console, Edge run, unreachable-notary run, notary development and production-simulation checks, githack findings) is kept unchanged in `docs/evidence/archive-pre-redesign/`. Pinned githack copies were tried as an interim desk host and rejected: in a fresh browser, githack's top-level popup lands on its "External Content Notice" instead of TargetSuite's confirmation window. They are not part of the live demo.

## Cost to run

- **Live demo (judges and visitors):** free. GitHub Pages hosts the page and agent, and Render's free plan hosts the two static partner agent sites and the notary. No payment card was added, the current bill is $0, and no account, AI key or payment is needed to run the keyless Guided console demo.
- **Local development:** free tools only — Node.js, the .NET 10 SDK, a modern browser and the official `agentic-web` toolkit. There are no paid APIs or paid datasets; all records are synthetic.
- **Optional page assistant:** if a visitor chooses to use it, they supply their own AI provider key; the key is sent only to the provider or router selected in the assistant settings.

## License

MIT — see [LICENSE](LICENSE). **Privacy:** [PRIVACY.md](PRIVACY.md). **Contact:** open an issue at https://github.com/loki-msk/switchproof/issues.
