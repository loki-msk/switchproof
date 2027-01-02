# Architecture

SwitchProof is three separate HTTPS origins plus one optional notary service. The SwitchProof page is the primary agent site; the two demo desks are partner agent sites.

```text
┌──────────────────────────┐        ┌──────────────────────────────┐        ┌──────────────────────────┐
│ SourceSuite (origin A)   │        │ SwitchProof (origin B)       │        │ TargetSuite (origin C)   │
│ read-only source desk    │◀──────▶│ Agent view (default)         │───────▶│ destination desk         │
│ describe_source          │ hidden │   switchproof_assistant      │ popup  │ get_import_rules         │
│ export_batch             │ iframe │   nine website_* actions     │ writes │ stage_import             │
│ network sourcesuite-source│       │ Guided console (keyless)     │        │ finalise_import          │
└──────────────────────────┘        │ Proof & limits               │        │ network targetsuite-target│
                                    │ React views + site.js chat   │        └──────────────────────────┘
                                    │ ui/src/lib/console-core.ts   │
                                    └──────────────┬───────────────┘
                                                   │ metadata only (no records, no PII)
                                                   ▼
                                      ┌──────────────────────────┐
                                      │ .NET notary (optional)   │
                                      │ sign / verify receipts   │
                                      └──────────────────────────┘
```

## Design rules

1. **The source owns its data.** SourceSuite exposes read-only actions. It has no write path.
2. **The destination owns its rules.** TargetSuite publishes its import rules per pack and validates staged payloads. Staging and finalising happen in TargetSuite's own popup window, where the visitor confirms.
3. **SwitchProof owns the proof, not the data.** It reads through hidden bridge frames, stages and finalises through popups, and never sends record content to the notary or any SwitchProof server.
4. **Every cross-origin contact needs consent.** The page asks for a permission switch per desk origin and names the origin, action and data before contacting a desk or the notary. Reads refuse before permissions; declining a dialog or cancelling a popup sends nothing.
5. **The agent is the primary interface, not the only one.** The Agent view uses the visitor's own AI provider key (BYOK) and works only through the page's nine grounded `website_*` actions. The keyless Guided console runs the same shared operations and always works without a key.
6. **Safety is enforced by the page, not left to the model.** Every write needs the current page `version` as `expectedVersion`; a stale version is refused before any dialog or partner window opens. Irreversible actions (`finalise_import`, `notarise_proof`) show SwitchProof's own review dialog with plain-language terms and a technical-details block; the assistant is instructed never to ask for confirmation in chat and never to retry a cancellation.
7. **One core, two interfaces.** `ui/src/lib/console-core.ts` holds the framework-free operations and state sync. The React console (via `ui/src/lib/core.ts`) and the agent actions (via `ui/agent/site-actions.ts`) both call it, share `localStorage["switchproof.console.v1"]`, bump `rev` on every change and announce it with a `switchproof:state` window event. Agent writes go to the same activity log as console writes.
8. **Deterministic before cryptographic.** The same canonical JSON and SHA-256 functions run in the browser, in the target desk and in tests. The notary signs only the finalised receipt metadata.

## Views and mounting

`ui/src/App.tsx` renders one shell with three views, all mounted and toggled with `hidden` so the agent chat is never torn down when the visitor switches tabs:

- **Agent** (default, hash `#agent` or none): hero, chat (`#agent-app`, mounted by `ui/public/site.js` top-level await `AssistantMount.start()`), a side panel with permission switches, the live `RunSummary` (Read desks → Map values → Resolve exceptions → Stage on TargetSuite → Finalise → Notarise (optional), records in plan, verified, excluded with reasons, open exceptions, next step), and partner links to both desks.
- **Guided console** (`#console`): the keyless step-by-step console with all original controls and test ids.
- **Proof & limits** (`#proof`): cards per finalised pack (records finalised, mapping version, staged digest, finalisation receipt, notary attestation and key), Copy digest, Download JSON, how to read a proof report, partner links and how it works.

## Agent networks and public files

Each origin is an agent site built with the official agentify-website skill and runtime.

- **SwitchProof (GitHub Pages, base `/switchproof/`)** — `ui/public/agent-manifest.json` and `ui/public/switchproof.hocon` publish network `switchproof` with front agent `switchproof_assistant` (`llm_config.model_name "alibaba/qwen3.8-flash"`, `max_steps: 12`). `build_network.mjs` generates `switchproof.network.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`, `bridge/action-bridge.html` and `bridge/agent-manifest.json`; the expanded instructions stay within the 5,000-character budget. `ui/agent/site-actions.ts`, bundled to `ui/public/site-actions.js` by `npm run build:actions`, registers nine `website_*` actions: `get_status` (read), `read_desks` (read), `select_pack` (write), `set_mapping` (write), `exclude_record` (write), `restore_record` (write), `stage_import` (write), `finalise_import` (irreversible) and `notarise_proof` (irreversible). The manifest lists both desk origins in `allowed_peers`, sets `peer_policy.mode: "closed"` and `linking.imports: []`, so other agent sites calling this network get grounded answers only and cannot drive the page. `ui/public/site.js` owns SwitchProof's review dialogs for its own irreversible actions and throws the refusal before any dialog opens when a page check fails (for example a stale version).
- **SourceSuite** (`desks/source/`) — network `sourcesuite-source`, sharing `describe_source` and `export_batch` (both read-only) with exact `callerOrigins`.
- **TargetSuite** (`desks/target/`) — network `targetsuite-target`, sharing `get_import_rules` (read), `stage_import` (write) and `finalise_import` (irreversible) with exact `callerOrigins`. Writes and finalisation run only in TargetSuite's own popup window.

Partner tool links are declared in `switchproof.hocon` with `link_labels`: `sourcesuite_source` → `https://switchproof-source.onrender.com/sourcesuite-source` and `targetsuite_target` → `https://switchproof-target.onrender.com/targetsuite-target`. The page calls the desks' bridge actions directly through the copied runtime's `ActionBridgeClient`: reads in a hidden frame on the desk origin, writes and finalisation in a popup on the desk origin after the page's own gating (review dialog where required, and the runtime's action-window card in chat). Both desks allow the GitHub Pages origin `https://loki-msk.github.io` and the loopback development ports 5173, 4173 and 8080.

## Domain pack model

A pack is a plain ES module record in `shared/packs.js`:

- metadata (`id`, `name`, `batchId`, descriptions);
- target rules (collections, fields, required fields, enums, references, uniqueness, custom checks);
- the one free-text field that needs a human mapping decision (for example, ticket status);
- a transform that turns the source batch into target collections.

The engine in `shared/engine.js` is pack-agnostic: it builds plans, validates against target rules, collects exceptions, computes digests and builds verification receipts. Pack-specific arithmetic and graph checks live in `shared/checks.js` keyed by check id.

## Three-origin flow

1. **Read source** — `describe_source` and `export_batch(batchId)` from SourceSuite.
2. **Read rules** — `get_import_rules(packId)` from TargetSuite. Both desk reads run together after both permissions are on.
3. **Map & validate** — the visitor resolves any unmapped free-text values; the engine validates every included record and lists exceptions. The visitor may exclude records with a recorded reason.
4. **Stage** — `stage_import` opens TargetSuite's popup; the visitor confirms; TargetSuite stores the staged batch in its own origin storage and returns a receipt.
5. **Verify** — SwitchProof recomputes the digest and compares the staging receipt with its own plan.
6. **Finalise** — `finalise_import` is irreversible: it requires consent, a current verified staged plan and the exact page version, shows SwitchProof's review dialog, and only then opens TargetSuite's popup for the irreversible confirmation.
7. **Notarise (optional)** — after finalisation the visitor may confirm a consent dialog that lists the exact metadata fields. The page posts the statement to the .NET notary, verifies the returned ES256 signature with WebCrypto against the notary's public key, the statement digest and the receipt values it expected, and only then attaches the attestation to the proof. Cancelling sends nothing.

## Failure handling

- Declining a permission switch, consent dialog or review dialog sends nothing; cancelling in TargetSuite's popup leaves state unchanged.
- A write or irreversible action with a stale `expectedVersion` is refused before any dialog or partner window opens; the assistant is told to call `website_get_status` again.
- Idempotency keys make staging and finalisation safe to retry.
- An unknown write outcome (for example, a lost reply) is shown as unknown and the UI offers a safe idempotent retry rather than claiming success.
- A first hidden bridge frame on a slow connection may miss the runtime's 10-second handshake. The runtime then reports the bridge unavailable (and that nothing was sent); the read-only desk reads are retried once and never for writes. The two desks are read together so a slow link does not pay twice.
- If the notary is asleep or unavailable, the page waits up to 90 seconds, then records the failure reason, keeps the complete local proof report and clearly labels it as having no notary signature attached. The visitor can retry the notary without redoing the migration.
- Changing a mapping or exclusion invalidates approval and later step state; the stored finalisation and notarisation stay tied to their receipt until a new finalisation replaces them.
- If the agent runtime fails to load or has no key, the status line says so and the Guided console keeps working.

## Out of scope

- continuous sync or replication;
- arbitrary files, schemas or other domains beyond the five built-in packs;
- editing source records or undoing a finalisation from the page;
- arbitrary binary streams;
- schema design, deduplication or identity merging;
- legal-grade audit claims beyond the stated notary attestation.
