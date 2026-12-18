import { execFile } from "node:child_process";
import type { ExecFileOptionsWithStringEncoding } from "node:child_process";
import path from "node:path";

const workerDirectory = path.resolve(process.cwd(), "python-workers");
const interpreter = path.join(
  workerDirectory,
  ".venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);

type WorkerCallback = (error: Error | null, stdout: string) => void;
type WorkerChild = {
  stdin: { on(event: "error", listener: () => void): unknown; end(input: string): unknown } | undefined;
};
export type WorkerRunner = (
  executable: string,
  args: string[],
  options: ExecFileOptionsWithStringEncoding,
  callback: WorkerCallback,
) => WorkerChild;

export async function checkWorker(runner: WorkerRunner = executeFile): Promise<void> {
  const stdout = await runWorkerPing(runner);
  let response: unknown;
  try {
    response = JSON.parse(stdout);
  } catch {
    throw new Error("Invalid worker response");
  }

  if (!isSuccessfulPing(response)) {
    throw new Error("Invalid worker response");
  }
}

export function runWorkerPing(runner: WorkerRunner = executeFile): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    // Absolute executable, isolated Python, no shell, and no application secrets.
    const systemRoot = process.env["SystemRoot"];
    const child = runner(
      interpreter,
      ["-I", "runner.py"],
      {
        cwd: workerDirectory,
        env: {
          NODE_ENV: process.env.NODE_ENV ?? "production",
          ...(systemRoot && { SystemRoot: systemRoot }),
        },
        timeout: 2500,
        killSignal: "SIGKILL",
        maxBuffer: 4096,
        encoding: "utf8",
        windowsHide: true,
      },
      (error, output) => (error ? reject(new Error("Worker unavailable")) : resolve(output)),
    );
    child.stdin?.on("error", () => reject(new Error("Worker unavailable")));
    child.stdin?.end(JSON.stringify({ op: "ping" }));
  });
}

function executeFile(
  executable: string,
  args: string[],
  options: ExecFileOptionsWithStringEncoding,
  callback: WorkerCallback,
): WorkerChild {
  const child = execFile(executable, args, options, callback);
  return { stdin: child.stdin ?? undefined };
}

function isSuccessfulPing(response: unknown): boolean {
  return !(
    typeof response !== "object" ||
    response === null ||
    !("ok" in response) ||
    response.ok !== true
  );
}
