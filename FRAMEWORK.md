# Golden V4.1 APEX + Design MAX: MAHORAGA (4.1.0)

A single Render web service: Next.js handles HTTP, calls a local Python process over JSON stdio, and queries PostgreSQL through a small shared pool. The only public application endpoint is `GET /api/health`. A synthetic development-only `/design-max-fixture` supports browser verification and returns 404 in production. There is intentionally no client homepage, business schema, ORM, or auth provider.

## V4 to 4.1.0: changes, upgrade and rollback

MAHORAGA adds shared activation validation before ticket selection, import diagnostics
at the offending dependency, and `npm run verify:runtime` for disposable Docker
checks. Probe deadlines cover response bodies and permit cleanup even when no socket
keeps Node alive. No API, database, worker protocol, traceability schema, or
dependency resolution changes. Supported runtime: Node 22.18+ on 22.x.

Upgrade in a separate checkout from the certified V4 commit
`bf3f523b484c1b0c35be2f280b5a23a0adefb8ba`. Review the foundation diff against
client customizations; preserve local configuration and approved baselines. Install
both locks as below. For client plans, run the traceability and Design MAX checks:
correct rejected metadata against the approved documents rather than bypassing it.
Run Local before accepting changes and P02 on the exact clean release candidate.

To roll back the foundation, use a separate checkout of `Golden-V4-APEX-certified`,
verify it resolves to the SHA above, reinstall its locks and verify the original
runtime. Keep the upgrade branch and user changes; do not reset shared branches or
move tags. There is no MAHORAGA database migration. Deployed clients follow the
[image rollback procedure](docs/runbooks/image-promotion.md) with separate approval.

## First-time hardened starter adoption (master repository only)

The source ZIP is a candidate, not a certified release. Keep the previous ZIP and
its release history outside client projects. Extract into a new folder, initialize
Git if necessary, create a private master repository, and perform the locked
installation and screenshot-baseline approval described below. Do not overwrite
an active client repository. Review the diff if applying to an existing master.

```sh
git init
npm ci
uv sync --project python-workers --locked --dev --python 3.12
npx playwright install chromium
```

Install Docker and the pinned Trivy version listed in CI. Use the manual Linux
baseline workflow on the intended candidate branch, review and commit the approved
PNGs, then execute P02 with Astra in a fresh session. Verify hosted CI on the exact
candidate SHA. Use targeted checks while iterating; a new candidate SHA requires
fresh P02 certification. Tag only after separate human approval. Never move an existing tag.

## Start a client project

Prerequisites: Git, **Node 22.18+** (22.x), npm, [uv](https://docs.astral.sh/uv/getting-started/installation/), and either a Neon connection string or Docker with Compose. Initial downloads and cloud builds may take longer than five minutes.

1. **Create the client repository.** On GitHub, choose **Use this template → Create a new repository**, then clone the **new** repo. If hosting this skeleton yourself, first enable **Settings → General → Template repository** on its GitHub repository.

   ```sh
   git clone https://github.com/YOUR-ORG/YOUR-CLIENT.git
   cd YOUR-CLIENT
   npm ci
   npx playwright install chromium
   uv sync --project python-workers --locked --dev --python 3.12
   node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.env.local', fs.constants.COPYFILE_EXCL)"
   ```

   The same command works in PowerShell and POSIX shells. `EEXIST` means your existing environment was preserved; review it rather than replacing it. uv selects or installs Python 3.12 and creates `python-workers/.venv`; no activation is needed.

2. **Choose a database.** For Neon, create the client's project, open **Connect**, select the database and role, enable **Connection pooling**, and copy the PostgreSQL URL into `DATABASE_URL` in `.env.local`. Follow the [database URL requirements](#database-url-requirements) below. Use separate development and production credentials. For local-only development instead, leave the example URL unchanged and run:

   ```sh
   docker compose up -d --wait db
   ```

3. **Run the application.** From the repository root:

   ```sh
   npm run dev
   ```

   Open <http://localhost:10000/api/health>. Expect HTTP 200:

   ```json
   {"status":"ok","checks":{"python":"ok","database":"ok"}}
   ```

   HTTP 503 identifies the failing dependency. For `python`, rerun the uv sync command. For `database`, check the URL, credentials and reachability; retry after a Neon cold start. Stop the dev server with Ctrl+C; `docker compose down` stops local Postgres without deleting its data.

4. **Check the inherited approved screenshot baselines.** Use the inherited, reviewed platform images; normal gates never regenerate them. Only if the master starter is not yet certified on the current platform, after human authorization, run `npm run visual:baselines -- --review-required tests/e2e/design-max.visual.spec.ts`. Inspect and approve all six images; commit them only after review. For CI Linux baselines, use the manual **Visual baseline candidates (manual review only)** workflow on the same candidate and extract the reviewed PNGs into `tests/e2e/design-max.visual.spec.ts-snapshots/`. Follow the [visual review runbook](docs/runbooks/visual-review.md). Future clones inherit the approved baselines for supported platforms.

5. **Verify the untouched baseline and plan the project.** Stop the dev server, then run `npm run verify -- local` with Docker available. Record the source baseline and actual results. Use P03 for discovery, P04 for PRD and applicable DESIGN, P05 for architecture, STATUS and activation metadata, then P06 one approved ticket at a time. Follow the [Design MAX recipe](./docs/recipes/design-max.md). Use the full Local Gate before ticket completion and P19/P20 with Release Gate and final-SHA CI before deployment.

6. **Promote the verified image.** Run CI manually on the approved application revision to retain the image that passed the Release Gate. After publication approval, push that image to the client's registry and verify its digest. Use the image-backed [Render Blueprint](./render.yaml) on a dedicated deployment branch with manual sync. The template's image reference requires client configuration. Follow the [release and rollback runbook](./docs/runbooks/image-promotion.md) for the commands and first-service setup.

For runtime-only iteration, `npm run verify:runtime` builds a fresh disposable image
and checks health, database loss and recovery, the runtime user, and fixture
exclusion. It accepts no arguments and does not replace Local or Release.

## Runtime contract

| Variable | Local | Container / Render |
| --- | --- | --- |
| `DATABASE_URL` | Neon URL or loopback Postgres from the example | Required secret; no build-time DB connection |
| `NODE_ENV` | `development` (unit tests use `test`) | `production` in the image |
| `PORT` | Defaults to `10000` | Listens on `0.0.0.0` and honors the platform port, default `10000` |

CI runs the shared Release Gate: Fast checks, real browser tests and snapshot comparison, fresh Docker build plus disposable database failure/recovery smoke, then source, dependency and exact-image scans with checksum-verified Trivy 0.77.0. The quick Fast Gate does not launch browsers or Docker. No GitHub secrets are required. For the equivalent local commands, see [AGENTS.md](./AGENTS.md#before-committing). Client-specific extension points are summarized in [OPTIONAL-CAPABILITIES.md](./OPTIONAL-CAPABILITIES.md).

For approved UI-bearing projects, use the [Design MAX template](./docs/templates/DESIGN.template.md),
the [Design MAX recipe](./docs/recipes/design-max.md), the P01-P25
[prompt index](./.github/prompts/README.md), and the design guidance in
[AGENTS.md](./AGENTS.md). Tailwind, PostCSS, Lucide, Playwright and axe are already locked. Client UI
activation requires approved project documents; shadcn components and direct
editors remain optional. Do not regenerate the foundation.

The [visual review runbook](./docs/runbooks/visual-review.md) and
[visual workspace runbook](./docs/runbooks/visual-workspace.md) document browser
capture, native preview/selection fallback, screenshot evidence and optional
editor exclusions. Verify these capabilities on the current workstation; native element selection
is not guaranteed. Use the documented manual fallback if unavailable.

### Container base image refresh

The Dockerfile frontend, Node/Python/uv build images, PostgreSQL service images and GitHub Actions are pinned by digest or commit SHA. To refresh an image, pull the selected supported tag, obtain its digest with `docker image inspect --format '{{index .RepoDigests 0}}' IMAGE`, and scan it with Trivy 0.77.0 for HIGH and CRITICAL findings. For an action, resolve the chosen upstream release tag with `git ls-remote` and pin its commit SHA (use the peeled `^{}` commit for annotated tags). `npm run verify -- release` audits the locked Node dependencies and exports all locked Python dependency groups to a temporary file for `pip-audit`, whose audit tool is locked in `python-workers/uv.lock`. Update every caller of a refreshed image/action, then run `npm run verify -- release`. Do not suppress unresolved findings or treat a failed/unavailable scan as clean.

### Database URL requirements

Before deploying a client project, configure `DATABASE_URL` in Render and in local overrides. For Neon, select the endpoint with a `-pooler` suffix on its first hostname label. For **every remote PostgreSQL connection**, use one `sslmode=verify-full` parameter and no other URL query parameters. For example:

```text
postgresql://USER:PASSWORD@ENDPOINT-pooler.REGION.aws.neon.tech/DB?sslmode=verify-full
```

Replace `sslmode=require` or weaker modes and remove extra query parameters such as libpq's `channel_binding=require`. The Node driver uses channel binding when offered over TLS, but does not enforce libpq's `require` setting. The app configures certificate and hostname verification explicitly. It rejects direct Neon endpoints, duplicate settings, and URL options that could override the validated host or TLS policy.

Plaintext is permitted only for loopback and the exact disposable Docker fixture URL `postgresql://app:app@db:5432/app`. Keep the fixture on a private Docker network; do not use it in a deployment.

## Repository structure

```text
.
├── .github/              # CI, Copilot rules, P01–P25 prompts
├── .vscode/              # Design MAX preview and gate tasks
├── docs/                 # design recipe, runbooks, DESIGN template
├── AGENTS.md             # permanent engineering and design rules
├── OPTIONAL-CAPABILITIES.md
├── src/                  # health, DB, Python adapter, dev-only UI fixture
├── python-workers/       # worker, tests and uv lockfile
├── scripts/              # development, gates, security, activation
├── tests/                # Node unit tests and Playwright browser tests
├── package.json + package-lock.json
├── Dockerfile + docker-compose.yml
├── render.yaml
└── framework / test / style configuration
```

## Baseline provenance and certification

This starter was cleaned from the supplied V4 MAX + Design MAX source archive.
Only historical upgrade documents were removed; relevant operator documentation
was updated. Runtime source, dependencies, lockfiles, test fixtures, tests,
verification scripts and CI/deployment configuration were preserved in that initial cleanup. This hardening revision updates verification, CI, browser tests and documentation; application runtime source and dependency locks remain unchanged.

The original upgrade records report V4 tag `v4-max` at
`6c4c57bd8917023a538394dac140b551249870e9` and Design MAX candidate
`37167c9f0f07bca184d8470815ee404c4b0a4fbe`, with prior Local/Release and CI
results. Preserve the original source archive and separate upgrade evidence
privately. The old results do not certify this cleaned tree or a new commit.
See [hardening validation](docs/hardening-validation.md) for the actual checks and remaining limitations.
Re-run P02 against the exact new candidate SHA before declaring this baseline
internally certified. Do not copy historical upgrade logs into each client repo.

## Fast execution addendum

On a trusted client clone with Node 22.18+ on 22.x, Git, uv and local Docker,
run `npm run setup` to install both locks, install Chromium, start local Compose
Postgres and run the complete Local Gate. It preserves existing environment files
and refuses custom environment overrides; use the manual setup for Neon or custom
configuration. Approved platform snapshots must already exist. Run `npm run dev`
and inspect `/api/health` afterward. Stop previews before verification.

For each new ticket, P06 uses `npm run ticket:context` to identify the next
eligible ticket and matching document sections. It is an index only: read shared
constraints and full documents if necessary. An active ticket requires P07.

Verification now prints per-step elapsed seconds even on failure. Existing npm,
uv and Docker caches remain in use; no gate is skipped or parallelized without
measured evidence. See docs/execution-validation.md for limitations.
