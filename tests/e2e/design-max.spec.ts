import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Retain categories, not console text, URLs, request bodies or credentials.
function observeFailures(page: Page) {
  const kinds = new Set<string>();
  page.on("console", message => { if (message.type() === "error") kinds.add("console"); });
  page.on("pageerror", () => kinds.add("page"));
  page.on("requestfailed", () => kinds.add("network"));
  page.on("response", response => { if (response.status() >= 400) kinds.add("http"); });
  return kinds;
}

test("observes synthetic console, transport and HTTP failures without retaining payloads", async ({ page }) => {
  await page.goto("/design-max-fixture");
  const failures = observeFailures(page);
  await page.route("**/__probe/offline", route => route.abort("failed"));
  await page.route("**/__probe/unavailable", route => route.fulfill({ status: 503, body: "" }));
  await page.evaluate(async () => {
    console.error("synthetic diagnostic");
    await fetch("/__probe/offline").catch(() => undefined);
    await fetch("/__probe/unavailable");
  });
  await expect.poll(() => [...failures].sort()).toEqual(["console", "http", "network"]);
});

test.describe("Design MAX synthetic fixture", () => {
  test("supports keyboard, validation, success and responsive layouts", async ({ page }) => {
    const failures = observeFailures(page);
    await page.goto("/design-max-fixture");

    await expect(page.getByRole("main")).toHaveAttribute("data-hydrated", "true");
    await expect(page.getByRole("heading", { name: "Confirm fixture details" })).toBeVisible();
    const input = page.getByRole("textbox", { name: "Display name" });
    const confirm = page.getByRole("button", { name: "Confirm" });

    await expect(confirm).toBeDisabled();
    await input.fill("A");
    await confirm.click();
    await expect(page.getByText("Display name must contain at least two characters.")).toBeVisible();

    await input.fill("Synthetic");
    await input.focus();
    await page.keyboard.press("Tab");
    await expect(confirm).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toContainText("Synthetic fixture details confirmed");

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.locator("body")).toBeVisible();
      const overflow = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        body: document.body.scrollWidth > document.body.clientWidth,
      }));
      expect(overflow).toEqual({ document: false, body: false });
      await page.screenshot({
        path: `test-results/design-max-${viewport.width}.png`,
        fullPage: true,
      });
    }
    expect([...failures]).toEqual([]);
  });

  test("passes detectable WCAG 2.2 AA checks", async ({ page }) => {
    await page.goto("/design-max-fixture");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
