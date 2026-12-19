import { expect, test } from "@playwright/test";

// Compare the real rendered fixture, not screenshots reconstructed from source.
// Keep platform-specific baselines; normal gates never update them.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`fixture visual regression at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/design-max-fixture");
    const content = page.getByRole("main");
    // Screenshot capture temporarily styles the input caret; wait for React first.
    await expect(content).toHaveAttribute("data-hydrated", "true");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect(content.getByRole("heading", { name: "Confirm fixture details" })).toBeVisible();
    await expect(content).toHaveScreenshot(`fixture-${viewport.width}-initial.png`);
    await content.getByRole("textbox", { name: "Display name" }).fill("Synthetic");
    await content.getByRole("button", { name: "Confirm" }).click();
    await expect(content.getByRole("status")).toContainText("Synthetic fixture details confirmed");
    await expect(content).toHaveScreenshot(`fixture-${viewport.width}-success.png`);
  });
}
