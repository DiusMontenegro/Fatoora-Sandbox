import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { runSpike } from "../src/server/fatoora/clearance.ts";
import { readLocal } from "../src/server/fatoora/onboarding.ts";

try {
  if (process.argv.length !== 3 || process.argv[2] !== "--live-sandbox") throw new Error();
  const local = parseEnv(readLocal(fileURLToPath(new URL("../.env", import.meta.url))));
  const result = await runSpike(local, process.env, process.argv[2], join(homedir(), ".fatoora-sandbox"));
  console.log(JSON.stringify(result));
  if (result.outcome !== "CLEARED") process.exitCode = 1;
} catch {
  console.error("Spike stopped. Check --live-sandbox, policy and private device records. Reconcile before any further submission.");
  process.exitCode = 1;
}
