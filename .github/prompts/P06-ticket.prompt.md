---
name: P06-ticket
agent: agent
description: Implement only the next eligible bounded ticket
---
Selected implementer. Read AGENTS.md and STATUS in full. Use `npm run ticket:context` as a
read-only index to the matching PRD, ARCHITECTURE and relevant DESIGN sections.
Read shared constraints; expand to full documents when scope or dependencies
are unclear. The index is not approval.

Verify prerequisites, preserve unrelated changes, mark the approved ticket
IN PROGRESS, run `node scripts/recovery.mjs execute TICKET`, and implement only its mapped scope. Keep test mappings current.
For UI work, inspect the rendered UI before/after, add client screenshot
comparisons and obtain explicit human approval for baseline changes. Never
update snapshots during a gate.

Run targeted checks, applicable runtime proof and the full Local Gate. Record
actual evidence in STATUS; validate the proposed DONE row and test paths before
committing. Propose one Conventional Commit and stop for review.
