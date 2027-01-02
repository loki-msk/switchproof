# Privacy Policy - SwitchProof

**Last updated:** 2027-01-02

## Who we are

SwitchProof is a solo project built for the Cognizant Open Agentic Web Challenge. It is operated by the project author, not a company. For any privacy question, open an issue at https://github.com/loki-msk/switchproof/issues.

## Summary

SwitchProof is a browser-only migration-proof demo that runs on synthetic data. It has no accounts, no sign-in, no analytics and no SwitchProof server that stores your data. Data leaves your browser only when you approve a permission switch or consent dialog: to the chosen demo desk, to the optional notary, or, only if you use the page assistant with your own AI provider key, to the AI router or provider you select.

## Data the app accesses

| Data | Why it is needed | Where it is processed |
| --- | --- | --- |
| Synthetic demo records (five packs: support, CRM, invoicing, projects and tasks, e-commerce catalog) | To run the migration demo: read source records, stage and finalise mapped records, write a proof report | Read from the SourceSuite demo desk (`https://switchproof-source.onrender.com`) through a hidden action-bridge frame into your browser. Written to TargetSuite (`https://switchproof-target.onrender.com`) browser storage only after you approve SwitchProof's review dialog where one applies and confirm in TargetSuite's own window. Not sent to any SwitchProof server. |
| Page run state: chosen pack, mapping choices, exclusion reasons, staged, verified, approved, finalised and notarisation status, receipts metadata, activity log, view preferences | To keep your place across the Agent view, the Guided console and Proof & limits; to answer the page assistant's grounded status actions; to rebuild the proof report | `localStorage["switchproof.console.v1"]` on the console origin (host `loki-msk.github.io` over HTTPS). It stays in that browser profile. |
| TargetSuite desk state: staged and finalised synthetic batches | So TargetSuite can enforce its own import rules and return staging and finalisation receipts | `localStorage` on the TargetSuite origin (`https://switchproof-target.onrender.com`), written only after you confirm in TargetSuite's own window. |
| Finalisation receipt metadata: `kind`, `packId`, `batchId`, `mappingVersion`, `stagedDigest`, `finalisationReceipt`, `finalisedCount`, `excludedCount`, `consoleOrigin` | Optional notarisation: the notary signs a statement about the finalised batch metadata | Sent to `https://switchproof-notary.onrender.com/api/notarise` only after a consent dialog names the exact origin and fields. The notary is stateless: it signs the statement and returns an attestation, keeps no database and receives no record contents. |
| Optional page assistant (Agent view): your messages, the page status returned by the `website_*` actions, partner desk answers it relays, and the AI provider API key you enter | Only if you choose to use the assistant; the keyless Guided console does not need it | The reference assistant runtime keeps the key in your browser and sends your messages, the page status and the key directly to the AI router or provider you select in AI model settings (the default router is Otari at `api.otari.ai`). The page status contains pack, phase, version, mapping choices, exclusion reasons and record keys, exception keys and reasons, validation summaries, receipt and notary metadata, and partner links; it never contains record contents. The key is not sent to SwitchProof's hosts, the demo desks or the notary. |
| Partner desk requests | When you ask the assistant or the Guided console to read the desks, stage or finalise, and the matching desk permission or confirmation is given | Your browser contacts the desk origins (`https://switchproof-source.onrender.com`, `https://switchproof-target.onrender.com`), loads the desk's hidden action-bridge page on its own origin, or opens TargetSuite's own window with its confirmation UI. SwitchProof's hosts are not involved. |

## How data is used

Only to run the stated demo and show its proof. It is never used for advertising, never sold and never used to build profiles.

## Storage and retention

- Page run state lives in your browser's `localStorage` on the console origin; staged and finalised demo batches live in `localStorage` on TargetSuite's origin. Clearing site data for those origins, or using a private window, removes them.
- The notary keeps no database and no record contents. It only returns a signed attestation.
- The static hosts (GitHub Pages for the page and agent, Render for the demo desks and notary) process standard request logs such as IP address, user agent and time under their own policies. SwitchProof does not collect, export or combine those logs.
- SwitchProof itself sets no cookies and runs no analytics, telemetry or third-party trackers.

## Third parties

- GitHub Pages hosts the page and its agent files: https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Render hosts the two demo desks (partner agent sites) and the notary: https://render.com/privacy
- If you use the page assistant, the AI router or provider you select receives the requests you send. SwitchProof does not control that provider; review its policy before entering a key.

## Your choices and rights

- Cancel any review or consent dialog, or leave a desk permission switch off, to stop the action before anything is sent.
- Do not use the page assistant and do not enter an AI key; the full five-pack demo works in the Guided console without any AI key.
- Clear site data for the console host `loki-msk.github.io` and the two desk hosts `switchproof-source.onrender.com` and `switchproof-target.onrender.com` in your browser to remove local state. Clear or replace the AI provider key in the assistant settings to remove it from the browser.
- For any privacy question, open an issue at https://github.com/loki-msk/switchproof/issues.

## Changes

We may update this policy when the app changes. The "Last updated" date shows the latest revision.

## Contact

Open an issue at https://github.com/loki-msk/switchproof/issues.
