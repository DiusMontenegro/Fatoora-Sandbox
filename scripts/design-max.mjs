import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

// Load the shared TypeScript parser without ambiguous ESM package detection on Node 22.
const { parseDesignActivation } = createRequire(import.meta.url)("../src/domain/design-activation.ts");

const clientDocuments = ["PRD.md", "ARCHITECTURE.md", "STATUS.md", "DESIGN.md"];

export function readWorkspaceActivation(root) {
  const path = resolve(root, ".github/design-max.activation.json");
  const present = clientDocuments.filter((name) => existsSync(resolve(root, name)));
  if (!existsSync(path)) {
    if (!present.length) return null;
    throw new Error("Client documents exist without activation metadata; complete P05 before selecting work.");
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error("Unreadable activation JSON; restore the approved P05 metadata before selecting work.");
  }
  const activation = parseDesignActivation(raw);
  if (activation.mode === "ui") {
    const missing = clientDocuments.filter((name) => !present.includes(name));
    if (missing.length) throw new Error(`UI activation is missing documents: ${missing.join(", ")}. Restore the approved plan before selecting work.`);
  } else if (present.includes("DESIGN.md")) {
    throw new Error("Backend-only activation cannot coexist with root DESIGN.md; reconcile the approved scope in P05.");
  }
  return activation;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const workspace = args.includes("--workspace") ? args[args.indexOf("--workspace") + 1] : process.cwd();
  if (!workspace) {
    console.error("Design MAX activation validation requires --workspace DIRECTORY.");
    process.exitCode = 2;
  } else {
    try {
      const activation = readWorkspaceActivation(resolve(workspace));
      if (!activation) console.log("Design MAX UI checks: NOT APPLICABLE (no client UI activation metadata)");
      else if (activation.mode === "ui") console.log("Design MAX UI checks: ACTIVATED (UI activation metadata and documents valid)");
      else console.log("Design MAX UI checks: NOT APPLICABLE (explicit backend-only rationale recorded)");
    } catch (error) {
      console.error(`Design MAX activation validation failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
