# Optional client capabilities

This guide describes extension points, not included features or a product
roadmap. The base template provides Next.js HTTP routes, a shared PostgreSQL
pool, a fixed local Python worker adapter, and an anonymous `/api/health` probe.
It does not include client authentication, business schemas, an ORM, migrations,
queues, object storage, or a UI component kit.

Before adding an integration, require an explicit client need and read that
client's `PRD.md` and `ARCHITECTURE.md`. Decide ownership, data flow, secrets,
failure behavior, and verification first. Add only the required dependency;
do not scaffold empty layers or create fictional client documents.

| Capability | Current baseline | Guardrail when a client requires it |
| --- | --- | --- |
| Identity and authorization | No auth provider or business session | Derive organization scope from the server session; deny access by default and check permissions at each business route/action. |
| Business data model | PostgreSQL pool only; no business schema, ORM, or migration tool | Keep domain rules separate from transport and persistence. Scope tenant reads/writes by `org_id`; use one checked-out client for each transaction. |
| UI components and icons | Tailwind, PostCSS and Lucide locked; no shadcn component kit | For an approved UI ticket, follow the repository's accessible Tailwind/shadcn/ui/lucide standards; install only what the ticket needs. |
| Queues, jobs, and file storage | Python is a local process, not a service; no queue or object-storage adapter | Keep worker calls server-side. Do not add an HTTP worker listener. Require bounded inputs, finite timeouts, safe errors, and idempotency for uploads/jobs. |
| External services | No client provider is configured | Keep credentials server-side, validate configuration at runtime, bound requests, and test failure behavior without contacting client systems. |

This template's dependency manifests and environment parser define the actual
baseline. Re-check them before treating any capability as installed.

For an approved UI ticket, default to accessible React Server Components and
put interactivity in client leaves. Use Tailwind, shadcn/ui, and lucide-react;
choose a high-contrast zinc/slate palette, crisp borders, generous spacing, and
tabular numbers. Provide loading, empty, and retryable error states; use toasts
for mutation feedback and drawers for record inspection. The component patterns are client-work standards; the baseline styling and icon packages are already locked. Follow the approved DESIGN.md rather than forcing a fixed palette.

Design MAX is activated only for an approved UI-bearing project. Generate and
approve a root `DESIGN.md` from [the Design template](./docs/templates/DESIGN.template.md),
map PRD/ARCH/STATUS requirements, and use the [P01-P25 prompt index](./.github/prompts/README.md).
Missing or malformed UI activation metadata fails closed. Visual tooling and
direct editors are development-only and require separate compatibility and
approval evidence.

The conditional package and tooling policy is documented in
[the Design MAX recipe](./docs/recipes/design-max.md). Tailwind, Lucide, Playwright and axe are already declared and locked; client UI
activation and optional shadcn components remain subject to approval.
