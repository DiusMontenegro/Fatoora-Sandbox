import { describe, expect, it } from "vitest";

import { checkWorker, type WorkerRunner } from "../src/server/worker";

function runnerWith(error: Error | null, output: string): WorkerRunner {
  return (_executable, _args, _options, callback) => {
    callback(error, output);
    return { stdin: undefined };
  };
}

describe("worker execution failures", () => {
  it.each([
    ["launch failure", new Error("spawn failed"), "", "Worker unavailable"],
    ["nonzero exit", new Error("exit 1"), "", "Worker unavailable"],
    ["timeout", new Error("timed out"), "", "Worker unavailable"],
    ["oversized output", new Error("maxBuffer exceeded"), "", "Worker unavailable"],
    ["malformed output", null, "not-json", "Invalid worker response"],
  ])("sanitizes %s", async (_name, error, output, message) => {
    await expect(checkWorker(runnerWith(error, output))).rejects.toThrow(message);
  });

  it("accepts only the ping response", async () => {
    await expect(checkWorker(runnerWith(null, '{"ok":true}'))).resolves.toBeUndefined();
  });
});
