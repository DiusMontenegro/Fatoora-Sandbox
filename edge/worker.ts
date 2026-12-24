import { route, validSecret, type Traffic } from "../src/domain/ingress";

type Bindings = { ORIGIN?: string; FATOORA_INGRESS_SECRET?: string };
type Transport = (request: Request) => Promise<Response>;
const origin = "https://fatoora-sandbox.onrender.com";
const encoder = new TextEncoder();

function reject(status: number, retry?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retry) headers.set("Retry-After", String(retry));
  return Response.json({ status: status === 429 ? "RATE_LIMITED" : status === 503 ? "UNAVAILABLE" : "FORBIDDEN" },
    { status, headers });
}

// Isolate-local shedding only. The origin independently enforces its process caps.
function windowBudget(client: number, aggregate: number, parallel: number) {
  const counts = new Map<string, number>();
  let reset = 0;
  let total = 0;
  let active = 0;
  return (id: string) => {
    const now = Date.now();
    if (now >= reset) {
      reset = now + 60_000;
      total = 0;
      counts.clear();
    }
    const used = counts.get(id) ?? 0;
    if (total >= aggregate || used >= client || (!used && counts.size >= 128)) {
      return reject(429, Math.ceil((reset - now) / 1000));
    }
    if (active >= parallel) return reject(429, 1);
    counts.set(id, used + 1);
    total++;
    active++;
    return () => { active--; };
  };
}

async function clientId(address: string, secret: string) {
  // Only the platform's canonical visitor address, never an arbitrary forwarding chain.
  if (!/^[\da-fA-F:.]{2,45}$/.test(address)) return null;
  if (!address.includes(":") && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) return null;
  const host = address.includes(":") ? "[" + address + "]" : address;
  const parsed = new URL("https://" + host);
  if (parsed.hostname !== host.toLowerCase()) return null;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" },
    false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode("fatoora-client:" + parsed.hostname));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

async function relay(request: Request, url: URL, headers: Headers, send: Transport, release: () => void) {
  const controller = new AbortController();
  const timeout = url.pathname.startsWith("/api/") ? 10_000 : 60_000;
  const timer = setTimeout(abort, timeout);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let output: ReadableStreamDefaultController<Uint8Array> | undefined;
  let done = false;
  function finish() {
    if (done) return;
    done = true;
    clearTimeout(timer);
    request.signal.removeEventListener("abort", abort);
    release();
  }
  function abort() {
    if (done) return;
    finish();
    controller.abort();
    void reader?.cancel().catch(() => {});
    output?.error(new Error("Upstream unavailable"));
  }
  request.signal.addEventListener("abort", abort, { once: true });
  try {
    if (request.signal.aborted) throw new Error("Cancelled");
    // Set the host independently of the incoming URL. Never forward cookies,
    // Authorization, rewrites, forwarding headers or a caller-provided proof.
    const target = new URL(origin);
    target.pathname = url.pathname;
    target.search = url.search;
    const result = await send(new Request(target, { headers, signal: controller.signal,
      redirect: "manual", cache: "no-store" }));
    if (done || result.status !== 200) {
      void result.body?.cancel().catch(() => {});
      finish();
      const retry = Number(result.headers.get("retry-after"));
      return result.status === 429 ? reject(429, Number.isInteger(retry) && retry > 0 && retry <= 60 ? retry : 1)
        : reject(503);
    }
    const safe = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    const mime = result.headers.get("content-type");
    if (mime && /^(?:text\/(?:html|css|javascript)|application\/(?:json|javascript)|font\/woff2|image\/(?:png|svg\+xml))(?:;\s*charset=utf-8)?$/i.test(mime)) {
      safe.set("Content-Type", mime);
    }
    if (!result.body) {
      finish();
      return new Response(null, { headers: safe });
    }
    const source = result.body.getReader();
    reader = source;
    // Keep the permit through the last byte, not just the response headers.
    const stream = new ReadableStream<Uint8Array>({
      start(control) { output = control; },
      async pull(control) {
        try {
          const chunk = await source.read();
          if (done) return;
          if (chunk.done) { finish(); control.close(); }
          else control.enqueue(chunk.value);
        } catch { abort(); }
      },
      cancel() { output = undefined; abort(); },
    }, { highWaterMark: 0 });
    return new Response(stream, { headers: safe });
  } catch {
    abort();
    return reject(503);
  }
}

export function createEdge(send: Transport) {
  const budgets: Record<Traffic, ReturnType<typeof windowBudget>> = {
    ordinary: windowBudget(90, 180, 12), scan: windowBudget(15, 30, 1), asset: windowBudget(120, 360, 24),
  };
  return async (request: Request, env: Bindings): Promise<Response> => {
    const secret = env.FATOORA_INGRESS_SECRET;
    if (env.ORIGIN !== origin || !validSecret(secret)) return reject(503);
    if (encoder.encode(request.url).length > 2048) return reject(414);
    let size = 0;
    for (const [name, value] of request.headers) {
      size += encoder.encode(name).length + encoder.encode(value).length + 4;
      if (size > 16384) return reject(431);
    }
    const kind = route(request);
    const url = new URL(request.url);
    if (!kind || kind === "health" || url.protocol !== "https:") return reject(403);
    const id = await clientId(request.headers.get("cf-connecting-ip") ?? "", secret).catch(() => null);
    if (!id) return reject(403);
    const headers = new Headers({ "X-Fatoora-Client": id, "X-Fatoora-Ingress": secret });
    const permit = budgets[kind](id);
    if (typeof permit !== "function") return permit;
    return relay(request, url, headers, send, permit);
  };
}

const worker = { fetch: createEdge(request => fetch(request)) };
export default worker;
