import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { runSpike } from "../src/server/fatoora/clearance.ts";
import { invoiceHash } from "../src/server/fatoora/xml.ts";

vi.mock("../src/server/fatoora/onboarding.ts", async (original) => ({
  ...await original<typeof import("../src/server/fatoora/onboarding.ts")>(),
  sandboxAuthorization: () => "Basic offline-test",
}));

const flag = "--live-sandbox";
const directory = () => mkdtempSync(join(tmpdir(), "t04-"));
let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
  vi.restoreAllMocks();
});

const pass = { status: "PASS", infoMessages: [{ code: "XSD_ZATCA_VALID" }], warningMessages: [], errorMessages: [] };
const encode = (xml: string) => Buffer.from(xml).toString("base64");

async function cleared(request: Request, mutate = (xml: string) => xml, warning = false) {
  const { invoice, invoiceHash: hash } = await request.json();
  const xml = Buffer.from(invoice, "base64").toString();
  const stamp = '<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent>' +
    '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignedInfo>' +
    '<ds:Reference Id="invoiceSignedData" URI=""><ds:DigestValue>' + hash +
    '</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>' +
    Buffer.alloc(71, 5).toString("base64") + '</ds:SignatureValue></ds:Signature>' +
    '</ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
  return Response.json({
    clearanceStatus: "CLEARED",
    validationResults: warning ? { ...pass, status: "WARNING",
      warningMessages: [{ code: "BR-KSA-51", message: "private detail" }] } : pass,
    clearedInvoice: encode(mutate(xml.replace("<cbc:ProfileID>", stamp + "<cbc:ProfileID>"))),
  }, { status: warning ? 202 : 200 });
}

it.each([false, true])("submits only the T03 sample once and validates the stamp (warning=%s)", async warning => {
  dir = directory();
  const send = vi.fn((req: Request) => cleared(req.clone(), undefined, warning));
  const result = await runSpike({}, {}, flag, dir, send);
  expect(result).toMatchObject({ outcome: "CLEARED", validation: warning ? "WARNING" : "PASS",
    warnings: warning ? ["BR-KSA-51"] : [], errors: [], info: ["XSD_ZATCA_VALID"] });
  const request = send.mock.calls[0]?.[0];
  expect(request?.url).toBe("https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/invoices/clearance/single");
  expect(request?.method).toBe("POST");
  expect(request?.redirect).toBe("error");
  expect(request?.headers.get("Authorization")).toBe("Basic offline-test");
  expect(request?.headers.get("Clearance-Status")).toBe("1");
  expect(request?.headers.get("Accept-Version")).toBe("V2");
  const body = await request?.json();
  const xml = Buffer.from(body.invoice, "base64").toString();
  expect(xml).toContain("<cbc:UUID>" + body.uuid + "</cbc:UUID>");
  expect(xml).toContain(">8625.00</cbc:PayableAmount>");
  expect(invoiceHash(xml)).toBe(body.invoiceHash);
  expect(result).toMatchObject({ uuid: body.uuid, hash: body.invoiceHash });
  const saved = readFileSync(join(dir, "spike-stamp.b64"), "utf8");
  expect(invoiceHash(Buffer.from(saved, "base64").toString())).toBe(body.invoiceHash);
  expect(JSON.stringify(result)).not.toMatch(/private detail|offline-test|Invoice>/);
  await expect(runSpike({}, {}, flag, dir, send)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  [{}, {}, undefined], [{ FATOORA_OFFLINE: "1" }, {}, flag], [{}, { FATOORA_OFFLINE: "1" }, flag],
  [{ ZATCA_SECRET: "unverified" }, {}, flag], [{}, { NODE_TLS_REJECT_UNAUTHORIZED: "0" }, flag],
] as const)("refuses unsafe policy before I/O (%#)", async (local, env, option) => {
  const send = vi.fn();
  await expect(runSpike(local, env, option, "unused", send)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("requires explicit rejection with validation errors", async () => {
  dir = directory();
  const send = async () => Response.json({ clearanceStatus: "NOT_CLEARED", clearedInvoice: null,
    validationResults: { ...pass, status: "ERROR", errorMessages: [{ code: "invalid-invoice-hash" }] },
  }, { status: 400 });
  expect(await runSpike({}, {}, flag, dir, send)).toMatchObject({
    outcome: "REJECTED", errors: ["invalid-invoice-hash"],
  });
});

it.each([401, 403, 303, 500, 208, 400, 200])("does not infer clearance from HTTP %i", async status => {
  dir = directory();
  const send = vi.fn(async () => new Response("{}", { status }));
  expect(await runSpike({}, {}, flag, dir, send)).toMatchObject({ outcome: "UNKNOWN", http: status });
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  "{", "x".repeat(1_500_001),
  JSON.stringify({ clearanceStatus: "CLEARED", validationResults: pass, clearedInvoice: "not base64" }),
])("rejects malformed or oversized responses (%#)", async body => {
  dir = directory();
  expect((await runSpike({}, {}, flag, dir, async () => new Response(body))).outcome).toBe("UNKNOWN");
});

it("rejects CLEARED with validation errors even for a matching stamp", async () => {
  dir = directory();
  const result = await runSpike({}, {}, flag, dir, async req => {
    const body = await (await cleared(req)).json();
    body.validationResults.errorMessages = [{ code: "invalid-invoice-hash" }];
    return Response.json(body);
  });
  expect(result.outcome).toBe("UNKNOWN");
});

it.each([
  (xml: string) => xml.replace(/<cbc:UUID>[^<]+/, "<cbc:UUID>other"),
  (xml: string) => xml.replace("2500.00", "2500.01"),
  (xml: string) => xml.replace("ds:DigestValue>", "ds:DigestValue>wrong"),
  (xml: string) => xml.replace(/<ext:UBLExtensions>.*<\/ext:UBLExtensions>/, ""),
  (xml: string) => '<!DOCTYPE Invoice SYSTEM "file:///invalid">' + xml,
])("rejects invalid stamp or invoice identity (%#)", async mutate => {
  dir = directory();
  const result = await runSpike({}, {}, flag, dir, req => cleared(req, mutate));
  expect(result.outcome).toBe("UNKNOWN");
});

it("preserves a timed out request for review without retry", async () => {
  dir = directory();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
  const send = vi.fn(async (req: Request) => {
    req.signal.throwIfAborted();
    return new Response();
  });
  const result = await runSpike({}, {}, flag, dir, send);
  expect(timeout).toHaveBeenCalledWith(10000);
  expect(result).toMatchObject({ outcome: "UNKNOWN", reason: "timeout" });
  expect(readFileSync(join(dir, "spike-request.json"), "utf8")).toContain(result.uuid);
  expect(readFileSync(join(dir, "spike-result.json"), "utf8")).toContain("UNKNOWN");
  await expect(runSpike({}, {}, flag, dir, send)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});
