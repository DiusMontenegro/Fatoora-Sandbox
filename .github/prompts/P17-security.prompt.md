---
name: P17-security
agent: agent
description: Assess security and run the fail-closed security gate
---
Inspect the change, dependencies, secrets, boundaries and failure behavior.
Use npm run verify -- release for security changes; standalone security scans
require the exact built image ID. Never disclose secret values. Report unavailable checks as NOT
VERIFIED or FAIL and never suppress unresolved Critical/High findings.
