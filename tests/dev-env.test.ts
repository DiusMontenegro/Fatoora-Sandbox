import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

const launcher = readFileSync(new URL("../scripts/dev.mjs", import.meta.url), "utf8");
// Exercise the real launcher and env loader without starting a listening server.
const inspection = launcher.replace(
  'await import("next/dist/bin/next");',
  'console.log(JSON.stringify({ port: process.env.PORT, args: process.argv.slice(2) }));',
);

it.each([
  { development: "12001", local: undefined, explicit: undefined, expected: "12001" },
  { development: undefined, local: "12002", explicit: undefined, expected: "12002" },
  { development: "12001", local: "12002", explicit: "12003", expected: "12003" },
  { development: undefined, local: undefined, explicit: undefined, expected: "10000" },
])("selects development port $expected without production settings", (settings) => {
  const directory = mkdtempSync(path.join(tmpdir(), "golden-dev-env-"));
  try {
    writeFileSync(path.join(directory, ".env.production"), "PORT=12004\n");
    if (settings.development) {
      writeFileSync(path.join(directory, ".env.development"), `PORT=${settings.development}\n`);
    }
    if (settings.local) {
      writeFileSync(path.join(directory, ".env.local"), `PORT=${settings.local}\n`);
    }
    const output = execFileSync(process.execPath, ["--input-type=module", "--eval",
      `process.chdir(${JSON.stringify(directory)});\n${inspection}`, "--", "launcher", "--hostname", "127.0.0.1"], {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: { NODE_ENV: "development", ...(process.env["SystemRoot"] && { SystemRoot: process.env["SystemRoot"] }),
        ...(settings.explicit && { PORT: settings.explicit }) },
      encoding: "utf8", timeout: 10_000,
    });
    expect(JSON.parse(output)).toEqual({ port: settings.expected,
      args: ["dev", "--hostname", "127.0.0.1"] });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
