import { checkDatabase } from "../../../server/db";
import { checkWorker } from "../../../server/worker";
import { deploymentPolicy } from "../../../env";
import { refuseIngress } from "../../../server/fatoora/admission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function checkDependencies() {
  const [python, database] = await Promise.allSettled([checkWorker(), checkDatabase()]);
  return {
    python: python.status === "fulfilled" ? "ok" : "error",
    database: database.status === "fulfilled" ? "ok" : "error",
  } as const;
}

// Coalesce overlapping probes so public requests cannot create unbounded children.
// Never cache a completed result; the next probe must observe recovery or failure.
type Checks = Awaited<ReturnType<typeof checkDependencies>>;
const waiters = new Set<(checks: Checks | null) => void>();
let inFlight = false;
let tokens = 2;
let last = performance.now();

function takeStart() {
  const now = performance.now();
  tokens = Math.min(2, tokens + (now - last) / 1000);
  last = now;
  if (tokens < 1) return false;
  tokens--;
  return true;
}

export async function GET(request: Request = new Request("http://localhost/api/health")): Promise<Response> {
  const refusal = refuseIngress(request, "health");
  if (refusal) return refusal;
  if (request.signal.aborted) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  if (deploymentPolicy(process.env) === "protected" && (waiters.size >= 32 || (!inFlight && !takeStart()))) {
    return Response.json({ status: "RATE_LIMITED" },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "1" } });
  }
  // Remove disconnected callers, not just their listeners. Attaching a new
  // promise reaction per join would retain abandoned waiters until timeout.
  const waiter = Promise.withResolvers<Checks | null>();
  waiters.add(waiter.resolve);
  const leave = () => {
    waiters.delete(waiter.resolve);
    waiter.resolve(null);
  };
  request.signal.addEventListener("abort", leave, { once: true });
  if (!inFlight) {
    inFlight = true;
    void checkDependencies().catch(() => null).then(result => {
      inFlight = false;
      for (const resolve of waiters) resolve(result);
      waiters.clear();
    });
  }
  const checks = await waiter.promise;
  request.signal.removeEventListener("abort", leave);
  if (!checks) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  const healthy = checks.python === "ok" && checks.database === "ok";
  return Response.json(
    { status: healthy ? "ok" : "unavailable", checks },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
