import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Avoid competing Docker startups. Requests within each test still run concurrently.
    fileParallelism: process.env["FATOORA_TEST_POSTGRES"] !== "1",
  },
});
