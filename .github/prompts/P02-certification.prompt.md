---
name: P02-certification
agent: agent
description: Automate and certify one exact clean candidate SHA
---

# P02 — Golden Master Certification

Execute using Astra in a fresh Agent session.

## 1. Inspect and Prepare

Read AGENTS.md, README.md, actual repository configuration, Git state and any separately supplied prior evidence.

- Detect missing prerequisites and resolve supported setup issues.
- Install dependencies from both existing lockfiles.
- Verify inherited, approved platform-specific visual baselines. Only generate missing or intentionally changed baselines with explicit authorization; review and commit approved changes before fixing the candidate SHA.
- Establish one exact, clean candidate SHA before final verification.

## 2. Execute Certification

- Execute all mandatory Fast, Local and Release verification gates according to repository instructions.
- Audit Design MAX, including a real native preview and selection demonstration, or explicitly record NOT VERIFIED for that optional capability.
- Verify hosted CI against the exact candidate SHA.
- Diagnose failures and resolve root causes without weakening guardrails.

## 3. Execution Optimization

- Automate all safe, supported certification actions.
- Load only relevant context while respecting mandatory repository instructions.
- Consolidate human approval requests.
- Record execution timings and collect actual evidence.
- Resume from verified checkpoints only when the evidence remains valid.
- Ask the human only when intervention or approval is necessary.

Never bypass mandatory checks, fabricate results or reuse invalidated evidence.

If the candidate SHA changes, invalidate its certification verdict and rerun all mandatory certification gates against the new SHA.

## 4. Certification Report

Create a new certification report outside the candidate containing:

- Exact candidate SHA.
- Executed commands and exit codes.
- PASS, FAIL or NOT VERIFIED results.
- Execution timings and evidence locations.
- Remaining limitations and blockers.
- Final certification verdict.

Prior evidence is not proof for the current candidate SHA.

## 5. Human Approval and Freeze

Stop and request explicit human approval before tagging and freezing the Golden master.

After approval and successful mandatory verification:

- Create the approved version tag.
- Protect the main branch.
- Enable the GitHub template repository.

Never overwrite existing tags or claim release readiness without verified evidence and explicit human approval.

Begin certification immediately.
