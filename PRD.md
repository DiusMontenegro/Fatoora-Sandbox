# Fatoora Sandbox · PRD v1.0 Rev 3

Portfolio demo • proposed for owner review • MAHORAGA v4.1

Success means a reviewer can see how one Saudi B2B invoice moves from generation to clearance and inspect evidence when a request fails. Sandbox results do not establish production compliance.

## 1. Sandbox boundary

**PRD-01-001** · A reviewer can inspect a real sandbox clearance using fictional data. Public users may never choose an endpoint, VAT number or payload. No real transaction, production credential, Clerk, login, AI intake, tenant or B2C workflow. Missing configuration must leave reads available and generation disabled.

## 2. Operator access

**PRD-02-001** · Only the operator may onboard one synthetic device. No web onboarding, key export or reset. A wrong OTP must fail without replacing working credentials. Never print keys or Basic auth values.

## 3. Invoice rules

**PRD-03-001** · Generate standard B2B invoice 388 with standard flags 0100000, unique UUID and number, issue date/time, supply date, matching seller identity, fictional buyer, addresses, ICV, PIH, SAR line and tax totals. Three units at SAR 2,500 yield 7,500 net, 1,125 VAT and 8,625 payable. Reject missing buyer or invalid amounts before issuance.

## 4. Clearance proof

**PRD-04-001** · Before product UI work obtain one real sandbox CLEARED response for a fixed sample. Capture sanitized result, warning codes, decoded stamped invoice identity and timestamp. A mock or HTTP 200 alone cannot pass. Stop and replan if unavailable after evening two.

## 5. Persistence and integrity

**PRD-05-001** · Use one shared device chain. After A clears and B is explicitly rejected, C uses ICV 3 and B’s hash. Before issuance a validation failure consumes nothing. Never reuse a generated counter. Verification checks every generated document and reports the first broken ICV without writing.

**PRD-05-002** · T09 P11 integrity hold. Before any new issuance the server must validate the published chain, including rejected records. On mismatch or inability to verify, admit nothing: zero new invoice rows, counter advances, head changes or outbound submissions, including under concurrency. Keep existing results replayable without resubmission. Never repair or rewrite history automatically. Preserve read-only history, QR inspection and verification. Disable Generate on detected failure, retain the warning and provide operator guidance. Measure the impact against the same ten warm synthetic workflows.

## 6. Public API and recovery

**PRD-06-001** · A repeated request key returns its original result without a second submission. Overlapping distinct requests return 409 while busy. Enforce 100 accepted generations per rolling 24 hours globally, including rejected outcomes. Return 429 before a new write or POST. A timeout is UNKNOWN. Never silently regenerate or retry.

## 7. Review and QR

**PRD-07-001** · GET /api/invoices returns a bounded newest-first page of public fields. GET /api/chain/verify returns integrity, count and first mismatch. Details expose sanitized warnings and decoded QR. Never return credentials, raw XML, stack traces or request headers. Missing QR keeps confirmed clearance visible with an explicit warning and fails demo acceptance.

## 8. Public walkthrough

**PRD-08-001** · At / see sandbox disclosure and existing rows. Generate two samples sequentially, inspect second PIH against first hash, scan QR, verify chain and refresh. Both rows persist. On a shared device use relative counters. Require empty, busy, rejected, unknown, quota and unavailable states on phone and desktop.

## 9. Release evidence

**PRD-09-001** · Publishable package includes README, diagram, spec-to-code map, limitations, setup and rollback, 60-second recording and deployment instructions. Measure ten warm calls targeting median ≤5 s and one cold load targeting ≤60 s. Record misses. Public URL verification requires separate deployment approval.

T09 visual acceptance (P11): preserve all 21 Windows comparisons, match all six existing Linux fixture images and obtain human review of 15 Linux dashboard images before baseline inclusion. A repeat capture is not approval.

### Reference register

- [ZATCA technical guideline, especially rejected documents](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- [Developer Portal manual](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf)
- [Neon connection guidance](https://neon.com/docs/connect/connect-from-any-app)

Before implementation pin current XML, security and API documents with revision dates. Record any conflict under P11.
