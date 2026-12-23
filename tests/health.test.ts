import { beforeEach, describe, expect, it, vi } from "vitest";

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
