# Fatoora Sandbox · MAHORAGA v4.1

Read README.md for setup. Use the existing P04/P05 documents after owner review.
Astra may run setup and the requested single P06 ticket. No automatic routing.
Public synthetic records only. No login, real clients or production Fatoora.
Use npm run local:gate for the full Local Gate with local database overrides.
Prefer types and executable invariants, then focused lint and tests, then prose.
Reproduce a failure, change the smallest relevant code, prove the fix, run required
gates and inspect the diff. Keep normal output to result, evidence, blocker and next
step. Do not dump logs, credentials or repeat the plan. Preserve P10 escalation.

## Plan and hand off work

- Read AGENTS.md and STATUS.md fully. Use npm run ticket:context and relevant
  PRD, ARCHITECTURE and DESIGN sections. Expand context for cross-cutting risk.
- Use stable PRD IDs, a nine-section PRD and nine-section architecture, measurable
  acceptance criteria and dependency-ordered tickets. Keep `STATUS.md` as the
  single execution ledger. P05 creates `.github/traceability.json` and the
  machine-checkable STATUS table using the [traceability contract](docs/traceability.md).
  Only an eligible approved ticket may be implemented.
- Keep one ticket per work context. A fresh-chat handoff should state the exact
  ticket, acceptance criteria, files in scope, verified evidence, and remaining
  constraints; summaries are context, not verification evidence.
- At completion, inspect the diff, run the full Local Gate for implementation
  tickets, record actual commands/results and next eligible ticket in STATUS.md.
  Mark DONE only with passing mandatory checks and required acceptance. Propose
  one Conventional Commit; stop before starting another ticket.
- Use P01 only for approved foundation maintenance and P02 for exact-SHA
  certification. Record any maintenance plan and evidence in a scoped document
  outside client projects; do not restore old upgrade records into client repos.
  After two failed attempts at the same issue, stop and escalate via P10.
- Promote only demonstrated reusable improvements, excluding client data and
  branding. Re-certify affected controls on the final candidate SHA before reuse.
- Do not tag, publish, or deploy without explicit authorization.

## Architecture and safety

- `src/app/` owns HTTP transport. Keep Node-only I/O in `src/server/`; never
  import server-only modules or `src/env.ts` across client boundaries. Reuse
  the existing environment parser and server adapters.
- Keep layers purposeful: `src/domain/` holds pure rules and schemas;
  `src/services/` orchestrates use cases; `src/infra/` holds server-only
  adapters; `src/components/` holds reusable UI. Create them only when needed.
- Keep one bounded pool per Node process and use a pooled Neon URL with
  certificate verification. For transactions, use one checked-out client for
  BEGIN, all statements, COMMIT/ROLLBACK, and release. Parameterize values and
  allowlist identifiers; do not rely on transaction-pooler session state.
- For client business data, derive `org_id` from the server session, scope
  every business read/write to it, and check session permissions before access.
  Keep multi-step writes and audit records in one transaction. Paginate lists
  (20 default, 100 maximum); make uploads and async jobs idempotent.
- Health checks are anonymous, read-only, bounded, and dynamic. Return 503 if
  either the Python ping or PostgreSQL check fails; never expose secrets or
  stack traces. Preserve the standalone Next.js production output.
- Python workers are local scripts, not services. Use the fixed interpreter and
  script, bounded JSON stdio, finite timeout/output, and an allowlisted child
  environment. Preserve the health ping (`{"op":"ping"}` -> `{"ok":true}`),
  its 2.5-second timeout and 4 KiB output limit; invalid requests exit nonzero
  with no stdout. No shell, user-selected executable, HTTP listener, or
  per-request installation; diagnostics stay off stdout. For client jobs, use
  a 30-second default timeout, bounded inputs/outputs, and one sanitized JSON
  error on stdout with a nonzero exit; diagnostics belong on stderr.
- Keep TypeScript strict: no `any`, `@ts-ignore`, or unchecked assertions.
  Validate untrusted input, handle errors explicitly, and translate failures to
  safe boundary responses.
- Keep secrets out of source, logs, client bundles, and CI; never log
  credentials or worker payloads. Production builds must not require client
  secrets, and CI must not use a client database. Preserve Node and uv
  lockfiles. Update every caller when changing a runtime path, probe, port, or
  command.
- Add client-specific layers, dependencies, schemas, or services only when the
  approved client requirements need them. See
  [optional capabilities](./OPTIONAL-CAPABILITIES.md).

## Verification

### Before committing

Use Node 22.18+, Python 3.12, uv, and the repository's shared gates from the
root:

```sh
npm run verify -- fast
npm run verify -- local
```

Fast excludes browser and Docker checks; use it for iteration. Local adds the
full browser suite, including approved screenshot baselines, and a fresh Docker
build with disposable database smoke/failure/recovery checks. Release adds
source, dependency and exact-image security scans. CI uses the same Release
Gate; it does not replace human shipment approval. Before actual client release,
run `node scripts/traceability.mjs --release` to enforce all planned tickets DONE.
Use `npm run verify -- release` for security changes as well. If deliberately
scanning an already built image, pass its exact ID:
`npm run security -- --image sha256:<built-image-id>`.
Install locked dependencies on a clean baseline and whenever either lock changes;
P02 certifies from a clean candidate clone. Never weaken a failed check. Do not
run Fast then Local back-to-back unnecessarily: Local already runs Fast. Documentation-only changes need no test run unless a
documentation check exists.

## Naming

Use PascalCase for React component names and dedicated filenames; retain Next.js
convention filenames such as `page.tsx`. Keep changes focused and follow existing
formatting and error-handling patterns.

## Design MAX

- UI-bearing client projects require approved PRD and ARCHITECTURE mappings plus
  an approved root DESIGN.md generated from `docs/templates/DESIGN.template.md`.
- Activation metadata is schema-validated and fail-closed. P05 must create
  `.github/design-max.activation.json` to match the approved project documents;
  see the Design MAX recipe for exact shapes. Before this planning step is
  complete, client documents without activation metadata will fail the gate.
  Backend-only work requires an explicit rationale; `/api/health` is not client UI.
- P01-P25 workflows live in `.github/prompts/` and may be invoked only in a
  supported Local VS Code session. Permanent rules remain in this file.
- UI implementation requires semantic tokens, native/accessible components,
  bounded motion, responsive states, and actual browser evidence.
- Playwright and accessibility tooling are development/test dependencies.
  React Grab, Onlook and any direct editor remain opt-in and outside baseline.
- Subjective visual acceptance requires human or supported vision evidence.
  Automated checks may report failures but cannot certify human acceptance.
  Normal verification never updates visual baselines. Approve initial or changed
  baselines explicitly using the [visual review runbook](docs/runbooks/visual-review.md).
  Client UI tickets must map their own screenshot comparisons, not just the
  synthetic starter fixture.
- Human approval is required before optional editor installation, paid tools,
  external screenshot/data uploads, deployment, tagging or publication.

## Fresh-context prompt

Use this template when handing a ticket to a new chat:

> Execute P06. Read AGENTS.md, the approved PRD, ARCHITECTURE, STATUS and
> relevant DESIGN sections when applicable. Inspect Git state and select only
> the next dependency-ready approved ticket. Preserve unrelated changes, run
> applicable tests and the full Local Gate, update STATUS with actual evidence,
> propose the commit and stop for review. Do not start another ticket or release.


<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Execution shortcuts

`npm run setup` is local-only and runs the full Local Gate. Use npm run db:check separately for Neon. P06 uses `npm run ticket:context` as a read-only index;
read AGENTS and STATUS fully and expand document context whenever needed.
Timing output is diagnostic, not acceptance evidence by itself.
