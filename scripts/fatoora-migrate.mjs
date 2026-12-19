import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Client } from "pg";
import { neonPair } from "./fatoora.mjs";

function connection(args) {
  if (args.length === 1 && args[0] === "--local") {
    const url = URL.parse(process.env.DATABASE_URL_UNPOOLED ?? "");
    if (url?.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
        !url.port || url.pathname !== "/app" || url.search || url.hash) {
      throw new Error("Local migration requires an explicit loopback DATABASE_URL_UNPOOLED for app.");
    }
    return { connectionString: url.href, ssl: false };
  }
  if (args.length !== 2 || args[0] !== "--approved-neon-endpoint") {
    throw new Error("Use --local or --approved-neon-endpoint HOST after branch and rollback approval.");
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("TLS verification is required.");
  const [, direct] = neonPair(parseEnv(readFileSync(".env", "utf8")));
  if (direct.hostname !== args[1]) throw new Error("Confirmed endpoint does not match the configured Neon branch.");
  direct.search = "";
  return { connectionString: direct.href, ssl: { rejectUnauthorized: true }, enableChannelBinding: true };
}

async function migrate(config) {
  const db = new Client({ ...config, connectionTimeoutMillis: 8000, query_timeout: 12000 });
  const name = "001_fatoora.sql";
  const sql = readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const checksum = createHash("sha256").update(sql).digest("hex");
  try {
    await db.connect();
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '10s'; SET LOCAL search_path = public");
    await db.query("SELECT pg_advisory_xact_lock(405001)");
    await db.query(`CREATE TABLE IF NOT EXISTS fatoora_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows: [existing] } = await db.query("SELECT checksum FROM fatoora_migrations WHERE name = $1", [name]);
    if (existing && existing.checksum !== checksum) throw new Error("Applied migration differs from source.");
    if (!existing) {
      await db.query(sql);
      await db.query("INSERT INTO fatoora_migrations (name, checksum) VALUES ($1, $2)", [name, checksum]);
    }
    await db.query("COMMIT");
    console.log((existing ? "Already applied " : "Applied ") + name);
  } catch {
    try { await db.query("ROLLBACK"); } catch { /* Connection close also rolls back uncommitted work. */ }
    throw new Error("Migration not confirmed. Check the target, schema conflicts and recorded migration checksum before retrying.");
  } finally {
    await db.end();
  }
}

let config;
try { config = connection(process.argv.slice(2)); }
catch {
  console.error("Invalid migration target. Use an explicit loopback URL or a confirmed direct Neon endpoint.");
  process.exitCode = 1;
}
if (config) {
  try { await migrate(config); }
  catch { console.error("Migration not confirmed. Verify the target and recorded migration checksum."); process.exitCode = 1; }
}
