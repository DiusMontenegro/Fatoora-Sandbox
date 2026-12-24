import { execFileSync, fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { createEdge } from "../../edge/worker";

const postgres = "postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf";
const fixtureOrigin = "http://127.0.0.1:10010";

// Reuse the offline T09 worker's real issuance path and simulated stamps.
// Seed one more than the dashboard page size; never give the web image a device.
async function seed(url: string, device: string) {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", SystemRoot: process.env["SystemRoot"],
    DATABASE_URL_UNPOOLED: url, DATABASE_URL: url, FATOORA_DEVICE_ID: device };
  execFileSync(process.execPath, ["scripts/fatoora-migrate.mjs", "--local"], { env });
  const child = fork("tests/e2e/t09-worker.mjs", [], {
    env, execArgv: ["--experimental-test-module-mocks"], silent: true,
  });
  const reply = () => once(child, "message", { signal: AbortSignal.timeout(15000) });
  try {
    expect((await reply())[0]).toBe("ready");
    for (let i = 1; i <= 21; i++) {
      const receipt = reply();
      child.send({ method: "POST", url: fixtureOrigin + "/api/invoice/generate",
        headers: { origin: fixtureOrigin, "idempotency-key": randomUUID() } });
      expect((await receipt)[0]).toMatchObject({ status: 200, calls: i });
    }
  } finally { child.kill(); }
}

test("standalone origin accepts only Worker reads and bounded anonymous health", async ({ page }) => {
  test.setTimeout(360000);
  const name = "t11-" + randomUUID();
  const database = name + "-db";
  const web = name + "-web";
  const device = randomUUID();
  const secret = randomBytes(32).toString("hex");
  const bindings = { ORIGIN: "https://fatoora-sandbox.onrender.com", FATOORA_INGRESS_SECRET: secret };
  const docker = (...args: string[]) => execFileSync("docker", args, {
    encoding: "utf8", timeout: 240000, env: { ...process.env, FATOORA_INGRESS_SECRET: secret },
  }).trim();
  function binding(container: string, port: number) {
    const value = docker("port", container, port + "/tcp");
    if (!/^127\.0\.0\.1:\d+$/.test(value)) throw new Error("Expected disposable loopback binding");
    return value;
  }
  const cleanup: Array<() => void> = [];
  let pool: Pool | undefined;
  try {
    docker("build", "--quiet", "-t", name, ".");
    cleanup.push(() => docker("image", "rm", name));
    docker("network", "create", name);
    cleanup.push(() => docker("network", "rm", name));
    docker("run", "-d", "--name", database, "--network", name, "--network-alias", "db",
      "-p", "127.0.0.1::5432", "-e", "POSTGRES_USER=app", "-e", "POSTGRES_PASSWORD=app", "-e", "POSTGRES_DB=app", postgres);
    cleanup.push(() => docker("rm", "-fv", database));
    const url = "postgresql://app:app@" + binding(database, 5432) + "/app";
    pool = new Pool({ connectionString: url, connectionTimeoutMillis: 1000 });
    await expect.poll(async () => (await pool?.query("SELECT 1").catch(() => null))?.rowCount,
      { timeout: 30000 }).toBe(1);
    await seed(url, device);
    docker("run", "-d", "--name", web, "--network", name, "-p", "127.0.0.1::10000",
      "-e", "DATABASE_URL=postgresql://app:app@db:5432/app", "-e", "FATOORA_OFFLINE=1",
      "-e", "FATOORA_ENABLE_GENERATION=0", "-e", "RENDER=true", "-e", "FATOORA_REQUIRE_INGRESS=1",
      "-e", "FATOORA_INGRESS_SECRET", name);
    cleanup.push(() => docker("rm", "-fv", web));
    const origin = "http://" + binding(web, 10000);
    const direct = async (path: string, init?: RequestInit) => {
      const result = await fetch(origin + path, { ...init, redirect: "manual", signal: AbortSignal.timeout(5000) });
      await result.body?.cancel();
      return result.status;
    };
    await expect.poll(() => direct("/api/health").catch(() => 0), { timeout: 30000 }).toBe(200);
    for (const path of ["/", "/api/invoices", "/api/chain/verify", "/api/health?extra=1"]) {
      expect(await direct(path, { headers: { "x-fatoora-client": "spoof", "x-forwarded-for": "192.0.2.1" } })).toBe(403);
    }
    expect(await direct("/api/invoice/generate", { method: "POST",
      headers: { "x-fatoora-ingress": secret, "x-fatoora-client": "a".repeat(64) } })).toBe(403);

    // Only the network transport is redirected. Run the real Worker and real
    // standalone handlers. No DNS lookup or fetch of the configured Render host.
    const edge = createEdge(req => {
      const u = new URL(req.url);
      if (u.origin !== bindings.ORIGIN) throw new Error("Unexpected upstream");
      return fetch(origin + u.pathname + u.search, { signal: req.signal, headers: req.headers, redirect: "manual" });
    });
    let asset = "";
    let writes = 0;
    let leak = false;
    page.on("console", event => { leak ||= event.text().includes(secret); });
    await page.route("**/*", async route => {
      const input = route.request();
      const url = new URL(input.url());
      if (url.origin !== "https://demo.example.test") return route.abort();
      if (input.method() !== "GET") writes++;
      if (url.pathname.startsWith("/_next/static/")) asset = url.pathname;
      const result = await edge(new Request(input.url(), { method: input.method(),
        headers: { ...input.headers(), "cf-connecting-ip": "192.0.2.1" } }), bindings);
      const body = Buffer.from(await result.arrayBuffer());
      leak ||= body.includes(secret) || JSON.stringify([...result.headers]).includes(secret);
      await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body });
    });
    const button = (name: string | RegExp) => page.getByRole("button", { name });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("https://demo.example.test/");
    await expect(button(/^SBX-21\b/)).toBeVisible();
    expect(asset).not.toBe("");
    expect(await direct(asset)).toBe(403);
    await expect(button("Generate sample invoice")).toBeDisabled();
    await button("Next page").click();
    await expect(button(/^SBX-1\b/)).toBeVisible();
    await button("Previous page").click();
    await button("Verify chain").click();
    await expect(page.getByText(/21 invoices checked/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await button(/^SBX-21\b/).click();
    await button(/Inspect QR/).click();
    await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await pool.query("UPDATE devices SET previous_hash=$1 WHERE id=$2", [Buffer.alloc(32, 7).toString("base64"), device]);
    await button("Verify chain").click();
    await expect(page.getByText(/First mismatch at ICV 21/)).toBeVisible();
    await expect(button("Generate sample invoice")).toBeDisabled();
    expect(writes).toBe(0);
    expect((await pool.query("SELECT 1 FROM invoices")).rowCount).toBe(21);
    expect(leak || docker("logs", web).includes(secret)).toBe(false);
  } finally {
    const failures = [];
    try { await pool?.end(); } catch (error) { failures.push(error); }
    for (const remove of cleanup.reverse()) {
      try { remove(); } catch (error) { failures.push(error); }
    }
    expect(failures).toHaveLength(0);
  }
});
