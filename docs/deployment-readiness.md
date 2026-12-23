# Fatoora Sandbox V1.0 deployment checklist

**Not deployed by this checklist.** These are release conditions to verify, not claims about a running service. The first target is a read-only portfolio demo using synthetic data. A public repository, a passing push workflow and approval to operate a service are separate decisions.

Record the owner, UTC time, target, result and sanitized evidence for each check in the deployment record. Keep credentials, connection strings, private keys, raw invoices and device records out of Git and logs.

## 1. Verify the candidate

- [ ] Identify the exact approved application SHA. In a clean full checkout, verify the [ticket ledger](../STATUS.md), resolved recovery, secret checks, Local and Release results, and `node scripts/traceability.mjs --release`. Preserve the recovery commits; do not squash or rewrite history.
- [ ] Confirm a successful hosted run for that SHA. The [implementation push run](https://github.com/DiusMontenegro/Fatoora-Sandbox/actions/runs/51104901927) verified `ff728150` but skipped image export. It is not evidence for a later commit.
- [ ] With approval, run the manual CI export on the approved revision. Match the run, attempt, SHA, image ID and archive checksum. Follow the [image promotion runbook](runbooks/image-promotion.md) to verify the registry configuration and immutable digest. Never deploy a mutable tag or substitute a local image ID for the registry digest.

## 2. Neon and startup reliability

- [ ] Confirm the dedicated synthetic branch, migration checksum, schema and rollback compatibility. A healthy `SELECT 1` alone does not prove the invoice tables exist. Obtain separate approval for any migration. Keep the direct migration URL out of Render.
- [ ] Use a least-privilege read-only role for the public demo, a pooled Neon hostname and `sslmode=verify-full`. Confirm required reads succeed and grants exclude writes. Check the connection budget across instances: [one pool per process, maximum five connections](../src/server/db.ts).
- [ ] Test fresh and reused connections from the intended region, including after idling. Record pool acquisition, query duration, end-to-end status and time separately for health, history and chain. The [observed 2,002 ms timeout](t09-audit.md#p11-follow-up) happened before SQL. Neither provider wake-up nor network delay was established as the cause.
- [ ] Exercise delayed connections, expiry, cleanup and next-read recovery in isolation. Require sanitized 503s on failure and successful reads after recovery. The [pool](../src/server/db.ts) allows 4 s acquisition only on validated pooled Neon (2 s elsewhere). A single [4.5 s deadline](../src/server/bounded-read.ts) covers queuing, checkout and SQL for health, history and chain, with a 2 s query cap and 1.5 s local statement timeout in read transactions. Overdue clients are discarded. The 2.5 s worker probe runs concurrently. The remaining margin under [Render's five-second HTTP health limit](https://render.com/docs/health-checks) is not a guarantee against event-loop stalls, network overhead or service cold starts. Never retry issuance automatically.

## 3. Public traffic and abuse controls

[Application admission](../src/server/fatoora/admission.ts) uses separate 60-second fixed windows per process. History and generation together allow 90 requests per identity, 180 total and 12 concurrent; verification allows 15 per identity, 30 total and one concurrent scan. Each window tracks at most 128 identities. A full map refuses new identities. Excess traffic returns no-store 429 `RATE_LIMITED` with seconds until reset (one second for concurrency); no automatic retry. The health probe remains separately coalesced. Process restarts reset budgets, replicas multiply them, and bursts can straddle window boundaries.

Without a trusted proxy, **all callers share one identity**. Never trust raw forwarding headers. For separate client budgets, first restrict direct access. Over TLS, have the edge strip and overwrite both `X-Fatoora-Client` (stable opaque ID, 1?64 letters, digits, underscores or hyphens) and `X-Fatoora-Ingress` (a random shared secret of at least 32 characters matching server-only `FATOORA_INGRESS_SECRET`). Redact both headers, rotate the secret at both ends and never send it to browsers. Missing or invalid credentials fall back to the shared identity. Keep edge controls even with this configuration.

- [ ] Keep generation disabled: `FATOORA_OFFLINE=1`, `FATOORA_ENABLE_GENERATION=0`. Omit trusted origin and device configuration for read-only use. Deny `POST /api/invoice/generate` at the edge, including alternate service URLs. Verify no dispatch or state changes. The [service](../src/server/fatoora/service.ts) must reject before opening the pool or expiring stale PENDING records. Confirm the dashboard disables generation from the first render.
- [ ] Set and test per-client and aggregate request limits at trusted ingress. Bound concurrent requests, request sizes and timeouts. Protect the full-history chain check separately from paginated history. Preserve access for platform health probes. Verify throttled requests receive 429 and normal reads recover after a burst.
- [ ] Ensure clients cannot bypass ingress through a direct origin or supply their own trusted forwarding identity. Test with synthetic traffic in an approved isolated environment. Confirm responses and logs omit raw XML, authorization headers and credentials.
- [ ] Monitor latency, pool saturation, 429/503 rates and failed checks. Define an operator, alert thresholds and a stop procedure. Origin checks are not authentication. The shared 100-issuance limit per rolling 24 hours does not rate-limit reads or guarantee fair access.

## 4. Render, smoke checks and rollback

- [ ] Confirm the [Blueprint](../render.yaml) selects a dedicated Free image service in Ohio, matching the planned database region to reduce database round trips. Recheck the database geography, plan availability, idle wake time and Riyadh latency before approving the deployment branch. Replace the [placeholder image](../render.yaml) only on the approved deployment branch. Review the first sync and disable automatic Blueprint sync for subsequent changes. Verify runtime secrets, non-root UID 10001, binding to `0.0.0.0:$PORT` and health path `/api/health`.
- [ ] Before manual sync, identify the previous healthy digest and test database compatibility. For a first deployment without a prior digest, prepare to withdraw public access or stop the new service. Require explicit deployment approval.
- [ ] After sync, verify the running digest, both health dependencies, dashboard disclosure, history, QR inspection where available, chain result and refresh persistence on desktop and mobile. Verify the public POST remains denied. Do not use a live submission as a smoke test.
- [ ] On a failed check, restrict traffic, keep issuance disabled, preserve evidence and obtain rollback approval. Restore the prior compatible digest or withdraw the first deployment. Recheck reads and health. Never drop data, rewind counters or replay uncertain requests.

**Separate decision: interactive issuance.** Do not enable it as part of read-only deployment. Require an explicit sandbox-only review of protected device files, exact HTTPS origin, authorized write role, stable device identity, quota isolation, incident response and [reconciliation](../README.md#operator-response-to-an-integrity-hold). A live sandbox submission requires separate approval. None of these checks establishes production certification.
