import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { initialPih, sampleBuyer } from "../src/domain/fatoora/invoice";
import { createInvoiceRepository } from "../src/server/fatoora/repository";

const container = "fatoora-t05-" + randomUUID();
const enabled = process.env["FATOORA_TEST_POSTGRES"] === "1";
const image = "postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf";
const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", timeout: 120_000 }).trim();
function databaseUrl() {
  const binding = docker("port", container, "5432/tcp");
  if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error("Unexpected PostgreSQL binding");
  return "postgresql://app:app@" + binding + "/app";
}
let pool: Pool;
let url: string;
let started = false;
const details = {
  buyer: sampleBuyer, item: "Synthetic item", issuedAt: new Date("2026-01-01T12:00:00Z"),
  quantity: 3, unitPrice: "2500.00",
};
const initial = { nextIcv: 1, previousHash: initialPih, activeUuid: null };

function migrate() {
  return execFileSync(process.execPath, ["scripts/fatoora-migrate.mjs", "--local"], {
    env: { ...process.env, DATABASE_URL_UNPOOLED: url }, encoding: "utf8", timeout: 15_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function ready() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const probe = new Pool({ connectionString: url, connectionTimeoutMillis: 500 });
    try { await probe.query("SELECT 1"); return; }
    catch { await new Promise(resolve => setTimeout(resolve, 250)); }
    finally { await probe.end(); }
  }
  throw new Error("Disposable PostgreSQL did not start");
}

async function fixture() {
  const repo = createInvoiceRepository(pool);
  const device = randomUUID();
  await repo.createDevice(device);
  return { device, repo };
}

describe.skipIf(!enabled)("T05 disposable PostgreSQL", () => {
  beforeAll(async () => {
    docker("run", "-d", "--name", container, "-p", "127.0.0.1::5432",
      "-e", "POSTGRES_USER=app", "-e", "POSTGRES_PASSWORD=app", "-e", "POSTGRES_DB=app", image);
    started = true;
    url = databaseUrl();
    pool = new Pool({ connectionString: url });
    await ready();
  }, 150_000);

  afterAll(async () => {
    try { await pool?.end(); }
    finally { if (started) docker("rm", "-fv", container); }
  }, 30_000);

  it("rolls back a failed migration, preserves existing data, and reapplies safely", async () => {
    await pool.query("CREATE TABLE invoices (marker text); INSERT INTO invoices VALUES ('keep')");
    expect(migrate).toThrow();
    expect((await pool.query("SELECT to_regclass('devices') AS relation")).rows[0]?.relation).toBeNull();
    expect((await pool.query("SELECT to_regclass('fatoora_migrations') AS relation")).rows[0]?.relation).toBeNull();
    expect((await pool.query("SELECT marker FROM invoices")).rows[0]?.marker).toBe("keep");
    await pool.query("ALTER TABLE invoices RENAME TO preexisting_invoices");
    expect(migrate()).toContain("Applied 001_fatoora.sql");
    expect(migrate()).toContain("Already applied");
    expect((await pool.query("SELECT marker FROM preexisting_invoices")).rows[0]?.marker).toBe("keep");
  });

  it("consumes no counter for invalid data or an insert followed by a failed head update", async () => {
    const { repo, device } = await fixture();
    await expect(repo.issue(device, randomUUID(), initial, { ...details, unitPrice: "0" })).rejects.toThrow();
    await pool.query(`CREATE FUNCTION fail_head() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'test head failure'; END $$;
      CREATE TRIGGER fail_head BEFORE UPDATE ON devices FOR EACH ROW EXECUTE FUNCTION fail_head()`);
    try {
      await expect(repo.issue(device, randomUUID(), initial, details)).rejects.toThrow();
      expect((await pool.query("SELECT 1 FROM invoices WHERE device_id = $1", [device])).rowCount).toBe(0);
      expect(await repo.getHead(device)).toEqual(initial);
    } finally {
      await pool.query("DROP TRIGGER fail_head ON devices; DROP FUNCTION fail_head()");
    }
  });

  it("fails fast on a held row and commits exactly one of eight concurrent issuances", async () => {
    const { repo, device } = await fixture();
    const lock = await pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT id FROM devices WHERE id = $1 FOR UPDATE", [device]);
      await expect(repo.issue(device, randomUUID(), initial, details)).rejects.toThrow("busy");
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    const results = await Promise.allSettled(Array.from({ length: 8 }, () =>
      repo.issue(device, randomUUID(), initial, details)));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await repo.getHead(device)).toMatchObject({ nextIcv: 2 });
    expect(await repo.verifyChain(device)).toEqual({ ok: true, checked: 1 });
  });

  it("replays a request without allocation and enforces all three unique keys", async () => {
    const { repo, device } = await fixture();
    const key = randomUUID();
    const first = await repo.issue(device, key, initial, details);
    expect(await repo.issue(device, key, initial, details)).toEqual({ ...first, replayed: true });
    const other = await fixture();
    await expect(repo.issue(other.device, key, initial, details)).rejects.toThrow();
    for (const [uuid, request, icv] of [
      [first.uuid, randomUUID(), 2], [randomUUID(), key, 2], [randomUUID(), randomUUID(), 1],
    ]) {
      await expect(pool.query(`INSERT INTO invoices
        (device_id, icv, uuid, request_key, original_xml, invoice_hash, xml_hash, pih, net, vat, gross, issued_at)
        SELECT device_id, $2, $3, $4, original_xml, invoice_hash, xml_hash, pih, net, vat, gross, issued_at
        FROM invoices WHERE uuid = $1`, [first.uuid, icv, uuid, request])).rejects.toMatchObject({ code: "23505" });
    }
  });

  it("persists the largest supported invoice with exact decimal amounts", async () => {
    const { repo, device } = await fixture();
    const invoice = await repo.issue(device, randomUUID(), initial,
      { ...details, unitPrice: "999999999.99", quantity: 999_999 });
    expect(invoice).toMatchObject({
      net: "999998999990000.01", vat: "149999849998500.00", gross: "1149998849988500.01",
    });
  });

  it("continues through rejection, then preserves an ambiguous outcome through PostgreSQL restart", async () => {
    const { repo, device } = await fixture();
    const a = await repo.issue(device, randomUUID(), initial, details);
    expect(await repo.recordOutcome(device, a.uuid, { status: "CLEARED", codes: [], stampedXml: a.xml })).toBe(true);
    const b = await repo.issue(device, randomUUID(), await repo.getHead(device), details);
    expect(b.pih).toBe(a.hash);
    expect(await repo.recordOutcome(device, b.uuid, { status: "REJECTED", codes: ["TEST"] })).toBe(true);
    expect(await repo.recordOutcome(device, b.uuid, { status: "UNKNOWN", codes: [] })).toBe(false);
    await expect(repo.issue(device, randomUUID(), initial, details)).rejects.toThrow("head changed");
    const c = await repo.issue(device, randomUUID(), await repo.getHead(device), details);
    expect(c).toMatchObject({ icv: 3, pih: b.hash });
    await repo.recordOutcome(device, c.uuid, { status: "UNKNOWN", codes: ["TIMEOUT"] });
    await pool.end();
    try {
      docker("restart", container);
      url = databaseUrl();
    } finally {
      pool = new Pool({ connectionString: url });
    }
    await ready();
    const fresh = createInvoiceRepository(pool);
    const head = await fresh.getHead(device);
    expect(head).toEqual({ nextIcv: 4, previousHash: c.hash, activeUuid: c.uuid });
    await expect(fresh.issue(device, randomUUID(), head, details)).rejects.toThrow("reconciliation");
    expect(await fresh.verifyChain(device)).toEqual({ ok: true, checked: 3 });
    expect((await pool.query("SELECT status, gross FROM invoices WHERE uuid = $1", [c.uuid])).rows)
      .toEqual([{ status: "UNKNOWN", gross: "8625.00" }]);
  }, 45_000);

  it("prevents ordinary mutation and detects altered bytes and a missing tail without writing", async () => {
    const { repo, device } = await fixture();
    const a = await repo.issue(device, randomUUID(), initial, details);
    await repo.recordOutcome(device, a.uuid, { status: "REJECTED", codes: ["TEST"] });
    const b = await repo.issue(device, randomUUID(), await repo.getHead(device), details);
    const mutate = () => pool.query("UPDATE invoices SET original_xml = original_xml || '<!-- changed -->' WHERE uuid = $1", [a.uuid]);
    await expect(mutate()).rejects.toThrow();
    await expect(pool.query("DELETE FROM invoices WHERE uuid = $1", [a.uuid])).rejects.toThrow();
    // Simulate privileged corruption on the disposable database only.
    await pool.query("ALTER TABLE invoices DISABLE TRIGGER invoice_immutable");
    try {
      await mutate();
      expect(await repo.verifyChain(device)).toEqual({ ok: false, brokenIcv: 1 });
      const other = await fixture();
      await expect(other.repo.issue(other.device, randomUUID(), initial, details)).rejects.toThrow(/integrity/i);
      expect(await other.repo.getHead(other.device)).toEqual(initial);
      await pool.query("UPDATE invoices SET original_xml = $2 WHERE uuid = $1", [a.uuid, a.xml]);
      await pool.query("UPDATE devices SET active_uuid = NULL WHERE id = $1", [device]);
      await pool.query("DELETE FROM invoices WHERE uuid = $1", [b.uuid]);
      expect(await repo.verifyChain(device)).toEqual({ ok: false, brokenIcv: 2 });
      const unchanged = await repo.getHead(device);
      await expect(repo.issue(device, randomUUID(), unchanged, details)).rejects.toThrow(/integrity/i);
      expect(await repo.getHead(device)).toEqual(unchanged);
      expect(await repo.getHead(device)).toMatchObject({ nextIcv: 3, previousHash: b.hash });
    } finally { await pool.query("ALTER TABLE invoices ENABLE TRIGGER invoice_immutable"); }
  });
});
