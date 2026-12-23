import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as history } from "../src/app/api/invoices/route";
import { GET as scan } from "../src/app/api/chain/verify/route";
import { POST } from "../src/app/api/invoice/generate/route";
import { GET as health } from "../src/app/api/health/route";
import { getPool } from "../src/server/db";
import { generateSandboxInvoice } from "../src/server/fatoora/service";

const fake = await vi.hoisted(async () => {
  const { EventEmitter } = await import("node:events");
  const release = vi.fn();
  const query = vi.fn<(sql: string) => Promise<{ rows: never[] }>>(async () => ({ rows: [] }));
  const client = Object.assign(new EventEmitter(), { query, release });
  return { client, connect: vi.fn(async () => client), query, release };
});
vi.mock("pg", () => ({
  Pool: class {
    options: object;
    constructor(options: object) { this.options = options; }
    on() {}
    connect = fake.connect;
    query = fake.query;
  },
}));
vi.mock("../src/server/worker", () => ({ checkWorker: vi.fn(async () => {}) }));

const origin = "https://demo.example.test";
const page = (headers?: HeadersInit) => history(new Request(origin + "/api/invoices", { headers: headers ?? {} }));
const verify = () => scan(new Request(origin + "/api/chain/verify"));
const post = () => POST(new Request(origin + "/api/invoice/generate", {
  method: "POST", headers: { origin, "idempotency-key": randomUUID() },
}));
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("DATABASE_URL", "postgresql://test@ep-test-pooler.us-east-2.aws.neon.tech/app?sslmode=verify-full");
  vi.stubEnv("FATOORA_ORIGIN", origin);
  vi.stubEnv("FATOORA_ENABLE_GENERATION", "1");
  vi.stubEnv("FATOORA_OFFLINE", "1");
  vi.stubGlobal("goldenSkeletonPool", undefined);
  vi.stubGlobal("fatooraAdmission", undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("refuses offline requests in the handler and service before repository work", async () => {
  expect((await post()).status).toBe(503);
  await expect(generateSandboxInvoice(randomUUID(), new AbortController().signal)).rejects.toThrow();
  expect(fake.query).not.toHaveBeenCalled();
  expect(fake.connect).not.toHaveBeenCalled();
});

it("extends acquisition only for verified pooled Neon, keeping the pool and SQL bounds", () => {
  expect(getPool().options).toMatchObject({ connectionTimeoutMillis: 4000, max: 5, query_timeout: 2000,
    ssl: { rejectUnauthorized: true }, enableChannelBinding: true });
  vi.stubGlobal("goldenSkeletonPool", undefined);
  vi.stubEnv("DATABASE_URL", "postgresql://app:app@127.0.0.1:5432/app");
  expect(getPool().options.connectionTimeoutMillis).toBe(2000);
});

it("survives a simulated 2500 ms wake but discards SQL exceeding the remaining 600 ms", async () => {
  for (const delay of [2500, 3900]) {
    fake.connect.mockImplementationOnce(async () => { await pause(delay); return fake.client; });
    fake.query.mockImplementationOnce(async () => { await pause(700); return { rows: [] }; });
    const response = health();
    await vi.advanceTimersByTimeAsync(Math.min(delay + 700, 4500));
    expect((await response).status).toBe(delay === 2500 ? 200 : 503);
  }
  expect(fake.release).toHaveBeenCalledTimes(2);
  expect(fake.release).toHaveBeenLastCalledWith(true);
  await vi.advanceTimersByTimeAsync(100);
  expect((await health()).status).toBe(200);
  expect(fake.release).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});

it("discards a checked-out socket on connection loss and detaches its listener", async () => {
  const query = Promise.withResolvers<{ rows: never[] }>();
  fake.query.mockReturnValueOnce(query.promise);
  const response = health();
  await vi.advanceTimersByTimeAsync(0);
  fake.client.emit("error", new Error("private upstream detail"));
  expect((await response).status).toBe(503);
  expect(fake.release).toHaveBeenCalledExactlyOnceWith(true);
  expect(fake.client.listenerCount("error")).toBe(0);
  query.resolve({ rows: [] });
  expect((await health()).status).toBe(200);
  expect(fake.client.listenerCount("error")).toBe(0);
});

it("releases a late checkout without SQL and permits the next read", async () => {
  fake.connect.mockImplementationOnce(async () => { await pause(5000); return fake.client; });
  const response = page();
  await vi.advanceTimersByTimeAsync(4500);
  expect((await response).status).toBe(503);
  await vi.advanceTimersByTimeAsync(500);
  expect(fake.release).toHaveBeenCalledExactlyOnceWith(true);
  expect(fake.query).not.toHaveBeenCalled();
  expect((await page()).status).toBe(200);
});

it("discards a timed-out read transaction without committing or double release", async () => {
  fake.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
    .mockImplementationOnce(async () => { await pause(5000); return { rows: [] }; });
  const response = page();
  await vi.advanceTimersByTimeAsync(4500);
  expect((await response).status).toBe(503);
  await vi.advanceTimersByTimeAsync(500);
  expect(fake.release).toHaveBeenCalledExactlyOnceWith(true);
  expect(fake.query.mock.calls.map(([sql]) => sql)).not.toContain("COMMIT");
  expect((await page()).status).toBe(200);
});

it("shares ordinary capacity across routes and ignores untrusted identity rotation", async () => {
  for (let i = 0; i < 90; i++) {
    expect((await page({ "x-forwarded-for": "192.0.2." + i, "x-fatoora-client": randomUUID() })).status).toBe(200);
  }
  const response = await post();
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({ status: "RATE_LIMITED" });
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect((await page()).status).toBe(429);
  expect(fake.connect).toHaveBeenCalledTimes(90);
  await vi.advanceTimersByTimeAsync(60000);
  expect((await page()).status).toBe(200);
});

it("limits overlapping and repeated scans independently, releasing even on error", async () => {
  fake.connect.mockRejectedValueOnce(new Error("unavailable"));
  const first = verify();
  expect((await verify()).status).toBe(429);
  expect((await first).status).toBe(503);
  for (let i = 1; i < 15; i++) expect((await verify()).status).toBe(200);
  expect((await verify()).status).toBe(429);
  expect(fake.connect).toHaveBeenCalledTimes(15);
  expect((await page()).status).toBe(200);
  expect((await health()).status).toBe(200);
  await vi.advanceTimersByTimeAsync(60000);
  expect((await verify()).status).toBe(200);
});

it("bounds active ordinary requests and releases permits after checkout failures", async () => {
  const stalled = Promise.withResolvers<never>();
  for (let i = 0; i < 12; i++) fake.connect.mockReturnValueOnce(stalled.promise);
  const requests = Array.from({ length: 12 }, () => page());
  const excess = await page();
  expect(excess.status).toBe(429);
  expect(excess.headers.get("Retry-After")).toBe("1");
  expect(fake.connect).toHaveBeenCalledTimes(12);
  stalled.reject(new Error("refused"));
  expect((await Promise.all(requests)).every(response => response.status === 503)).toBe(true);
  expect((await page()).status).toBe(200);
});

it("separates authenticated proxy identities, caps aggregate and expires a full key map", async () => {
  const proof = randomUUID();
  vi.stubEnv("FATOORA_INGRESS_SECRET", proof);
  const read = (id: string, token = proof) => page({ "x-fatoora-ingress": token, "x-fatoora-client": id });
  for (let i = 0; i < 90; i++) expect((await read(String(i), randomUUID())).status).toBe(200);
  expect((await read("new", randomUUID())).status).toBe(429);
  for (let i = 0; i < 90; i++) expect((await read("A")).status).toBe(200);
  expect((await read("B")).status).toBe(429);
  await vi.advanceTimersByTimeAsync(60000);
  for (let i = 0; i < 128; i++) expect((await read(String(i))).status).toBe(200);
  expect((await read("128")).status).toBe(429);
  expect((await read("0")).status).toBe(200);
  await vi.advanceTimersByTimeAsync(60000);
  expect((await read("128")).status).toBe(200);
});

it("pins the offline Free Blueprint to Ohio without publishing an image", () => {
  const blueprint = readFileSync("render.yaml", "utf8");
  expect(blueprint).toContain("plan: free");
  expect(blueprint).toContain("region: ohio");
  expect(blueprint).toContain("registry.invalid/");
  expect(blueprint).toMatch(/FATOORA_OFFLINE\s+value: "1"/);
  expect(blueprint).toMatch(/FATOORA_ENABLE_GENERATION\s+value: "0"/);
});
