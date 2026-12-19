import { createInvoiceRepository } from "../../../../server/fatoora/repository";

export const runtime = "nodejs";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await createInvoiceRepository().verifyPublishedChains(), { headers });
  } catch {
    return Response.json({ status: "UNAVAILABLE" }, { status: 503, headers });
  }
}
