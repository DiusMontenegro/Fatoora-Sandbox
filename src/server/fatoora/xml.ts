import { createHash, randomUUID } from "node:crypto";
import { ParseOption, XmlC14NMode, XmlDocument, type XmlElement } from "libxml2-wasm";
import { validateInvoice, type InvoiceInput } from "../../domain/fatoora/invoice.ts";

const ubl = "urn:oasis:names:specification:ubl:schema:xsd:";
const ns = {
  cac: ubl + "CommonAggregateComponents-2",
  cbc: ubl + "CommonBasicComponents-2",
  ext: ubl + "CommonExtensionComponents-2",
};
const invoiceNamespace = ubl + "Invoice-2";

export function withInvoiceDocument<T>(xml: string, read: (doc: XmlDocument, namespaces: typeof ns) => T): T {
  let doc: XmlDocument | undefined;
  try {
    if (typeof xml !== "string" || Buffer.byteLength(xml) > 1_048_576 ||
        /<!DOCTYPE|\0|\p{Cs}/u.test(xml)) throw new Error();
    doc = XmlDocument.fromString(xml, { option: ParseOption.XML_PARSE_NO_XXE, encoding: "utf-8" });
    if (doc.warnings.length || doc.root.name !== "Invoice" || doc.root.namespaceUri !== invoiceNamespace) {
      throw new Error();
    }
    return read(doc, ns);
  } catch {
    throw new Error("Invalid invoice XML");
  } finally {
    doc?.dispose();
  }
}

// Security standard §2.3.3 and BR-KSA-26. This computes a digest, not signature verification.
export function invoiceHash(xml: string): string {
  return withInvoiceDocument(xml, (doc, ns) => {
    // Remove descendants first; deleting a parent frees its subtree. Keep adjacent whitespace.
    const excluded = doc.find(
      "//ext:UBLExtensions | //cac:Signature | //cac:AdditionalDocumentReference[cbc:ID='QR']", ns,
    );
    for (const node of excluded.reverse()) node.remove();
    const canonical = doc.canonicalizeToString({ mode: XmlC14NMode.XML_C14N_1_1, withComments: false });
    return createHash("sha256").update(canonical, "utf8").digest("base64");
  });
}

function group(parent: XmlElement, name: string) {
  return parent.addElement(name, "cac");
}

function field(parent: XmlElement, name: string, value: string) {
  const child = parent.addElement(name, "cbc");
  child.addText(value);
  return child;
}

function amount(parent: XmlElement, name: string, value: string) {
  field(parent, name, value).setAttr("currencyID", "SAR");
}

function taxCategory(parent: XmlElement, name: "TaxCategory" | "ClassifiedTaxCategory") {
  const category = group(parent, name);
  field(category, "ID", "S");
  field(category, "Percent", "15.00");
  field(group(category, "TaxScheme"), "ID", "VAT");
}

// Both parties are from ZATCA's public standard invoice example, not operator credentials.
function party(root: XmlElement, role: "Supplier" | "Customer", name: string) {
  const seller = role === "Supplier";
  const entity = group(group(root, "Accounting" + role + "Party"), "Party");
  if (seller) field(group(entity, "PartyIdentification"), "ID", "1010010000").setAttr("schemeID", "CRN");
  const address = group(entity, "PostalAddress");
  field(address, "StreetName", seller ? "الامير سلطان | Prince Sultan" : "صلاح الدين | Salah Al-Din");
  field(address, "BuildingNumber", seller ? "2322" : "1111");
  field(address, "CitySubdivisionName", seller ? "المربع | Al-Murabba" : "المروج | Al-Murooj");
  field(address, "CityName", "الرياض | Riyadh");
  field(address, "PostalZone", seller ? "23333" : "12222");
  field(group(address, "Country"), "IdentificationCode", "SA");
  const tax = group(entity, "PartyTaxScheme");
  field(tax, "CompanyID", seller ? "399999999900003" : "399999999800003");
  field(group(tax, "TaxScheme"), "ID", "VAT");
  field(group(entity, "PartyLegalEntity"), "RegistrationName", name);
}

function appendTotalsAndLine(root: XmlElement, data: ReturnType<typeof validateInvoice>) {
  const { price, quantity, net, vat, gross, item } = data;
  // Accounting currency total, followed by document currency total with breakdown.
  amount(group(root, "TaxTotal"), "TaxAmount", vat);
  const tax = group(root, "TaxTotal");
  amount(tax, "TaxAmount", vat);
  const subtotal = group(tax, "TaxSubtotal");
  amount(subtotal, "TaxableAmount", net);
  amount(subtotal, "TaxAmount", vat);
  taxCategory(subtotal, "TaxCategory");

  const totals = group(root, "LegalMonetaryTotal");
  amount(totals, "LineExtensionAmount", net);
  amount(totals, "TaxExclusiveAmount", net);
  amount(totals, "TaxInclusiveAmount", gross);
  amount(totals, "PayableAmount", gross);

  const line = group(root, "InvoiceLine");
  field(line, "ID", "1");
  field(line, "InvoicedQuantity", String(quantity)).setAttr("unitCode", "PCE");
  amount(line, "LineExtensionAmount", net);
  const lineTax = group(line, "TaxTotal");
  amount(lineTax, "TaxAmount", vat);
  amount(lineTax, "RoundingAmount", gross);
  const product = group(line, "Item");
  field(product, "Name", item);
  taxCategory(product, "ClassifiedTaxCategory");
  amount(group(line, "Price"), "PriceAmount", price);
}

// Standard B2B pre-clearance: the authority supplies the stamp and QR. No CSID or key is used.
export function generateInvoice(input: InvoiceInput) {
  const data = validateInvoice(input);
  const uuid = randomUUID();
  const number = "SBX-" + data.icv;
  const doc = XmlDocument.create();
  try {
    const root = doc.createRoot("Invoice", invoiceNamespace);
    for (const [prefix, uri] of Object.entries(ns)) root.addNsDeclaration(uri, prefix);
    field(root, "ProfileID", "reporting:1.0");
    field(root, "ID", number);
    field(root, "UUID", uuid);
    field(root, "IssueDate", data.date);
    field(root, "IssueTime", data.time);
    field(root, "InvoiceTypeCode", "388").setAttr("name", "0100000");
    field(root, "DocumentCurrencyCode", "SAR");
    field(root, "TaxCurrencyCode", "SAR");

    const counter = group(root, "AdditionalDocumentReference");
    field(counter, "ID", "ICV");
    field(counter, "UUID", String(data.icv));
    const previous = group(root, "AdditionalDocumentReference");
    field(previous, "ID", "PIH");
    field(group(previous, "Attachment"), "EmbeddedDocumentBinaryObject", data.pih)
      .setAttr("mimeCode", "text/plain");

    party(root, "Supplier", "شركة توريد التكنولوجيا بأقصى سرعة المحدودة | Maximum Speed Tech Supply LTD");
    party(root, "Customer", data.buyer);
    field(group(root, "Delivery"), "ActualDeliveryDate", data.date);
    field(group(root, "PaymentMeans"), "PaymentMeansCode", "10");
    appendTotalsAndLine(root, data);
    const xml = root.toString({ format: false });
    return {
      ...data, number, uuid, xml, hash: invoiceHash(xml),
      invoiceBase64: Buffer.from(xml, "utf8").toString("base64"),
    };
  } finally {
    doc.dispose();
  }
}
