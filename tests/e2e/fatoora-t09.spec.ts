import { execFileSync, fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { initialPih } from "../../src/domain/fatoora/invoice";

const image = "postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf";
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", timeout: 120000 }).trim();
const capture = process.env["T09_RECORD"] === "1";
const viewport = { width: 1440, height: 900 };
test.use({ viewport, video: capture ? { mode: "on", size: viewport } : "off" });

async function dispatch(child: ChildProcess, message: object) {
  const reply = once(child, "message", { signal: AbortSignal.timeout(10000) });
  child.send(message);
  const [result] = await reply;
  if (!result || typeof result.body !== "string" || typeof result.status !== "number" ||
      typeof result.calls !== "number") throw new Error("Invalid fixture response");
  return { body: String(result.body), status: Number(result.status), calls: Number(result.calls) };
}

test("ten durable issuances through the dashboard and handlers, simulated sandbox only", async ({ page }) => {
  test.setTimeout(180000);
  const container = "fatoora-t09-" + randomUUID();
  const device = randomUUID();
  const times: number[] = [];
  const errors: string[] = [];
  let logs = "";
  let worker: ChildProcess | undefined;
  let db: Pool | undefined;
  let calls = 0;
  page.on("pageerror", error => errors.push(error.name));
  page.on("console", event => { logs += event.text(); });
  async function connect() {
    const binding = docker("port", container, "5432/tcp");
    if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error("Expected loopback");
    const url = "postgresql://app:app@" + binding + "/app";
    db = new Pool({ connectionString: url, connectionTimeoutMillis: 1000 });
    await expect.poll(async () => {
      try { return (await db?.query("SELECT 1"))?.rowCount; } catch { return 0; }
    }, { timeout: 30000 }).toBe(1);
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test", SystemRoot: process.env["SystemRoot"], DATABASE_URL_UNPOOLED: url,
    };
    execFileSync(process.execPath, ["scripts/fatoora-migrate.mjs", "--local"], { env });
    worker = fork("tests/e2e/t09-worker.mjs", [], {
      env: { ...env, DATABASE_URL: url, FATOORA_DEVICE_ID: device },
      execArgv: ["--experimental-test-module-mocks"], silent: true,
    });
    worker.stdout?.on("data", chunk => { logs += chunk; });
    worker.stderr?.on("data", chunk => { logs += chunk; });
    expect((await once(worker, "message", { signal: AbortSignal.timeout(10000) }))[0]).toBe("ready");
    return { worker, db };
  }

  docker("run", "-d", "--name", container, "-p", "127.0.0.1::5432",
    "-e", "POSTGRES_USER=app", "-e", "POSTGRES_PASSWORD=app", "-e", "POSTGRES_DB=app", image);
  try {
    const first = await connect();
    const url = "http://127.0.0.1:10010/api/invoice/generate";
    const mismatch = await dispatch(first.worker, { url, method: "POST",
      headers: { origin: "http://localhost:10010", "idempotency-key": randomUUID() } });
    expect(mismatch.status).toBe(403);
    expect(mismatch.calls).toBe(0);
    await page.route("**/api/**", async route => {
      const req = route.request();
      if (!worker) throw new Error("Fixture offline");
      expect(req.postData()).toBeNull();
      const response = await dispatch(worker, { url: req.url(), headers: req.headers(), method: req.method() });
      calls = response.calls;
      await route.fulfill({ status: response.status, body: response.body, contentType: "application/json" });
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const row = (n: number) => page.getByRole("button", { name: new RegExp("^SBX-" + n + "\\b") });
    async function prepareCapture() {
      if (!capture) return;
      await expect(page.locator("[data-issues-open]")).toHaveCount(0);
      await page.locator("nextjs-portal").evaluateAll((portals, css) => {
        for (const portal of portals) {
          const style = document.createElement("style");
          style.textContent = css;
          portal.shadowRoot?.append(style);
        }
      }, readFileSync("tests/e2e/fatoora-t08.capture.css", "utf8"));
    }
    await page.goto("/");
    await expect(page.getByText("Generate your first sample")).toBeVisible();
    await expect(page.getByText("Read-only demo")).toHaveCount(0);
    await prepareCapture();
    await button("How it works").click();
    await button("Close guide").click();
    for (const name of ["Chain integrity", "Dashboard"]) await page.getByRole("link", { name, exact: true }).click();
    const start = performance.now();
    // Pacing is for optional video only, never for test readiness or measurement.
    const cue = async (seconds: number) => {
      if (capture) await pause(Math.max(0, start + seconds * 1000 - performance.now()));
    };
    await cue(4);
    for (let n = 1; n <= 10; n++) {
      const before = performance.now();
      await button("Generate sample invoice").click();
      await expect(row(n)).toContainText(n === 3 ? "Rejected" : "Cleared");
      await button("Verify chain").click();
      await expect(page.getByText(new RegExp("^" + n + " invoices? checked"))).toBeVisible();
      times.push(Math.round(performance.now() - before));
      expect(calls).toBe(n);
      if (n === 1) {
        await cue(8);
        await row(1).click();
        await page.locator(".invoice-details").scrollIntoViewIfNeeded();
        await cue(13);
        await page.getByRole("button", { name: /Inspect QR/ }).click();
        await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
        await cue(20);
        await button("Close QR").click();
        await row(1).click();
      }
      if (n === 2) await cue(25);
      if (n === 3) {
        await row(3).click();
        await expect(page.getByText("DEMO-REJECTION")).toBeVisible();
        await page.locator(".invoice-details").scrollIntoViewIfNeeded();
        await cue(32);
        await row(3).click();
      }
      if (n === 4) {
        await row(4).click();
        await page.locator(".invoice-details").scrollIntoViewIfNeeded();
        await cue(38);
        await row(4).click();
      }
    }
    await button("Count").click();
    await button("Amount").click();
    await page.evaluate(() => scrollTo(0, 0));
    await cue(46);
    const history = () => page.evaluate(async () => {
      const data: unknown = await (await fetch("/api/invoices")).json();
      if (!data || typeof data !== "object" || !("invoices" in data) || !Array.isArray(data.invoices)) {
        throw new Error("Expected invoice history");
      }
      return data.invoices.map((item: unknown) => {
        if (!item || typeof item !== "object" || !("invoiceHash" in item) || typeof item.invoiceHash !== "string") {
          throw new Error("Expected a document hash");
        }
        return { ...item, invoiceHash: item.invoiceHash };
      });
    });
    const saved = await history();
    expect(saved).toHaveLength(10);
    let previous = initialPih;
    for (let i = 1; i <= 10; i++) {
      const item = saved[10 - i];
      if (!item) throw new Error("Missing invoice");
      expect(item).toMatchObject({ icv: i, pih: previous, total: "8625.00", vat: "1125.00",
        status: i === 3 ? "REJECTED" : "CLEARED",
        qr: i === 3 ? null : expect.objectContaining({ status: "VERIFIED", trustChain: "NOT_VALIDATED" }) });
      previous = item.invoiceHash;
    }
    await expect(first.db.query("UPDATE invoices SET original_xml='changed' WHERE icv=1"))
      .rejects.toThrow(/immutable/);
    await expect(first.db.query("DELETE FROM invoices WHERE icv=10")).rejects.toThrow(/cannot be deleted/);
    first.worker.kill();
    await first.db.end();
    db = undefined;
    docker("restart", container);
    const restarted = await connect();
    await page.reload();
    await expect(row(10)).toBeVisible();
    await prepareCapture();
    expect(await history()).toEqual(saved);
    await button("Verify chain").click();
    await expect(page.getByText(/10 invoices checked/)).toBeVisible();
    expect(calls).toBe(0);
    if (capture) {
      await page.screenshot({ path: "playwright-report/t09-desktop.png" });
      await cue(66);
    } else console.log("T09 warm local fixture ms", times.join(","));
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Open navigation").click();
    await button("Close navigation").click();
    await row(10).click();
    await page.locator(".invoice-details").scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: /Inspect QR/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (capture) await page.screenshot({ path: "playwright-report/t09-mobile.png", fullPage: true });
    await restarted.db.query("UPDATE devices SET previous_hash=$1 WHERE id=$2",
      [Buffer.alloc(32, 7).toString("base64"), device]);
    const snapshot = async (pool: Pool) => (await pool.query("SELECT * FROM devices")).rows;
    const brokenHead = await snapshot(restarted.db);
    restarted.worker.kill();
    await restarted.db.end();
    db = undefined;
    docker("restart", container);
    const broken = await connect();
    await button("Generate sample invoice").click();
    await expect(page.getByText(/First mismatch at ICV 10/)).toBeVisible();
    await expect(button("Generate sample invoice")).toBeDisabled();
    await button("Verify chain").click();
    await expect(page.getByText(/First mismatch at ICV 10/)).toBeVisible();
    expect(await history()).toEqual(saved);
    expect(await snapshot(broken.db)).toEqual(brokenHead);
    expect(calls).toBe(0);
    expect(errors).toEqual([]);
    await expect(page.locator("[data-issues-open]")).toHaveCount(0);
    expect(/fixture-only-|<Invoice|Basic |postgresql:\/\//i.test(logs)).toBe(false);
  } finally {
    worker?.kill();
    try { await db?.end(); } finally { docker("rm", "-fv", container); }
  }
});
