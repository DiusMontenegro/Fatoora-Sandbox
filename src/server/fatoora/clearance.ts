import { join } from "node:path";
import { ParseOption, XmlDocument } from "libxml2-wasm";
import { initialPih, sampleBuyer } from "../../domain/fatoora/invoice.ts";
import { createSandboxRequest } from "./config.ts";
import { readJson, sandboxAuthorization, writePrivate } from "./onboarding.ts";
import { generateInvoice, invoiceHash } from "./xml.ts";

const endpoint = "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/invoices/clearance/single";
type Source = Parameters<typeof createSandboxRequest>[0];
type Invoice = ReturnType<typeof generateInvoice>;
type Send = (request: Request) => Promise<Response>;

function target(source: Source, flag: string | undefined) {
  if (source["NODE_TLS_REJECT_UNAUTHORIZED"] === "0") throw new Error("TLS verification required.");
  return createSandboxRequest(source, flag, endpoint);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function codes(messages: unknown): string[] {
  if (!Array.isArray(messages) || messages.length > 128) throw new Error();
  return messages.map((entry: unknown) => {
    const code = record(entry) && entry["code"];
    if (typeof code !== "string" || !/^[a-zA-Z0-9_.-]{1,64}$/.test(code)) throw new Error();
    return code;
  });
}

function decode(value: unknown) {
  if (typeof value !== "string" || !value) throw new Error();
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw new Error();
  return bytes;
}

const ubl = "urn:oasis:names:specification:ubl:schema:xsd:";
const ns = {
  cbc: ubl + "CommonBasicComponents-2", ext: ubl + "CommonExtensionComponents-2",
  ds: "http://www.w3.org/2000/09/xmldsig#",
};

// Structural stamp and content binding only; no claim of certificate trust or signature validity.
function verifyStamp(encoded: unknown, invoice: Invoice) {
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(decode(encoded));
  // T03 enforces size, DTD/XXE, root and canonicalization rules before the XPath pass.
  const hash = invoiceHash(xml);
  const doc = XmlDocument.fromString(xml, { option: ParseOption.XML_PARSE_NO_XXE, encoding: "utf-8" });
  try {
    function single(path: string) {
      const nodes = doc.find(path, ns);
      if (nodes.length !== 1 || !nodes[0]) throw new Error();
      return nodes[0].content;
    }
    const uuid = single("/*/cbc:UUID");
    const stamp = "/*/ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent//ds:Signature";
    const digest = single(stamp + "/ds:SignedInfo/ds:Reference[@Id='invoiceSignedData' and @URI='']/ds:DigestValue");
    const signature = decode(single(stamp + "/ds:SignatureValue").trim());
    if (doc.find("//ds:Signature", ns).length !== 1 || signature.length < 64 || signature.length > 72 ||
        uuid !== invoice.uuid || hash !== invoice.hash || digest !== hash) throw new Error();
    return { uuid, hash };
  } finally {
    doc.dispose();
  }
}

async function submit(request: Request, invoice: Invoice, send: Send, directory: string) {
  let http: number | undefined;
  let reason = "transport";
  try {
    const response = await send(request);
    http = response.status;
    if (response.redirected || ![200, 202, 400].includes(http)) {
      await response.body?.cancel();
      return { outcome: "UNKNOWN", http, reason: http === 401 || http === 403 ? "auth" : "unexpected-http" };
    }
    reason = "invalid-response";
    const body = await readJson(response, 1_500_000);
    if (!record(body) || !record(body["validationResults"])) throw new Error();
    // Keep bounded, untrusted stamp bytes private for offline reconciliation, never in logs.
    if (typeof body["clearedInvoice"] === "string") {
      writePrivate(join(directory, "spike-stamp.b64"), body["clearedInvoice"]);
    }
    const results = body["validationResults"];
    const validation = results["status"];
    const info = codes(results["infoMessages"]);
    const warnings = codes(results["warningMessages"]);
    const errors = codes(results["errorMessages"]);
    const evidence = { http, info, warnings, errors };
    if (http === 400 && body["clearanceStatus"] === "NOT_CLEARED" && validation === "ERROR" &&
        errors.length && body["clearedInvoice"] == null) {
      return { outcome: "REJECTED", validation, ...evidence };
    }
    if (http === 400 || body["clearanceStatus"] !== "CLEARED" || errors.length ||
        (validation !== "PASS" && validation !== "WARNING") ||
        (validation === "WARNING") !== (warnings.length > 0)) throw new Error();
    try {
      const stamped = verifyStamp(body["clearedInvoice"], invoice);
      return { outcome: "CLEARED", validation, ...evidence, stamped };
    } catch {
      return { outcome: "UNKNOWN", validation, ...evidence, reason: "unverified-stamp" };
    }
  } catch {
    return { outcome: "UNKNOWN", http, reason: request.signal.aborted ? "timeout" : reason };
  }
}

export async function runSpike(local: Source, env: Source, flag: string | undefined,
  directory: string, send: Send = fetch) {
  target(local, flag);
  const base = target(env, flag);
  const authorization = sandboxAuthorization(directory);
  const invoice = generateInvoice({
    icv: 1, pih: initialPih, issuedAt: new Date(), buyer: sampleBuyer,
    item: "Sandbox equipment", quantity: 3, unitPrice: "2500.00",
  });
  const { uuid, hash, invoiceBase64, number } = invoice;
  const identity = { uuid, hash, number, startedAt: new Date().toISOString() };
  const payload = { uuid, invoiceHash: hash, invoice: invoiceBase64 };
  // Exclusive and fsynced before dispatch. A request without a result also requires review.
  writePrivate(join(directory, "spike-request.json"), JSON.stringify({ ...identity, payload }));
  const request = new Request(base, {
    headers: {
      Authorization: authorization, "Accept-Version": "V2", "Clearance-Status": "1",
      Accept: "application/json", "Content-Type": "application/json", "Accept-Language": "en",
    },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(10000),
  });
  const response = await submit(request, invoice, send, directory);
  const result = { ...identity, ...response, finishedAt: new Date().toISOString() };
  writePrivate(join(directory, "spike-result.json"), JSON.stringify(result));
  return result;
}
