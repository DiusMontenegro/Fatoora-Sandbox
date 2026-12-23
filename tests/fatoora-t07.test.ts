import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it, describe, vi } from "vitest";
import { GET as history } from "../src/app/api/invoices/route";
import { GET as scanChain } from "../src/app/api/chain/verify/route";
import { initialPih, sampleBuyer } from "../src/domain/fatoora/invoice";
import { boundedRead } from "../src/server/bounded-read";
import * as database from "../src/server/db";
import { verifyInvoiceQr } from "../src/server/fatoora/qr";
import { createInvoiceRepository } from "../src/server/fatoora/repository";
import { generateInvoice } from "../src/server/fatoora/xml";

const chain = () => scanChain(new Request("https://demo.example.test/api/chain/verify"));
const issuedAt = new Date("2025-03-06T22:01:02Z");
const input = { issuedAt, buyer: sampleBuyer, item: "Synthetic item", quantity: 3, unitPrice: "2500.00" };
const invoice = generateInvoice({ ...input, icv: 1, pih: initialPih });
const seller = invoice.xml.match(/<cbc:RegistrationName>([^<]+)/)?.[1] ?? "";
const values = [seller, "399999999900003", "2025-03-07T01:01:02", "8625", "1125.0"];

function tuple(tag: number, value: Buffer | string) {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

function tlv(hash: Buffer | string = Buffer.from(invoice.hash, "base64"), fields = values) {
  return Buffer.concat([...fields.map((value, index) => tuple(index + 1, value)), tuple(6, hash)]);
}

function stamp(encoded: string, xml = invoice.xml) {
  return xml.replace("<cac:AccountingSupplierParty>", "<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID>" +
    "<cac:Attachment><cbc:EmbeddedDocumentBinaryObject>" + encoded +
    "</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference><cac:AccountingSupplierParty>");
}

function verify(encoded: string, xml = invoice.xml) {
  return verifyInvoiceQr(stamp(encoded, xml), invoice.hash);
}

it("compares Arabic UTF-8 byte lengths, exact decimal values, and the AST date rollover", () => {
  expect(Buffer.byteLength(seller)).toBeGreaterThan(seller.length);
  expect(verify(tlv().toString("base64"))).toEqual({
    status: "VERIFIED", trustChain: "NOT_VALIDATED", payload: tlv().toString("base64"), fields: {
      seller, vatNumber: values[1], timestamp: values[2], total: values[3], vat: values[4], invoiceHash: invoice.hash,
    }, cryptographicFields: [],
  });
  const utc = values.map((value, index) => index === 2 ? "2025-03-06T22:01:02Z" : value);
  expect(verify(tlv(undefined, utc).toString("base64")).status).toBe("VERIFIED");
});

it("accepts the sandbox's legacy Base64 digest value and labels opaque optional fields", () => {
  const optional = Buffer.concat([tlv(invoice.hash), tuple(7, Buffer.from([255])), tuple(8, "public")]);
  expect(verify(optional.toString("base64"))).toMatchObject({
    status: "VERIFIED", trustChain: "NOT_VALIDATED", cryptographicFields: ["signature", "publicKey"],
  });
});

it("reports missing QR without fabricating fields", () => {
  expect(verifyInvoiceQr(invoice.xml, invoice.hash)).toEqual({ status: "MISSING", trustChain: "NOT_VALIDATED" });
});

it.each([
  "", "A===", "AQF=", "AAAA ", "A".repeat(704), tlv().subarray(0, -1).toString("base64"),
  Buffer.concat([tlv(), tuple(6, "duplicate")]).toString("base64"),
  Buffer.concat([tuple(1, Buffer.from([255])), tlv().subarray(Buffer.byteLength(seller) + 2)]).toString("base64"),
])("rejects malformed or oversized QR (%#)", encoded => {
  expect(verify(encoded)).toEqual({ status: "MALFORMED", trustChain: "NOT_VALIDATED" });
});

it("rejects malformed, oversized, and DTD-bearing XML plus duplicate QR references", () => {
  for (const xml of ["<broken>", " ".repeat(1_048_577) + invoice.xml,
    '<!DOCTYPE Invoice [<!ENTITY x SYSTEM "file:///nonexistent">]>' + invoice.xml,
    stamp(tlv().toString("base64"), stamp(tlv().toString("base64")))]) {
    expect(verifyInvoiceQr(xml, invoice.hash).status).toBe("MALFORMED");
  }
});

it.each([
  ["seller", 0, "Wrong Seller"], ["VAT", 1, "399999999800003"], ["timestamp", 2, "2025-03-07T01:01:03"],
  ["total", 3, "8625.01"], ["tax", 4, "1125.01"],
] as const)("detects %s mismatch", (_field, index, replacement) => {
  const changed = [...values];
  changed[index] = replacement;
  expect(verify(tlv(undefined, changed).toString("base64")).status).toBe("MISMATCH");
});

it("detects a digest mismatch and a change in stamped invoice content", () => {
  expect(verify(tlv(Buffer.alloc(32, 1)).toString("base64")).status).toBe("MISMATCH");
  expect(verify(tlv().toString("base64"), invoice.xml.replace("Synthetic item", "Different item")).status).toBe("MISMATCH");
});

function page(query = "") {
  return history(new Request("http://localhost/api/invoices" + query));
}

it("rejects invalid pagination before touching storage", async () => {
  const db = vi.spyOn(database, "getPool");
  try {
    for (const query of ["?limit=0", "?limit=101", "?limit=1.5", "?limit=01", "?limit=1&limit=2",
      "?limit=1%0A", "?cursor=bad", "?offset=5", "?cursor=", "?cursor=" + randomUUID() + "%0A"]) {
      expect((await page(query)).status).toBe(400);
    }
    expect(db).not.toHaveBeenCalled();
  } finally { db.mockRestore(); }
});

it("returns sanitized database failures without caching", async () => {
  const db = vi.spyOn(database, "getPool").mockImplementation(() => { throw new Error("private database detail"); });
  try {
    for (const response of [await page(), await chain()]) {
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ status: "UNAVAILABLE" });
    }
  } finally { db.mockRestore(); }
});

describe.skipIf(process.env["FATOORA_TEST_POSTGRES"] !== "1")("T07 disposable PostgreSQL", () => {
  const container = "fatoora-t07-" + randomUUID();
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", timeout: 120_000 }).trim();
  let admin: Pool | undefined;
  let readOnly: Pool | undefined;
  let started = false;

  it("discards an overdue real query and recovers on a clean connection", async () => {
    if (!readOnly) throw new Error("Missing isolated pool");
    await expect(boundedRead(readOnly, db => db.query("SELECT pg_sleep(8)"))).rejects.toThrow("deadline");
    expect(readOnly.waitingCount).toBe(0);
    expect(readOnly.totalCount).toBe(0);
    const result = await boundedRead(readOnly, db => db.query("SELECT 1"));
    expect(result.rowCount).toBe(1);
    expect(readOnly.idleCount).toBe(1);
  }, 15000);

  beforeAll(async () => {
    docker("run", "-d", "--name", container, "-p", "127.0.0.1::5432", "-e", "POSTGRES_USER=app",
      "-e", "POSTGRES_PASSWORD=app", "-e", "POSTGRES_DB=app",
      "postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf");
    started = true;
    const binding = docker("port", container, "5432/tcp");
    if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error("Unexpected PostgreSQL binding");
    const connectionString = "postgresql://app:app@" + binding + "/app";
    admin = new Pool({ connectionString, connectionTimeoutMillis: 500 });
    for (let attempt = 0; ; attempt++) {
      try { await admin.query("SELECT 1"); break; }
      catch (error) {
        if (attempt === 49) throw error;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }
    await admin.query(readFileSync("migrations/001_fatoora.sql", "utf8"));
    readOnly = new Pool({ connectionString, options: "-c default_transaction_read_only=on" });
  }, 150_000);

  afterAll(async () => {
    try { await Promise.all([admin?.end(), readOnly?.end()]); }
    finally { if (started) docker("rm", "-fv", container); }
  });

  it("pages immutable newest-first history, preserves clearance with missing QR, and verifies chain without writes", async () => {
    if (!admin || !readOnly) throw new Error("Missing test database");
    const db = vi.spyOn(database, "getPool").mockReturnValue(readOnly);
    const network = vi.spyOn(globalThis, "fetch");
    try {
      expect(await (await page()).json()).toEqual({ invoices: [], nextCursor: null });
      expect(await (await chain()).json()).toEqual({ ok: true, checked: 0, brokenIcv: null });
      const repo = createInvoiceRepository(admin);
      const device = randomUUID();
      const issue = async (date = issuedAt) =>
        repo.issue(device, randomUUID(), await repo.getHead(device), { ...input, issuedAt: date });
      await repo.createDevice(device);
      const first = await issue();
      await repo.recordOutcome(device, first.uuid, { status: "CLEARED", codes: ["KNOWN_WARNING"], stampedXml: first.xml });
      await admin.query("UPDATE invoices SET codes = codes || ARRAY['private detail', E'REDACTED\\n'] WHERE uuid = $1", [first.uuid]);
      const second = await issue();
      await repo.recordOutcome(device, second.uuid, { status: "CLEARED", codes: [],
        stampedXml: stamp(tlv(second.hash).toString("base64"), second.xml) });
      const third = await issue(new Date(issuedAt.getTime() + 1));
      const response = await page("?limit=1");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        invoices: [{ uuid: third.uuid, icv: 3, issuedAt: "2025-03-06T22:01:02.001Z", status: "PENDING",
          total: third.gross, vat: third.vat, invoiceHash: third.hash, pih: third.pih, codes: [], qr: null }],
        nextCursor: third.uuid,
      });
      const rest = await (await page("?limit=100&cursor=" + third.uuid)).json();
      expect(rest.nextCursor).toBeNull();
      expect(rest.invoices.map((row: { uuid: string }) => row.uuid)).toEqual([first.uuid, second.uuid].sort().reverse());
      expect(rest.invoices).toContainEqual(expect.objectContaining({ uuid: first.uuid, status: "CLEARED",
        codes: ["KNOWN_WARNING"], qr: { status: "MISSING", trustChain: "NOT_VALIDATED" } }));
      expect(rest.invoices).toContainEqual(expect.objectContaining({ uuid: second.uuid, qr: expect.objectContaining({
        status: "VERIFIED", payload: tlv(second.hash).toString("base64"),
      }) }));
      const tiePage = await (await page("?limit=1&cursor=" + third.uuid)).json();
      const lastPage = await (await page("?limit=1&cursor=" + tiePage.nextCursor)).json();
      expect([tiePage.invoices[0].uuid, lastPage.invoices[0].uuid]).toEqual([first.uuid, second.uuid].sort().reverse());
      expect(lastPage.nextCursor).toBeNull();
      expect((await page("?cursor=" + randomUUID())).status).toBe(400);
      expect(await (await chain()).json()).toEqual({ ok: true, checked: 3, brokenIcv: null });
      expect((await admin.query("SELECT status FROM invoices WHERE uuid = $1", [third.uuid])).rows).toEqual([{ status: "PENDING" }]);
      await admin.query("UPDATE devices SET next_icv = 5 WHERE id = $1", [device]);
      expect(await (await chain()).json()).toEqual({ ok: false, checked: 3, brokenIcv: 4 });
      await admin.query("ALTER TABLE invoices DISABLE TRIGGER invoice_immutable");
      await admin.query("UPDATE invoices SET original_xml = original_xml || ' ' WHERE uuid = $1", [second.uuid]);
      expect(await (await chain()).json()).toEqual({ ok: false, checked: 1, brokenIcv: 2 });
      expect(network).not.toHaveBeenCalled();
      await admin.query("ALTER TABLE invoices RENAME TO unavailable_invoices");
      expect((await page()).status).toBe(503);
      expect((await chain()).status).toBe(503);
    } finally { db.mockRestore(); network.mockRestore(); }
  });
});
