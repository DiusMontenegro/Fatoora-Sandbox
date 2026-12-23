// Private IPC only. Exercise the actual route handlers, replacing device auth
// and outbound transport in this process, never Next's production runtime.
import { registerHooks } from "node:module";
import { mock } from "node:test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { strict as assert } from "node:assert";
import * as onboarding from "../../src/server/fatoora/onboarding.ts";
import { clearanceEndpoint } from "../../src/server/fatoora/config.ts";
import { invoiceHash } from "../../src/server/fatoora/xml.ts";

assert.match(process.env.DATABASE_URL, /^postgresql:\/\/app:app@127\.0\.0\.1:\d+\/app$/);
const origin = "http://127.0.0.1:10010";
Object.assign(process.env, {
  NODE_ENV: "test", FATOORA_ORIGIN: origin, FATOORA_DEVICE_DIRECTORY: tmpdir(),
  FATOORA_ENABLE_GENERATION: "1", FATOORA_OFFLINE: "0",
});
const canary = "fixture-only-" + randomUUID();
mock.module("../../src/server/fatoora/onboarding.ts", {
  namedExports: { ...onboarding, sandboxAuthorization: () => "Basic " + canary },
});
// Next resolves extensionless TypeScript imports; native Node needs the suffix.
registerHooks({ resolve(name, context, next) {
  return next(name.startsWith(".") && !name.endsWith(".ts") && context.parentURL?.endsWith(".ts")
    ? name + ".ts" : name, context);
} });

let calls = 0;
globalThis.fetch = async request => {
  assert.equal(request.url, clearanceEndpoint);
  assert.equal(request.redirect, "error");
  assert.equal(request.headers.get("authorization") === "Basic " + canary, true);
  const { invoice, invoiceHash: hash, uuid } = await request.json();
  const xml = Buffer.from(invoice, "base64").toString();
  assert.equal(invoiceHash(xml), hash);
  assert.ok(xml.includes(uuid));
  const results = { infoMessages: [], warningMessages: [], errorMessages: [] };
  if (++calls === 3) {
    return Response.json({ clearanceStatus: "NOT_CLEARED", validationResults: {
      ...results, status: "ERROR", errorMessages: [{ code: "DEMO-REJECTION", message: canary }],
    } }, { status: 400 });
  }
  // Structural fixture, not a signature. TLV lengths count UTF-8 bytes.
  const value = name => xml.match(new RegExp("<cbc:" + name + ">([^<]+)"))[1];
  const fields = [value("RegistrationName"), "399999999900003",
    value("IssueDate") + "T" + value("IssueTime"), "8625.00", "1125.00", hash];
  const qr = Buffer.concat(fields.flatMap((field, index) => {
    const bytes = Buffer.from(field);
    return [Buffer.from([index + 1, bytes.length]), bytes];
  })).toString("base64");
  const stamp = '<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent>' +
    '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignedInfo>' +
    '<ds:Reference Id="invoiceSignedData" URI=""><ds:DigestValue>' + hash +
    '</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>' +
    Buffer.alloc(64, 5).toString("base64") + '</ds:SignatureValue></ds:Signature>' +
    '</ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
  const reference = "<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment>" +
    "<cbc:EmbeddedDocumentBinaryObject>" + qr + "</cbc:EmbeddedDocumentBinaryObject>" +
    "</cac:Attachment></cac:AdditionalDocumentReference>";
  const stamped = xml.replace("<cbc:ProfileID>", stamp + "<cbc:ProfileID>")
    .replace("<cac:AccountingSupplierParty>", reference + "<cac:AccountingSupplierParty>");
  return Response.json({ clearanceStatus: "CLEARED", validationResults: { ...results, status: "PASS" },
    clearedInvoice: Buffer.from(stamped).toString("base64") });
};

const { POST } = await import("../../src/app/api/invoice/generate/route.ts");
const { GET: list } = await import("../../src/app/api/invoices/route.ts");
const { GET: verify } = await import("../../src/app/api/chain/verify/route.ts");
process.on("message", async ({ url, headers, method }) => {
  const request = new Request(url, { headers, method });
  const path = new URL(url).pathname;
  const response = path === "/api/invoices" ? await list(request)
    : path === "/api/chain/verify" ? await verify(request) : await POST(request);
  const body = await response.text();
  assert.ok(!body.includes(canary) && !/authorization|<Invoice|original_xml|stamped_xml|request_key|stack/i.test(body));
  process.send({ body, status: response.status, calls });
});
process.send("ready");
