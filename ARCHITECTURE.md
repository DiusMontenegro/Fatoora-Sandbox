# Fatoora Sandbox · Architecture

Next.js App Router → server service → PostgreSQL and ZATCA Integration Sandbox. Browser receives allowlisted JSON. No secrets cross the server boundary. All paths below are planned unless already present.

## 1. T01 · Environment policy

**PRD-01-001** · src/env.ts and src/server/fatoora/config.ts

Allow only the documented developer-portal host and exact onboarding/clearance paths. Reject redirects, alternate origins and live credentials by provenance. Require explicit live sandbox opt-in for integration commands. Offline mode takes precedence. Test invalid URLs, blank secrets and redacted errors. No network in tests.

Proof — npx vitest run tests/fatoora-t01.test.ts then npm run local:gate.

## 2. T02 · Onboarding

**PRD-02-001** · scripts/fatoora-onboard.mjs and src/server/fatoora/onboarding.ts

Pin the current Developer Portal contract and SDK version. Generate device key and CSR for the fixture seller, request compliance credentials, perform required checks including note fixtures if required, then obtain sandbox issuance credentials. Use SDK samples here. Prompt for OTP privately. Store generated secrets outside Git with restrictive permissions and provide a safe local import into .env. Test a refused OTP and partial failure. Record redacted onboarding proof.

Proof — npx vitest run tests/fatoora-t02.test.ts then npm run local:gate.

## 3. T03 · UBL and hash

**PRD-03-001** · src/domain/fatoora and src/server/fatoora/xml.ts

Use integer halalas and exact decimal conversion for the fixed 15% category. Encode UBL 2.1 with escaping and stable time fixtures. Validate against pinned KSA rules. Follow official hash transforms excluding extensions, signature and QR reference, C14N 1.1, SHA-256 and Base64. Compare with SDK golden vector and mutated content. Document B2B signing requirements independently from onboarding. Use vetted tooling wherever signing is required.

Proof — npx vitest run tests/fatoora-t03.test.ts then npm run local:gate.

## 4. T04 · Clearance adapter

**PRD-04-001** · src/server/fatoora/clearance.ts and scripts/fatoora-spike.mjs

Operator spike on separate test device. Pin V2 headers, auth and response fields against observed API. POST invoiceHash, uuid and Base64 XML once with 10 s deadline. Require successful HTTP, CLEARED, PASS or WARNING without errors, stamped XML with matching UUID and computed hash. Reject DTDs and external entities. Test warning, explicit rejection, invalid body, timeout and identity mismatch. Preserve ambiguous outcomes for review.

Proof — npx vitest run tests/fatoora-t04.test.ts then npm run local:gate.

## 5. T05 · Durable issuance

**PRD-05-001** · migrations/001_fatoora.sql and src/server/fatoora/repository.ts

Use existing pg adapter with pooled runtime URL. Apply reviewed migrations via unpooled URL to an empty dedicated branch. devices(id, next_icv, previous_hash, active_uuid) starts at 1 with published seed. invoices stores immutable device, ICV, UUID, request key, original XML, hash, PIH, money, issued_at and mutable outcome, codes, stamped XML, cleared_at. Unique UUID, request key and (device, ICV). Use a short transaction on one client with device row FOR UPDATE NOWAIT. Recheck expected head, commit issued row and new head atomically before outbound call. Verify hash from original bytes and compare head and links. Test rollback, concurrency and tampering on disposable Postgres.

Proof — npx vitest run tests/fatoora-t05.test.ts then npm run local:gate.

## 6. T06 · Orchestration

**PRD-06-001** · src/app/api/invoice/generate/route.ts and src/server/fatoora/service.ts

Public POST accepts only a random Idempotency-Key with empty body and trusted same origin. Serialize cap and reservation in T05 transaction. Commit PENDING before I/O. Update outcome with compare-and-set, clear active pointer only on definitive response. A crash, 5xx, auth error or stale pending after 60 s requires review. Block new issuance until operator reconciles against evidence or retires device with history intact. Test two clients, restart, stale response, cap expiry and zero extra calls.

Proof — npx vitest run tests/fatoora-t06.test.ts then npm run local:gate.

## 7. T07 · Read models

**PRD-07-001** · src/app/api/invoices, src/app/api/chain/verify and src/server/fatoora/qr.ts

Extract QR from returned stamped XML. Decode TLV by byte lengths including Arabic UTF-8. Compare tags 1–5 with seller, VAT ID, issue timestamp, gross and VAT, compare tag 6 with digest bytes. Label optional cryptographic fields without claiming signature verification. Test truncated QR, mismatched totals, pagination and field allowlist.

Proof — npx vitest run tests/fatoora-t07.test.ts then npm run local:gate.

## 8. T08 · Dashboard

**PRD-08-001** · src/app/page.tsx, src/app/fatoora and src/app/globals.css

Public reads and generation only. Follow DESIGN.md. Preserve fixture route and original baselines. Add deterministic offline browser fixtures, keyboard and axe checks, toHaveScreenshot at mobile and desktop sizes. Require human review of new baselines and phone QR scan against real clearance.

Proof — npx playwright test tests/e2e/fatoora-t08.spec.ts then npm run local:gate.

## 9. T09 · Release preparation

**PRD-09-001** · README.md, render.yaml and tests/e2e

Run ten sequential issuances including a controlled rejection on isolated fixtures. Prove chain and persistence after restart. Check no secrets in public responses or logs. Record timings, dependency versions and evidence against commit. Run Local then release checks and P19 review. P20 deployment and live smoke follow approval only. Use verified image digest and separate runtime secrets. Never reset shared history.

**PRD-08-001** · T09 rechecks the T08 dashboard without changing its design. On Ubuntu 24.04, install pinned DejaVu packages and resolve generic families only in the Playwright process tree. Fail on unexpected font selection. The separate [candidate config](playwright.candidates.config.ts) redirects snapshots outside approved directories; normal gates compare only approved platform images.

**PRD-05-002** · T09 P11 integrity hold (depends on T05 persistence, T06 admission, T07 verification and T08 UI). In [the repository](src/server/fatoora/repository.ts), preserve existing-key replay before admitting new work. Serialize new issuers across both reservation paths. Under the same transaction and locks as insertion, validate the published device histories, including prior devices, against ordered ICVs, PIHs, original content hashes and stored heads. Reuse verification rules, not a separate unlocked GET or cached badge. Fail closed before insertion and dispatch on mismatch, timeout or uncertainty. Preserve quota, pending/unknown reconciliation and existing rejection history.

Return a sanitized, distinguishable integrity failure through [the handler](src/app/api/invoice/generate/route.ts) and [client](src/app/fatoora/api.ts). Keep public reads available. Document operator containment, evidence preservation and explicit revalidation in the README. No automatic correction, resubmission, schema reset or Neon timeout change.

Proof — extend T05/T06 disposable PostgreSQL and T08/T09 browser/handler tests: mismatched head, altered earlier content, missing link, failed verification, concurrent pools, replay of accepted and rejected keys, unchanged history/head/counters and zero sends. Recheck normal issuance through rejection. Compare ten warm runs before/after on the same fixture, including min/median/max; report lock contention and full-history cost. Obtain human approval for any changed images before promotion. Run both gates and platform comparisons on the final tree.

Visual proof — follow the [visual review runbook](docs/runbooks/visual-review.md), then npx playwright test tests/e2e/fatoora-t09.spec.ts and npm run local:gate.

### T10 · V1.0 Phase A — deployment hardening (depends on T09)

**PRD-01-002** · Use one fail-closed server policy in `src/env.ts` and `src/server/fatoora/config.ts` for the generation handler and service. Respect offline precedence and explicit enablement. Keep origin, body and key validation. Guard before repository creation, including existing-key replay, stale expiry and authorization. No public role elevation. Enabled sandbox mode retains endpoint pinning, quota, locks, chain validation and one dispatch after commit.

**PRD-06-002 / PRD-07-002** · Apply bounded process-local admission to history, generation and verification handlers before database or device work. Use separate ordinary and scan budgets, a fixed client-key cap, expiry, concurrency permits released on every exit and a conservative shared fallback without trusted ingress identity. Do not use raw forwarded headers or log identities. Allow at most one concurrent public full-chain scan per process; never reuse a public result for issuance. Preserve the coalesced health probe. Specify and test thresholds, bounded request handling, 429 retry timing, error paths and recovery using isolated clocks and controlled clients. Separate replicas and restarts do not share memory: trusted edge limits and origin isolation remain external deployment checks.

**PRD-08-002** · Derive a non-secret capability at request time in `src/app/page.tsx`; pass only that capability to the dashboard. Do not import server configuration into client code or cache a build-time permission. Keep current interactive test fixtures isolated; test the actual read-only page separately. Cover keyboard, axe, narrow layouts, no generation POST, retained rows and independent holds. Follow DESIGN and the visual review runbook.

**PRD-09-002** · In `src/server/db.ts` and health/read paths, compare the existing 2 s acquisition limit with up to 4 s only for validated pooled Neon. Target 4.5 s total health budget, including queue, connection and SQL; retain the 2.5 s worker bound. Cap queries by remaining time, cancel or discard overdue clients, release late acquisitions and never return an unfinished transaction to the pool. Preserve the five-client pool, verified TLS, local timeouts and issuance outcome semantics. Demonstrate delayed success, expiry, no leaks and next-read recovery with isolated fixtures, not Neon.

Set `plan: free` and `region: ohio` in [the Blueprint](render.yaml): the configured database region is [AWS US East (Ohio)](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html), a [Render region](https://render.com/docs/regions). This reduces expected database round-trip cost, not necessarily Riyadh browser latency. Retain the placeholder digest, offline defaults and runtime secret references. Document measurement limits, rollback and remaining operator actions in the [checklist](docs/deployment-readiness.md). No role, schema, provider or service changes.

Proof: reproduce failures first in the mapped tests using fake clocks, isolated PostgreSQL and browser fixtures. Include concurrent refusal, known keys, late connections, slow queries, clean recovery, ordinary reads during scan throttling and the existing ten-invoice workflow. Review new or changed screenshots on Windows and Ubuntu before promotion. Require `npm run local:gate` and `npm run verify -- release` with offline loopback settings, exact-image scanning and no export. A local pass is not deployment approval.
