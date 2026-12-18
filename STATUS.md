# Fatoora Sandbox · Execution ledger

2026-12-18: Owner approved the Fatoora Rev 3 plan for setup only. Setup verification passed. Owner separately approved T01 only.

| Ticket | State | Evidence |
| --- | --- | --- |
| T01 | DONE | 20 policy tests; Local and Release passed; incident cc4cef6 resolved at 12120bc |
| T02 | NOT STARTED | - |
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
