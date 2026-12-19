import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { calculateTotals, initialPih, sampleBuyer } from "../src/domain/fatoora/invoice.ts";
import { generateInvoice, invoiceHash } from "../src/server/fatoora/xml.ts";

// ZATCA CLEARANCE Swagger, Standard Invoice request. Only excluded subtrees
// shortened; whitespace-only lines represented as character references.
const reference = readFileSync("tests/fixtures/fatoora/standard.xml", "utf8");
const digest = "V4U5qlZ3yXQ/Si1AC/R8SLc3F+iNy27wdVe8IWRqFAQ=";
const sample = {
  icv: 1, pih: initialPih, issuedAt: new Date("2023-12-17T22:02:03Z"),
  buyer: sampleBuyer, item: "معدات & <demo> ]]> 🖨", quantity: 3, unitPrice: "2500.00",
};

it("matches the published standard invoice digest, not a local snapshot", () => {
  expect(invoiceHash(reference)).toBe(digest);
  expect(reference).toContain(">" + initialPih + "</cbc:EmbeddedDocumentBinaryObject>");
  expect(invoiceHash(reference.replace("4.60", "4.61"))).not.toBe(digest);
});

it("excludes only the specified namespaces and QR, preserving surrounding text", () => {
  const stamped = reference.replace("<ext:UBLExtensions/>", "<ext:UBLExtensions>stamp</ext:UBLExtensions>")
    .replace("<cac:Signature/>", "<cac:Signature>signed</cac:Signature>")
    .replace(">QR</cbc:ID>", ">QR</cbc:ID><cbc:Note>code</cbc:Note>");
  expect(invoiceHash(stamped)).toBe(digest);
  expect(invoiceHash(stamped.replace(">QR<", ">OTHER<"))).not.toBe(digest);
  expect(invoiceHash(reference.replace("cac:Signature", "cbc:Signature"))).not.toBe(digest);
  expect(invoiceHash(reference.replace("&#32;", ""))).not.toBe(digest);
  expect(invoiceHash(reference.replace("SME00023", "SME<!--ok-->&#48;0023"))).toBe(digest);
});

it("generates an unsigned synthetic 388, with AST dates, escaped text and SAR totals", () => {
  const { xml, invoiceBase64, hash, uuid, number } = generateInvoice(sample);
  expect(Buffer.from(invoiceBase64, "base64").toString()).toBe(xml);
  expect(invoiceHash(xml)).toBe(hash);
  expect(Buffer.from(hash, "base64")).toHaveLength(32);
  expect(uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  for (const part of [
    "<cbc:ProfileID>reporting:1.0<", "<cbc:ID>" + number + "<", "<cbc:UUID>" + uuid + "<",
    "<cbc:IssueDate>2023-12-18<", "<cbc:IssueTime>01:02:03<", "<cbc:ActualDeliveryDate>2023-12-18<",
    '<cbc:InvoiceTypeCode name="0100000">388<', "<cbc:DocumentCurrencyCode>SAR<",
    "<cbc:TaxCurrencyCode>SAR<", "<cbc:ID>ICV</cbc:ID><cbc:UUID>1<", "<cbc:ID>PIH<", initialPih,
    "Maximum Speed Tech Supply LTD", "399999999900003", "399999999800003", sampleBuyer,
    'schemeID="CRN">1010010000<', "معدات &amp; &lt;demo&gt; ]]&gt; 🖨",
    '<cbc:InvoicedQuantity unitCode="PCE">3<', '<cbc:PriceAmount currencyID="SAR">2500.00<',
    '<cbc:TaxableAmount currencyID="SAR">7500.00<', '<cbc:TaxExclusiveAmount currencyID="SAR">7500.00<',
    '<cbc:TaxInclusiveAmount currencyID="SAR">8625.00<', '<cbc:PayableAmount currencyID="SAR">8625.00<',
    '<cbc:RoundingAmount currencyID="SAR">8625.00<', "<cbc:Percent>15.00<",
  ]) expect(xml).toContain(part);
  expect(xml.match(/<cbc:TaxAmount currencyID="SAR">1125.00</g)).toHaveLength(4);
  expect(xml.match(/<cac:PostalAddress>/g)).toHaveLength(2);
  expect(xml).not.toMatch(/Signature|>QR<|UBLExtensions/);
  expect(invoiceHash(xml.replace("2500.00", "2500.01"))).not.toBe(hash);
  const second = generateInvoice({ ...sample, icv: 2, pih: hash });
  expect(second.xml).toContain(">" + hash + "<");
  expect(second.uuid).not.toBe(uuid);
  expect(second.number).not.toBe(number);
});

it.each([
  ["0.01", 1, "0.01", "0.00", "0.01"],
  ["0.03", 3, "0.09", "0.01", "0.10"],
  ["0.10", 1, "0.10", "0.02", "0.12"],
  ["0.05", 3, "0.15", "0.02", "0.17"],
  ["2500", 3, "7500.00", "1125.00", "8625.00"],
  ["999999999.99", 999999, "999998999990000.01", "149999849998500.00", "1149998849988500.01"],
] as const)("rounds once, half up: %s × %i", (price, quantity, net, vat, gross) => {
  expect(calculateTotals(price, quantity)).toMatchObject({ net, vat, gross });
});

it.each([
  { buyer: undefined }, { buyer: " " }, { buyer: "Unknown" }, { item: "bad\u0000" },
  { item: "\ud800" }, { item: "" }, { unitPrice: "-1" }, { unitPrice: "0.00" },
  { unitPrice: "0.001" }, { unitPrice: "1e2" }, { unitPrice: " 1" }, { unitPrice: "9".repeat(100) },
  { quantity: 0 }, { quantity: 1.5 }, { quantity: Infinity }, { quantity: Number.MAX_SAFE_INTEGER },
  { icv: 0 }, { icv: 1.5 }, { icv: 2 }, { pih: digest }, { icv: 2, pih: digest.slice(0, -1) + "!" },
  { icv: 2, pih: digest.slice(0, -2) + "R=" }, { issuedAt: new Date(NaN) },
  { issuedAt: new Date(Date.now() + 86_400_000) }, { quantity: 1_000_000 }, { unitPrice: "1000000000" },
])("rejects invalid input before issuance %#", (change) => {
  expect(() => generateInvoice({ ...sample, ...change })).toThrow("Invalid");
});

it.each([
  "<Invoice/>", reference.slice(0, -30), reference + "\0", reference.replace("SME00023", "&bad;"),
  reference.replace("<Invoice ", '<!DOCTYPE Invoice [<!ENTITY x SYSTEM "file:///invalid">]><Invoice '),
  reference.replace("SME00023", "\ud800"), "x".repeat(1_048_577),
])("rejects malformed or unsafe XML without disclosing content %#", (input) => {
  expect(() => invoiceHash(input)).toThrow(/^Invalid invoice XML$/);
});
