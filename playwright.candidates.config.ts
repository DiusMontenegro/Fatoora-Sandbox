import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
import config from "./playwright.config";

// Explicit manual capture and repeat comparison only. Never write to goldens.
if (process.platform !== "linux") throw new Error("Linux candidate capture requires Linux.");
export default defineConfig({
  ...config,
  snapshotPathTemplate: resolve(__dirname, "playwright-report/linux-candidates/{testFilePath}/{arg}-{platform}{ext}"),
});
