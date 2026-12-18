---
name: fatoora-setup
agent: agent
description: Prepare Fatoora before development
---
I approve the supplied Fatoora Rev 3 plan for setup only. Read AGENTS.md and README.md. Complete setup, then stop before T01. Check prerequisites and Git identity. Never display .env, database URLs or secrets. Verify git check-ignore .env and review staged paths and the secret scan. In this new dedicated repo only, record plan approval in STATUS.md and create the initial local commit of reviewed starter files, excluding .env and any unrelated changes. No push.
Run npm run setup. After success run npm run db:check, node scripts/design-max.mjs, node scripts/traceability.mjs and npm run ticket:context. Confirm T01 only. Start npm run dev:local and verify /api/health returns 200 with both checks ok and /design-max-fixture loads. Leave preview available. Report PASS or BLOCKED, proof and next action in four lines. No product implementation, migrations, deployments, baseline updates or ticket transitions.
