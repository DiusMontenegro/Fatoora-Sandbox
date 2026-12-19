// BR-KSA-26 publishes this first link literally (Base64 of hex, unlike later links).
export const initialPih = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";
export const sampleBuyer = "شركة نماذج فاتورة المحدودة | Fatoora Samples LTD";

function sar(halalas: bigint) {
  return (halalas / 100n).toString() + "." + (halalas % 100n).toString().padStart(2, "0");
}

// One positive, whole-unit line. Bound the sandbox inputs before parsing decimal text.
export function calculateTotals(unitPrice: string, quantity: number) {
  if (typeof unitPrice !== "string" || !/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/.test(unitPrice) ||
      !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999_999) {
    throw new Error("Invalid invoice amounts");
  }
  const [whole = "", fraction = ""] = unitPrice.split(".");
  const price = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (!price) throw new Error("Invalid invoice amounts");
  const net = price * BigInt(quantity);
  // XML standard §10: round final category VAT half up, not per unit.
  const vat = (net * 15n + 50n) / 100n;
  return { price: sar(price), net: sar(net), vat: sar(vat), gross: sar(net + vat) };
}

export type InvoiceInput = {
  icv: number;
  pih: string;
  issuedAt: Date;
  buyer: string | undefined;
  item: string;
  quantity: number;
  unitPrice: string;
};

export function validateInvoice(input: InvoiceInput) {
  const { icv, pih, issuedAt, buyer, item, quantity, unitPrice } = input;
  // A 32-byte digest has two zero pad bits in its last Base64 digit.
  if (!Number.isSafeInteger(icv) || icv < 1 || typeof pih !== "string" ||
      (icv === 1 ? pih !== initialPih : !/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(pih))) {
    throw new Error("Invalid invoice chain");
  }
  if (buyer !== sampleBuyer || typeof item !== "string" || item.length > 200 || !item.trim() ||
      /[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(item)) {
    throw new Error("Invalid invoice details");
  }
  if (!(issuedAt instanceof Date) || !Number.isFinite(issuedAt.getTime()) ||
      issuedAt.getUTCFullYear() < 1000 || issuedAt.getTime() > Date.now()) {
    throw new Error("Invalid invoice date");
  }
  // BR-KSA-70: local AST, including date rollover. Same-day supply for this fixture.
  const local = new Date(issuedAt.getTime() + 3 * 3600_000).toISOString();
  return {
    icv, pih, buyer, item, quantity, date: local.slice(0, 10), time: local.slice(11, 19),
    ...calculateTotals(unitPrice, quantity),
  };
}
