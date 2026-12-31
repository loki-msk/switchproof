# Deployment (zero cost, no payment card)

SwitchProof runs on four free services at three separate HTTPS origins:

| Piece | Host | Origin | Plan |
|---|---|---|---|
| React migration console (`ui/dist`) | GitHub Pages | `https://loki-msk.github.io` (path `/switchproof/`) | Free |
| SourceSuite demo desk (`desks/source`) | Render static site `switchproof-source` | `https://switchproof-source.onrender.com` | Free |
| TargetSuite demo desk (`desks/target`) | Render static site `switchproof-target` | `https://switchproof-target.onrender.com` | Free |
| Optional .NET notary (`notary/`) | Render web service `switchproof-notary` (Docker) | `https://switchproof-notary.onrender.com` | Free |

Nothing here needs a payment method. If a host asks for card details, stop and do not continue.

## Current status (31 December 2026)

The Render Blueprint was applied on 31 December 2026 under the name `switchproof` (sync
`f138a30`); all four pieces are live on free plans with no payment card:

| Piece | State | Verified by |
|---|---|---|
| Console UI | **Live:** `https://loki-msk.github.io/switchproof/` (GitHub Pages, built by Actions) | official `check_site.mjs` PASS (28 checks); `check_partner.mjs` OK; live 70/70 browser run |
| SourceSuite | **Live:** `https://switchproof-source.onrender.com/` (Render static site) | `check_partner.mjs` OK from the console origin; read steps of the live run |
| TargetSuite | **Live:** `https://switchproof-target.onrender.com/` (Render static site) | `check_partner.mjs` OK from the console origin; stage and finalise popups in the live run |
| Notary | **Live:** `https://switchproof-notary.onrender.com/` (Render Docker web service, free plan) | `tools/notary-live-test.mjs` 11/11; live ES256 attestations verified in the browser and independently in Node |

Recorded evidence is in `docs/evidence/` (`product-browser-test-live.json`,
`notary-live-test-render.txt`, `check-partner-live-*.txt`, `check-site-live-console.json`,
`screenshots-live/`). The console was built from `770e34e` and the Render services from
`f138a30`; the UI, engine and desk files are identical in both commits.

Pinned githack copies (`raw.githack.com` for SourceSuite, `rawcdn.githack.com` for
TargetSuite) were tried as an interim host before Render was live and rejected: githack
serves hidden iframe reads, but a browser popup in a fresh profile lands on githack's
"External Content Notice" page instead of TargetSuite's own confirmation window. That
breaks the write and finalisation steps, so githack is not used for the live demo.

Re-run the verification commands in section 4 after any change to the deployed files.

## 1. GitHub Pages (console UI)

The workflow `.github/workflows/pages.yml` runs on pushes to `main` that touch `ui/`,
`shared/`, the lockfile or the workflow itself, and can be started by hand.

1. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   (API equivalent: `PUT /repos/loki-msk/switchproof/pages` with `{"build_type":"workflow"}`.)
2. Run the workflow (push, or **Actions → Deploy SwitchProof console to GitHub Pages → Run workflow**).
3. The site is published at `https://loki-msk.github.io/switchproof/`.

The workflow builds with:

- `VITE_SOURCE_DESK_URL=https://switchproof-source.onrender.com/`
- `VITE_TARGET_DESK_URL=https://switchproof-target.onrender.com/`
- `VITE_NOTARY_URL=https://switchproof-notary.onrender.com/`

If Render assigns different hostnames (service names are unique across Render), update
those three values in the workflow and the fallback URLs in `ui/src/lib/peers.ts`, then
push to `main` so Pages rebuilds. Also update `SWITCHPROOF_ALLOWED_ORIGINS` on the notary
if the console origin ever changes from `https://loki-msk.github.io`.

## 2. Render Blueprint (desks + notary)

`render.yaml` at the repository root defines the three free services in the `singapore`
region. The two desks are static sites; the notary is a Docker web service built from
`notary/Dockerfile` (ASP.NET Core 10, listening on Render's `PORT`).

1. Generate the persistent notary key locally (once). The file is gitignored and must
   never be committed or pasted anywhere public:

   ```powershell
   node -e "const { webcrypto } = require('node:crypto'); const fs = require('fs'); (async () => { const kp = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); const pkcs8 = await webcrypto.subtle.exportKey('pkcs8', kp.privateKey); fs.writeFileSync('logs/notary-prod-key.b64', Buffer.from(pkcs8).toString('base64'), 'utf8'); console.log('key written'); })();"
   ```

2. In Render: **New + → Blueprint → connect `loki-msk/switchproof`** and apply (or open
   `https://render.com/deploy?repo=https://github.com/loki-msk/switchproof` while logged in).
   The Blueprint needs a unique name in the workspace (the one used here is `switchproof`).
   Render reads `render.yaml` and creates:
   - `switchproof-notary` (web, Docker, free) with `healthCheckPath: /api/health`;
   - `switchproof-source` (static site, root `desks/source`);
   - `switchproof-target` (static site, root `desks/target`).

3. When Render asks for the value of `SWITCHPROOF_NOTARY_PRIVATE_KEY` (it is `sync: false`,
   so no value lives in the repository), paste the single line from
   `logs/notary-prod-key.b64`. `SWITCHPROOF_ALLOWED_ORIGINS` is preset to
   `https://loki-msk.github.io` in `render.yaml`.

4. Both static sites send `Access-Control-Allow-Origin: *` (set in `render.yaml` headers).
   No desk hostname is hardcoded in the desks themselves; the console origins allowed to
   call their bridge actions are listed in `desks/source/bridge/bridge-actions.js` and
   `desks/target/bridge/bridge-actions.js` (`https://loki-msk.github.io` plus loopback
   development ports).

## 3. How the notary behaves in production

- `ASPNETCORE_ENVIRONMENT=Production` is set in the Docker image. Without
  `SWITCHPROOF_NOTARY_PRIVATE_KEY` the API refuses to start, so an ephemeral development
  key can never serve public traffic.
- The service listens on `PORT` when the host sets it (`Program.cs`), otherwise on the
  ASP.NET Core default port.
- It has no database and no record storage. It accepts only the typed finalisation
  statement (pack, batch, mapping version, digests, counts, console origin), capped at
  16 KiB, and returns an ES256 signature that the browser verifies before attaching it.
- Render free web services sleep after about 15 minutes idle. The first notary request may
  take up to a minute to wake; the console waits up to 90 seconds and, if the notary still
  fails, keeps the complete local proof report and labels it "no notary signature attached".
- Desks and the UI are static files and do not sleep.

## 4. Verify the deployment

Run from `switchproof/` after all services are live:

```powershell
# Notary: health, CORS, attestation, WebCrypto verification, tamper and size checks
$env:NOTARY_URL = "https://switchproof-notary.onrender.com"; node tools/notary-live-test.mjs

# Official Stage 1 conformance (files + page) for the console, the agent site.
# The two desks are partner sites without a chat mount: check them with check_partner below.
node C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\conformance\check_site.mjs https://loki-msk.github.io/switchproof/

# What other agent sites get when they call each network
$skill = "C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\skills\agentify-website\scripts\check_partner.mjs"
node $skill https://loki-msk.github.io/switchproof/switchproof
node $skill https://switchproof-source.onrender.com/sourcesuite-source --origin https://loki-msk.github.io
node $skill https://switchproof-target.onrender.com/targetsuite-target --origin https://loki-msk.github.io
```

For a full browser run against the live origins:

```powershell
$env:UI_URL = "https://loki-msk.github.io/switchproof/"
$env:NOTARY_URL = "https://switchproof-notary.onrender.com"
$env:TARGET_ORIGIN = "https://switchproof-target.onrender.com"
$env:PRODUCT_LABEL = "live"
node tools/product-browser-test.mjs
```

## 5. If a hostname differs

Render service names are global, so `switchproof-notary`, `switchproof-source` or
`switchproof-target` may already be taken. If Render assigns a different hostname:

1. Update `VITE_SOURCE_DESK_URL`, `VITE_TARGET_DESK_URL`, `VITE_NOTARY_URL` in
   `.github/workflows/pages.yml` and the fallbacks in `ui/src/lib/peers.ts`.
2. Update `SWITCHPROOF_ALLOWED_ORIGINS` on the notary service if the console origin changes
   (it is `https://loki-msk.github.io`, which does not depend on the desk or notary names).
3. Commit, push and let Pages rebuild.

## 6. Local equivalents

```powershell
# Desks (static, with Access-Control-Allow-Origin on public files)
node C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\skills\agentify-website\scripts\serve_site.mjs desks\source --port 8091 --host 127.0.0.1
node C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\skills\agentify-website\scripts\serve_site.mjs desks\target --port 8092 --host 127.0.0.1

# Notary (Development profile, ephemeral key unless SWITCHPROOF_NOTARY_PRIVATE_KEY is set)
dotnet run --project notary\SwitchProof.Notary.Api --launch-profile http

# Console (Vite dev server on http://127.0.0.1:5173/, peers default to 8091/8092/8093)
npm run dev --workspace ui

# Production build served under /switchproof/ for official conformance checks
npm run build --workspace ui
# copy ui\dist to logs\local-site\switchproof\, then:
node tools\local-site-server.mjs logs\local-site --port 8080 --host 127.0.0.1
node C:\Users\lokes\AppData\Local\Temp\opencode\agentic-web\conformance\check_site.mjs http://127.0.0.1:8080/switchproof/ --local-site
```
