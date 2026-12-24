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

### T11 · Trusted ingress enforcement (P11 proposal; depends on T10)

**Decision.** Render alone has no independent trusted caller to supply identity. T10 groups anonymous callers; a custom hostname or client-supplied forwarding headers cannot authenticate a proxy. [Web-service IP restrictions](https://render.com/docs/inbound-ip-rules) require Scale or Enterprise. A proxy alone leaves the Render URL usable. Use one [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) Free Worker → HTTPS → one Render Free Ohio web instance → existing pooled Neon reader. No custom domain, paid firewall, shared store, second origin or new role. This prevents bypass of application admission, not connections to Render.

#### PRD-01-003 · Origin policy

- Extend `src/env.ts`, `src/server/fatoora/config.ts` and `admission.ts` with one runtime policy. Any [Render marker](https://render.com/docs/environment-variables) (RENDER, RENDER_SERVICE_ID or RENDER_EXTERNAL_HOSTNAME) or presence of `FATOORA_REQUIRE_INGRESS` selects protected mode. Never use NODE_ENV alone: production builds and standalone loopback tests are not Render. Require flag exactly `1`, offline `1`, generation `0` and a server-only `FATOORA_INGRESS_SECRET` (32 independently random bytes encoded as 64 lowercase hex characters; reject placeholders). Invalid configuration including false/blank flags → sanitized no-store 503 before any dependency, even on health. Preserve T10 behavior only outside this boundary. Never require secrets during build.
- Use an early all-path Next.js request gate (`src/proxy.ts`, verify installed standalone behavior) before rendering or serving assets. Default deny; match canonical method and path at both tiers. Recheck policy at read handlers before T10 admission and at the page before rendering; never rely on route matching alone. Require a single valid opaque ID and timing-safe proof using T10 headers. Missing, duplicate, malformed or wrong proof/ID → no-store 403 without allocating identity state. No incoming header can turn protection off. No public generation route at either tier, even with valid proof. Keep the independent service veto and page capability false. No changes to data, QR, integrity, issuance or replay semantics outside this mode.

#### PRD-06-003 · Edge contract

- Scope: isolated `edge/worker.ts` and Free Worker configuration, no provider SDK in the Next runtime. Require the same secret and a pinned HTTPS Render host; reject missing or malformed settings, caller-selected targets and redirects. Construct a new request from an allowlist, not a copy. GET only: exact dashboard root, required built static assets under `/_next/static/`, invoice history (existing limit/cursor validation) and chain verification. No health forwarding, generation, arbitrary proxying, bodies, encoded path ambiguities or method overrides. Cap URL at 2 KiB and incoming header fields together at 16 KiB; reject before fetch. Preserve only necessary safe response headers, status, content type, no-store and Retry-After. No credential echo, raw errors, cookies, API caching or automatic retries.
- Discard incoming X-Fatoora-*, forwarded identity, authorization and internal routing headers. Derive a stable opaque client key from the [platform client address](https://developers.cloudflare.com/fundamentals/reference/http-headers/) using Web Crypto HMAC-SHA-256 with a purpose prefix and the shared secret; fixed hex output, never raw IP. Missing/ambiguous address fails closed. Set X-Fatoora-Client and X-Fatoora-Ingress internally; never trust X-Forwarded-For at origin. Redact proof, address and ID in logs. NAT and Worker subrequests may share budgets; this is abuse control, not user authentication.
- Small bounded counters per Worker isolate: 60 s fixed windows, ≤128 identities per class; per-client/total/in-flight limits: page + history 90/180/12, scan 15/30/1, assets 120/360/24. No queue or eviction to admit new keys at capacity. Keep active counts across window resets. Bound upstream requests through body completion/cancellation (10 s API, 60 s shell/assets including wake); abort, release on every exit, sanitize upstream failures. Denials: no-store 429 with Retry-After before fetch. Edge state can reset or split across isolates; never claim global quotas. Keep T10 process limits unchanged across all edge instances, independent scan permit and durable issuance quota.

#### PRD-09-003 · Health exception

Only exact anonymous bodyless GET /api/health without query at the origin; no prefix match, redirects, implicit HEAD or bypass by user agent. Apply deployment policy first. In `src/app/api/health/route.ts` retain one shared in-flight dependency pair, maximum 32 callers including leader, token bucket of two starts refilling one per second per process. Joiners do not spend starts. Excess → no-store 429 with Retry-After, no work. Never reuse a completed result. Keep both live probes, existing 4.5 s database and 2.5 s Python bounds, 200 only when both pass, sanitized 503 otherwise. Release waiters after error or cancellation without starting duplicate probes. Verify actual [Render probe cadence and five-second limit](https://render.com/docs/health-checks) before acceptance of a deployment. Anonymous floods can still consume the budget and cause health failures; do not spoof a privileged probe lane.

#### Deterministic acceptance · includes PRD-08-002 (regression only)

1. `tests/fatoora-t11.test.ts`: table-drive absent/blank/malformed/contradictory settings, Render markers without the flag, duplicate or forged headers, alternate methods/paths, invalid inputs, oversized requests, wrong host and redirects. Assert zero unauthorized render, pool, SQL, probe, device, replay or clearance calls. For valid reads inspect captured outbound headers with synthetic canaries; verify replacement, stable/distinct IDs, response/log redaction, no redirect follow and no generation for known or new keys. Keep local interactive and fallback cases in T10.
2. Fake clock and deferred fetch: test each limit and limit+1, full identity map, 59,999/60,000 ms reset with outstanding work, concurrent clients, disconnect, timeout, stream failure, release and next success. Two independent edge states must not bypass shared process admission. In `tests/health.test.ts` prove 32 callers → one pair, 33rd denied, two immediate sequential starts then 429, refill at 1,000 ms, normal checks every few seconds, either dependency failing then recovery. Health and ordinary reads remain independent of scan exhaustion.
3. `tests/e2e/fatoora-t11.spec.ts`: loopback Worker harness → actual protected standalone origin with disposable synthetic records. Prove direct denial for page, built asset, APIs and generation, health exception, and protected desktop/mobile load, paging, refresh, details, QR and healthy/broken chains. Verify disabled generation and zero dispatch. Exercise real production entry points, not mocked browser responses alone. Preserve DESIGN, T10 screenshots and all 54 references with updates off; any change needs separate human review.
4. Reproduce failures before fixes. Require offline Local and Release gates, Docker failure/recovery, exact-image security, Windows/Ubuntu comparisons, Design MAX, secrets and traceability. Record evidence in STATUS; release traceability only after all DONE. No live provider or ZATCA calls in acceptance tests.

#### PRD-09-004 · Operational scope and later approvals

- Future T11 documentation: README, deployment checklist and promotion runbook. Blueprint: retain placeholder digest, Free/Ohio and no auto-provisioning; add required flag and secret reference only. Verify configuration and rollback with synthetic secrets. No new UI, schema, credential provisioning or deployment in T11.
- Test configuration as data: reject missing flag/secret reference, generation enabled, a non-HTTPS or unapproved upstream and any paid binding. Simulate mismatched secrets, Worker outage and rollback to a matching pair. Require denial throughout mismatch, zero dependency work for denied traffic and successful reads after restoration. No fallback from Worker errors to the direct URL.
- Check [Worker Free](https://developers.cloudflare.com/workers/platform/limits/) (100,000 Worker requests/day including proxied assets, 10 ms CPU/request), [Render Free](https://render.com/docs/free) (750 workspace hours/month, 15-minute idle sleep), [Hobby bandwidth](https://render.com/docs/outbound-bandwidth) (5 GB/month) and [Neon Free](https://neon.com/docs/introduction/plans) (100 CU-hours and 5 GB public transfer/project/month). Require verified no-overage billing before launch; no paid fallback or synthetic keep-alives. Even at 0.25 CU, 400 active hours consume the Neon allowance. Render probes can keep Neon awake. Direct requests can still wake Render and consume TLS, bandwidth, CPU and probe capacity. Monitor quotas, 429/503, cold latency, pool pressure and probe failures; stop on bypass, leaked secrets, impending exhaustion or repeated failed probes. Account eligibility, actual Worker CPU and hosted timings are not local test results.
- After approval of the new commit: rerun hosted CI and B3 manual export, archive/config/layer checks; repeat B4 private SHA-only promotion, no overwrite, verify digest, visibility and byte-identical configuration. Keep B4 for 50a75394 intact, not a public fallback. Reuse tooling and reader, recheck access; no repeat role creation or migration.
- B5: review a dedicated deployment branch pinning the new digest, matching Worker revision and read-only GHCR credential. Verify costs and operator approval before first sync. Use secret stores for pooled verify-full reader and matching proof, Auto Sync off. Bring up protected origin first; prove direct denial and health before enabling edge. Repeat denial, header, throttling, cold/warm, desktop/mobile and read-only smoke from the public route. For rotation or rollback close edge traffic, suspend exposed origin if necessary, restore a verified compatible origin/Worker/secret set and recheck before reopening. First launch without a safe pair: withdraw both, never disable enforcement or alter data.
