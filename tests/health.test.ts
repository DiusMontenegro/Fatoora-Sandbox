import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "../src/app/api/health/route";
import { checkDatabase } from "../src/server/db";
import { checkWorker } from "../src/server/worker";

vi.mock("../src/server/db", () => ({ checkDatabase: vi.fn() }));
vi.mock("../src/server/worker", () => ({ checkWorker: vi.fn() }));

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(checkWorker).mockResolvedValue(undefined);
    vi.mocked(checkDatabase).mockResolvedValue(undefined);
  });

  it("returns 200 only after both runtime probes succeed", async () => {
    const response = await GET();
    expect(checkWorker).toHaveBeenCalledOnce();
    expect(checkDatabase).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", checks: { python: "ok", database: "ok" } });
  });

  it("shares in-flight probes but never reuses a completed result", async () => {
    const [first, second] = await Promise.all([GET(), GET()]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(checkWorker).toHaveBeenCalledOnce();
    expect(checkDatabase).toHaveBeenCalledOnce();

    vi.mocked(checkDatabase).mockRejectedValueOnce(new Error("offline"));
    expect((await GET()).status).toBe(503);
    expect(checkDatabase).toHaveBeenCalledTimes(2);
  });

  it("coalesces a failed checkout and starts a new probe after recovery", async () => {
    const wake = Promise.withResolvers<void>();
    vi.mocked(checkDatabase).mockReturnValueOnce(wake.promise);
    const requests = Array.from({ length: 20 }, () => GET());
    wake.reject(new Error("private upstream details"));
    const results = await Promise.all(requests);
    expect(results.every(response => response.status === 503)).toBe(true);
    expect(checkWorker).toHaveBeenCalledOnce();
    expect(checkDatabase).toHaveBeenCalledOnce();
    expect((await GET()).status).toBe(200);
    expect(checkDatabase).toHaveBeenCalledTimes(2);
  });

  it.each(["python", "database"] as const)("returns 503 without exposing %s errors", async (component) => {
    vi.mocked(component === "python" ? checkWorker : checkDatabase).mockRejectedValue(
      new Error("sensitive connection details"),
    );
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "unavailable",
      checks: { python: "ok", database: "ok", [component]: "error" },
    });
  });
});

describe("deployed health admission", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.resetAllMocks();
    vi.stubEnv("FATOORA_REQUIRE_INGRESS", "1");
    vi.stubEnv("FATOORA_INGRESS_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("FATOORA_OFFLINE", "1");
    vi.stubEnv("FATOORA_ENABLE_GENERATION", "0");
    vi.mocked(checkDatabase).mockResolvedValue(undefined);
    vi.mocked(checkWorker).mockResolvedValue(undefined);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
  const url = "https://demo.example.test/api/health";
  it("drops a cancelled waiter without starting a second dependency pair", async () => {
    const { GET: probe } = await import("../src/app/api/health/route");
    const wake = Promise.withResolvers<void>();
    vi.mocked(checkDatabase).mockReturnValueOnce(wake.promise);
    const stop = new AbortController();
    const first = probe(new Request(url, { signal: stop.signal }));
    const pending = Array.from({ length: 31 }, () => probe(new Request(url)));
    stop.abort();
    expect((await first).status).toBe(503);
    pending.push(probe(new Request(url)));
    wake.resolve();
    expect((await Promise.all(pending)).every(r => r.status === 200)).toBe(true);
    expect(checkDatabase).toHaveBeenCalledTimes(1);
    expect(checkWorker).toHaveBeenCalledTimes(1);
  });
  it("never probes under invalid policy or a noncanonical request", async () => {
    const { GET: probe } = await import("../src/app/api/health/route");
    for (const req of [new Request(url + "?x=1"), new Request(url + "/"), new Request(url, { method: "HEAD" })]) {
      expect((await probe(req)).status).toBe(403);
    }
    vi.stubEnv("FATOORA_INGRESS_SECRET", "");
    expect((await probe(new Request(url))).status).toBe(503);
    expect(checkDatabase).not.toHaveBeenCalled();
    expect(checkWorker).not.toHaveBeenCalled();
  });
  it("bounds starts and waiters, then recovers without caching results", async () => {
    const { GET: probe } = await import("../src/app/api/health/route");
    const ping = () => probe(new Request(url));
    const wake = Promise.withResolvers<void>();
    vi.mocked(checkDatabase).mockReturnValueOnce(wake.promise);
    const first = Array.from({ length: 32 }, ping);
    const overflow = ping();
    wake.resolve();
    expect((await overflow).status).toBe(429);
    expect((await Promise.all(first)).every(r => r.status === 200)).toBe(true);
    expect(checkWorker).toHaveBeenCalledTimes(1);
    vi.mocked(checkWorker).mockRejectedValueOnce(new Error("private detail"));
    expect((await ping()).status).toBe(503);
    await vi.advanceTimersByTimeAsync(999);
    const denial = await ping();
    expect(denial.status).toBe(429);
    expect(denial.headers.get("retry-after")).toBe("1");
    expect(checkDatabase).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect((await ping()).status).toBe(200);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(3000);
      expect((await ping()).status).toBe(200);
    }
  });
});
