# Fatoora Sandbox
Saudi B2B e-invoicing portfolio starter • MAHORAGA 4.1 • Neon • Docker • public demo

**Start here.** This is the project before T01. The health endpoint and design fixture exist. The dashboard at / arrives in T08. The sandbox credentials, issuer, migrations and clearance API are ticket deliverables.

## 1. Prepare once
1. Extract the whole folder, including hidden files. Open this folder in VS Code and run `git init`. Use a full local Git history and set your own Git identity. Do not publish yet.
2. Copy .env.example to .env. In Neon Connect select a dedicated development branch. Copy the pooled URL into DATABASE_URL and the connection with pooling off into DATABASE_URL_UNPOOLED. Keep the same database. Replace everything from the question mark onward in each URL with `?sslmode=verify-full`. Keep percent-encoded credentials. Leave ZATCA values blank. No third URL, Clerk or LLM key.
3. Start Docker Desktop on Linux containers **before setup**. Use Node 22.18 or newer within 22.x, npm, Git, uv and Docker Compose v2. Allow ports 5432, 10000 and 10010. Keep shell database overrides unset.
4. Review PRD.md, ARCHITECTURE.md, DESIGN.md and STATUS.md. If acceptable, use the prompt below. The initial commit is required for the recovery journal.

## 2. Paste into Astra in VS Code
```text
I approve the supplied Fatoora Rev 3 plan for setup only. Read AGENTS.md and README.md. Complete setup, then stop before T01. Check prerequisites and Git identity. Never display .env, database URLs or secrets. Verify git check-ignore .env and review staged paths and the secret scan. In this new dedicated repo only, record plan approval in STATUS.md and create the initial local commit of reviewed starter files, excluding .env and any unrelated changes. No push.
Run npm run setup. After success run npm run db:check, node scripts/design-max.mjs, node scripts/traceability.mjs and npm run ticket:context. Confirm T01 only. Start npm run dev:local and verify /api/health returns 200 with both checks ok and /design-max-fixture loads. Leave preview available. Report PASS or BLOCKED, proof and next action in four lines. No product implementation, migrations, deployments, baseline updates or ticket transitions.
```

Open [health](http://127.0.0.1:10000/api/health) and [preview](http://127.0.0.1:10000/design-max-fixture). Docker Desktop shows PostgreSQL. Next runs on the host. The Local Gate also builds a temporary image, exercises failure and recovery, then removes its smoke resources. Stop the preview before other gates.

## 3. Start one ticket
```text
I approve T01 only. Follow P06 in .github/prompts and AGENTS.md. Read STATUS and npm run ticket:context. Confirm the selection matches. Write a focused failing test, implement the smallest complete change, prove adverse and recovery cases, inspect diff and run npm run local:gate. Respect P09/P10. Record actual proof and validate STATUS with node scripts/traceability.mjs. Return outcome, changed files, checks and next action. Propose one commit and stop.
```
Review and commit each completed ticket before changing the ID. For interrupted work use P07. Never start over to reset repair history. Before the first repair enroll your own Ed25519 **public SPKI** key with `node scripts/recovery.mjs enroll` via stdin, then review and commit it. See docs/traceability.md. Keep the private key outside the checkout and away from agents. This is separate from ZATCA signing. No approver identity is bundled.

## Command guide
| Command | Effect |
|---|---|
| npm run setup | Validate URL shape, restore locks, install Chromium, start local Postgres, run full Local Gate |
| npm run db:check | Explicit read-only SELECT 1 on both Neon connections |
| npm run dev:local | Local Docker database, offline mode |
| npm run dev | Uses .env including Neon. Reserve for deliberate integration work |
| npm run local:gate | Full Local Gate with loopback database and sandbox credentials blanked |
| npm run ticket:context | Next eligible scope, read-only |
| node scripts/traceability.mjs --release | Requires all tickets DONE. Expected to fail at setup |

No migration runs at setup. If a prerequisite fails, correct it and rerun setup. Never delete a volume or reset a remote database as a shortcut. The generic framework guide in FRAMEWORK.md is historical for startup instructions. Use this README for this project.

### Invoice schema

The Local and Release Gates apply the migration to their own disposable PostgreSQL. For a standalone local run, set `FATOORA_TEST_POSTGRES=1` in the shell and run `npm exec --offline -- vitest run tests/fatoora-t05.test.ts`.

For an approved, dedicated Neon development branch, confirm its **direct endpoint hostname** in Neon and run `node scripts/fatoora-migrate.mjs --approved-neon-endpoint HOST`. The migration uses only the unpooled connection from the verified pair in the local environment file; runtime still uses the pooled connection. DDL and checksum recording commit together. A failed transaction leaves the pre-migration schema intact; after a lost response, rerun against the same confirmed target to check the recorded checksum. After a successful migration, roll back the application if necessary and keep the additive schema and invoice history. Do not run destructive down SQL.

## Synthetic invoice generation

Generation is disabled by default. For an explicitly approved sandbox run, set
`FATOORA_ENABLE_GENERATION=1`, set `FATOORA_ORIGIN` to the exact browser origin
(HTTPS, or HTTP on loopback), and use one stable v4 UUID in `FATOORA_DEVICE_ID`
across all instances sharing the database. Set `FATOORA_DEVICE_DIRECTORY` to
the absolute path of the separately onboarded demo device's private records,
not the T04 spike device. Leave the `ZATCA_*` credential slots blank; verified
onboarding records supply authorization. Offline mode overrides enablement.

`POST /api/invoice/generate` requires `Origin`, a fresh UUID v4
`Idempotency-Key`, and no body. Repeat the same key to read the recorded
result, never to submit again. A PENDING reservation older than 60 seconds
becomes UNKNOWN on access. UNKNOWN holds the device until a separately
authorized operator reconciles against definitive evidence. Do not retry
clearance, change the device ID to bypass the hold, or modify issued history.
There is no public reconciliation endpoint.

## Verification-first workflow
Prefer enforced types, schemas and database constraints. Add narrowly scoped lint only for repeated mistakes. Keep explanations short and put reproducible proof in STATUS. Use targeted tests during edits, full Local at closure and Release for promotion. Keep gate logs local. Compare per-ticket minutes, repairs, failed checks and actual usage when available. No fixed token ratio is enforced or measured.
