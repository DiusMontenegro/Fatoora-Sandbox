---
name: P09-scoped-error
agent: agent
description: Reproduce and fix one bounded error
---
Detect and reproduce one ticket-scoped failure. Diagnose its cause, make the
smallest repair, rerun the reproducer and applicable gate, and record the actual
outcome. Automated readiness polling is not a repair; an agent repair changes
the implementation and needs verification.

Inspect `node scripts/recovery.mjs status TICKET`. A failed shared gate opens
the incident automatically. For a targeted reproducer use `open TICKET FAILURE`
before editing. Reserve each attempt with `repair TICKET new-diagnosis`.
For same-failure, scope, security, integrity, destructive or approval, pass
that condition instead to record the stop. Reproduce and rerun Local (Release
for Release failures). Only a verified full gate closes the incident; record
the reproducer evidence in STATUS. See docs/traceability.md for interrupted
attempts and human-signed reopening.

Escalate via P10 after at most two unsuccessful repairs. Stop earlier on a
repeated failure without a new diagnosis, unauthorized scope expansion,
security uncertainty, or a destructive operation. Never suppress the failure,
weaken a test or bypass approval.
