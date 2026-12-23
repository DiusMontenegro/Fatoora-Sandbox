import { isAbsolute } from "node:path";
import { sampleBuyer } from "../../domain/fatoora/invoice";
import { prepareClearance } from "./clearance";
import { generationAllowed } from "./config";
import { createInvoiceRepository, type InvoiceStatus } from "./repository";

const sample = { buyer: sampleBuyer, item: "Sandbox equipment", quantity: 3, unitPrice: "2500.00" };
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isRandomUuid(value: string | null): value is string {
  return value !== null && uuidV4.test(value);
}

function publicInvoice({ uuid, icv, status }: { uuid: string; icv: number; status: InvoiceStatus }) {
  return { status, uuid, icv };
}

export async function generateSandboxInvoice(key: string, signal: AbortSignal) {
  // Replay can expire a stale PENDING record. Even a known key is not a read.
  if (!generationAllowed(process.env)) throw new Error("Sandbox generation disabled.");
  const repo = createInvoiceRepository();
  const existing = await repo.replay(key);
  if (existing) return publicInvoice(existing);

  const device = process.env["FATOORA_DEVICE_ID"] ?? null;
  const directory = process.env["FATOORA_DEVICE_DIRECTORY"];
  if (!isRandomUuid(device) || !directory || !isAbsolute(directory)) throw new Error("Sandbox device unavailable.");
  const submit = prepareClearance(process.env, directory);
  signal.throwIfAborted();

  const invoice = await repo.reserve(device, key, sample);
  if (invoice.replayed) return publicInvoice(invoice);
  // Only the caller that committed the reservation may dispatch. No retries,
  // even if the outcome write fails or the caller disconnects.
  const outcome = await submit(invoice, signal);
  if (await repo.completeSubmission(device, invoice.uuid, outcome)) {
    return publicInvoice({ ...invoice, status: outcome.status });
  }
  const latest = await repo.replay(key);
  if (!latest) throw new Error("Invoice result unavailable.");
  return publicInvoice(latest);
}
