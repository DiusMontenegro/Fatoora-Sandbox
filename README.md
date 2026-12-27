# Fatoora Sandbox | Saudi B2B e-invoicing

[![CI](https://github.com/DiusMontenegro/Fatoora-Sandbox/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DiusMontenegro/Fatoora-Sandbox/actions/workflows/ci.yml?query=branch%3Amain)

## [Live Demo](https://fatoora-demo.montenegrodiussantos1.workers.dev/)

**Public demo — read-only.** It contains synthetic records for portfolio review; invoice generation and production operations are disabled.

**What should a finance system do if ZATCA receives an invoice but the response never arrives?** Issuing a replacement can create a duplicate. This project records the invoice before sending it, pauses issuance when the outcome is uncertain, and lets an operator inspect the evidence without rewriting history.

**الفوترة الإلكترونية في السعودية** · تجربة لفواتير الشركات باستخدام بيانات افتراضية في بيئة الاختبار، وليست نظامًا معتمدًا للإنتاج.

[Watch the 60-second demo](docs/demo/walkthrough.mp4) · [Run locally](#run-locally-without-neon-or-zatca) · [Architecture](#how-it-works) · [Acceptance matrix](docs/t09-audit.md) · [Deployment checklist](docs/deployment-readiness.md)

**Scope:** One synthetic Saudi seller, standard B2B invoices (388 / 0100000), SAR totals, 15% VAT and Riyadh timestamps. This is a portfolio project, **not a production-certified ZATCA solution**. No real taxpayer data or legally effective invoices.

## What the evidence shows

| Evidence | Result | Boundary |
| --- | --- | --- |
| [ZATCA Integration Sandbox](docs/t09-audit.md) | One retained clearance returned HTTP 200, CLEARED and PASS with no warnings or errors. The original and stamped invoice identifiers and hashes matched. | Historical sandbox transaction with synthetic data. No production clearance or certificate trust verification. |
| [Recovery walkthrough](tests/e2e/fatoora-t09.spec.ts) | Ten invoices, nine simulated clearances and one deliberate rejection. Invoice 4 links to rejected invoice 3. The ledger survives a database and worker restart. | Real handlers and disposable PostgreSQL; device authorization and outbound clearance are simulated. |
| [Hosted CI for `ff728150`](https://github.com/DiusMontenegro/Fatoora-Sandbox/actions/runs/51104901927) | 297 checks passed: 35 guardrail, 219 Vitest, 5 pytest and 38 Playwright. Docker outage/recovery and exact-image security checks passed. | Ubuntu push run, not an image export or deployment. Separate Windows and Ubuntu checks covered [42 visual comparisons](STATUS.md). |

## Dashboard

The [recording](docs/demo/walkthrough.mp4) and screenshots show **simulated clearance, stamp and QR data**. Look for the gap between issued and cleared amounts: the rejected invoice still counts toward issued value. Download the MP4 if GitHub does not preview it.

![Desktop dashboard showing ten synthetic invoices, nine simulated clearances and an intact chain](docs/demo/dashboard.png)

<details>
<summary>Mobile view: inspect invoice 10, its previous hash, VAT and QR code</summary>

![Mobile invoice details for a synthetic SAR 8,625 invoice with a simulated QR code](docs/demo/mobile.png)

</details>

## How it works

```mermaid
flowchart LR
  UI[Next.js dashboard] -->|empty POST + UUID key| API[Node route and service]
  API -->|new key| TX[Lock and verify history]
  TX --> XML[Generate UBL 2.1 and hash]
  XML -->|commit invoice and head| DB[(PostgreSQL)]
  API -->|once after commit when enabled| Z[ZATCA Integration Sandbox]
  Z -->|response or timeout| API
  API -->|conditional outcome| DB
  UI -->|history and chain GET| R[Read models and QR checks]
  R --> DB
  H[Health GET] --> DB
  H --> P[Local Python ping]
```

Next.js 16 App Router, React 19, strict TypeScript, Node 22, libxml2-wasm, pg, PostgreSQL 16 and qrcode.react. Python 3.12 is a bounded health worker, not an invoicing service. Docker packages the standalone server. Vitest, pytest, Playwright and axe exercise the boundaries.

### Engineering decisions

- **Keep the network outside the transaction.** The [repository](src/server/fatoora/repository.ts) commits the invoice and counter together. The [service](src/server/fatoora/service.ts) dispatches once, so a slow clearance does not hold the admission lock.
- **Fail closed on a broken chain.** Server verification runs inside admission, not just in the dashboard. This trades longer lock time as history grows for a check of every prior record, including rejections. [Measured cost](docs/t09-audit.md#what-the-measurements-include).
- **Keep tax calculations reproducible.** [Domain rules](src/domain/fatoora/invoice.ts) use integer halalas. Three units at SAR 2,500 yield SAR 7,500 net, SAR 1,125 VAT and **SAR 8,625 payable**.

### Invoice lifecycle

1. The browser supplies only a random UUID v4 `Idempotency-Key` and an empty body. The server checks exact origin, looks up replays and verifies device authorization. No caller-selected endpoint, seller, buyer or XML.
2. Admission locks the device heads and checks all published chains, including retired devices. New content is saved as PENDING. Invalid input or a failed integrity check consumes no counter and sends nothing.
3. After commit, send once to the pinned sandbox. CLEARED requires a consistent validation result and matching stamped UUID and digest, not just HTTP 200. An explicit REJECTED still consumes the counter and contributes its hash to the next invoice.
4. Timeout, interruption or ambiguous reply means UNKNOWN. A stale PENDING is checked after 60 seconds on replay/admission, **not** by history GET. Active work blocks distinct requests (409); the shared rolling limit of 100 includes rejections (429). A new key is not a retry.
5. Preserve evidence and pause. An authorized operator must establish a definitive result before using the repository reconciliation operation on UNKNOWN. No public reset, automatic retry or reconciliation endpoint. Never edit issued rows or change device ID to bypass a hold. If unresolved, keep history and escalate for approved retirement.
6. Expand rows to compare the previous invoice hash (PIH) with the preceding invoice's hash. **Inspect QR** compares seller, VAT ID, timestamp, total, VAT and digest. **Verify chain** recomputes stored content and links, **not** clearance or certificate trust. Totals describe the displayed page.

### Operator response to an integrity hold

For a mismatch (`409 CHAIN_BROKEN`) or an unavailable admission check (`503 CHAIN_UNAVAILABLE`), no new invoice is reserved or submitted. Existing request keys can still return their recorded results. A generic 503 is different: the submission may already have happened. Never retry an uncertain invoice with a fresh key.

1. Keep generation off. Record the first reported ICV, time and affected environment. Preserve a protected database snapshot and sanitized diagnostic evidence. History, QR inspection and **Verify chain** remain available; refreshing is not a repair.
2. Check database reachability, the configured branch, migration checksum and all published device histories against trusted evidence. Escalate any inconsistency to the operator responsible for data recovery. Do not edit invoices, reseed the head, delete rejected rows, change devices to bypass the hold or automatically replay submissions.
3. After an authorized recovery or confirmed transient outage, run **Verify chain** again. Require a successful result and resolve any independent pending or unknown hold before considering re-enablement. A successful check is not permission for a live submission.

Checking every published invoice costs more as history grows and holds admission locks longer. Concurrent attempts can receive 409. The control detects inconsistencies; it cannot authenticate a database rewritten consistently by a privileged owner.

## Run locally without Neon or ZATCA

**Expected first screen:** an empty ledger. This path deliberately disables clearance. To see populated history without credentials, watch the demo or run the [isolated workflow test](#verification-and-limits) after setup.

Use a full Git checkout, **Node 22.18+ within 22.x** (not 24), npm, uv, Python 3.12 and Docker Desktop in Linux-container mode with Compose v2. Windows tests use Git for Windows OpenSSL. Start Docker. Use a fresh PowerShell with no database, port, NODE_ENV, Docker or Compose overrides. No environment file is needed for this path.

```powershell
node --version
npm ci --no-audit --no-fund
uv sync --project python-workers --locked --dev --python 3.12
npm exec --offline -- playwright install chromium
docker compose --env-file docker-local.example -f docker-compose.yml up -d --wait db
$env:DATABASE_URL_UNPOOLED = 'postgresql://app:app@127.0.0.1:5432/app'
try { node scripts/fatoora-migrate.mjs --local } finally { Remove-Item Env:DATABASE_URL_UNPOOLED }
# Continue only after "Applied" or "Already applied".
npm run dev:local
```

Open [the dashboard](http://127.0.0.1:10000/). Check [health](http://127.0.0.1:10000/api/health), [history](http://127.0.0.1:10000/api/invoices) and [chain](http://127.0.0.1:10000/api/chain/verify): all should return 200. A fresh database has no invoices. **Generation is offline** even if a local environment file enables it. The dashboard labels the demo read-only and disables generation. Use the walkthrough or the isolated test below for issuance. Stop Next with Ctrl+C before running gates (test ports 10010 and 10011). Stop the database with `docker compose --env-file docker-local.example stop db`; keep the volume.

### Avoid the localhost mismatch

| Symptom | Diagnosis and action |
|---|---|
| Health 200 but history and chain 503 | Health runs SELECT 1, not a schema check. Apply the **local** migration above to the Compose database. Neither setup nor disposable tests migrate this volume. |
| Empty history instead of existing records | `dev:local` overrides both URLs with host loopback on 5432. `npm run dev` loads Next environment files and may use Neon. Do not seed, reset or resubmit to make them match. |
| Generation 403 despite working GETs | `http://localhost:10000` and `http://127.0.0.1:10000` are different origins. Use the exact configured scheme, host and port, no trailing slash. Do not broaden the allowlist. |
| Container cannot reach DB | Loopback inside a container is the container itself. Local Docker smoke uses the isolated network alias `db:5432`; Compose starts **only PostgreSQL**. Render uses pooled Neon, not either local address. |

## Configuration and secrets

For deliberate integration only, create a regular ignored `.env` from [.env.example](.env.example) without overwriting existing settings. Verify `git check-ignore .env`. Keep only this env file. Process variables take precedence in Next. **Check generation settings before starting plain dev**; use `npm run dev -- --hostname 127.0.0.1` only when the target is intended. Never put secrets in public variables, logs, screenshots or images.

| Variable | Contract |
|---|---|
| `DATABASE_URL` | Runtime pooled [Neon](https://neon.com/docs/connect/connect-from-any-app) URL, first host label ending in `-pooler`, percent-encoded credentials and only `?sslmode=verify-full`. |
| `DATABASE_URL_UNPOOLED` | Direct connection for the same development branch/database. Operator tooling only, not Render runtime. |
| `PORT` | 10000 default. Local wrapper fixes it; container binds 0.0.0.0 on the supplied port. |
| `FATOORA_OFFLINE`, `FATOORA_ENABLE_GENERATION` | Set 1 and 0 respectively for review. Offline takes precedence. Live sandbox generation requires explicit approval, enablement 1 and offline 0 or unset. |
| `FATOORA_REQUIRE_INGRESS` | Omit locally. On Render require `1`, offline `1` and generation `0`. Any value, including blank, or a Render runtime marker selects protected mode. Invalid settings return 503, never local fallback. |
| `FATOORA_INGRESS_SECRET` | Required on both Worker and protected origin: 32 random bytes as 64 lowercase hex characters, in secret stores only. Leave unset locally. See [traffic controls](docs/deployment-readiness.md#3-public-traffic-and-abuse-controls). |
| `ORIGIN` (Worker only) | Exact HTTPS Render host pinned in the [Worker](edge/worker.ts) and [configuration](edge/wrangler.json). Verify ownership before provisioning. |
| `FATOORA_ORIGIN` | Exact trusted HTTPS origin; HTTP only on loopback. |
| `FATOORA_DEVICE_ID`, `FATOORA_DEVICE_DIRECTORY` | One stable UUID v4 across replicas and absolute protected directory of separately onboarded demo records. Never reuse the spike device. |
| `ZATCA_CSID`, `ZATCA_SECRET`, `ZATCA_PRIVATE_KEY_BASE64` | Leave blank. Environment credentials are not trusted. Device material must stay outside Git. |
| `DAILY_INVOICE_LIMIT`, `ZATCA_TIMEOUT_MS` | Example values only. Code fixes admission at 100 per rolling 24 hours and clearance at 10 seconds. |

`npm run setup` is an alternative bootstrap requiring a valid Neon **pair shape** in the file. It installs locks, starts Compose and runs Local without probing Neon. Still apply the local migration above. `npm run db:check` explicitly probes both Neon endpoints read-only. Only after separate branch and rollback approval use `node scripts/fatoora-migrate.mjs --approved-neon-endpoint HOST` with the confirmed direct host. Rerun the same target to verify the checksum after an uncertain commit. Never use production data.

## Requirements to code

| Reference | Implementation |
|---|---|
| [Developer Portal manual](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf) · onboarding and API V2 | [Operator CLI](scripts/fatoora-onboard.mjs), [device binding](src/server/fatoora/onboarding.ts), [endpoint policy](src/server/fatoora/config.ts) |
| [XML implementation standard v1.2](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf) · 388, 0100000, SAR and VAT | [Validation](src/domain/fatoora/invoice.ts), [UBL builder](src/server/fatoora/xml.ts) |
| [Security features](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/Security-Requirements.aspx) · exclusions, C14N 1.1, SHA-256, TLV | [Hash](src/server/fatoora/xml.ts), [QR](src/server/fatoora/qr.ts) |
| [Technical guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf) · rejected documents and continuity | [Clearance](src/server/fatoora/clearance.ts), [transactions](src/server/fatoora/repository.ts), [constraints](migrations/001_fatoora.sql) |

## Verification and limits

Stop the dev server first. Use the same clean shell and local Docker engine as above. On Ubuntu 24.04, follow the [Linux font setup and review procedure](docs/runbooks/visual-review.md#7-linux-visual-tests). Each platform compares six fixture images and 15 owner-approved dashboard images. Verification never writes reference images.

```powershell
npm exec --offline -- playwright test tests/e2e/fatoora-t09.spec.ts
npm run local:gate
```

Set `FATOORA_TEST_POSTGRES=1` for a standalone database test run. Local and Release set it automatically. In this mode Vitest runs files sequentially so disposable PostgreSQL containers do not compete during startup. Concurrent requests inside each test still run in parallel.

The focused test routes real dashboard requests over private IPC to Node handlers and restarts both the worker and disposable PostgreSQL. It replaces device authorization and outbound transport, not invoice construction, storage, QR or verification. This is **not** proof of live HTTP clearance. See the [matrix](docs/t09-audit.md) for timings, acceptance and gaps. Local includes the full browser suite and Docker outage/recovery. Release adds pinned Trivy 0.77.0 and dependency checks; run `npm run verify -- release` with explicit loopback database URLs and offline generation, not live credentials. Never regenerate baselines during verification.

Public synthetic records only. No login, tenant isolation, real taxpayer intake, B2C, production signing, signature/trust-chain validation or certification. Origin checks are not user authentication. Missing QR fails demo acceptance even if clearance is confirmed. Full-history verification scales with history; local timings are not a hosted SLA.

## Deployment and rollback — approval required

Start with the [deployment readiness checklist](docs/deployment-readiness.md). Read-only mode now refuses generation before database access, even for a known request key. Still deny generation at ingress and use a role without write privileges. The [application limits](src/server/fatoora/admission.ts) are process-local, not distributed abuse protection. Temporary HTTP 429 responses include `Retry-After`; the 100-invoice rolling quota is separate.

1. Review [audit evidence and limitations](docs/t09-audit.md). Require all tickets DONE, approved visual references, passing Local and Release gates, release traceability, a reviewed exact commit and successful manual CI export. Follow the [promotion runbook](docs/runbooks/image-promotion.md) to verify archive, image ID and registry config. A local image ID is **not** a registry digest.
2. Confirm the dedicated synthetic database and rollback compatibility. Pin the verified digest and read-only registry credential name on a reviewed deployment branch of [render.yaml](render.yaml). Use one Free Ohio image service, Auto Sync off, manual approval and only the pooled reader URL. No device credentials or generation in this deployment.
3. After separate provider approval, verify direct-origin denial and bounded health before opening the matching Free Worker. Share only the Worker URL. Restore a tested Worker/image/secret combination or withdraw both services. Do not remove ingress checks to recover availability. Local tests use simulated clearance and loopback transport, not hosted acceptance.
4. On failure disable generation, preserve pending evidence, obtain rollback approval, restore the prior compatible digest and manually sync. Recheck digest and reads. Keep the additive schema and issued history. Never drop a volume, rewind a counter or replay an uncertain POST.
