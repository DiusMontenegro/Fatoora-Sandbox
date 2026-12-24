import { readFileSync } from "node:fs";
import { createEdge } from "../edge/worker";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as history } from "../src/app/api/invoices/route";
import { GET as chain } from "../src/app/api/chain/verify/route";
import { POST } from "../src/app/api/invoice/generate/route";
import { generationAllowed } from "../src/server/fatoora/config";
import { generateSandboxInvoice } from "../src/server/fatoora/service";

const fake = vi.hoisted(() => ({
  pool: vi.fn(() => { throw new Error("unexpected database"); }),
  history: vi.fn(async () => ({ invoices: [], nextCursor: null })),
  verify: vi.fn(async () => ({ ok: true, checked: 0 })),
}));
vi.mock("../src/server/db", () => ({ getPool: fake.pool }));
vi.mock("../src/server/fatoora/repository", async importOriginal => ({
  ...await importOriginal<typeof import("../src/server/fatoora/repository")>(),
  createInvoiceRepository: vi.fn(() => ({ listInvoices: fake.history, verifyPublishedChains: fake.verify })),
}));
const secret = randomBytes(32).toString("hex");
const id = "a".repeat(64);
const proof = { "x-fatoora-client": id, "x-fatoora-ingress": secret };
const origin = "https://fatoora-sandbox.onrender.com";
const config = {
  FATOORA_REQUIRE_INGRESS: "1", FATOORA_INGRESS_SECRET: secret,
  FATOORA_OFFLINE: "1", FATOORA_ENABLE_GENERATION: "0",
};
const read = (headers: HeadersInit = {}) => new Request(origin + "/api/invoices", { headers });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fatooraAdmission", undefined);
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("denies direct reads before repository work or identity allocation", async () => {
  for (const h of [{}, { "x-forwarded-for": "1.2.3.4" }, { ...proof, "x-fatoora-client": "invalid" },
    { ...proof, "x-fatoora-ingress": "x".repeat(64) },
    { ...proof, "x-fatoora-ingress": secret + ", " + secret },
    { ...proof, "x-fatoora-client": id + "," + id }]) {
    for (const response of [await history(read(h)), await chain(new Request(origin + "/api/chain/verify", { headers: h }))]) {
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).not.toContain(secret);
    }
  }
  expect(fake.history).not.toHaveBeenCalled();
  expect(fake.verify).not.toHaveBeenCalled();
  expect(fake.pool).not.toHaveBeenCalled();
  expect(Reflect.get(globalThis, "fatooraAdmission")).toBeUndefined();
  expect((await history(read(proof))).status).toBe(200);
});

it.each(["RENDER", "RENDER_EXTERNAL_HOSTNAME", "RENDER_SERVICE_ID"])("requires explicit protection on %s", async marker => {
  vi.stubEnv(marker, "true");
  vi.stubEnv("FATOORA_REQUIRE_INGRESS", undefined);
  expect((await history(read(proof))).status).toBe(503);
  expect(fake.history).not.toHaveBeenCalled();
});

it.each([
  ["FATOORA_REQUIRE_INGRESS", ""], ["FATOORA_REQUIRE_INGRESS", "0"],
  ["FATOORA_INGRESS_SECRET", undefined], ["FATOORA_INGRESS_SECRET", ""],
  ["FATOORA_INGRESS_SECRET", "0".repeat(64)], ["FATOORA_INGRESS_SECRET", "bad"],
  ["FATOORA_OFFLINE", "0"], ["FATOORA_ENABLE_GENERATION", "1"],
])("rejects invalid deployment settings: %s", async (key, value) => {
  vi.stubEnv(key, value);
  expect((await history(read(proof))).status).toBe(503);
  expect(fake.history).not.toHaveBeenCalled();
});

it("vetoes generation despite conflicting operator flags, including replay", async () => {
  vi.stubEnv("FATOORA_ENABLE_GENERATION", "1");
  vi.stubEnv("FATOORA_OFFLINE", "0");
  vi.stubEnv("FATOORA_ORIGIN", origin);
  expect(generationAllowed(process.env)).toBe(false);
  const key = crypto.randomUUID();
  for (const k of [key, key, crypto.randomUUID()]) {
    const req = new Request(origin + "/api/invoice/generate", { method: "POST",
      headers: { ...proof, origin, "idempotency-key": k } });
    expect((await POST(req)).status).toBe(503);
    await expect(generateSandboxInvoice(k, req.signal)).rejects.toThrow("Sandbox generation disabled");
  }
  expect(fake.pool).not.toHaveBeenCalled();
});

const env = { ORIGIN: "https://fatoora-sandbox.onrender.com", FATOORA_INGRESS_SECRET: secret };
const fresh = (path = "/", ip = 1, extra: Record<string, string> = {}) =>
  new Request("https://demo.example.test" + path, { headers: { "cf-connecting-ip": "192.0.2." + ip, ...extra } });
const ok = async () => new Response(null);

it("blocks a mismatched pair, restores reads and shares scan capacity across isolates", async () => {
  const send = (req: Request) => new URL(req.url).pathname === "/api/invoices" ? history(req) : chain(req);
  const a = createEdge(send);
  const b = createEdge(send);
  const scan = "/api/chain/verify";
  expect((await a(fresh(scan), { ...env, FATOORA_INGRESS_SECRET: randomBytes(32).toString("hex") })).status).toBe(503);
  expect(fake.verify).not.toHaveBeenCalled();
  for (let i = 0; i < 15; i++) {
    const result = await (i % 2 ? a : b)(fresh(scan), env);
    expect(result.status).toBe(200);
    await result.text();
  }
  expect((await b(fresh(scan), env)).status).toBe(429);
  expect(fake.verify).toHaveBeenCalledTimes(15);
  expect(await (await a(fresh("/api/invoices"), env)).json()).toEqual({ invoices: [], nextCursor: null });
});


it("pins the read-only deployment settings, without paid bindings or embedded credentials", () => {
  const blueprint = readFileSync("render.yaml", "utf8");
  expect(blueprint).toMatch(/FATOORA_REQUIRE_INGRESS\s+value: "1"/);
  expect(blueprint).toMatch(/FATOORA_INGRESS_SECRET\s+sync: false/);
  const worker = JSON.parse(readFileSync("edge/wrangler.json", "utf8"));
  expect(worker).toEqual({ name: "fatoora-demo", main: "worker.ts", workers_dev: true,
    compatibility_date: "2026-11-17", vars: { ORIGIN: env.ORIGIN } });
});

it("only forwards canonical bounded reads to the pinned HTTPS origin", async () => {
  const send = vi.fn(ok);
  const edge = createEdge(send);
  for (const request of [fresh("/api/health"), fresh("/api/invoice/generate"), fresh("/%61pi/invoices"),
    fresh("/api/invoices?limit=101"), fresh("/api/invoices?cursor=x"), fresh("/api/invoices?limit=1&limit=2"),
    fresh("/api/chain/verify?x=1"), fresh("/_next/image"), fresh("//elsewhere.test"),
    fresh("/", 1, { "cf-connecting-ip": "1.1.1.1, 2.2.2.2" }), fresh("/", 1, { "cf-connecting-ip": "abc" }),
    new Request("https://demo.example.test/"),
    new Request(fresh("/api/invoice/generate"), { method: "POST", body: "x" }),
    new Request(fresh("/"), { method: "HEAD" }), fresh("/", 1, { "content-length": "1" })]) {
    expect((await edge(request, env)).status).toBe(403);
  }
  expect((await edge(fresh("/" + "a".repeat(2050)), env)).status).toBe(414);
  expect((await edge(fresh("/", 1, { test: "x".repeat(16384) }), env)).status).toBe(431);
  for (const ORIGIN of ["", "http://fatoora-sandbox.onrender.com", "https://other.onrender.com", env.ORIGIN + "@example.org"]) {
    expect((await edge(fresh(), { ...env, ORIGIN })).status).toBe(503);
  }
  expect((await edge(fresh(), {})).status).toBe(503);
  expect((await edge(fresh(), { ...env, FATOORA_INGRESS_SECRET: "bad" })).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
});

it("overwrites untrusted headers, separates identities and never follows redirects or leaks failures", async () => {
  const ids: string[] = [];
  const edge = createEdge(async req => {
    expect(req.url).toBe(env.ORIGIN + "/api/invoices?limit=20");
    expect(req.redirect).toBe("manual");
    expect([...req.headers.keys()].sort()).toEqual(["x-fatoora-client", "x-fatoora-ingress"]);
    expect(req.headers.get("x-fatoora-ingress")).toBe(env.FATOORA_INGRESS_SECRET);
    const id = req.headers.get("x-fatoora-client") ?? "";
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    ids.push(id);
    if (ids.length === 3) return Response.redirect("https://example.org");
    if (ids.length === 4) throw new Error(env.FATOORA_INGRESS_SECRET);
    return new Response("ok", { headers: { "Set-Cookie": "private", "X-Fatoora-Ingress": env.FATOORA_INGRESS_SECRET } });
  });
  for (const ip of [1, 1, 2, 3]) {
    const result = await edge(fresh("/api/invoices?limit=20", ip, { authorization: "private",
      "x-fatoora-client": "spoof", "x-fatoora-ingress": "spoof", "x-forwarded-for": "spoof", cookie: "private" }), env);
    expect(result.status).toBe(ip === 1 ? 200 : 503);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(result.headers.has("set-cookie")).toBe(false);
    expect(result.headers.has("x-fatoora-ingress")).toBe(false);
    expect(await result.text()).not.toContain(env.FATOORA_INGRESS_SECRET);
  }
  expect(ids[0]).toBe(ids[1]);
  expect(ids[0]).not.toBe(ids[2]);
});

const classes = [
  { path: "/", client: 90, total: 180, parallel: 12 },
  { path: "/api/chain/verify", client: 15, total: 30, parallel: 1 },
  { path: "/_next/static/chunks/a.js", client: 120, total: 360, parallel: 24 },
];
it.each(classes)("bounds $path client and aggregate rates through window reset", async ({ path, client, total }) => {
  vi.useFakeTimers();
  const send = vi.fn(ok);
  const edge = createEdge(send);
  for (let i = 0; i < total; i++) {
    if (i === client) expect((await edge(fresh(path), env)).status).toBe(429);
    expect((await edge(fresh(path, 1 + Math.floor(i / client)), env)).status).toBe(200);
  }
  await vi.advanceTimersByTimeAsync(59999);
  const limited = await edge(fresh(path, 9), env);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("1");
  expect(send).toHaveBeenCalledTimes(total);
  await vi.advanceTimersByTimeAsync(1);
  expect((await edge(fresh(path), env)).status).toBe(200);
});

it.each(classes)("holds $path permits until body completion or cancellation, even on reset", async ({ path, parallel }) => {
  vi.useFakeTimers();
  const edge = createEdge(async () => new Response("read"));
  await (await edge(fresh(path), env)).text();
  await vi.advanceTimersByTimeAsync(59999);
  const pending = await Promise.all(Array.from({ length: parallel }, () => edge(fresh(path), env)));
  await vi.advanceTimersByTimeAsync(1);
  expect((await edge(fresh(path), env)).status).toBe(429);
  for (const res of pending) await res.body?.cancel();
  expect(await (await edge(fresh(path), env)).text()).toBe("read");
});

it("bounds keys and releases hanging scans on abort, timeout and stream error", async () => {
  vi.useFakeTimers();
  const keys = createEdge(ok);
  for (let i = 1; i <= 128; i++) expect((await keys(fresh("/", i), env)).status).toBe(200);
  expect((await keys(fresh("/", 129), env)).status).toBe(429);
  await vi.advanceTimersByTimeAsync(60000);
  expect((await keys(fresh("/", 129), env)).status).toBe(200);
  const path = "/api/chain/verify";
  let count = 0;
  const edge = createEdge(async () => {
    count++;
    if (count < 3) return new Response(new ReadableStream());
    if (count === 3) return new Response(new ReadableStream({ start(c) { c.error(new Error("private")); } }));
    return new Response("ok");
  });
  const stop = new AbortController();
  const first = await edge(new Request(fresh(path), { signal: stop.signal }), env);
  stop.abort();
  await expect(first.text()).rejects.toThrow("Upstream unavailable");
  const second = await edge(fresh(path), env);
  expect((await edge(fresh(path), env)).status).toBe(429);
  await vi.advanceTimersByTimeAsync(10000);
  await expect(second.text()).rejects.toThrow("Upstream unavailable");
  await expect((await edge(fresh(path), env)).text()).rejects.toThrow("Upstream unavailable");
  expect(await (await edge(fresh(path), env)).text()).toBe("ok");
});
