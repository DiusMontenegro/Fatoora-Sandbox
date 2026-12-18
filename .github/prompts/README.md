# Golden P01-P25 prompt index

These workspace prompt files are supported only in VS Code Local sessions.
The Copilot harness may require agent skills instead; see the official
prompt-file migration guidance. Permanent rules stay in [AGENTS.md](../../AGENTS.md).

| ID | Prompt | Purpose | Default exit |
| --- | --- | --- | --- |
| P01 | [P01-foundation.prompt.md](P01-foundation.prompt.md) | Inspect or upgrade the foundation | Plan or bounded ticket |
| P02 | [P02-certification.prompt.md](P02-certification.prompt.md) | Certify one exact candidate SHA | Certification report |
| P03 | [P03-intake.prompt.md](P03-intake.prompt.md) | Gather client feasibility inputs | Approved discovery record |
| P04 | [P04-prd.prompt.md](P04-prd.prompt.md) | Produce PRD and optional proposed DESIGN | Approval gate |
| P05 | [P05-architecture.prompt.md](P05-architecture.prompt.md) | Generate ARCHITECTURE and STATUS | Approval gate |
| P06 | [P06-ticket.prompt.md](P06-ticket.prompt.md) | Implement one eligible ticket | DONE or BLOCKED |
| P07 | [P07-resume.prompt.md](P07-resume.prompt.md) | Resume interrupted work | Current bounded ticket |
| P08 | [P08-status.prompt.md](P08-status.prompt.md) | Synchronize execution records | Updated STATUS |
| P09 | [P09-scoped-error.prompt.md](P09-scoped-error.prompt.md) | Fix one reproduced scoped error | Verified fix or BLOCKED |
| P10 | [P10-escalate.prompt.md](P10-escalate.prompt.md) | Diagnose repeated failure | Escalation evidence |
| P11 | [P11-scope-change.prompt.md](P11-scope-change.prompt.md) | Evaluate and plan a scope change | Approved amendment |
| P12 | [P12-feature.prompt.md](P12-feature.prompt.md) | Plan a new feature or paid upgrade | Approved bounded ticket |
| P13 | [P13-ui-refinement.prompt.md](P13-ui-refinement.prompt.md) | Refine an approved UI element | Reviewed before/after evidence |
| P14 | [P14-worker.prompt.md](P14-worker.prompt.md) | Implement or audit a Python worker | Verified contract |
| P15 | [P15-migration.prompt.md](P15-migration.prompt.md) | Plan and execute an approved migration | Applied or rollback evidence |
| P16 | [P16-runtime-update.prompt.md](P16-runtime-update.prompt.md) | Update a runtime or dependency | Compatibility evidence |
| P17 | [P17-security.prompt.md](P17-security.prompt.md) | Assess a security change | Findings and gate status |
| P18 | [P18-performance.prompt.md](P18-performance.prompt.md) | Optimize a measured bottleneck | Reproducible result |
| P19 | [P19-audit.prompt.md](P19-audit.prompt.md) | Perform independent pre-merge audit | Audit report |
| P20 | [P20-deploy.prompt.md](P20-deploy.prompt.md) | Prepare or perform approved deployment | Approved deployment evidence |
| P21 | [P21-incident.prompt.md](P21-incident.prompt.md) | Diagnose a production incident | Recovery and prevention |
| P22 | [P22-rollback.prompt.md](P22-rollback.prompt.md) | Plan or execute rollback | Recovery evidence |
| P23 | [P23-handoff.prompt.md](P23-handoff.prompt.md) | Prepare a client handoff | Handoff record |
| P24 | [P24-golden-improvement.prompt.md](P24-golden-improvement.prompt.md) | Promote proven reusable improvements | Approved amendment |
| P25 | [P25-quality.prompt.md](P25-quality.prompt.md) | Assess UI quality and delivery evidence | Evidence report |

No prompt may bypass an approval gate, invent evidence, move a tag, deploy,
install a paid tool, or claim certification.
