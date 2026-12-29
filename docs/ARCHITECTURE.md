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
5. **The keyless path is complete.** No AI key, account or model is needed to run a migration. The optional assistant (BYOK) only reads status and partner schemas.
6. **Deterministic before cryptographic.** The same canonical JSON and SHA-256 functions run in the browser, in the target desk and in tests. The notary signs only the finalised receipt metadata.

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
7. **Notarise (optional)** — the console sends only receipt metadata to the .NET notary and attaches the signed attestation to the proof.

## Failure handling

- Declining a consent card sends nothing.
- Cancelling in TargetSuite's popup leaves state unchanged.
- Idempotency keys make staging and finalisation safe to retry.
- An unknown write outcome (for example, a lost reply) is shown as unknown and the UI offers a safe idempotent retry rather than claiming success.
- If the notary is asleep or unavailable, the proof still works as a local consistency check and clearly says it was not notarised.

## Out of scope

- continuous sync or replication;
- arbitrary binary streams;
- schema design, deduplication or identity merging;
- legal-grade audit claims beyond the stated notary attestation.
