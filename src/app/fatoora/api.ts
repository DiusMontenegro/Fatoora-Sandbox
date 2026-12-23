type Receipt = {
  uuid: string;
  icv: number;
  status: "CLEARED" | "UNKNOWN" | "REJECTED" | "PENDING";
};

export type VerifiedQr = {
  status: "VERIFIED";
  payload: string;
  fields: {
    seller: string; vatNumber: string; timestamp: string;
    total: string; vat: string; invoiceHash: string;
  };
  cryptographicFields: string[];
};

export type Invoice = Receipt & {
  issuedAt: string;
  total: string;
  vat: string;
  invoiceHash: string;
  pih: string;
  codes: string[];
  qr: VerifiedQr | { status: "MISSING" | "MISMATCH" | "MALFORMED" } | null;
};

export type History = { invoices: Invoice[]; nextCursor: string | null };
export type Chain = { ok: boolean; checked: number; brokenIcv: number | null };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value);
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function receipt(value: unknown): value is Receipt {
  if (!record(value)) return false;
  const status = value["status"];
  return uuid(value["uuid"]) && count(value["icv"]) && value["icv"] > 0 &&
    (status === "CLEARED" || status === "REJECTED" || status === "PENDING" || status === "UNKNOWN");
}

function amount(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,16}(?:\.\d{1,2})?$/.test(value);
}

function encoded(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 700 &&
    value.length % 4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(value);
}

function readQr(value: unknown, hash: string): Invoice["qr"] {
  if (record(value)) {
    const status = value["status"];
    if (status === "MISSING" || status === "MISMATCH") return { status };
    const fields = value["fields"], tags = value["cryptographicFields"], payload = value["payload"];
    if (status === "VERIFIED" && encoded(payload) && record(fields) && Array.isArray(tags) &&
        tags.every(tag => typeof tag === "string") && fields["invoiceHash"] === hash) {
      const { seller, vatNumber, timestamp, total, vat } = fields;
      if (typeof seller === "string" && !/[<>]/.test(seller) && typeof vatNumber === "string" &&
          /^3\d{13}3$/.test(vatNumber) && typeof timestamp === "string" && Number.isFinite(Date.parse(timestamp)) &&
          amount(total) && amount(vat)) {
        return { status, payload, fields: { seller, vatNumber, timestamp, total, vat, invoiceHash: hash },
          cryptographicFields: tags };
      }
    }
  }
  return { status: "MALFORMED" };
}

function invoice(value: unknown): Invoice {
  if (!record(value)) throw new Error("Invalid receipt");
  const { issuedAt, total, vat, invoiceHash, pih, codes, qr } = value;
  if (!receipt(value) || typeof issuedAt !== "string" || !Number.isFinite(Date.parse(issuedAt)) ||
      !amount(total) || !amount(vat) || !encoded(invoiceHash) || !encoded(pih) ||
      !Array.isArray(codes) || !codes.every(code => typeof code === "string" && /^[\w.-]{1,64}$/.test(code))) {
    throw new Error("Invalid invoice");
  }
  return { uuid: value.uuid, icv: value.icv, status: value.status, issuedAt, total, vat, invoiceHash, pih, codes,
    qr: value.status === "CLEARED" ? readQr(qr, invoiceHash) : null };
}

export class Throttled extends Error {
  constructor(response: Response) {
    const seconds = response.headers.get("Retry-After");
    super(seconds && /^[1-9]\d{0,2}$/.test(seconds)
      ? "Too many requests. Try again in " + seconds + (seconds === "1" ? " second." : " seconds.")
      : "Too many requests. Try again shortly.");
  }
}

async function get(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (response.status === 429) throw new Throttled(response);
  if (!response.ok) throw new Error("Read unavailable");
  return response.json();
}

export async function historyPage(cursor = "", limit = 20): Promise<History> {
  const data = await get("/api/invoices?limit=" + limit + (cursor ? "&cursor=" + cursor : ""));
  if (record(data)) {
    const { invoices, nextCursor } = data;
    if (Array.isArray(invoices) && invoices.length <= limit && (nextCursor === null || uuid(nextCursor))) {
      return { invoices: invoices.map(invoice), nextCursor };
    }
  }
  throw new Error("Invalid history");
}

export function readChain(data: unknown): Chain {
  if (record(data)) {
    const { ok, checked, brokenIcv } = data;
    if (count(checked) && ((ok === true && brokenIcv === null) ||
        (ok === false && count(brokenIcv) && brokenIcv > 0))) return { ok, checked, brokenIcv };
  }
  throw new Error("Invalid chain");
}

export async function verifyChain(): Promise<Chain> {
  return readChain(await get("/api/chain/verify"));
}

export async function generate(): Promise<Receipt | Throttled | "conflict" | "quota" | "disabled" | { integrity: Chain | null }> {
  const response = await fetch("/api/invoice/generate", {
    method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() },
    redirect: "error", signal: AbortSignal.timeout(30000),
  });
  if (response.status === 409 || response.status === 503) {
    const data: unknown = await response.json();
    if (record(data) && response.status === 409 && data["status"] === "CHAIN_BROKEN" && data["ok"] === false) {
      return { integrity: readChain(data) };
    }
    if (record(data) && response.status === 503 && data["status"] === "CHAIN_UNAVAILABLE") {
      return { integrity: null };
    }
    if (response.status === 409) return "conflict";
  }
  if (response.status === 429) {
    const data: unknown = await response.json();
    if (record(data) && data["status"] === "RATE_LIMITED") return new Throttled(response);
    return "quota";
  }
  if (response.status === 403 || response.status === 400) return "disabled";
  if (response.ok) {
    const data: unknown = await response.json();
    if (receipt(data)) return data;
  }
  throw new Error("Unconfirmed issuance");
}
