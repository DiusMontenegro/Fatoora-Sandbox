import { invoiceHash, withInvoiceDocument } from "./xml";

const trustChain = "NOT_VALIDATED" as const;
const optionalNames = new Map([[7, "signature"], [8, "publicKey"], [9, "stampCertificateSignature"]]);
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function base64(value: string, max: number) {
  if (!value || value.length > max) throw new Error("Invalid QR length");
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw new Error("Invalid QR encoding");
  return bytes;
}

function decode(value: string) {
  const bytes = base64(value, 700);
  const fields = new Map<number, Buffer>();
  let previous = 0;
  for (let offset = 0; offset < bytes.length;) {
    const tag = bytes[offset];
    const length = bytes[offset + 1];
    if (!tag || !length || tag <= previous || tag > 9 || offset + 2 + length > bytes.length) {
      throw new Error("Invalid QR tuple");
    }
    fields.set(tag, bytes.subarray(offset + 2, offset + 2 + length));
    previous = tag;
    offset += 2 + length;
  }
  const text = (tag: number) => {
    const field = fields.get(tag);
    if (!field) throw new Error("Missing QR field");
    const decoded = utf8.decode(field);
    if (/[\p{Cc}\uFEFF]/u.test(decoded)) throw new Error("Invalid QR text");
    return decoded;
  };
  const hash = fields.get(6);
  if (!hash) throw new Error("Missing QR digest");
  // v1.2 §4.1 specifies 32 raw bytes; the published clearance example carries
  // the same digest as canonical Base64 text inside tag 6.
  const digest = hash.length === 32 ? hash : base64(text(6), 44);
  if (digest.length !== 32) throw new Error("Invalid QR digest");
  return {
    fields: { seller: text(1), vatNumber: text(2), timestamp: text(3), total: text(4), vat: text(5),
      invoiceHash: digest.toString("base64") },
    cryptographicFields: [...optionalNames].filter(([tag]) => fields.has(tag)).map(([, name]) => name),
  };
}

function decimal(value: string) {
  const match = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match?.[1]) throw new Error("Invalid QR amount");
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

function timestamp(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(value);
  const local = match?.[1];
  if (!local || new Date(local + "Z").toISOString().slice(0, 19) !== local) {
    throw new Error("Invalid QR timestamp");
  }
  // The sandbox generates unzoned Saudi local issue times (BR-KSA-70).
  return Date.parse(local + (match[2] ?? "") + (match[3] ?? "+03:00"));
}

export function verifyInvoiceQr(xml: string, expectedHash: string) {
  try {
    return withInvoiceDocument(xml, (doc, ns) => {
      const qrPath = "/*/cac:AdditionalDocumentReference[cbc:ID='QR']";
      const references = doc.find(qrPath, ns);
      if (!references.length) return { status: "MISSING" as const, trustChain };
      if (references.length !== 1) throw new Error("Ambiguous QR reference");
      const one = (path: string) => {
        const nodes = doc.find(path, ns);
        if (nodes.length !== 1 || !nodes[0] || doc.find(path + "/*", ns).length) {
          throw new Error("Invalid invoice field");
        }
        return nodes[0].content;
      };
      one(qrPath + "/cbc:ID");
      const payload = one(qrPath + "/cac:Attachment/cbc:EmbeddedDocumentBinaryObject");
      const decoded = decode(payload);
      const { seller, vatNumber, timestamp: time, total, vat, invoiceHash: hash } = decoded.fields;
      const supplier = "/*/cac:AccountingSupplierParty/cac:Party";
      const tax = '/*/cac:TaxTotal/cbc:TaxAmount[@currencyID="SAR"]';
      const taxAmounts = doc.find(tax, ns);
      const issued = one("/*/cbc:IssueDate") + "T" + one("/*/cbc:IssueTime");
      if (!/^3\d{13}3$/.test(vatNumber)) throw new Error("Invalid QR VAT number");
      if (seller !== one(supplier + "/cac:PartyLegalEntity/cbc:RegistrationName") ||
          vatNumber !== one(supplier + "/cac:PartyTaxScheme[cac:TaxScheme/cbc:ID='VAT']/cbc:CompanyID") ||
          timestamp(time) !== timestamp(issued) ||
          decimal(total) !== decimal(one('/*/cac:LegalMonetaryTotal/cbc:TaxInclusiveAmount[@currencyID="SAR"]')) ||
          !taxAmounts.length || taxAmounts.some(amount => decimal(amount.content) !== decimal(vat)) ||
          hash !== expectedHash || invoiceHash(xml) !== expectedHash) {
        return { status: "MISMATCH" as const, trustChain };
      }
      return { status: "VERIFIED" as const, trustChain, payload, ...decoded };
    });
  } catch {
    return { status: "MALFORMED" as const, trustChain };
  }
}
