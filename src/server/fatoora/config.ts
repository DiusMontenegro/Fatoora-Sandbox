import { deploymentPolicy, parseSandboxEnv } from "../../env.ts";

const sandboxBase = "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal";
export const clearanceEndpoint = sandboxBase + "/invoices/clearance/single";
const sandboxEndpoints = new Set([
  sandboxBase + "/compliance",
  sandboxBase + "/compliance/invoices",
  sandboxBase + "/production/csids",
  clearanceEndpoint,
]);

export function createSandboxRequest(
  source: Parameters<typeof parseSandboxEnv>[0],
  commandFlag: string | undefined,
  target: string,
): Request {
  if (commandFlag !== "--live-sandbox") throw new Error("Sandbox requests require explicit --live-sandbox opt-in.");
  return pinnedRequest(source, target);
}

export function generationAllowed(source: Parameters<typeof parseSandboxEnv>[0]) {
  if (deploymentPolicy(source) !== "local") return false;
  const { offline, generationEnabled, hasUnverifiedCredentials } = parseSandboxEnv(source);
  return generationEnabled && !offline && !hasUnverifiedCredentials && source["NODE_TLS_REJECT_UNAUTHORIZED"] !== "0";
}

export function createGenerationRequest(source: Parameters<typeof parseSandboxEnv>[0]) {
  if (!generationAllowed(source)) throw new Error("Sandbox generation disabled.");
  return pinnedRequest(source, clearanceEndpoint);
}

// Environment credentials are unverified; authorization comes only from onboarding.
function pinnedRequest(source: Parameters<typeof parseSandboxEnv>[0], target: string) {
  const { offline, hasUnverifiedCredentials } = parseSandboxEnv(source);
  if (offline) throw new Error("Sandbox requests are offline.");
  if (hasUnverifiedCredentials) throw new Error("Sandbox credentials cannot be loaded from the environment.");
  if (source["NODE_TLS_REJECT_UNAUTHORIZED"] === "0") throw new Error("TLS verification required.");
  // Check the raw target before URL parsing can normalize an alias.
  if (!sandboxEndpoints.has(target)) throw new Error("Unsupported sandbox endpoint.");
  return new Request(target, { method: "POST", redirect: "error", credentials: "omit" });
}
