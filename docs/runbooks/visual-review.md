# Visual review runbook

Use this runbook only for approved UI-bearing tickets with a root DESIGN.md.
Never use production personal data or capture secrets.

## 1. Prepare

1. Read PRD, ARCHITECTURE, STATUS and the relevant DESIGN.md sections.
2. Start the existing preview with `npm run dev`.
3. Open `http://127.0.0.1:10000` or the exact documented route.
4. Use synthetic fixtures, fixed locale/timezone and reduced motion.
5. Disable external network access unless a ticket explicitly requires it.

## 2. Capture

Capture affected normal states and critical edge states at 390px, 768px and
1440px unless the approved DESIGN.md requires additional widths.

Record:

- route and fixture;
- viewport and browser;
- keyboard/focus observations;
- clipping, overlap, overflow and layout shift;
- loading, empty, error, success, validation and destructive states;
- screenshot or trace path external to the candidate SHA.

Mask only justified nondeterministic regions. Never update baselines to hide a
real regression.

## 3. Inspect

Check:

- task hierarchy and primary action;
- readable density and content hierarchy;
- visible focus and predictable keyboard order;
- contrast and touch targets;
- responsive reflow and safe localization/RTL if approved;
- console errors and network failures;
- asset loading and layout stability.

Screenshot capture alone is not visual inspection. Use a supported vision model
or obtain human inspection. Mark the result PASS, FAIL or NOT VERIFIED.

## 4. Refine

Use P13 for at most two focused refinement passes per ticket. For a selected
element, record:

1. actual route and source file;
2. minimal DOM/CSS context;
3. intended DESIGN.md rule;
4. bounded edit;
5. reload result;
6. before/after screenshots;
7. targeted and applicable full gate evidence.

Escalate unresolved blockers rather than continuing infinite visual iteration.

## 5. Approve

Human or supported vision review must approve:

- subjective visual direction;
- intentional screenshot baseline changes;
- documented exceptions;
- final critical-journey evidence.

Automated checks report defects only; they do not certify human acceptance.

## 6. Actual visual regression and initial baseline approval

Local and Release run Playwright `toHaveScreenshot` assertions. Normal tests use
`updateSnapshots: "none"`: missing or changed baselines fail. The fixture compares
initial and success states at the three standard viewport widths (six images).
Client UI tickets add their own screenshot assertions for approved critical states.
A 0.1% pixel-difference limit is the initial tolerance, not a design score.

**One-time starter setup:** the archive intentionally contains no unverified PNGs.
After human authorization and locked dependency installation, stop other preview
servers and run from the repo root:

```sh
npm run visual:baselines -- --review-required tests/e2e/design-max.visual.spec.ts
```

Review all six PNGs against the rendered fixture and approve explicitly. Commit
only the approved baseline PNGs in `tests/e2e/design-max.visual.spec.ts-snapshots/`.
They are OS-specific (e.g. `-win32.png`, `-linux.png`) because fonts and rasterization
vary. To generate Linux fixture candidates matching the Ubuntu 24.04 CI runner,
run the separate manual GitHub workflow **Visual baseline candidates (manual
review only)** on the intended trusted candidate branch. Download its artifact,
review the images and copy approved PNGs into that same directory. Do not treat the
capture workflow as CI verification; commit the images and rerun the real CI.

For a new client screen, use the same explicit capture command with the relevant
client `tests/e2e/...spec.ts` path on the supported local platform and Linux test
environment. Use synthetic data only, fixed fonts/locale and deterministic state.
Never use a capture run as release proof or auto-update snapshots in CI. If a
change is intentional, review before/after images and approve the diff; otherwise
fix the regression. An OS/browser/font change may require a new reviewed baseline.

Run `npm run verify -- local` after approval, and the Release Gate before release.
The compare test does not replace human visual inspection, actual keyboard tests,
security, or project acceptance.
