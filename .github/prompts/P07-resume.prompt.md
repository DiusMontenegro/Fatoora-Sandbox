---
name: P07-resume
agent: agent
description: Resume the active ticket from repository ledgers
---
Read AGENTS.md, active STATUS and architecture. Identify the exact ticket,
completed prerequisites and partial evidence. Preserve existing work and continue
only if prerequisites and approval are clear.

Run `node scripts/recovery.mjs execute TICKET` before resuming. If blocked, inspect `status TICKET`, then follow P09/P10; do not start a fresh attempt.
