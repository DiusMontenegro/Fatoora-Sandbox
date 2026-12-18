import { describe, expect, it } from "vitest";

import { parseDesignActivation } from "../src/domain/design-activation";

describe("Design MAX activation metadata", () => {
  it("accepts a complete UI activation", () => {
    expect(parseDesignActivation({
      version: 1,
      mode: "ui",
      prdDocument: "PRD.md",
      architectureDocument: "ARCHITECTURE.md",
      designDocument: "DESIGN.md",
      statusDocument: "STATUS.md",
    })).toEqual({
      version: 1,
      mode: "ui",
      prdDocument: "PRD.md",
      architectureDocument: "ARCHITECTURE.md",
      designDocument: "DESIGN.md",
      statusDocument: "STATUS.md",
    });
  });

  it("accepts explicit backend-only activation with rationale", () => {
    expect(parseDesignActivation({
      version: 1,
      mode: "backend-only",
      rationale: "The approved client product has no UI requirements.",
    })).toEqual({
      version: 1,
      mode: "backend-only",
      rationale: "The approved client product has no UI requirements.",
    });
  });

  it.each([
    null,
    {},
    { version: 2, mode: "ui" },
    { version: 1, mode: "ui" },
    {
      version: 1,
      mode: "ui",
      prdDocument: "PRD.md",
      architectureDocument: "ARCHITECTURE.md",
      designDocument: "DESIGN.md",
      statusDocument: "STATUS.md",
      silentBypass: true,
    },
  ])("fails closed for malformed or incomplete UI metadata: %j", (value) => {
    expect(() => parseDesignActivation(value)).toThrow(/activation|UI/i);
  });

  it.each([
    { version: 1, mode: "backend-only" },
    { version: 1, mode: "backend-only", rationale: "" },
    { version: 1, mode: "backend-only", rationale: "x".repeat(501) },
    { version: 1, mode: "unknown" },
  ])("rejects incomplete or unsupported backend activation: %j", (value) => {
    expect(() => parseDesignActivation(value)).toThrow(/activation|metadata|mode/i);
  });
});
