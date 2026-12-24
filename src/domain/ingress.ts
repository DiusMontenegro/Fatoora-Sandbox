// Pure request contract shared by the edge and origin. No environment access here.
export function validSecret(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{64}$/.test(value) && !/^(.{1,32})\1+$/.test(value);
}

export type Traffic = "ordinary" | "scan" | "asset";
export function route(request: Request): Traffic | "health" | null {
  if (request.method !== "GET" || request.body || request.headers.has("transfer-encoding")
    || (request.headers.get("content-length") ?? "0") !== "0") return null;
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === "/api/invoices") {
    const limit = searchParams.get("limit") ?? "20";
    const cursor = searchParams.get("cursor");
    if (!/^(?:[1-9]\d?|100)$/.test(limit) || limit.length > 3 ||
        (cursor !== null && (cursor.length !== 36 ||
          !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(cursor))) ||
        searchParams.size !== Number(searchParams.has("limit")) + Number(searchParams.has("cursor"))) return null;
    return "ordinary";
  }
  if (request.url.includes("?")) return null;
  if (pathname === "/api/health") return "health";
  if (pathname === "/") return "ordinary";
  if (pathname === "/api/chain/verify") return "scan";
  if (/^\/_next\/static\/(?:[\w-]+\/)*[\w.~+-]+\.(?:js|css|woff2|png|svg)$/.test(pathname)) return "asset";
  return null;
}
