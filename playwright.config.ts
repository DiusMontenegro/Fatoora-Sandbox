import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}-{platform}{ext}",
  expect: { toHaveScreenshot: { animations: "disabled", caret: "hide", scale: "css", maxDiffPixelRatio: 0.001 } },
  reporter: [["line"]],
  use: {
    baseURL: "http://127.0.0.1:10010",
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
    colorScheme: "light",
    deviceScaleFactor: 1,
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 10010",
    url: "http://127.0.0.1:10010/design-max-fixture",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
