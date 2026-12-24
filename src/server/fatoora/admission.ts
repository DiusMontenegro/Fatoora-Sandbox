import { timingSafeEqual } from "node:crypto";
import { deploymentPolicy } from "../../env";
import { route } from "../../domain/ingress";

// Only a trusted reverse proxy may assign opaque, bounded client identifiers.
// No X-Forwarded-For parsing: the direct Render origin has no trusted identity.
function clientKey(request: Pick<Request, "headers">) {
  const secret = process.env["FATOORA_INGRESS_SECRET"];
  const proof = request.headers.get("x-fatoora-ingress");
  const key = request.headers.get("x-fatoora-client");
  if (!secret || secret.length < 32 || !proof || !key || !/^[A-Za-z0-9_-]{1,64}$/.test(key)) return "";
  const expected = Buffer.from(secret);
  const actual = Buffer.from(proof);
  return actual.length === expected.length && timingSafeEqual(expected, actual) ? key : "";
}

export function authorizedPage(headers: Headers) {
  const policy = deploymentPolicy(process.env);
  return policy === "local" || (policy === "protected" && /^[a-f0-9]{64}$/.test(clientKey({ headers })));
}

// Run before routing and again at the handler. Only the actual health handler
// can consume the anonymous exception; it cannot be used as an API identity.
export function refuseIngress(request: Request, expected?: "ordinary" | "scan" | "health") {
  const policy = deploymentPolicy(process.env);
  if (policy === "local") return;
  if (policy === "invalid") return Response.json({ status: "UNAVAILABLE" },
    { status: 503, headers: { "Cache-Control": "no-store" } });
  const kind = route(request);
  if (kind && (!expected || kind === expected) && (kind === "health" || authorizedPage(request.headers))) return;
  return Response.json({ status: "FORBIDDEN" }, { status: 403, headers: { "Cache-Control": "no-store" } });
}

function limited(seconds: number) {
  return Response.json({ status: "RATE_LIMITED" }, { status: 429,
    headers: { "Cache-Control": "no-store", "Retry-After": String(seconds) } });
}

function budget(perClient: number, aggregate: number, concurrency: number) {
  const clients = new Map<string, number>();
  let reset = 0;
  let total = 0;
  let active = 0;

  return async (request: Request, work: () => Promise<Response>) => {
    const now = performance.now();
    if (now >= reset) {
      reset = now + 60_000;
      clients.clear();
      total = 0;
    }
    const key = clientKey(request);
    const used = clients.get(key) ?? 0;
    if (total >= aggregate || used >= perClient || (!used && clients.size >= 128)) {
      return limited(Math.ceil((reset - now) / 1000));
    }
    if (active >= concurrency) return limited(1);
    clients.set(key, used + 1);
    total++;
    active++;
    try {
      return await work();
    } finally {
      active--;
    }
  };
}

function createAdmission() {
  return { ordinary: budget(90, 180, 12), scan: budget(15, 30, 1) };
}

// Next can bundle handlers separately. Share limits across those bundles.
const runtime = globalThis as typeof globalThis & { fatooraAdmission?: ReturnType<typeof createAdmission> };
export function admit(kind: "ordinary" | "scan", request: Request, work: () => Promise<Response>) {
  const refusal = refuseIngress(request, kind);
  if (refusal) return Promise.resolve(refusal);
  runtime.fatooraAdmission ??= createAdmission();
  return runtime.fatooraAdmission[kind](request, work);
}
