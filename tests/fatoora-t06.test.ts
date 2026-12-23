import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import { sampleBuyer } from "../src/domain/fatoora/invoice";
import * as database from "../src/server/db";
import * as onboarding from "../src/server/fatoora/onboarding";
import { createInvoiceRepository } from "../src/server/fatoora/repository";
import { generateInvoice } from "../src/server/fatoora/xml";
import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/invoice/generate/route";

const origin = "https://demo.example.test";

it("rejects local requests before attempting to configure clearance or write to PostgreSQL", async () => {
  vi.stubEnv("FATOORA_ORIGIN", origin);
  try {
    const send = vi.spyOn(globalThis, "fetch");
    for (const [headers, body, status] of [
      [{ Origin: "https://other.example.test", "Idempotency-Key": randomUUID() }, null, 403],
      [{ "Idempotency-Key": randomUUID() }, null, 403],
      [{ Origin: origin }, null, 400],
      [{ Origin: origin, "Idempotency-Key": "invalid" }, null, 400],
      [{ Origin: origin, "Idempotency-Key": randomUUID() }, "{}", 400],
    ] as const) {
      const response = await POST(new Request(origin + "/api/invoice/generate", { method: "POST", headers, body }));
      expect(response.status).toBe(status);
    }
    expect(send).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});

const enabled = process.env["FATOORA_TEST_POSTGRES"] === "1";
const image = "postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf";
const container = "fatoora-t06-" + randomUUID();
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", timeout: 120_000 }).trim();
const device = randomUUID();
let admin: Pool;
let clients: [Pool, Pool];
let options: string;
let started = false;
let send: ReturnType<typeof mockSend>;
const mockSend = () => vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
  throw new Error("Unexpected outbound request");
});

function client(options?: string) {
  const binding = docker("port", container, "5432/tcp");
  if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error("Unexpected PostgreSQL binding");
  return new Pool({ connectionString: "postgresql://app:app@" + binding + "/app", options, connectionTimeoutMillis: 500 });
}

async function ready(pool: Pool) {
  for (let attempt = 0; attempt < 50; attempt++) {
    try { await pool.query("SELECT 1"); return; }
    catch { await new Promise(resolve => setTimeout(resolve, 250)); }
  }
  throw new Error("Disposable PostgreSQL did not start");
}

function post(key = randomUUID(), instance: 0 | 1 = 0, signal?: AbortSignal) {
  vi.spyOn(database, "getPool").mockReturnValue(clients[instance]);
  return POST(new Request(origin + "/api/invoice/generate", {
    method: "POST", headers: { Origin: origin, "Idempotency-Key": key }, signal: signal ?? null,
  }));
}

function rejected() {
  return Response.json({
    clearanceStatus: "NOT_CLEARED",
    validationResults: {
      status: "ERROR", infoMessages: [], warningMessages: [],
      errorMessages: [{ code: "RULE", message: "private detail" }],
    },
  }, { status: 400 });
}

async function cleared(input: RequestInfo | URL) {
  if (!(input instanceof Request)) throw new Error("Expected sandbox request");
  const { invoiceHash, invoice } = await input.json();
  const xml = Buffer.from(invoice, "base64").toString();
  const stamp = '<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent>' +
    '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignedInfo>' +
    '<ds:Reference Id="invoiceSignedData" URI=""><ds:DigestValue>' + invoiceHash +
    '</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>' +
    Buffer.alloc(71, 5).toString("base64") + '</ds:SignatureValue></ds:Signature>' +
    '</ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
  return Response.json({
    clearanceStatus: "CLEARED",
    validationResults: { status: "PASS", infoMessages: [], warningMessages: [], errorMessages: [] },
    clearedInvoice: Buffer.from(xml.replace("<cbc:ProfileID>", stamp + "<cbc:ProfileID>")).toString("base64"),
  });
}

const issue = { buyer: sampleBuyer, item: "Synthetic item", quantity: 3, unitPrice: "2500.00" };

describe.skipIf(!enabled)("T06 disposable PostgreSQL and clearance fixtures", () => {
  beforeAll(async () => {
    docker("run", "-d", "--name", container, "-p", "127.0.0.1::5432",
      "-e", "POSTGRES_USER=app", "-e", "POSTGRES_PASSWORD=app", "-e", "POSTGRES_DB=app", image);
    started = true;
    admin = client();
    await ready(admin);
  }, 150_000);

  beforeEach(async () => {
    // Each disposable schema models a separate service, including its request window.
    vi.stubGlobal("fatooraAdmission", undefined);
    const schema = "test_" + randomUUID().replaceAll("-", "");
    await admin.query("CREATE SCHEMA " + schema);
    options = "-c search_path=" + schema;
    clients = [client(options), client(options)];
    await clients[0].query(readFileSync("migrations/001_fatoora.sql", "utf8"));
    vi.stubEnv("FATOORA_ORIGIN", origin);
    vi.stubEnv("FATOORA_DEVICE_ID", device);
    vi.stubEnv("FATOORA_DEVICE_DIRECTORY", tmpdir());
    vi.stubEnv("FATOORA_ENABLE_GENERATION", "1");
    vi.stubEnv("FATOORA_OFFLINE", "0");
    for (const key of ["ZATCA_CSID", "ZATCA_SECRET", "ZATCA_PRIVATE_KEY_BASE64"]) vi.stubEnv(key, "");
    vi.spyOn(onboarding, "sandboxAuthorization").mockReturnValue("Basic private-test-auth");
    send = mockSend();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await Promise.all(clients?.map(pool => pool.end()) ?? []);
  });

  afterAll(async () => {
    try { await admin?.end(); }
    finally { if (started) docker("rm", "-fv", container); }
  }, 30_000);

  it("commits before sending, replays across clients, and preserves rejection continuity", async () => {
    const key = randomUUID();
    send.mockImplementationOnce(async input => {
      expect((await clients[1].query("SELECT status FROM invoices WHERE request_key=$1", [key])).rows)
        .toEqual([{ status: "PENDING" }]);
      return cleared(input);
    }).mockResolvedValueOnce(rejected()).mockImplementationOnce(cleared);
    const first = await post(key);
    expect(first.status).toBe(200);
    const original = await first.json();
    expect(original).toEqual({ status: "CLEARED", uuid: expect.any(String), icv: 1 });
    expect(await (await post(key, 1)).json()).toEqual(original);
    expect(await (await post()).json()).toMatchObject({ status: "REJECTED", icv: 2 });
    expect(await (await post()).json()).toMatchObject({ status: "CLEARED", icv: 3 });
    expect(send).toHaveBeenCalledTimes(3);
    expect(await createInvoiceRepository(clients[1]).verifyChain(device)).toEqual({ ok: true, checked: 3 });
    expect(JSON.stringify(original)).not.toMatch(/private|xml|authorization/i);
  });

  it.each(["head", "missing", "tampered", "link", "unavailable"])(
    "integrity hold: %s history blocks both pools without changing existing results", async fault => {
      const db = clients[0];
      const accepted = randomUUID(), rejectedKey = randomUUID();
      send.mockImplementationOnce(cleared).mockResolvedValueOnce(rejected()).mockImplementationOnce(cleared);
      const first = await (await post(accepted)).json();
      const second = await (await post(rejectedKey)).json();
      expect(first.status).toBe("CLEARED");
      expect(second.status).toBe("REJECTED");
      expect((await post()).status).toBe(200);
      send.mockClear();
      // Only the isolated fixture owner can simulate out-of-band corruption.
      await db.query("ALTER TABLE invoices DISABLE TRIGGER invoice_immutable");
      try {
        if (fault === "head") await db.query("UPDATE devices SET previous_hash=$1", [Buffer.alloc(32, 7).toString("base64")]);
        if (fault === "missing") await db.query("DELETE FROM invoices WHERE icv=3");
        if (fault === "tampered") await db.query("UPDATE invoices SET original_xml=original_xml || ' ' WHERE icv=2");
        if (fault === "link") await db.query("UPDATE invoices SET pih=invoice_hash WHERE icv=2");
        if (fault === "unavailable") await db.query("ALTER TABLE invoices RENAME COLUMN xml_hash TO hidden_hash");
      } finally { await db.query("ALTER TABLE invoices ENABLE TRIGGER invoice_immutable"); }
      const snapshot = async () => (await db.query(`SELECT
        (SELECT jsonb_agg(d ORDER BY id) FROM devices d) AS heads,
        (SELECT jsonb_agg(i ORDER BY icv) FROM invoices i) AS history`)).rows;
      const before = await snapshot();
      const refusal = await post();
      if (fault === "unavailable") {
        expect(refusal.status).toBe(503);
        expect(await refusal.json()).toEqual({ status: "CHAIN_UNAVAILABLE" });
      } else {
        expect(refusal.status).toBe(409);
        expect(await refusal.json()).toEqual({ status: "CHAIN_BROKEN", ok: false,
          checked: fault === "head" ? 3 : fault === "missing" ? 2 : 1,
          brokenIcv: fault === "head" || fault === "missing" ? 3 : 2 });
      }
      const attempts = await Promise.all(Array.from({ length: 8 }, (_, i) => post(randomUUID(), i % 2 ? 1 : 0)));
      for (const response of attempts) {
        if (fault === "unavailable") expect([409, 503]).toContain(response.status);
        else expect(response.status).toBe(409);
      }
      expect(await (await post(accepted, 1)).json()).toEqual(first);
      expect(await (await post(rejectedKey)).json()).toEqual(second);
      expect(send).not.toHaveBeenCalled();
      expect(await snapshot()).toEqual(before);
    });

  it("refuses a concurrent retired-head change and preserves replay through both admission paths", async () => {
    const repo = createInvoiceRepository(clients[0]);
    const key = randomUUID();
    send.mockResolvedValueOnce(rejected());
    const original = await (await post(key)).json();
    expect(original.status).toBe("REJECTED");
    const other = randomUUID();
    await repo.createDevice(other);
    const expected = await repo.getHead(other);
    vi.stubEnv("FATOORA_DEVICE_ID", other);
    const writer = await clients[1].connect();
    try {
      await writer.query("BEGIN");
      await writer.query("UPDATE devices SET next_icv=next_icv+1 WHERE id=$1", [device]);
      expect((await post()).status).toBe(409);
      await expect(repo.issue(other, randomUUID(), expected, { ...issue, issuedAt: new Date() }))
        .rejects.toThrow(/busy/);
      await writer.query("COMMIT");
    } catch (error) {
      await writer.query("ROLLBACK");
      throw error;
    } finally {
      writer.release();
    }
    expect(await (await post(key, 1)).json()).toEqual(original);
    expect(await repo.issue(device, key, await repo.getHead(device), { ...issue, issuedAt: new Date() }))
      .toMatchObject({ replayed: true, uuid: original.uuid, status: "REJECTED" });
    expect(await (await post()).json()).toMatchObject({ status: "CHAIN_BROKEN", brokenIcv: 2 });
    expect(await repo.getHead(other)).toEqual(expected);
    expect(await repo.verifyPublishedChains()).toEqual({ ok: false, checked: 1, brokenIcv: 2 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("allows one outbound request across eight concurrent callers using two pools", async () => {
    const entered = Promise.withResolvers<void>();
    const response = Promise.withResolvers<Response>();
    send.mockImplementationOnce(() => { entered.resolve(); return response.promise; });
    const key = randomUUID();
    const first = post(key);
    try {
      await entered.promise;
      const answers = await Promise.all(Array.from({ length: 7 }, (_, index) =>
        post(randomUUID(), index % 2 === 0 ? 1 : 0)));
      expect(answers.map(answer => answer.status)).toEqual(Array(7).fill(409));
      expect(await (await post(key, 1)).json()).toMatchObject({ status: "PENDING", icv: 1 });
      expect(send).toHaveBeenCalledTimes(1);
    } finally { response.resolve(rejected()); await first; }
    expect(await createInvoiceRepository(clients[1]).verifyChain(device)).toEqual({ ok: true, checked: 1 });
  });

  it.each([true, false])("counts rejected invoices globally and excludes expired quota (full=%s)", async full => {
    const repo = createInvoiceRepository(clients[0]);
    const historical = randomUUID();
    await repo.createDevice(historical);
    const seed = await repo.issue(historical, randomUUID(), await repo.getHead(historical),
      { ...issue, issuedAt: new Date(Date.now() - 25 * 3600_000) });
    // The quota fixture must also be a valid retired chain, not 100 copies of ICV 1.
    await repo.recordOutcome(historical, seed.uuid, { status: "REJECTED", codes: [] });
    let pih = seed.hash;
    for (let icv = 2; icv <= 101; icv++) {
      const issuedAt = new Date(Date.now() - (icv === 2 && !full ? 24 : 1) * 3600_000);
      const invoice = generateInvoice({ ...issue, icv, issuedAt, pih });
      await clients[0].query(`INSERT INTO invoices (device_id, icv, uuid, request_key, original_xml,
        invoice_hash, xml_hash, pih, net, vat, gross, issued_at, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'REJECTED')`, [
        historical, icv, invoice.uuid, randomUUID(), invoice.xml, invoice.hash,
        createHash("sha256").update(invoice.xml).digest("base64"), pih,
        invoice.net, invoice.vat, invoice.gross, issuedAt,
      ]);
      pih = invoice.hash;
    }
    await clients[0].query("UPDATE devices SET next_icv=102, previous_hash=$1 WHERE id=$2", [pih, historical]);
    expect(await repo.verifyChain(historical)).toEqual({ ok: true, checked: 101 });
    if (full) {
      expect((await post()).status).toBe(429);
      expect(send).not.toHaveBeenCalled();
      expect((await clients[0].query("SELECT id FROM devices WHERE id=$1", [device])).rowCount).toBe(0);
      return;
    }
    send.mockResolvedValueOnce(rejected());
    const key = randomUUID();
    expect((await post(key, 1)).status).toBe(200);
    expect((await post()).status).toBe(429);
    expect(await (await post(key)).json()).toMatchObject({ status: "REJECTED", icv: 1 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 500, "timeout", "interrupted"])("keeps ambiguous %s outcomes on hold", async failure => {
    const controller = new AbortController();
    if (failure === "timeout") vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
    send.mockImplementationOnce(async input => {
      if (!(input instanceof Request)) throw new Error();
      if (failure === "interrupted") controller.abort();
      input.signal.throwIfAborted();
      return new Response("private detail", { status: typeof failure === "number" ? failure : 500 });
    });
    const key = randomUUID();
    expect(await (await post(key, 0, controller.signal)).json()).toEqual({
      status: "UNKNOWN", uuid: expect.any(String), icv: 1,
    });
    expect(await (await post(key, 1)).json()).toMatchObject({ status: "UNKNOWN" });
    expect((await post()).status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("disables issuance when offline or onboarding authorization cannot be verified", async () => {
    vi.stubEnv("FATOORA_OFFLINE", "1");
    expect(await (await post()).json()).toEqual({ status: "UNAVAILABLE" });
    expect(onboarding.sandboxAuthorization).not.toHaveBeenCalled();
    vi.stubEnv("FATOORA_OFFLINE", "0");
    vi.mocked(onboarding.sandboxAuthorization).mockImplementation(() => { throw new Error("private detail"); });
    expect(await (await post()).json()).toEqual({ status: "UNAVAILABLE" });
    expect((await clients[0].query("SELECT 1 FROM invoices")).rowCount).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([["1", "1"], ["0", "0"], ["0", undefined]])(
    "refuses known stale keys before pool access (offline=%s enabled=%s)", async (offline, enabled) => {
      const repo = createInvoiceRepository(clients[1]);
      await repo.createDevice(device);
      const key = randomUUID();
      await repo.issue(device, key, await repo.getHead(device), { ...issue, issuedAt: new Date(Date.now() - 61_000) });
      const before = await repo.getHead(device);
      vi.stubEnv("FATOORA_OFFLINE", offline);
      vi.stubEnv("FATOORA_ENABLE_GENERATION", enabled);
      const responses = await Promise.all([post(key), post(key, 1), post()]);
      expect((await clients[0].query("SELECT status FROM invoices")).rows).toEqual([{ status: "PENDING" }]);
      expect(await repo.getHead(device)).toEqual(before);
      expect(responses.map(response => response.status)).toEqual([503, 503, 503]);
      expect(database.getPool).not.toHaveBeenCalled();
      expect(onboarding.sandboxAuthorization).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

  it("blocks stale pending requests and ignores late outcomes even after reconciliation", async () => {
    const repo = createInvoiceRepository(clients[1]);
    await repo.createDevice(device);
    const key = randomUUID();
    const original = await repo.issue(device, key, await repo.getHead(device),
      { ...issue, issuedAt: new Date(Date.now() - 61_000) });
    expect((await post()).status).toBe(409);
    expect(await (await post(key, 1)).json()).toMatchObject({ status: "UNKNOWN", uuid: original.uuid });
    expect(await repo.completeSubmission(device, original.uuid,
      { status: "CLEARED", codes: [], stampedXml: original.xml })).toBe(false);
    expect(await repo.reconcileOutcome(device, original.uuid, { status: "REJECTED", codes: [] })).toBe(true);
    expect(await repo.completeSubmission(device, original.uuid, { status: "UNKNOWN", codes: [] })).toBe(false);
    expect(await (await post(key)).json()).toMatchObject({ status: "REJECTED" });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing on reservation failure and retains the hold through failed finalization and DB restart", async () => {
    const uncertainDevice = randomUUID();
    const uncertainKey = randomUUID();
    vi.stubEnv("FATOORA_DEVICE_ID", uncertainDevice);
    send.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect(await (await post(uncertainKey)).json()).toMatchObject({ status: "UNKNOWN" });
    send.mockClear();
    vi.stubEnv("FATOORA_DEVICE_ID", device);
    await clients[0].query(`CREATE FUNCTION fail_write() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'private database detail'; END $$;
      CREATE TRIGGER fail_write BEFORE INSERT ON invoices FOR EACH ROW EXECUTE FUNCTION fail_write()`);
    const key = randomUUID();
    const failed = await post(key);
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ status: "UNAVAILABLE" });
    expect(send).not.toHaveBeenCalled();
    await clients[0].query(`DROP TRIGGER fail_write ON invoices;
      CREATE TRIGGER fail_write BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION fail_write()`);
    send.mockResolvedValueOnce(rejected());
    expect((await post(key)).status).toBe(503);
    await Promise.all([...clients, admin].map(pool => pool.end()));
    try { docker("restart", container); }
    finally {
      admin = client();
      clients = [client(options), client(options)];
    }
    await ready(clients[0]);
    expect(await (await post(key, 1)).json()).toMatchObject({ status: "PENDING" });
    expect((await post()).status).toBe(409);
    vi.stubEnv("FATOORA_DEVICE_ID", uncertainDevice);
    expect(await (await post(uncertainKey, 1)).json()).toMatchObject({ status: "UNKNOWN" });
    expect((await post()).status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
  }, 45_000);
});
