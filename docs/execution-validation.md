# Execution optimization — candidate evidence

## Quick start
1. Certify the master using P02, including approved local and Linux screenshots.
2. Create a client repository from the certified template and clone it.
3. On a trusted local Docker workstation, run `npm run setup`. This performs
   locked installs, browser installation, local DB startup and the full Local Gate.
   Existing environment files are preserved; custom/Neon setup remains manual.
4. Run `npm run dev`, inspect `/api/health` (expect both checks ok), then stop preview.
5. Astra: P03 → P04 → P05; approve the plan. Sol: P06 for each ticket, review,
   commit, fresh chat. P06 uses `npm run ticket:context` automatically when the
   agent follows the prompt. VS Code tasks expose both shortcuts.
6. Astra: P19 → P20; approve release only after final evidence.

## Evidence from the artifact environment
- Original guardrail suite: 16/16 passed before changes to the test suite.
- Updated guardrail suite: 22/22 passed, including six new tests. Setup tests
  mock external commands; context tests use temporary synthetic client plans.
  Timing tests verify successful and failed operations retain their outcomes.
- Working-tree secret scan and static import boundary checks passed.
- Traceability and Design MAX activation: NOT APPLICABLE to untouched starter.
- Fast Gate and setup correctly refused Node 22.16.0 (requires 22.18+ on 22.x).
- Docker and Trivy executables unavailable. Real installs, browser screenshots,
  Docker smoke, full gates, hosted CI and production operation NOT VERIFIED.
- No screenshots generated or approved. No certification or release tag created.

## Speed and safety
One setup invocation replaces the manual dependency, browser, environment,
Compose and Local Gate sequence; this reduces operator commands, not proven
runtime. Context selection excludes unrelated numbered sections in the synthetic
fixture, but token savings and real project speed remain unmeasured. The index
is not a substitute for reading shared constraints or human approval. Existing
npm/uv/Docker caching is retained; timing output measures each step. Docker timing
includes nested security timing in Release; do not sum those overlapping values.
No new parallelism or cache policy is introduced without real measurements.
No dependencies, locks, verification commands, screenshot thresholds or CI policy
were changed. Re-certify this exact candidate before reuse. Compare gate timings
on the same workstation and project with cold and warm caches before further tuning.
