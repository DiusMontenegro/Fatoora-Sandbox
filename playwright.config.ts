import { defineConfig } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

// Test processes only. Never change the app stylesheet or Windows rendering.
if (process.platform === "linux") {
  process.env["FONTCONFIG_FILE"] = resolve(__dirname, "tests/e2e/linux-fonts.conf");
  for (const [family, face] of [
    ["system-ui", "DejaVu Sans"], ["sans-serif", "DejaVu Sans"], ["monospace", "DejaVu Sans Mono"],
  ] as const) {
    const actual = execFileSync("fc-match", ["-f", "%{family}", family], { encoding: "utf8" });
    if (actual !== face) throw new Error(`Expected ${face} for ${family}; install fonts-dejavu-core and fonts-dejavu-mono.`);
  }
}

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
  webServer: [{
    command: "node tests/e2e/interactive-preview.mjs",
    url: "http://127.0.0.1:10010/design-max-fixture",
    reuseExistingServer: false,
    timeout: 120000,
  }, {
    command: "npm run dev -- --hostname 127.0.0.1 --port 10011",
    env: { FATOORA_OFFLINE: "1", FATOORA_ENABLE_GENERATION: "0" },
    url: "http://127.0.0.1:10011/",
    reuseExistingServer: false,
    timeout: 120000,
  }],
});
