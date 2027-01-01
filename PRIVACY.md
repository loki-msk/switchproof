# Privacy Policy - SwitchProof

**Last updated:** 2026-12-31

## Who we are

SwitchProof is a solo project built for the Cognizant Open Agentic Web Challenge. It is operated by the project author, not a company. For any privacy question, open an issue at https://github.com/loki-msk/switchproof/issues.

## Summary

SwitchProof is a browser-only migration-proof demo that runs on synthetic data. It has no accounts, no sign-in, no analytics and no SwitchProof server that stores your data. Data leaves your browser only when you approve a consent dialog: to the chosen demo desk, to the optional notary, or, only if you use the optional assistant with your own AI provider key, to the AI router or provider you select.

## Data the app accesses

| Data | Why it is needed | Where it is processed |
| --- | --- | --- |
| Synthetic demo records (five packs: support, CRM, invoicing, projects and tasks, e-commerce catalog) | To run the migration demo: read source records, stage and finalise mapped records, write a proof report | Read from the SourceSuite static site (`https://switchproof-source.onrender.com`) into your browser; written to TargetSuite (`https://switchproof-target.onrender.com`) browser storage only after you approve the action in TargetSuite's own window. Not sent to any SwitchProof server. |
| Console state: chosen pack, mapping choices, exclusion reasons, staged and verified status, approval flag, notarisation status | To keep your place in the console and let the optional assistant read a status summary | `localStorage["switchproof.console.v1"]` on the console origin (host `loki-msk.github.io` over HTTPS). It stays in that browser profile. |
| Finalisation receipt metadata: `kind`, `packId`, `batchId`, `mappingVersion`, `stagedDigest`, `finalisationReceipt`, `finalisedCount`, `excludedCount`, `consoleOrigin` | Optional notarisation: the notary signs a statement about the finalised batch metadata | Sent to `https://switchproof-notary.onrender.com/api/notarise` only after a consent dialog names the exact origin and fields. The notary is stateless: it signs the statement and returns an attestation, keeps no database and receives no record contents. |
| Optional assistant: your messages, the console status summary and the AI provider API key you enter | Only if you choose to use the assistant; the keyless console does not need it | The reference assistant runtime keeps the key in your browser and sends your messages, the console status summary and the key directly to the AI router or provider you select in AI model settings (the default router is Otari at `api.otari.ai`). The console status summary is built from console state and contains counts, digests, mapping and exclusion summaries and notary status, never record contents. The key is not sent to SwitchProof's hosts, the demo desks or the notary. |

## How data is used

Only to run the stated demo and show its proof. It is never used for advertising, never sold and never used to build profiles.

## Storage and retention

- Console state and the staged or finalised demo batches live in your browser's `localStorage` on the console origin and TargetSuite's origin. Clearing site data for those origins, or using a private window, removes them.
- The notary keeps no database and no record contents. It only returns a signed attestation.
- The static hosts (GitHub Pages for the console, Render for the demo desks and notary) process standard request logs such as IP address, user agent and time under their own policies. SwitchProof does not collect, export or combine those logs.
- SwitchProof itself sets no cookies and runs no analytics, telemetry or third-party trackers.

## Third parties

- GitHub Pages hosts the console: https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Render hosts the two demo desks and the notary: https://render.com/privacy
- If you use the optional assistant, the AI router or provider you select receives the requests you send. SwitchProof does not control that provider; review its policy before entering a key.

## Your choices and rights

- Cancel any consent dialog to stop the action before anything is sent.
- Do not use the optional assistant; the full five-pack demo works without any AI key.
- Clear site data for the console host `loki-msk.github.io` and the two desk hosts `switchproof-source.onrender.com` and `switchproof-target.onrender.com` in your browser to remove local state.
- For any privacy question, open an issue at https://github.com/loki-msk/switchproof/issues.

## Changes

We may update this policy when the app changes. The "Last updated" date shows the latest revision.

## Contact

Open an issue at https://github.com/loki-msk/switchproof/issues.
