import { createInvoiceRepository } from "../../../../server/fatoora/repository";
import { admit } from "../../../../server/fatoora/admission";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return admit("scan", request, verify);
}

async function verify() {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await createInvoiceRepository().verifyPublishedChains(), { headers });
  } catch {
    return Response.json({ status: "UNAVAILABLE" }, { status: 503, headers });
  }
}
