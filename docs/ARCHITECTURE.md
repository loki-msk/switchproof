# Architecture

SwitchProof is three separate HTTPS origins plus one optional notary service.

```text
┌─────────────────────────┐        ┌─────────────────────────┐        ┌─────────────────────────┐
│ SourceSuite (origin A)  │        │ SwitchProof (origin B)  │        │ TargetSuite (origin C)  │
│ read-only source desk   │◀──────▶│ React console           │───────▶│ destination desk        │
│ describe_source         │ hidden │ consent, map, validate  │ popup  │ get_import_rules        │
│ export_batch            │ iframe │ digest, verify, report  │ writes │ stage_import            │
└─────────────────────────┘        └─────────────────────────┘        │ finalise_import         │
                                                                      └─────────────────────────┘
                                             │
                                             │ metadata only (no records, no PII)
                                             ▼
                                  ┌─────────────────────────┐
                                  │ .NET notary (optional)  │
                                  │ sign / verify receipts  │
                                  └─────────────────────────┘
```

## Design rules

1. **The source owns its data.** SourceSuite exposes read-only actions. It has no write path.
2. **The destination owns its rules.** TargetSuite publishes its import rules per pack and validates staged payloads. Staging and finalising happen in TargetSuite's own popup window, where the visitor confirms.
3. **SwitchProof owns the proof, not the data.** It reads through hidden bridge frames, stages and finalises through popups, and never sends record content to the notary or any SwitchProof server.
4. **Every cross-origin contact needs consent.** The console shows a consent card naming the origin, actions and data sent before any contact.
5. **The keyless path is complete.** No AI key, account or model is needed to run a migration. The optional assistant (BYOK) is a read-only extra: it reads this page's console status through one `website_*` action and cannot change anything or contact a desk or the notary.
6. **Deterministic before cryptographic.** The same canonical JSON and SHA-256 functions run in the browser, in the target desk and in tests. The notary signs only the finalised receipt metadata.
7. **The assistant is optional and separable.** `site.js` boots the agent runtime into the React-rendered `#agent-app` slots after the page mounts. If the runtime or the visitor's key is missing, the console works unchanged.

## Agent networks and public files

Each origin is an agent site built with the official agentify-website skill and runtime.

- **Console (GitHub Pages, base `/switchproof/`)** — `ui/public/agent-manifest.json` lists network `switchproof` with front agent `switchproof_assistant` and action `get_console_status`. `switchproof.hocon` is the source of truth; `build_network.mjs` generates `switchproof.network.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`, `bridge/action-bridge.html` and `bridge/agent-manifest.json`. `site-actions.js` registers the single read action, which summarises the console's `localStorage` state per pack (counts, digests, mapping choices, exclusion reasons and notary status, never record contents). The network calls no partner from chat (`allowed_peers: []`) and its bridge shares no actions, so other agent sites that call it get grounded answers that point visitors to the console.
- **SourceSuite** (`desks/source/`) — network `sourcesuite-source`, sharing `describe_source` and `export_batch` (both read-only) with exact `callerOrigins`.
- **TargetSuite** (`desks/target/`) — network `targetsuite-target`, sharing `get_import_rules` (read), `stage_import` (write) and `finalise_import` (irreversible) with exact `callerOrigins`. Writes and finalisation run only in TargetSuite's own popup window.

The console calls the desks' bridge actions directly through the copied runtime's `ActionBridgeClient`: reads in a hidden frame on the desk origin, writes and finalisation in a popup on the desk origin after the console's own window prompt. Both desks allow the GitHub Pages origin `https://loki-msk.github.io` and the loopback development ports 5173, 4173 and 8080.

## Domain pack model

A pack is a plain ES module record in `shared/packs.js`:

- metadata (`id`, `name`, `batchId`, descriptions);
- target rules (collections, fields, required fields, enums, references, uniqueness, custom checks);
- the one free-text field that needs a human mapping decision (for example, ticket status);
- a transform that turns the source batch into target collections.

The engine in `shared/engine.js` is pack-agnostic: it builds plans, validates against target rules, collects exceptions, computes digests and builds verification receipts. Pack-specific arithmetic and graph checks live in `shared/checks.js` keyed by check id.

## Three-origin flow

1. **Read source** — `describe_source` and `export_batch(batchId)` from SourceSuite.
2. **Read rules** — `get_import_rules(packId)` from TargetSuite.
3. **Map & validate** — the visitor resolves any unmapped free-text values; the engine validates every included record and lists exceptions. The visitor may exclude records with a recorded reason.
4. **Stage** — `stage_import` opens TargetSuite's popup; the visitor confirms; TargetSuite stores the staged batch in its own origin storage and returns a receipt.
5. **Verify** — SwitchProof recomputes the digest and compares the staging receipt with its own plan.
6. **Finalise** — `finalise_import` requires a passing verification receipt and opens TargetSuite's popup for an irreversible confirmation.
7. **Notarise (optional)** — after finalisation the visitor may confirm a consent dialog that lists the exact metadata fields. The console posts the statement to the .NET notary, verifies the returned ES256 signature with WebCrypto against the notary's public key, the statement digest and the receipt values it expected, and only then attaches the attestation to the proof. Cancelling sends nothing.

## Failure handling

- Declining a consent card sends nothing.
- Cancelling in TargetSuite's popup leaves state unchanged.
- Idempotency keys make staging and finalisation safe to retry.
- An unknown write outcome (for example, a lost reply) is shown as unknown and the UI offers a safe idempotent retry rather than claiming success.
- If the notary is asleep or unavailable, the console waits up to 90 seconds, then records the failure reason, keeps the complete local proof report and clearly labels it as having no notary signature attached. The visitor can retry the notary without redoing the migration.
- Changing a mapping or exclusion invalidates approval and later step state; the stored finalisation and notarisation stay tied to their receipt until a new finalisation replaces them.
- If the optional assistant fails to load or has no key, the status line says so and the console keeps working.

## Out of scope

- continuous sync or replication;
- arbitrary binary streams;
- schema design, deduplication or identity merging;
- legal-grade audit claims beyond the stated notary attestation.
