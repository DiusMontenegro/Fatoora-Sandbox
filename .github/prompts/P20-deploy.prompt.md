---
name: P20-deploy
agent: agent
description: Prepare or execute an explicitly approved deployment
---
Run `node scripts/traceability.mjs --release` for final client completion.
Confirm exact SHA, passed CI and gate evidence, target environment, migration
approval, rollback plan and live health smoke. No production operation without
explicit authorization.
Follow `docs/runbooks/image-promotion.md`. Verify the successful manual CI run,
candidate SHA, image ID and immutable registry reference before an approved
manual Blueprint sync. Record the previous digest and live health result.
