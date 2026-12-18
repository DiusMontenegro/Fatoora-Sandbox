---
name: P13-ui-refinement
agent: agent
description: Refine an approved UI element within one UI ticket
---
Sol. Read root DESIGN.md and the mapped PRD/ARCHITECTURE ticket. Inspect the actual
rendered element and screenshot, make only scoped source changes, verify hot reload,
capture before/after evidence, run applicable checks, and limit refinement to two
focused passes unless escalation is needed. Use the native browser only when
verified; otherwise use DevTools and explicit source mapping. Never silently
regenerate baseline snapshots.
