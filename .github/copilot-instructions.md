# Copilot repository instructions

Follow [AGENTS.md](../AGENTS.md) for stack, architecture, security, ticket,
verification and fresh-context rules.

For approved UI-bearing client work, use the Design MAX workflow:

- Read the approved PRD, ARCHITECTURE, STATUS and root DESIGN.md.
- Treat PRD requirements and security constraints as superior to design intent.
- Use `.github/prompts/` for P01-P25 operating workflows.
- Use `docs/templates/DESIGN.template.md` only as a template; never invent a
  root DESIGN.md or client brand facts.
- Activate UI work only with schema-valid, approved metadata. Backend-only work
  must record an explicit rationale.
- Prefer Server Components and bounded client interactions. Add UI dependencies
  only through an approved UI ticket.
- Inspect actual screenshots and browser behavior before visual acceptance.
- Run the applicable Fast, Local or Release gate; never report a missing review
  or check as passing.
- Preserve existing changes and stop after the current ticket.
