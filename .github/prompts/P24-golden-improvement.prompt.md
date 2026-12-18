---
name: P24-golden-improvement
agent: agent
description: Promote only proven reusable Golden improvements
---
Use `node scripts/recovery.mjs promotion REF ...` with occurrence references from
existing evidence. Distinct references qualify for review, not approval; verify
they describe independent observations, the root cause and why controls missed it.
Link actual recurrences to existing ticket evidence. Show a sanitized reproducer,
the smallest candidate constraint or regression test, a legal case that still
passes, and the failing-before/passing-after result. Prefer architecture and
types to a new lint rule. A single failure is not recurrence.

Exclude client data and branding. Re-check dependencies and gates, and propose a dependency-ordered, backward-compatible amendment;
obtain approval before changing permanent guardrails. Re-certify the candidate.
For an optional skill, compare the same representative task with and without
it; keep observed correctness, steps and verification separate from estimates.
Do not promote or remove a skill without comparative evidence.
