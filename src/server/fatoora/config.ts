import { parseSandboxEnv } from "../../env.ts";

const sandboxBase = "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal";
const sandboxEndpoints = new Set([
  sandboxBase + "/compliance",
  sandboxBase + "/compliance/invoices",
  sandboxBase + "/production/csids",
  sandboxBase + "/invoices/clearance/single",
]);

// The integration command must pass its explicit CLI opt-in; no env flag opts in.
// T01 does not load credentials: their sandbox provenance requires onboarding.
export function createSandboxRequest(
  source: Parameters<typeof parseSandboxEnv>[0],
  commandFlag: string | undefined,
  target: string,
): Request {
  const { offline, hasUnverifiedCredentials } = parseSandboxEnv(source);
  if (offline) throw new Error("Sandbox requests are offline.");
  if (commandFlag !== "--live-sandbox") throw new Error("Sandbox requests require explicit --live-sandbox opt-in.");
  if (hasUnverifiedCredentials) throw new Error("Sandbox credentials cannot be loaded from the environment.");
  // Check the raw target before URL parsing can normalize an alias.
  if (!sandboxEndpoints.has(target)) throw new Error("Unsupported sandbox endpoint.");
  return new Request(target, { method: "POST", redirect: "error", credentials: "omit" });
}
