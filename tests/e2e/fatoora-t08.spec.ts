import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { initialPih } from "../../src/domain/fatoora/invoice";
import type { Invoice } from "../../src/app/fatoora/api";

const now = new Date("2026-12-19T12:05:12Z");
const digest = (icv: number) => Buffer.alloc(32, icv).toString("base64");

function sample(icv: number, status: Invoice["status"] = "CLEARED", codes: string[] = []): Invoice {
  const issuedAt = new Date(now.valueOf() - (110 - icv) * 61000).toISOString();
  const invoiceHash = digest(icv);
  const fields = { seller: "شركة نماذج فاتورة المحدودة", vatNumber: "399999999900003",
    timestamp: issuedAt, total: "8625.00", vat: "1125.00", invoiceHash };
  const payload = Buffer.concat(Object.values(fields).map((field, i) => {
    const bytes = Buffer.from(field);
    return Buffer.concat([Buffer.from([i + 1, bytes.length]), bytes]);
  })).toString("base64");
  return {
    uuid: "12345678-1234-4123-8123-" + String(icv).padStart(12, "0"),
    icv, issuedAt, status, total: fields.total, vat: fields.vat, invoiceHash,
    pih: icv === 1 ? initialPih : digest(icv - 1), codes,
    qr: status === "CLEARED" ? { status: "VERIFIED", payload, fields, cryptographicFields: [] } : null,
  };
}

const generate = (page: Page) => page.getByRole("button", { name: "Generate sample invoice" });
const verify = (page: Page) => page.getByRole("button", { name: "Verify chain" });
const refresh = (page: Page) => page.getByRole("button", { name: "Refresh", exact: true });
const row = (page: Page, n: number) => page.getByRole("button", { name: new RegExp("^SBX-" + n + "\\b") });

async function sandbox(page: Page, invoices: Invoice[]) {
  const state = { invoices, posts: [] as string[], reads: 0, failure: 0, broken: false, unavailable: false };
  await page.clock.setFixedTime(now);
  await page.route("**/api/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    switch (url.pathname) {
      case "/api/invoices": {
        state.reads++;
        if (state.unavailable) return route.fulfill({ status: 503, json: { status: "UNAVAILABLE" } });
        const start = state.invoices.findIndex(item => item.uuid === url.searchParams.get("cursor")) + 1;
        const end = start + Number(url.searchParams.get("limit") ?? 20);
        return route.fulfill({ json: { invoices: state.invoices.slice(start, end),
          nextCursor: state.invoices.length > end ? state.invoices[end - 1]?.uuid : null } });
      }
      case "/api/invoice/generate": {
        expect(req.method()).toBe("POST");
        expect(req.postData()).toBeNull();
        const key = req.headers()["idempotency-key"] ?? "";
        expect(key).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
        state.posts.push(key);
        if (state.failure === -1) return route.abort();
        if (state.failure) return route.fulfill({ status: state.failure, json: { status: "UNAVAILABLE" } });
        const item = sample((state.invoices[0]?.icv ?? 0) + 1);
        state.invoices.unshift(item);
        const { uuid, icv, status } = item;
        return route.fulfill({ json: { uuid, icv, status } });
      }
      case "/api/chain/verify":
        return route.fulfill({ json: state.broken ? { ok: false, checked: 1, brokenIcv: 2 }
          : { ok: true, checked: state.invoices.length, brokenIcv: null } });
      default: return route.abort();
    }
  });
  return state;
}

async function layout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator("main button:visible, main code:visible, main dd:visible").evaluateAll(nodes =>
    nodes.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.tagName))).toEqual([]);
}

async function accessible(page: Page) {
  await layout(page);
  const scan = await new AxeBuilder({ page }).include("main").analyze();
  expect(scan.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

for (const width of [390, 1440]) {
  test.describe(width + "px walkthrough", () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    test("sidebar navigation and chart read only the current invoice page", async ({ page }) => {
      const state = await sandbox(page, [sample(3), sample(2, "REJECTED"), sample(1)]);
      await page.goto("/");
      const summary = page.getByRole("region", { name: "Invoice summary for page 1" });
      await expect(summary).toContainText("25,875.00");
      await expect(summary).toContainText("3,375.00");
      await expect(summary).toContainText("Cleared SAR 17,250.00");
      await summary.getByRole("button", { name: "Count" }).click();
      const slider = summary.getByRole("slider");
      await slider.press("ArrowLeft");
      await expect(slider).toHaveAttribute("aria-valuetext", "Through SBX-2");
      await expect(summary).toContainText("Issued 2");
      await expect(summary).toContainText("Cleared 1");
      if (width === 390) {
        await page.getByRole("button", { name: "Open navigation" }).click();
        await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
        await accessible(page);
      } else {
        const toggle = page.getByRole("button", { name: "Toggle sidebar" });
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(generate(page)).toBeVisible();
        await toggle.click();
      }
      await page.getByRole("link", { name: "Invoice history" }).click();
      await expect(page).toHaveURL(/#history$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(row(page, 3)).toBeVisible();
      expect(state.reads).toBe(1);
      expect(state.posts).toHaveLength(0);
    });

    test("loading, single dispatch, two linked invoices, keyboard QR and persistence", async ({ page }) => {
      const state = await sandbox(page, []);
      let release = () => {};
      const wait = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/api/invoices*", async route => { await wait; await route.fallback(); }, { times: 1 });
      await page.goto("/");
      await expect(page.getByText("Loading invoices…")).toBeVisible();
      release();
      await expect(page.getByText("Generate your first sample")).toBeVisible();
      await accessible(page);
      const pending = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/api/invoice/generate", async route => { await pending; await route.fallback(); }, { times: 1 });
      await generate(page).dblclick();
      await expect(page.getByRole("button", { name: "Generating invoice…" })).toBeDisabled();
      release();
      await expect(row(page, 1)).toBeVisible();
      await expect(page.getByText("Amount breakdown · SBX-1")).toBeVisible();
      await expect(page.getByRole("slider")).toHaveCount(0);
      await verify(page).click();
      await expect(page.getByText("Chain verified")).toBeVisible();
      await generate(page).click();
      await expect(row(page, 2)).toBeVisible();
      await expect(page.getByText("Chain verified")).toHaveCount(0);
      expect(state.posts).toHaveLength(2);
      expect(new Set(state.posts).size).toBe(2);
      expect(state.reads).toBe(3);
      await row(page, 1).press("Enter");
      await row(page, 2).press("Space");
      await expect(row(page, 2)).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator(".identifiers").getByText(digest(1), { exact: true })).toHaveCount(2);
      await page.keyboard.press("Tab");
      const inspect = page.getByRole("button", { name: /Inspect QR/ }).first();
      await expect(inspect).toBeFocused();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("img")).toBeVisible();
      await expect(dialog.locator("bdi")).toHaveAttribute("dir", "auto");
      await expect(dialog).toContainText("399999999900003");
      await accessible(page);
      await page.keyboard.press("Escape");
      await expect(inspect).toBeFocused();
      await verify(page).click();
      await expect(page.getByText(/2 invoices checked/)).toBeVisible();
      await page.reload();
      await expect(row(page, 1)).toBeVisible();
      await expect(row(page, 2)).toBeVisible();
      expect(state.posts).toHaveLength(2);
    });

    test("conflict, pending, rejection, quota, outage and lost response never auto-retry", async ({ page }) => {
      const state = await sandbox(page, [sample(1, "REJECTED", ["BR-CO-16"])]);
      await page.goto("/");
      await row(page, 1).click();
      await expect(page.getByText("BR-CO-16")).toBeVisible();
      state.failure = 409;
      state.invoices.unshift(sample(2, "PENDING"));
      await generate(page).click();
      await expect(row(page, 2)).toContainText("Pending");
      await expect(page.getByRole("main").getByRole("alert")).toContainText("Another request");
      await expect(generate(page)).toBeDisabled();
      await accessible(page);
      state.invoices = Array.from({ length: 100 }, (_, index) => sample(100 - index));
      await refresh(page).click();
      await expect(row(page, 100)).toBeVisible();
      await page.getByRole("button", { name: "Next page" }).click();
      await expect(row(page, 80)).toBeVisible();
      await page.getByRole("button", { name: "Previous page" }).click();
      await expect(row(page, 100)).toBeVisible();
      state.failure = 429;
      await generate(page).click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("20 Dec 2026, 13:14:23 Riyadh");
      state.failure = 503;
      state.unavailable = true;
      await generate(page).click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("Service unavailable");
      await expect(row(page, 100)).toBeVisible();
      await expect(generate(page)).toBeDisabled();
      await accessible(page);
      state.unavailable = false;
      state.failure = -1;
      await refresh(page).click();
      await generate(page).click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("Do not resubmit");
      await page.reload();
      await expect(row(page, 100)).toBeVisible();
      await expect(generate(page)).toBeDisabled();
      expect(state.posts).toHaveLength(4);
    });
  });
}

for (const width of [390, 768, 1440]) {
  test("integrity hold survives inspection, navigation, reload and failed recheck at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await sandbox(page, Array.from({ length: 21 }, (_, i) => sample(21 - i)));
    state.broken = true;
    await page.goto("/");
    await verify(page).click();
    const mismatch = page.getByText(/First mismatch at ICV 2/);
    await expect(mismatch).toBeVisible();
    await expect(generate(page)).toBeDisabled();
    await expect(page.getByText(/contact the operator/i)).toBeVisible();
    await row(page, 21).click();
    await page.getByRole("button", { name: /Inspect QR/ }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(row(page, 1)).toBeVisible();
    await expect(generate(page)).toBeDisabled();
    await refresh(page).click();
    await expect(row(page, 21)).toBeVisible();
    await page.reload();
    await expect(row(page, 21)).toBeVisible();
    await expect(generate(page)).toBeDisabled();
    await page.route("**/api/chain/verify", route => route.abort(), { times: 1 });
    await verify(page).click();
    await expect(page.getByText(/verification unavailable/i)).toBeVisible();
    await expect(mismatch).toBeVisible();
    await expect(generate(page)).toBeDisabled();
    state.broken = false;
    await verify(page).click();
    await expect(generate(page)).toBeEnabled();
    expect(state.posts).toHaveLength(0);
  });
}

test("integrity hold on server verification outage keeps inspection available", async ({ page }) => {
  await sandbox(page, [sample(1)]);
  await page.route("**/api/invoice/generate", route =>
    route.fulfill({ status: 503, json: { status: "CHAIN_UNAVAILABLE" } }));
  await page.goto("/");
  await generate(page).click();
  await expect(page.getByText("Chain verification unavailable")).toBeVisible();
  await expect(generate(page)).toBeDisabled();
  await refresh(page).click();
  await expect(row(page, 1)).toBeVisible();
  await expect(generate(page)).toBeDisabled();
  await verify(page).click();
  await expect(generate(page)).toBeEnabled();
});

test("integrity hold on unavailable verification is independent of pending issuance", async ({ page }) => {
  const state = await sandbox(page, [sample(1)]);
  await page.goto("/");
  await page.route("**/api/chain/verify", route => route.abort(), { times: 1 });
  await verify(page).click();
  await expect(page.getByText(/verification unavailable/i)).toBeVisible();
  await expect(generate(page)).toBeDisabled();
  state.invoices = [sample(2, "PENDING")];
  await refresh(page).click();
  await verify(page).click();
  await expect(page.getByText("Chain verified")).toBeVisible();
  await expect(generate(page)).toBeDisabled();
  expect(state.posts).toHaveLength(0);
});

for (const width of [360, 390, 720, 768, 1440]) {
  test("reflow, missing and invalid codes at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 720 ? 450 : 900 });
    await sandbox(page, [
      { ...sample(3), qr: { status: "MISSING" } },
      { ...sample(2), qr: { status: "MALFORMED" } },
      { ...sample(1), qr: { status: "MISMATCH" }, total: "1149998849988500.01" },
    ]);
    await page.goto("/");
    for (const n of [1, 2, 3]) {
      await expect(row(page, n)).toContainText("Cleared");
      await row(page, n).click();
    }
    await expect(page.getByText(/QR missing from/)).toBeVisible();
    await expect(page.getByText(/Invalid QR\./)).toHaveCount(2);
    await expect(page.getByRole("main").getByRole("img")).toHaveCount(0);
    await expect(row(page, 1)).toContainText("1,149,998,849,988,500.01");
    await accessible(page);
  });
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]] as const) {
  for (const scenario of ["empty", "success", "warning", "broken", "unknown"]) {
    test(`ledger visual ${width} ${scenario}`, async ({ page }) => {
      const failures = new Set<string>();
      page.on("pageerror", () => failures.add("page"));
      page.on("console", message => { if (message.type() === "error") failures.add("console"); });
      page.on("requestfailed", () => failures.add("network"));
      await page.setViewportSize({ width, height });
      const invoices = [sample(4), sample(3, "CLEARED", ["BR-KSA-08"]), sample(2, "REJECTED", ["BR-CO-16"]), sample(1)];
      if (scenario === "unknown") invoices.unshift(sample(5, "UNKNOWN", ["TIMEOUT"]));
      const state = await sandbox(page, scenario === "empty" ? [] : invoices);
      await page.goto("/");
      if (scenario === "empty") await expect(page.getByText("Generate your first sample")).toBeVisible();
      else await expect(row(page, 4)).toBeVisible();
      if (scenario === "warning") await row(page, 3).click();
      if (scenario === "unknown") {
        await expect(page.getByRole("main").getByRole("alert")).toContainText("Outcome uncertain");
        await expect(generate(page)).toBeDisabled();
      }
      if (scenario === "success" || scenario === "broken") {
        state.broken = scenario === "broken";
        await verify(page).click();
        await expect(page.getByText(state.broken ? /First mismatch at ICV 2/ : /4 invoices checked/)).toBeVisible();
        if (state.broken) await expect(generate(page)).toBeDisabled();
      }
      await page.mouse.move(0, 0);
      await accessible(page);
      await expect(page.locator("[data-issues-open]")).toHaveCount(0);
      await expect(page.getByRole("main")).toHaveScreenshot(`ledger-${width}-${scenario}.png`, {
        stylePath: "tests/e2e/fatoora-t08.capture.css",
      });
      expect([...failures]).toEqual([]);
    });
  }
}
