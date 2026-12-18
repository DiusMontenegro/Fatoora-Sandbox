import { checkDatabase } from "../../../server/db";
import { checkWorker } from "../../../server/worker";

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
let inFlight: ReturnType<typeof checkDependencies> | undefined;

export async function GET(): Promise<Response> {
  inFlight ??= checkDependencies().finally(() => {
    inFlight = undefined;
  });
  const checks = await inFlight;
  const healthy = checks.python === "ok" && checks.database === "ok";
  return Response.json(
    { status: healthy ? "ok" : "unavailable", checks },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
