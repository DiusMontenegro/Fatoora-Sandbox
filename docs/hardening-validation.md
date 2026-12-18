# Hardened starter — verification handoff

This is a targeted hardening revision of the cleaned Golden V4 MAX + Design MAX
starter. No client business code, authentication provider, new service, direct
editor, or new package dependency was introduced. Astra plans/audits, Sol builds,
Instant unblocks. The single Next.js/Python/PostgreSQL container is unchanged.

| Control | Change | Evidence / status |
| --- | --- | --- |
| Fast Gate | Static checks and unit tests only; no browser/Docker | PASS: gate composition test |
| Local Gate | Full browser, approved snapshot comparison and freshly built Docker smoke; cached Next build and small Docker context | Implementation inspected; real runtime NOT VERIFIED |
| Docker cleanup | Unique resources, dynamically allocated loopback port, independent reverse-order cleanup, primary error preserved, exact image ID | PASS: mocked success/failure and cleanup regression tests; real Docker NOT VERIFIED |
| Source secrets | Staged, tracked and non-ignored untracked files; broader patterns; report paths/rules, not values; Trivy source scan in Release | PASS: focused pattern/index/worktree tests and scan of this tree; real Trivy NOT VERIFIED |
| Architecture | TypeScript-resolved transitive client/domain import checks, including aliases | PASS: focused positive/negative tests and existing source scan, using available TS 5.8.3; locked TS 5.9.3 NOT VERIFIED |
| Traceability | Machine-readable PRD/ticket/dependency/test mappings, exact STATUS rows, completion checks and release-completeness command | PASS: focused structural tests; starter has no client docs (NOT APPLICABLE) |
| Design MAX | Real Playwright screenshot assertions for three viewports and two states; explicit baseline approval; keyboard test | Implemented; actual browser run and PNG approval NOT VERIFIED |
| Hosted CI | Shared full Release Gate using exact built image; separate review-only fixture baseline workflow | YAML parsed; hosted execution NOT VERIFIED |
| Native element selection | Workstation demonstration and fallback documented | NOT VERIFIED; depends on installed VS Code tooling |

## Checks actually executed in the artifact environment

- `NODE_PATH=$(npm root -g) npm run test:guardrails` — 16/16 tests passed;
  tests include mocked Docker responses, not real Docker execution. The global
  TypeScript available here is 5.8.3, not the repository's locked 5.9.3.
- `node scripts/secrets.mjs` — passed against the working tree and staged index.
- `NODE_PATH=$(npm root -g) node scripts/architecture.mjs` — passed.
- `node scripts/traceability.mjs` — NOT APPLICABLE, as expected for the starter.
- `node scripts/design-max.mjs --workspace .` — NOT APPLICABLE, as expected.
- `node --check` — all verification scripts and native guardrail tests parsed.
- JSON/YAML configuration parsed; all 25 Copilot prompt files retained.
- All `src/` runtime files, all `python-workers/` files, `package-lock.json`,
  `render.yaml`, `docker-compose.yml` and `next.config.ts` are byte-for-byte
  unchanged from the supplied cleaned starter. Dockerfile only changes build cache.
- `npm run verify -- fast` — correctly blocked on Node 22.16.0; requires 22.18+
  on the 22.x line. Registry DNS/network unavailable, locked dependencies and
  Python 3.12 not installed, Docker and Trivy unavailable. No real browser, Docker,
  dependency/security audit or hosted CI result is claimed.

## Before internal certification

1. Use the required Node/Python/Docker/uv/Trivy toolchain; install both locks.
2. Generate and explicitly approve actual fixture screenshots on local Windows
   (or the actual workstation platform) and Linux CI. Commit approved PNGs. The
   archive does not ship fabricated baseline screenshots. Normal gates fail on
   missing or changed baselines and cannot silently update them.
3. Run the unchanged Local and Release gates; verify native browser capabilities
   on a disposable clone. Native selection is optional and must not be claimed
   if the workstation does not provide it.
4. Use P02 with Astra to audit a clean exact candidate commit and hosted CI, and
   approve the new release tag. Existing certification evidence is historical.

Pattern-based secret scanning and static import/traceability analysis cannot
prove absence of secrets, authorization flaws or semantic test coverage. Trivy
scans the current source and exact image; a complete Git-history incident review
is separate if a credential was ever committed. Docker cleanup covers handled
failures and ordinary interruption; process/daemon crashes or forced termination
may require manually removing only the affected `golden-verify-*` resources.

No speed, token, visual parity, ISO or production-readiness claims are made.
