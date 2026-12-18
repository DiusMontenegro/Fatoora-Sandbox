import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const workerSource = readFileSync(path.join(root, "src/server/worker.ts"), "utf8");

function appSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? appSourceFiles(entryPath) : [entryPath];
  });
}

describe("V4-03 server and worker boundaries", () => {
  it("keeps server-only imports out of App Router source files", () => {
    const appFiles = appSourceFiles(path.join(root, "src/app")).filter((file) => /\.(ts|tsx)$/.test(file));
    const forbiddenImport = /(?:from|import\()\s*["'][^"']*(?:src\/env|server\/db|server\/worker)["']/;

    for (const file of appFiles) {
      const source = readFileSync(file, "utf8");
      if (!file.endsWith(`${path.sep}route.ts`)) {
        expect(source, file).not.toMatch(forbiddenImport);
      }
    }
  });

  it("uses a fixed executable, no shell, bounded timeout/output, and an allowlisted environment", () => {
    expect(workerSource).toMatch(/execFile\(/);
    expect(workerSource).toMatch(/cwd: workerDirectory/);
    expect(workerSource).toMatch(/timeout: 2500/);
    expect(workerSource).toMatch(/maxBuffer: 4096/);
    expect(workerSource).toMatch(/env:\s*\{/);
    expect(workerSource).not.toMatch(/shell:\s*true/);
    expect(workerSource).toMatch(/JSON\.parse\(stdout\)/);
  });

  it("does not expose worker diagnostics or protocol errors", () => {
    expect(workerSource).toMatch(/Worker unavailable/);
    expect(workerSource).toMatch(/Invalid worker response/);
    expect(workerSource).not.toMatch(/reject\(error/);
    expect(workerSource).not.toMatch(/console\.(log|error)/);
  });
});
