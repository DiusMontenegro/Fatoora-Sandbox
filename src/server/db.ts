import { Pool } from "pg";

import { getEnv } from "../env";
import { boundedRead } from "./bounded-read";

// Share one bounded pool per Node process, including across development hot reloads.
const runtime = globalThis as typeof globalThis & { goldenSkeletonPool?: Pool };

export function getPool(): Pool {
  if (!runtime.goldenSkeletonPool) {
    const { database } = getEnv();
    // parseEnv has already rejected direct Neon hosts and unverified TLS.
    const pool = new Pool({
      ...database,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: database.host?.endsWith(".neon.tech") ? 4_000 : 2_000,
      query_timeout: 2_000,
    });
    // Idle connections can be closed by the upstream pooler between requests.
    pool.on("error", () => console.error("Postgres idle connection failed."));
    runtime.goldenSkeletonPool = pool;
  }
  return runtime.goldenSkeletonPool;
}

export async function checkDatabase(): Promise<void> {
  await boundedRead(getPool(), reader => reader.query("SELECT 1"));
}
