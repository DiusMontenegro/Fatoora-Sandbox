import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { initialPih, type InvoiceInput } from "../../domain/fatoora/invoice";
import { getPool } from "../db";
import { verifyInvoiceQr } from "./qr";
import { generateInvoice, invoiceHash } from "./xml";

type Head = { nextIcv: number; previousHash: string; activeUuid: string | null };
export type InvoiceStatus = "PENDING" | "UNKNOWN" | "REJECTED" | "CLEARED";
type InvoiceRow = {
  icv: string; uuid: string; original_xml: string; invoice_hash: string;
  pih: string; net: string; vat: string; gross: string;
  status: InvoiceStatus;
};
type Outcome =
  | { status: "CLEARED"; codes: string[]; stampedXml: string }
  | { status: "REJECTED" | "UNKNOWN"; codes: string[] };
type DefinitiveOutcome = Extract<Outcome, { status: "CLEARED" }> | { status: "REJECTED"; codes: string[] };
type Verification = { ok: true; checked: number } | { ok: false; brokenIcv: number };
type ChainReport = { ok: boolean; checked: number; brokenIcv: number | null };
type ChainHead = { id: string; next_icv: string; previous_hash: string };
type HistoryRow = Pick<InvoiceRow, "icv" | "uuid" | "invoice_hash" | "pih" | "vat" | "gross" | "status"> & {
  issued_at: Date; codes: string[]; stamped_xml: string | null;
};

export class InvoiceConflict extends Error {}
export class InvoiceQuotaExceeded extends Error {}
export class ChainIntegrityError extends Error {
  readonly report: ChainReport | null;

  constructor(report: ChainReport | null) {
    super("Chain integrity could not be established");
    this.report = report;
  }
}

async function tryLockAdmission(client: PoolClient) {
  const { rows: [lock] } = await client.query<{ locked: boolean }>(
    "SELECT pg_try_advisory_xact_lock(46006, 1) AS locked");
  return lock?.locked === true;
}

// Replay needs the original result, not the verification-only checksum.
const columns = "icv, uuid, original_xml, invoice_hash, pih, net, vat, gross, status";
type ChainRow = Pick<InvoiceRow, "icv" | "pih" | "original_xml" | "invoice_hash"> & { xml_hash: string };
const rawHash = (xml: string) => createHash("sha256").update(xml, "utf8").digest("base64");

function issued(row: InvoiceRow, replayed: boolean) {
  return {
    icv: Number(row.icv), uuid: row.uuid, xml: row.original_xml, hash: row.invoice_hash, pih: row.pih,
    net: row.net, vat: row.vat, gross: row.gross, status: row.status, replayed,
  };
}

export function createInvoiceRepository(pool = getPool()) {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>, readOnly = false): Promise<T> {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
      await client.query("SET LOCAL statement_timeout = '1500ms'");
      const value = await work(client);
      await client.query("COMMIT");
      return value;
    } catch (error) {
      try { await client.query("ROLLBACK"); }
      catch { discard = true; }
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "55P03") throw new InvoiceConflict("Invoice device is busy");
      if (code === "23505") throw new InvoiceConflict("Invoice identity already exists");
      throw error;
    } finally {
      client.release(discard);
    }
  }

  async function head(device: string, client?: PoolClient): Promise<Head> {
    const { rows: [row] } = await (client ?? pool).query<{
      next_icv: string; previous_hash: string; active_uuid: string | null;
    }>(`SELECT next_icv, previous_hash, active_uuid FROM devices WHERE id = $1${client ? " FOR UPDATE NOWAIT" : ""}`, [device]);
    if (!row) throw new Error("Invoice device not found");
    return { nextIcv: Number(row.next_icv), previousHash: row.previous_hash, activeUuid: row.active_uuid };
  }

  async function createDevice(device: string, client?: PoolClient) {
    await (client ?? pool).query("INSERT INTO devices (id, previous_hash) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
      [device, initialPih]);
  }

  async function insert(client: PoolClient, device: string, key: string, current: Head, input: Omit<InvoiceInput, "icv" | "pih">) {
    // Both entry points hold the admission lock and the current device row.
    // Check the same history as the public verifier before allocating anything.
    const report = await verifyPublished(client, true).catch((error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "55P03") throw error;
      throw new ChainIntegrityError(null);
    });
    if (!report.ok) throw new ChainIntegrityError(report);
    const invoice = generateInvoice({ ...input, icv: current.nextIcv, pih: current.previousHash });
    const { rows: [row] } = await client.query<InvoiceRow>(`
      INSERT INTO invoices (device_id, icv, uuid, request_key, original_xml, invoice_hash, xml_hash,
                            pih, net, vat, gross, issued_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${columns}`,
    [device, invoice.icv, invoice.uuid, key, invoice.xml, invoice.hash, rawHash(invoice.xml),
      invoice.pih, invoice.net, invoice.vat, invoice.gross, input.issuedAt]);
    if (!row) throw new Error("Invoice was not persisted");
    await client.query("UPDATE devices SET next_icv = next_icv + 1, previous_hash = $2, active_uuid = $3 WHERE id = $1",
      [device, invoice.hash, invoice.uuid]);
    return issued(row, false);
  }

  async function expirePending(db: Pool | PoolClient, selector: "request_key" | "uuid", value: string) {
    await db.query(`UPDATE invoices SET status = 'UNKNOWN', codes = ARRAY['STALE_PENDING']
      WHERE ${selector} = $1 AND status = 'PENDING' AND issued_at <= clock_timestamp() - interval '60 seconds'`, [value]);
  }

  async function replay(key: string, db: Pool | PoolClient = pool) {
    await expirePending(db, "request_key", key);
    const { rows: [row] } = await db.query<InvoiceRow>(
      `SELECT ${columns} FROM invoices WHERE request_key = $1`, [key]);
    return row && issued(row, true);
  }

  async function transition(device: string, uuid: string, outcome: Outcome, expected: "PENDING" | "UNKNOWN", expire = false) {
    if (outcome.codes.length > 128 || outcome.codes.some(code => !/^[a-zA-Z0-9_.-]{1,64}$/.test(code))) {
      throw new Error("Invalid invoice outcome codes");
    }
    return transaction(async client => {
      const current = await head(device, client);
      if (current.activeUuid !== uuid) return false;
      if (expire) await expirePending(client, "uuid", uuid);
      const stamp = outcome.status === "CLEARED" ? outcome.stampedXml : null;
      if (stamp !== null && invoiceHash(stamp) !== current.previousHash) throw new Error("Invalid invoice stamp");
      const result = await client.query(`
        UPDATE invoices SET status = $3, codes = $4, stamped_xml = $5,
            cleared_at = CASE WHEN $3 = 'CLEARED' THEN clock_timestamp() END
        WHERE device_id = $1 AND uuid = $2 AND status = $6`,
      [device, uuid, outcome.status, outcome.codes, stamp, expected]);
      if (result.rowCount !== 1) return false;
      if (outcome.status !== "UNKNOWN") {
        await client.query("UPDATE devices SET active_uuid = NULL WHERE id = $1", [device]);
      }
      return true;
    });
  }

  return {
    createDevice,
    getHead: (device: string) => head(device),
    async issue(device: string, key: string, expected: Head, input: Omit<InvoiceInput, "icv" | "pih">) {
      return transaction(async client => {
        const locked = await tryLockAdmission(client);
        const { rows: [existing] } = await client.query<InvoiceRow>(
          `SELECT ${columns} FROM invoices WHERE device_id = $1 AND request_key = $2`, [device, key]);
        if (existing) return issued(existing, true);
        if (!locked) throw new InvoiceConflict("Invoice admission is busy");
        const current = await head(device, client);
        if (current.activeUuid) throw new Error("Invoice device requires reconciliation");
        if (expected.nextIcv !== current.nextIcv || expected.previousHash !== current.previousHash ||
            expected.activeUuid !== current.activeUuid) throw new Error("Invoice device head changed");
        return insert(client, device, key, current, input);
      });
    },
    replay,
    async reserve(device: string, key: string, input: Omit<InvoiceInput, "icv" | "pih" | "issuedAt">) {
      const result = await transaction(async client => {
        // Recheck replay under the lock: another issuer may have just committed.
        const locked = await tryLockAdmission(client);
        const existing = await replay(key, client);
        if (existing) return existing;
        if (!locked) throw new InvoiceConflict("Invoice admission is busy");
        const { rows: [active] } = await client.query<{ active_uuid: string }>(
          "SELECT active_uuid FROM devices WHERE id = $1 AND active_uuid IS NOT NULL", [device]);
        if (active) {
          await expirePending(client, "uuid", active.active_uuid);
          return null; // Commit stale recovery even though admission is denied.
        }
        const { rows: [clock] } = await client.query<{ issued_at: Date; exhausted: boolean }>(`
          SELECT statement_timestamp() AS issued_at, EXISTS (
            SELECT 1 FROM invoices WHERE issued_at > statement_timestamp() - interval '24 hours'
            OFFSET 99 LIMIT 1
          ) AS exhausted`);
        if (!clock) throw new Error("Invoice clock unavailable");
        if (clock.exhausted) throw new InvoiceQuotaExceeded();
        await createDevice(device, client);
        const current = await head(device, client);
        if (current.activeUuid) throw new InvoiceConflict("Invoice device requires reconciliation");
        return insert(client, device, key, current, { ...input, issuedAt: clock.issued_at });
      });
      if (!result) throw new InvoiceConflict("Invoice device requires reconciliation");
      return result;
    },
    recordOutcome: (device: string, uuid: string, outcome: Outcome) => transition(device, uuid, outcome, "PENDING"),
    completeSubmission: (device: string, uuid: string, outcome: Outcome) => transition(device, uuid, outcome, "PENDING", true),
    // Operator only: call with verified evidence; never from HTTP or a retry path.
    reconcileOutcome: (device: string, uuid: string, outcome: DefinitiveOutcome) => transition(device, uuid, outcome, "UNKNOWN"),
    async listInvoices(limit: number, cursor: string | null) {
      const rows = await transaction(async client => {
        if (cursor) {
          const anchor = await client.query("SELECT 1 FROM invoices WHERE uuid = $1", [cursor]);
          if (!anchor.rowCount) return null;
        }
        const page = await client.query<HistoryRow>(`
          SELECT uuid, icv, issued_at, status, gross, vat, invoice_hash, pih, codes, stamped_xml
          FROM invoices
          WHERE $2::uuid IS NULL OR (issued_at, uuid) < (SELECT issued_at, uuid FROM invoices WHERE uuid = $2)
          ORDER BY issued_at DESC, uuid DESC LIMIT $1`, [limit + 1, cursor]);
        return page.rows;
      }, true);
      if (!rows) return null;
      const page = rows.slice(0, limit);
      return {
        invoices: page.map(row => ({
          uuid: row.uuid, icv: Number(row.icv), issuedAt: row.issued_at.toISOString(), status: row.status,
          total: row.gross, vat: row.vat, invoiceHash: row.invoice_hash, pih: row.pih,
          codes: row.codes.filter(code => code && code.length <= 64 && !/[^a-zA-Z0-9_.-]/.test(code)),
          qr: row.status === "CLEARED" ? verifyInvoiceQr(row.stamped_xml ?? "", row.invoice_hash) : null,
        })),
        nextCursor: rows.length > limit ? page.at(-1)?.uuid ?? null : null,
      };
    },
    async verifyPublishedChains(): Promise<ChainReport> {
      return transaction(client => verifyPublished(client, false), true);
    },
    async verifyChain(device: string): Promise<Verification> {
      return transaction(async client => {
        const { rows: [current] } = await client.query<ChainHead>(
          "SELECT id, next_icv, previous_hash FROM devices WHERE id = $1", [device]);
        if (!current) throw new Error("Invoice device not found");
        const { checked, brokenIcv } = await verifyDevice(client, current);
        return brokenIcv === null ? { ok: true, checked } : { ok: false, brokenIcv };
      }, true);
    },
  };
}

async function verifyPublished(client: PoolClient, admission: boolean): Promise<ChainReport> {
  // Include retired devices. GET uses a read-only snapshot; admission holds all
  // heads through commit, so another writer cannot change a verified link.
  const { rows } = await client.query<ChainHead>(
    "SELECT id, next_icv, previous_hash FROM devices ORDER BY id" + (admission ? " FOR UPDATE NOWAIT" : ""));
  let checked = 0;
  for (const current of rows) {
    const report = await verifyDevice(client, current);
    checked += report.checked;
    if (!report.ok) return { ...report, checked };
  }
  return { ok: true, checked, brokenIcv: null };
}

async function verifyDevice(client: PoolClient, current: ChainHead): Promise<ChainReport> {
  const limit = Number(current.next_icv);
  let next = 1;
  let previous = initialPih;
  for (;;) {
    const { rows } = await client.query<ChainRow>(`
      SELECT icv, pih, original_xml, xml_hash, invoice_hash FROM invoices
      WHERE device_id = $1 AND icv >= $2 ORDER BY icv LIMIT 20`, [current.id, next]);
    for (const row of rows) {
      if (Number(row.icv) !== next || next >= limit || row.pih !== previous || !hashesMatch(row)) {
        return { ok: false, checked: next - 1, brokenIcv: next };
      }
      previous = row.invoice_hash;
      next++;
    }
    if (rows.length < 20) break;
  }
  if (next !== limit) return { ok: false, checked: next - 1, brokenIcv: next };
  if (previous !== current.previous_hash) {
    return { ok: false, checked: next - 1, brokenIcv: Math.max(1, next - 1) };
  }
  return { ok: true, checked: next - 1, brokenIcv: null };
}

function hashesMatch(row: ChainRow) {
  try {
    return rawHash(row.original_xml) === row.xml_hash && invoiceHash(row.original_xml) === row.invoice_hash;
  } catch { return false; }
}
