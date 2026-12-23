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

References are platform-specific. Each platform has six approved fixture images,
15 interactive dashboard images and six read-only dashboard images. Do not regenerate them.
For an intentional future change, review before/after images and obtain explicit
approval; otherwise fix the regression.

Run `npm run verify -- local` after approval, and the Release Gate before release.
The compare test does not replace human visual inspection, actual keyboard tests,
security, or project acceptance.

## 7. Linux visual tests

Use Ubuntu 24.04 x86-64, Node 22.18+ within 22.x and a fresh checkout without
live configuration. Stop other Next dev servers. Playwright starts two loopback previews:
10010 for the fixture and interactive dashboard (a fresh copy of the page
source without API routes or environment files), 10011 for the real
read-only page. T08 intercepts synthetic API traffic; T09 uses private IPC
to exercise real handlers and a disposable database. T10 asserts the
server-rendered read-only policy with synthetic responses. Neither preview
needs live credentials. From the repository root:

```sh
npm ci --no-audit --no-fund
npx playwright install --with-deps chromium
sudo apt-get install -y --no-install-recommends fonts-dejavu-core=2.37-8 fonts-dejavu-mono=2.37-8
export NEXT_TELEMETRY_DISABLED=1 FATOORA_OFFLINE=1 DATABASE_URL=postgresql://app:app@127.0.0.1:5432/app
FONTCONFIG_FILE="$PWD/tests/e2e/linux-fonts.conf" fc-match system-ui
npx playwright test tests/e2e/design-max.visual.spec.ts
```

Expect DejaVu Sans and six original comparisons in three tests. The Linux
preflight also checks sans-serif and DejaVu Sans Mono for monospace. The
application and Windows continue to use their own defaults. If selection
differs, inspect font packages and the lockfile browser before comparing images.

**Authorized candidate capture only**, not a gate. Use an unused output directory;
retain earlier captures separately. The dashboard suite intercepts API requests
with synthetic fixtures. Keep updates off for the second run.

```sh
set -eu
out=playwright-report/linux-candidates
test ! -e "$out"
spec=tests/e2e/fatoora-t08.spec.ts
npx playwright test --config playwright.candidates.config.ts "$spec" --update-snapshots=missing
(cd "$out" && sha256sum fatoora-t08.spec.ts/*-linux.png > SHA256SUMS && test "$(wc -l < SHA256SUMS)" -eq 15)
npx playwright test --config playwright.candidates.config.ts "$spec"
(cd "$out" && sha256sum --check SHA256SUMS)
```

The manual **Visual baseline candidates** workflow also offers dashboard or
fixture capture as a separate artifact, not a Release Gate. Review all five
states at each width against DESIGN.md. Only after explicit human approval,
copy the reviewed dashboard PNGs unchanged to
`tests/e2e/fatoora-t08.spec.ts-snapshots/`, verify their hashes, and rerun
`npx playwright test tests/e2e/fatoora-t08.spec.ts` with the normal config.
Never promote the gallery, a capture run or a candidate comparison as acceptance.
