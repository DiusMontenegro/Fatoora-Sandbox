# Fatoora Sandbox · Execution ledger

2026-12-18: Owner approved the Fatoora Rev 3 plan for setup only. Setup verification passed. Owner separately approved T01 only.

| Ticket | State | Evidence |
| --- | --- | --- |
| T01 | DONE | 20 policy tests; Local and Release passed; incident cc4cef6 resolved at 12120bc |
| T02 | DONE | Live sandbox compliance and auth-only issuance ISSUED; 15 offline cases; Local and Release passed; P09 resolved |
| T03 | NOT STARTED | - |
| T04 | NOT STARTED | - |
| T05 | NOT STARTED | - |
| T06 | NOT STARTED | - |
| T07 | NOT STARTED | - |
| T08 | NOT STARTED | - |
| T09 | NOT STARTED | - |

## Evidence log

2026-12-18 · Setup at 15f8506 (Node 22.24.0, Python 3.12.16). `npm run setup` passed the Local Gate: 35 guardrail, 70 Vitest, 5 pytest and 6 Playwright tests; Docker failure/recovery and cleanup passed. `npm run db:check` passed both Neon reads. `node scripts/design-max.mjs` and `node scripts/traceability.mjs` passed. `npm run dev:local`: /api/health returned 200 (Python and database ok); /design-max-fixture rendered in Chromium. `npm run ticket:context` selected T01 only; no ticket started.

2026-12-18 · T01 approved and executed under P06. Backend-only: no routes, UI or snapshot changes. The request policy pins the Developer Portal sandbox endpoints, rejects redirects, requires explicit opt-in, gives offline mode precedence, and refuses unverified environment credentials. Credential enrollment and live submission are outside T01.

T01 proof: `npm exec --offline -- vitest run tests/fatoora-t01.test.ts` failed on the missing policy before implementation, then passed 20 offline cases, including recovery after clearing unverified credentials. `npm run local:gate` passed: 35 guardrail, 90 Vitest, 5 pytest and 6 Playwright tests, plus Docker health, failure/recovery and cleanup. Local verification used loopback PostgreSQL and offline sandbox settings; no live ZATCA requests were made.

T01 initial P10 escalation: `npm run verify -- release` used local offline overrides and passed through Docker smoke but failed the exact-image scan. A diagnostic rebuild scanned by exact ID with Trivy 0.77.0 reproduced high findings CVE-2026-124747 (BusyBox packages) and CVE-2026-119586 (sqlite-libs). Incident cc4cef6 initially waited with zero attempts pending public key enrollment and foundation approval.

2026-12-18 · T01 recovery: verified committed Ed25519 public key at 93c70a2 and reserved attempt 1 of 2 (c2f74f4). Trivy traced the findings to the original Alpine base and Python runtime layers. The updated Python 3.12 Alpine 3.25 digest alone still contained both advisories. Added [Alpine security database](https://secdb.alpinelinux.org/v3.25/main.json) version floors to the existing APK install. Diagnostic image inspection confirmed BusyBox family 1.38.0-r9 → 1.38.0-r13 and sqlite-libs 3.54.1-r0 → 3.54.1-r1, Node 22.23.5, Python 3.12.16 and UID 10001. Exact-ID Trivy HIGH/CRITICAL and secret scan passed.

Focused Vitest (T01, env, health, worker boundary and failure) passed 67/67. `npm run local:gate` and `npm run verify -- release` with loopback database and offline overrides each passed 35 guardrail, 90 Vitest, 5 pytest and 6 Playwright tests, typecheck, lint and Docker health 200 → 503 → 200, non-root and fixture exclusion. Release security checks passed on `sha256:1004276abdca3f1cf01a876f1b2b2347962971553af36b487107fd6651db8674`. `node scripts/recovery.mjs status T01` confirmed resolved at 12120bc. `node scripts/traceability.mjs` passed. T02 is next, pending separate approval; no onboarding or live submission performed.

2026-12-18 · Owner approved T02 only. `npm run ticket:context` selected T02 after T01 DONE; `node scripts/recovery.mjs execute T02` allowed it with no pending incident. Backend-only: no routes, UI or snapshots.

**Astra High review:** The [Integration Sandbox release page](https://sandbox.zatca.gov.sa/IntegrationSandbox) lists 2.1.1 as latest and includes certificate-request validation fixes. Its public [Compliance CSID Swagger](https://sandbox.zatca.gov.sa/IntegrationSandbox/complianceCert-api) and [issuance Swagger](https://sandbox.zatca.gov.sa/IntegrationSandbox/request-api) still identify themselves as 2.1.0. The official [Developer Portal Manual v3](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf), §2.3.9 and §4.1.4 FAQ 13, says compliance checks are not an issuance prerequisite in Integration Sandbox, but does not resolve the 2.1.1 CSR validation change. The [SDK page](https://sandbox.zatca.gov.sa/downloadSDK) lists stable SDK 3.4.9; the stable download requires accepting the terms. No sandbox submissions, keys, credentials or repair attempts. No T02 code or tests were written against an unverified contract.

Operator handoff: (1) In the Developer Portal, open Integration Sandbox → API Documentation and get ZATCA confirmation of the applicable 2.1.1 CSR fields/encoding, synthetic OTP behavior and whether standard invoice/credit/debit checks are required before sandbox issuance; request the corrected specification if the linked 2.1.0 Swagger is not authoritative. (2) Review and accept the stable SDK terms if acceptable, then provide its version/checksum and the official synthetic standard samples (no account details, OTPs, keys, credentials or taxpayer data). (3) Give Astra High the official references and resume T02 only. T03 remains ineligible.

Baseline only: `npm run local:gate` passed with Node 22.24.0, loopback PostgreSQL and offline ZATCA: 35 guardrail, 90 Vitest, 5 pytest and 6 Playwright tests; Docker health, failure/recovery, non-root, fixture exclusion and cleanup passed. Earlier sandbox runs stopped on the default Node 24 and a restricted uv cache; neither was a ticket repair.

`npm run verify -- release` passed with the same loopback/offline overrides and exact-image security checks on `sha256:26c2544ede733c758512b45e96f78274b7d1b0d874c5ba34a462856a336899a2`. `node scripts/traceability.mjs` and `git diff --check` passed; `node scripts/recovery.mjs status T02` returned `clear`. These are baseline checks, not T02 acceptance.

### 2026-12-18 · T02 P07 — supersedes the contract hold above

Owner authorized PRD-02-001 only. After restoring IN PROGRESS, `npm run ticket:context` directed P07 and `node scripts/recovery.mjs execute T02` cleared continuation. Backend CLI only; no UI, invoice submission or production access.

**Confirmed scope.** The 2.1.1 release note says CSR validation fixes, not a new wire version. On 2026-12-18 the linked [COMPLIANCE_CSID](https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/users/api/v1/swagger/render?fileId=COMPLIANCE_CSID) and [ONBOARDING](https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/users/api/v1/swagger/render?fileId=ONBOARDING) specs were labelled 2.1.0 (API V2). SHA-256 respectively: `65911ea8c006605d14c729ec070864a6e5ff9975184e11e811b967f269dfd608`, `8acb67acd31834044eafd5e94f6ede5ad6f881be2688d2a887e9608328e5a560`. Reviewed Manual v3 (Nov 2022) §§2.3.9–10, 3, FAQ 13–14, §5.3; [Security v1.1, 2022-06-24](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20220624_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards.pdf) table 1 and [XML v1.2, 2023-05-19](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf). OpenSSL verified the Swagger CSR signature. Where the older table differs on VAT/functionality attributes, the signed example and live acceptance establish SAN UID/title for this sandbox profile.

**Live proof.** `node scripts/fatoora-onboard.mjs --live-sandbox` used the Swagger valid six-digit dummy OTP through private stdin, one fresh secp256k1 key, ECDSA/SHA-256 and Base64 PEM PKCS#10, the public sample seller, fresh serial UUID and standard-only title 1000. Compliance HTTP 200 ISSUED, matching key, VAT and profile. V2 issuance used Basic over the returned token and secret and a string compliance_request_id. No intervening invoice, credit or debit checks were needed. Both tokens decoded as Base64 of Base64 DER X.509; both secrets decoded to 32 bytes. Swagger also lists invalid/expired OTP examples; no claim that arbitrary digits work or that every 2.1.1 validation rule is known. Stable [SDK 3.4.9](https://sandbox.zatca.gov.sa/downloadSDK) archive and samples require terms acceptance; not accepted or downloaded. No SDK invoice fixtures needed for this exchange.

**Recovery.** Initial Vitest red: missing module. Git OpenSSL 3.5.8 treated `-key -` as a filename (50f60a6); P09 reservation 5dc09ca used the protected key file. CSR verification and refused-OTP reproducer passed, Local resolved at 6683314. The first issuance HTTP 200 did not pass key binding; not counted. Incident 2f5ae9f: one diagnostic issuance POST using the same verified compliance credentials and ID returned HTTP 200 ISSUED, no errors, matching VAT and the **exact published issuance certificate** (1100), different secret and different key from the device. No second CSR. Reservation 15b6b16: verified the saved response offline against the public DER pin and the key-bound compliance record. Saved as **sandbox-auth-only**; no device signing or downstream clearance claimed. Unrelated mismatches and replay of a compliance certificate fail. No automatic retries.

**Operator.** Node 22.24.0, Git for Windows OpenSSL or /usr/bin/openssl. One reserved device under the operator home outside Git; explicit owner-only ACLs verified on all three files. Diagnostic duplicate removed after comparison. `node scripts/fatoora-onboard.mjs --import` is optional, offline, auth-only and requires ignored, unique blank slots. The actual environment stayed unchanged; no key export. T01 still rejects unverified environment credentials.

`npm exec --offline -- vitest run tests/fatoora-t02.test.ts` passed 15/15. `npm run local:gate` passed 35 guardrail, 105 Vitest, 5 pytest, 6 Playwright, typecheck, lint, Docker health/failure/recovery, non-root, fixture exclusion and cleanup. `node scripts/recovery.mjs status T02` confirmed resolution at a04d1e3. Both incidents resolved on their first reserved repair.

`npm run verify -- release` passed with offline ZATCA and loopback database overrides, the same test counts and Docker checks, source and dependency audits and exact-image security on `sha256:328cac200b51bee221140d5e9256e860761cff0434aca358dd711ae2a187fa66`. Only full runs on the checksum-verified Node 22.24.0 distribution were counted; an incomplete cached npm did not launch verification. Final `node scripts/traceability.mjs`, `node scripts/secrets.mjs` and `git diff --check` passed. T03 is dependency-ready but not authorized or started. No push or deployment.
