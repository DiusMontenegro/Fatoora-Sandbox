import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

const workspaces: string[] = [];

function createWorkspace(): string {
  const workspace = mkdtempSync(join(tmpdir(), `golden-design-max-${randomUUID()}-`));
  workspaces.push(workspace);
  return workspace;
}

function writeActivation(workspace: string, value: unknown): void {
  const directory = join(workspace, ".github");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "design-max.activation.json"), JSON.stringify(value), "utf8");
}

function writeClientDocuments(workspace: string): void {
  for (const name of ["PRD.md", "ARCHITECTURE.md", "STATUS.md", "DESIGN.md"]) {
    writeFileSync(join(workspace, name), `# ${name}\n`, "utf8");
  }
}

function runVerifier(workspace: string) {
  return spawnSync(
    process.execPath,
    [resolve("scripts/design-max.mjs"), "--workspace", workspace],
    { cwd: process.cwd(), encoding: "utf8" },
  );
}

afterEach(() => {
  for (const workspace of workspaces.splice(0)) {
    rmSync(workspace, { recursive: true, force: true });
  }
});

describe("Design MAX shared activation verifier", () => {
  it("returns NOT APPLICABLE for the untouched skeleton", () => {
    const workspace = createWorkspace();
    const result = runVerifier(workspace);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("NOT APPLICABLE");
  });

  it("returns ACTIVATED for complete UI metadata and documents", () => {
    const workspace = createWorkspace();
    writeClientDocuments(workspace);
    writeActivation(workspace, {
      version: 1,
      mode: "ui",
      prdDocument: "PRD.md",
      architectureDocument: "ARCHITECTURE.md",
      designDocument: "DESIGN.md",
      statusDocument: "STATUS.md",
    });

    const result = runVerifier(workspace);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("ACTIVATED");
  });

  it("returns NOT APPLICABLE for an explicit backend-only rationale", () => {
    const workspace = createWorkspace();
    writeActivation(workspace, {
      version: 1,
      mode: "backend-only",
      rationale: "The approved project has no UI requirements.",
    });

    const result = runVerifier(workspace);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("NOT APPLICABLE");
  });

  it("fails closed when client documents exist without metadata", () => {
    const workspace = createWorkspace();
    writeFileSync(join(workspace, "PRD.md"), "# PRD\n", "utf8");

    const result = runVerifier(workspace);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("without activation metadata");
  });

  it("rejects incomplete UI metadata", () => {
    const workspace = createWorkspace();
    writeClientDocuments(workspace);
    writeActivation(workspace, { version: 1, mode: "ui" });

    const result = runVerifier(workspace);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("malformed");
  });

  it("rejects unknown UI metadata fields", () => {
    const workspace = createWorkspace();
    writeClientDocuments(workspace);
    writeActivation(workspace, {
      version: 1,
      mode: "ui",
      prdDocument: "PRD.md",
      architectureDocument: "ARCHITECTURE.md",
      designDocument: "DESIGN.md",
      statusDocument: "STATUS.md",
      silentBypass: true,
    });

    const result = runVerifier(workspace);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("unknown fields");
  });

  it("rejects backend-only metadata with no rationale", () => {
    const workspace = createWorkspace();
    writeActivation(workspace, { version: 1, mode: "backend-only", rationale: "" });

    const result = runVerifier(workspace);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("rationale");
  });

  it("rejects backend-only metadata alongside a root DESIGN.md", () => {
    const workspace = createWorkspace();
    writeActivation(workspace, {
      version: 1,
      mode: "backend-only",
      rationale: "The project has no UI scope.",
    });
    writeFileSync(join(workspace, "DESIGN.md"), "# DESIGN\n", "utf8");

    const result = runVerifier(workspace);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("cannot coexist");
  });
});
