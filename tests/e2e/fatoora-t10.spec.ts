import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { now, sample } from "./ledger-fixture";

test.use({ baseURL: "http://127.0.0.1:10011" });

const generation = (page: Page) => page.getByRole("button", { name: "Generate sample invoice" });

async function open(page: Page, empty = false) {
  const state = { posts: 0, failure: 0, reads: 0, broken: false };
  await page.clock.setFixedTime(now);
  await page.route("**/api/**", async route => {
    const request = route.request();
    if (request.method() !== "GET") {
      state.posts++;
      return route.abort();
    }
    const url = new URL(request.url());
    state.reads++;
    if (state.failure) return route.fulfill({ status: state.failure, headers: { "Retry-After": "12" },
      json: { status: state.failure === 429 ? "RATE_LIMITED" : "UNAVAILABLE" } });
    if (url.pathname === "/api/chain/verify") return route.fulfill({ json: state.broken ?
      { ok: false, checked: 1, brokenIcv: 2 } : { ok: true, checked: 4, brokenIcv: null } });
    const older = url.searchParams.has("cursor");
    return route.fulfill({ json: {
      invoices: empty ? [] : older ? [sample(1)] : [sample(4), sample(3, "REJECTED"), sample(2)],
      nextCursor: empty || older ? null : sample(2).uuid,
    } });
  });
  await page.goto("/");
  await expect(page.getByText("Read-only demo", { exact: true })).toBeVisible();
  await expect(page.getByText(/sample generation is disabled/i)).toBeVisible();
  await expect(generation(page)).toBeDisabled();
  await expect(page.locator(".ledger")).toHaveAttribute("aria-busy", "false");
  return state;
}

test("read-only keyboard inspection, paging, recovery and no dispatch at 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const state = await open(page);
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button(/^SBX-4/).press("Enter");
  await button(/Inspect QR/).press("Enter");
  await expect(page.getByRole("dialog", { name: /QR inspection/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Next page").press("Enter");
  await expect(button(/^SBX-1/)).toBeVisible();
  await button("Previous page").press("Enter");
  await expect(button(/^SBX-4/)).toBeVisible();
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  state.failure = 503;
  await refresh.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("history unavailable");
  state.failure = 429;
  const before = state.reads;
  await refresh.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("12 seconds");
  await expect(button(/^SBX-4/)).toBeVisible();
  expect(state.reads).toBe(before + 1);
  state.failure = 0;
  state.broken = true;
  await button("Verify chain").click();
  await expect(page.getByText(/First mismatch/)).toBeVisible();
  state.failure = 429;
  await button("Verify chain").click();
  await expect(page.getByText(/First mismatch/)).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("12 seconds");
  state.failure = 0;
  state.broken = false;
  await button("Verify chain").click();
  await expect(page.getByText("Chain verified")).toBeVisible();
  await expect(generation(page)).toBeDisabled();
  await generation(page).evaluate(button => button.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(state.posts).toBe(0);
});

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]] as const) {
  for (const scenario of ["empty", "populated"]) {
    test("read-only " + scenario + " " + width, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.name));
      const state = await open(page, scenario === "empty");
      await expect(page.getByText("Generate your first sample")).toHaveCount(0);
      if (scenario === "empty") await expect(page.getByText("No sample invoices yet")).toBeVisible();
      else await expect(page.getByRole("button", { name: /^SBX-4/ })).toBeVisible();
      const scan = await new AxeBuilder({ page }).include("main").analyze();
      expect(scan.violations.map(v => v.id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.locator("[data-issues-open]")).toHaveCount(0);
      await expect(page.getByRole("main")).toHaveScreenshot(`readonly-${width}-${scenario}.png`, {
        stylePath: "tests/e2e/fatoora-t08.capture.css",
      });
      expect(errors).toEqual([]);
      expect(state.posts).toBe(0);
    });
  }
}
