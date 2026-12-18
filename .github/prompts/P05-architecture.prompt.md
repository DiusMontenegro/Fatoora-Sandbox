---
name: P05-architecture
agent: agent
description: Generate the architecture and STATUS execution ledger
---
Astra. Read the approved PRD, AGENTS.md, existing architecture and DESIGN.md when
UI scope is activated. Produce exact nine-section architecture and STATUS records,
stable requirement mappings, bounded dependencies and an activation decision.
Prepare .github/design-max.activation.json using the exact schema in the Design
MAX recipe, aligned with the approved UI documents or backend-only rationale.
Create `.github/traceability.json` and the exact STATUS table from
`docs/traceability.md`. Map every requirement and dependency; map intended
unit/integration and actual client screenshot tests. In each existing ticket section,
identify the implementation files/entry points and required roles/permissions
(or why none apply). Reference PRD acceptance IDs, mapped fixtures/tests, the
verification commands and required runtime or human evidence. Do not copy the
ledger or maintain a second feature map. Use nine ordered numbered
second-level headings in ARCHITECTURE. Run the traceability and activation
validators after planning. Stop for approval; do not implement business features.

Enroll the designated reviewer's public key using the pre-write enrollment command in docs/traceability.md, then include its validated output in the approved planning commit. Never request the private key.
