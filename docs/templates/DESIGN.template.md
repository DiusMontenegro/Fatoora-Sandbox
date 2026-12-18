# DESIGN

**Project:** [Approved project name]
**Status:** Proposed | Approved
**PRD version:** [stable revision]
**Activation:** ui

## 1. Product Purpose and User Journeys

- Product purpose: [approved purpose]
- Primary users: [approved roles]
- User goals and critical journeys:
  - [Stable PRD ID] - [journey and measurable outcome]
- Explicit exclusions: [out-of-scope experience]

## 2. Visual Direction and Brand

The starter uses a monochrome palette, strong sans-serif headings, fine dividers,
rounded white cards, soft gray inputs and pill-shaped primary actions. Use the
semantic tokens in `src/app/globals.css` and view `/design-max-fixture` locally.
Record any approved client-specific changes below.

- Approved direction: [concrete, licensed visual references]
- Brand assets: [actual assets or approved proposed placeholders]
- References: [approved URLs or local files]
- Constraints: [brand, legal, prohibited styles]
- Typography intent: [approved family and loading strategy]
- Icon and image policy: [licensed sources and optimization plan]

## 3. Semantic Foundations

Use semantic CSS tokens; do not duplicate values in this document and styles.

| Token family | Intent | Required states |
| --- | --- | --- |
| Color | surface, text, border, accent, success, warning, danger | default, hover, focus, disabled, selected |
| Type | display, heading, body, label, caption, code | hierarchy and line-height |
| Space | inline, block, inset, stack scales | compact and comfortable density |
| Shape | radii, borders, dividers | rounded/flat rules and boundaries |
| Elevation | surface depth | only for justified overlays |
| Motion | duration and easing | reduced-motion alternative |
| Grid | columns and gutters | breakpoints and content max-width |

- Breakpoints: 390px mobile, 768px tablet, 1440px desktop; add required widths.
- Reduced motion: remove nonessential animation and preserve state feedback.

## 4. App Shell and Route Matrix

| Route | Purpose | Layout | Navigation | Required states | PRD ID | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| [route] | [task] | [shell] | [entry/exit] | loading, empty, error, success | [PRD-XX-XXX] | [measurable condition] |

Define information architecture, primary navigation, secondary navigation,
page titles, breadcrumbs, and content-density rules.

## 5. Components

| Component | Variants | Interaction | Responsive behavior | Accessibility |
| --- | --- | --- | --- | --- |
| [name] | [variants] | [states/keyboard] | [width behavior] | [label/focus/contrast] |

Reuse components before creating variants. Document only components required
by approved PRD screens. Do not create generic component factories.

## 6. Screen and State Acceptance

For every affected route or journey, record measurable acceptance:

| Screen/state | Fixture | Viewports | Keyboard/focus | Visual result | Acceptance |
| --- | --- | --- | --- | --- | --- |
| normal | [fixture] | 390, 768, 1440 | [tabs/order] | [expected] | [condition] |
| loading | [fixture] | [viewports] | [focus] | [expected] | [condition] |
| empty | [fixture] | [viewports] | [focus] | [expected] | [condition] |
| error | [fixture] | [viewports] | [focus] | [expected] | [condition] |
| validation | [fixture] | [viewports] | [focus/error] | [expected] | [condition] |
| success | [fixture] | [viewports] | [feedback] | [expected] | [condition] |
| disabled/permission/confirmation | [fixture] | [viewports] | [behavior] | [expected] | [condition] |

## 7. Accessibility, Localization and Evidence

- Target: WCAG 2.2 AA outcomes detectable and manually verified.
- Keyboard and focus: logical order, visible focus, escape behavior, dialogs.
- Contrast and touch: approved contrast and touch-target thresholds.
- Localization: [locales], text expansion, dates/numbers, RTL when approved.
- Browser evidence: Chromium and project-required engines/devices.
- Human review: required for subjective appearance and intentional baselines.
- Automation: Playwright/axe results are not a substitute for conformance review.

## 8. Browser Evidence and Performance

| Item | Tool/fixture | Threshold | Result/approval |
| --- | --- | --- | --- |
| 390px mobile | [fixture] | no clipping/overflow | NOT VERIFIED |
| 768px tablet | [fixture] | no clipping/overflow | NOT VERIFIED |
| 1440px desktop | [fixture] | no clipping/overflow | NOT VERIFIED |
| Critical journey | [fixture] | [completed steps] | NOT VERIFIED |
| Accessibility | [tool/check] | no unresolved required failures | NOT VERIFIED |
| Visual baseline | [baseline path] | reviewed intentional diff only | NOT VERIFIED |
| Performance | [measured condition] | [project-specific budgets] | NOT VERIFIED |

Do not update baselines automatically. Record approved baselines and exceptions
in the project STATUS ledger; keep ephemeral captures external to the candidate SHA.
