# SwitchProof

**Move your business data. Prove nothing was lost.**

SwitchProof is an independent migration-proof console for moving record-based business data between separate SaaS-style platforms. A source desk owns its data and exposes read-only actions; a destination desk owns its import rules and accepts writes only after a human confirms in its own window; SwitchProof sits between them, asks for consent per origin, maps and validates every record, names every exception, and produces a proof receipt.

Built for the **Cognizant Open Agentic Web Challenge 2027**.

> Status: under active development. This README is updated as commits land.

## What is in this repository

| Area | Purpose |
|---|---|
| `shared/` | Deterministic, domain-neutral engine: canonical JSON, SHA-256, five domain packs, synthetic source data, validation and receipt logic |
| `desks/source/` | **SourceSuite** — a fictional, read-only source platform with published agent actions for every pack |
| `desks/target/` | **TargetSuite** — a fictional destination platform with import rules, staged writes, own-window confirmation and finalisation checks |
| `ui/` | React + TypeScript migration console (Vite), deployed to GitHub Pages |
| `notary/` | .NET 10 minimal API that optionally signs a finalised proof (no database, no ticket content) |
| `deploy/` | Free-tier deployment notes and blueprints |

## Domain packs

The engine is generic. Each pack supplies synthetic records, destination rules and a few extra deterministic checks.

| Pack | Records | Example exceptions surfaced |
|---|---|---|
| Support desk | customers, tickets (comments, attachments) | unmapped status, missing attachment content |
| CRM | owners, companies, contacts, deals | unmapped stage, missing company, disallowed currency |
| Invoicing | customers, tax codes, invoices, invoice lines | unknown tax code, total mismatch, duplicate invoice number |
| Projects & tasks | assignees, projects, tasks | unmapped status, missing assignee, circular dependency |
| E-commerce catalog | categories, products, variants, orders, order lines | duplicate SKU, missing product, unknown SKU, order total mismatch |

## Honest scope

- **Synthetic demo platforms.** SourceSuite and TargetSuite are fictional. Every record, customer, attachment and order is synthetic. No real platform is connected.
- **Not "any migration".** SwitchProof works for record-based moves between platforms that can expose the agent bridge pattern. It is not an ETL suite, a data-warehouse loader, a continuous sync tool or an identity-merge product.
- **Receipts, then signatures.** The browser computes deterministic SHA-256 digests and consistency receipts. The optional .NET notary adds a signed, timestamped attestation over receipt metadata only. It does not claim to have inspected the source or destination databases.
- **No card, no paid tier.** The public demo is designed to run at $0 with no payment method for builders and judges.

## Stack

- React 19 + TypeScript + Vite (console UI)
- Plain ES modules for the shared engine and demo desks (no build step required for the desks)
- .NET 10 minimal API (optional notary)
- GitHub Pages (UI) and Render free tier (desks + notary) — zero-cost deployment

## Local development

Instructions are added as the workspace is built. See `docs/ARCHITECTURE.md` for the design.

## License

MIT — see `LICENSE`.
