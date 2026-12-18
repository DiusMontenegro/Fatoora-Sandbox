import { Pool } from "pg";

import { getEnv } from "../env";

// Share one bounded pool per Node process, including across development hot reloads.
const runtime = globalThis as typeof globalThis & { goldenSkeletonPool?: Pool };

export function getPool(): Pool {
  if (!runtime.goldenSkeletonPool) {
    const pool = new Pool({
      ...getEnv().database,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 2_000,
      query_timeout: 2_000,
    });
    // Idle connections can be closed by the upstream pooler between requests.
    pool.on("error", () => console.error("Postgres idle connection failed."));
    runtime.goldenSkeletonPool = pool;
  }
  return runtime.goldenSkeletonPool;
}

export async function checkDatabase(): Promise<void> {
  await getPool().query("SELECT 1");
}
