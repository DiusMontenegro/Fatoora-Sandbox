import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

if (process.argv.length < 3 || process.argv[2] !== "--review-required" || process.argv.slice(3).some((path) => !/^tests\/e2e\/[A-Za-z0-9_./-]+\.spec\.ts$/.test(path) || path.split("/").includes(".."))) {
  console.error("After human authorization, run npm run visual:baselines -- --review-required. Inspect every candidate image and diff before committing; this is not verification.");
  process.exitCode = 2;
} else {
  const result = spawnSync(process.execPath, [resolve("node_modules/@playwright/test/cli.js"), "test", ...process.argv.slice(3), "--update-snapshots=all"], { stdio: "inherit" });
  if (result.error || result.status !== 0) {
    console.error("Baseline capture failed; do not approve these images.");
    process.exitCode = 1;
  } else console.log("Candidate snapshots generated. Review and commit only approved images, then rerun the unchanged Local Gate.");
}
