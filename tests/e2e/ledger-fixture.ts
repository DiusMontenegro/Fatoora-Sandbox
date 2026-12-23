import { initialPih } from "../../src/domain/fatoora/invoice";
import type { Invoice } from "../../src/app/fatoora/api";

export const now = new Date("2026-12-19T12:05:12Z");
export const digest = (icv: number) => Buffer.alloc(32, icv).toString("base64");

export function sample(icv: number, status: Invoice["status"] = "CLEARED", codes: string[] = []): Invoice {
  const issuedAt = new Date(now.valueOf() - (110 - icv) * 61000).toISOString();
  const invoiceHash = digest(icv);
  const fields = { seller: "شركة نماذج فاتورة المحدودة", vatNumber: "399999999900003",
    timestamp: issuedAt, total: "8625.00", vat: "1125.00", invoiceHash };
  const payload = Buffer.concat(Object.values(fields).map((field, i) => {
    const bytes = Buffer.from(field);
    return Buffer.concat([Buffer.from([i + 1, bytes.length]), bytes]);
  })).toString("base64");
  return {
    uuid: "12345678-1234-4123-8123-" + String(icv).padStart(12, "0"),
    icv, issuedAt, status, total: fields.total, vat: fields.vat, invoiceHash,
    pih: icv === 1 ? initialPih : digest(icv - 1), codes,
    qr: status === "CLEARED" ? { status: "VERIFIED", payload, fields, cryptographicFields: [] } : null,
  };
}
