import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";

export interface Reader {
  query<Row extends QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
}

// One wall-clock budget from queue entry through the final result. Never use
// this for issuance: losing the connection during COMMIT has different semantics.
export async function boundedRead<T>(pool: Pool, work: (reader: Reader) => Promise<T>): Promise<T> {
  const budget = 4500;
  const deadline = performance.now() + budget;
  const timeout = new Error("Database read deadline exceeded");
  let expired = false;
  let client: PoolClient | undefined;
  const alarm = Promise.withResolvers<never>();
  function stop(error: Error) {
    expired = true;
    alarm.reject(error);
  }
  const timer = setTimeout(() => stop(timeout), budget);

  function checkTime() {
    if (expired || performance.now() >= deadline) throw timeout;
  }

  async function run() {
    const connection = await pool.connect();
    if (expired) {
      connection.release(true);
      throw timeout;
    }
    client = connection;
    connection.on("error", stop);
    checkTime();
    const result = await work({
      async query<Row extends QueryResultRow>(text: string, values?: unknown[]) {
        checkTime();
        const rows = await connection.query<Row>(text, values);
        checkTime();
        return rows;
      },
    });
    checkTime();
    return result;
  }

  let discard = true;
  try {
    const value = await Promise.race([run(), alarm.promise]);
    discard = false;
    return value;
  } finally {
    clearTimeout(timer);
    client?.off("error", stop);
    // Destroy the socket on error/expiry, including an unfinished read-only
    // transaction. A late checkout is handled by run(), not returned twice.
    client?.release(discard);
  }
}

export function readSnapshot<T>(pool: Pool, work: (reader: Reader) => Promise<T>) {
  return boundedRead(pool, async reader => {
    await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await reader.query("SET LOCAL statement_timeout = '1500ms'");
    const result = await work(reader);
    await reader.query("COMMIT");
    return result;
  });
}
