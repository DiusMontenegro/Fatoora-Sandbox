# Design MAX recipe

Design MAX tooling is already declared and locked in this starter. Client UI
activation is intentionally NOT APPLICABLE until the approved project documents
and activation metadata exist. Do not install the baseline packages again.
Prior foundation evidence is archived separately; verify the current candidate.
Native element selection and optional direct editors are not certified by the
baseline browser tests.

## Compatibility baseline

The current repository baseline is Next.js 16.5.0, React 19.2.0, TypeScript
5.9.3, Node 22.18+ and npm. The manifest and lockfile declare the following versions; shadcn is optional:

| Package | Declared version / optional CLI | Classification | Compatibility/notes |
| --- | --- | --- | --- |
| `tailwindcss` | 4.3.5 | UI dependency | Package metadata supports React ranges and Node >=20. |
| `@tailwindcss/postcss` | 4.3.5 | UI build dependency | Official Next/Tailwind Next.js recipe. |
| `postcss` | 8.5.34 | UI build dependency | Engines accept Node 22. |
| `lucide-react` | 1.89.0 | UI dependency | React 16.5.1–19 peer range includes React 19. |
| `@playwright/test` | 1.65.2 | Development dependency | Node engine >=22.12.0; package metadata checks passed. |
| `@axe-core/playwright` | 4.14.1 | Development dependency | Declares Playwright core >=1.0.0; exact lock pairing required. |
| `shadcn` CLI | 4.24.1 | Workstation/codegen only | Node >=20.18.1. Components are source-owned; do not blanket install components. |

Install the locked baseline with `npm ci` and `npx playwright install chromium`
(on CI use `--with-deps` as configured). Historical verification is not a
substitute for running the gates on the current candidate.

## Activation contract

Require all UI activation documents and exact mappings before client implementation:

1. Approved PRD Section 5 and Section 9 UI requirements.
2. Approved ARCHITECTURE Section 7 and ticket mappings.
3. Approved root STATUS entry selecting UI activation.
4. Approved root DESIGN.md generated from
   `docs/templates/DESIGN.template.md`.
5. Valid `DesignActivation` metadata matching
   `src/domain/design-activation.ts`.

Backend-only projects must use explicit `backend-only` activation with rationale.
A missing, malformed or bypass-shaped value fails closed. The neutral health page
is infrastructure, not a client product UI.

## Activation metadata

P05 prepares `.github/design-max.activation.json` as part of the approved plan.
For UI projects, use exactly:

```json
{"version":1,"mode":"ui","prdDocument":"PRD.md","architectureDocument":"ARCHITECTURE.md","designDocument":"DESIGN.md","statusDocument":"STATUS.md"}
```

For a genuinely backend-only project, use exactly the following shape and replace
the example rationale with the approved reason:

```json
{"version":1,"mode":"backend-only","rationale":"The approved scope has no client UI."}
```

The untouched starter must not contain client activation metadata or root client
planning documents. If P04 creates those documents before P05, activation checks
will fail closed until the approved metadata and required documents are present.
Do not bypass the verifier; complete planning before running the implementation gate.

## Conditional additions

Tailwind, PostCSS, Lucide, Playwright and axe are already locked. Use the existing
components and tooling first. Only when an approved UI ticket needs new shadcn
components, review the CLI and run `npx shadcn@4.24.1 init` if appropriate to the
actual repository. Do not install an entire component kit or initialize it for
backend-only work. Commit only source components and dependencies actually used.

Configure Tailwind through `postcss.config.mjs` and `src/app/globals.css`.
Keep semantic CSS tokens in the implementation. The DESIGN.md documents intent
and acceptance; it must not duplicate a second source of styling truth.

## Verification

Use the existing gate interface; do not create a fourth gate:

```sh
npm run verify -- fast
npm run verify -- local
npm run verify -- release
npm test
```

The Local and Release gates run synthetic Playwright responsive, keyboard, axe and screenshot comparison checks. Fast runs static checks and unit tests only (no browser or Docker). Approved baseline PNGs are mandatory on each supported comparison platform; see the visual review runbook.
For activated client UI work, extend tests with applicable project-specific checks:

- applicable changed-component lint/typecheck/tests;
- deterministic synthetic fixtures and isolated sessions;
- Playwright viewports 390px, 768px and 1440px by default;
- keyboard/focus and responsive assertions;
- axe detectable WCAG 2.2 AA checks with explicit severity policy;
- reviewed visual baselines and intentional-diff approval;
- built production-image checks excluding Playwright, axe, browser tooling,
  editor overlays, source metadata and synthetic fixture data.

Automated checks do not certify human visual acceptance or WCAG conformance.

## Rollback and removal

Before adding client UI packages, record the pre-change manifest and lockfile
commit. To roll back a client UI extension:

1. Revert only the approved UI ticket's component/source and recipe changes.
2. Restore the exact manifest and lockfile pair.
3. Remove Playwright browser caches and local reports, not shared repository
   state or unrelated user files.
4. Run `npm ci --no-audit --no-fund`, Fast, Local and applicable security checks.
5. Confirm no editor overlays are exposed and the baseline synthetic fixture
   still returns 404 in production. Preserve the fixture and tests for future gates.

Do not remove generated Next.js sections or unrelated V4 infrastructure.

## Limitations

React Grab and Onlook are not enabled. Direct visual editing requires separate
compatibility, security, license, data-handling and human approval evidence.
No external screenshots or production data may be uploaded. Verify each changed dependency and actual client UI in an isolated environment
before release. Automated screenshot comparison detects differences against an approved baseline, not aesthetic quality or accessibility conformance.
