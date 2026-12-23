import { ChainIntegrityError, InvoiceConflict, InvoiceQuotaExceeded } from "../../../../server/fatoora/repository";
import { generateSandboxInvoice, isRandomUuid } from "../../../../server/fatoora/service";
import { admit } from "../../../../server/fatoora/admission";
import { generationAllowed } from "../../../../server/fatoora/config";

export const runtime = "nodejs";

function json(body: object, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function sameOrigin(request: Request) {
  const configured = process.env["FATOORA_ORIGIN"];
  const trusted = configured && URL.parse(configured);
  if (!trusted || trusted.origin !== configured || request.headers.get("origin") !== configured) return false;
  const local = trusted.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(trusted.hostname);
  const site = request.headers.get("sec-fetch-site");
  return (trusted.protocol === "https:" || local) && (site === null || site === "same-origin");
}

async function emptyBody(request: Request) {
  if (!request.body) return true;
  const reader = request.body.getReader();
  const deadline = AbortSignal.timeout(1000);
  const stop = () => { void reader.cancel().catch(() => {}); };
  deadline.addEventListener("abort", stop, { once: true });
  try {
    const first = await reader.read();
    return first.done && !deadline.aborted;
  } catch {
    return false;
  } finally {
    deadline.removeEventListener("abort", stop);
    if (!deadline.aborted) stop();
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  return admit("ordinary", request, () => issue(request));
}

async function issue(request: Request) {
  if (!sameOrigin(request)) return json({ status: "FORBIDDEN" }, 403);
  const key = request.headers.get("idempotency-key");
  if (!isRandomUuid(key) || !await emptyBody(request)) return json({ status: "INVALID_REQUEST" }, 400);
  if (!generationAllowed(process.env)) return json({ status: "UNAVAILABLE" }, 503);
  try {
    return json(await generateSandboxInvoice(key, request.signal), 200);
  } catch (error) {
    if (error instanceof ChainIntegrityError) {
      return error.report ? json({ status: "CHAIN_BROKEN", ...error.report }, 409)
        : json({ status: "CHAIN_UNAVAILABLE" }, 503);
    }
    if (error instanceof InvoiceConflict) return json({ status: "CONFLICT" }, 409);
    if (error instanceof InvoiceQuotaExceeded) return json({ status: "QUOTA_EXHAUSTED" }, 429);
    return json({ status: "UNAVAILABLE" }, 503);
  }
}
