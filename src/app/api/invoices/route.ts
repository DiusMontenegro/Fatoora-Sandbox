import { createInvoiceRepository } from "../../../server/fatoora/repository";
import { isRandomUuid } from "../../../server/fatoora/service";
import { admit } from "../../../server/fatoora/admission";

export const runtime = "nodejs";

function json(body: object, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  return admit("ordinary", request, () => historyPage(request));
}

async function historyPage(request: Request) {
  const query = new URL(request.url).searchParams;
  const size = query.get("limit") ?? "20";
  const cursor = query.get("cursor");
  if (!/^(?:[1-9]\d?|100)$/.test(size) || String(Number(size)) !== size ||
      (cursor !== null && (cursor.length !== 36 || !isRandomUuid(cursor))) ||
      query.size !== Number(query.has("limit")) + Number(query.has("cursor"))) {
    return json({ status: "INVALID_REQUEST" }, 400);
  }
  try {
    const page = await createInvoiceRepository().listInvoices(Number(size), cursor);
    return page ? json(page, 200) : json({ status: "INVALID_REQUEST" }, 400);
  } catch {
    return json({ status: "UNAVAILABLE" }, 503);
  }
}
