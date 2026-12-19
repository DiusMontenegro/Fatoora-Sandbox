import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { checkWorkflow } from "./traceability.mjs";
import { appendEvent } from "./recovery-journal.mjs";

export function recordGateOutcome(workflow, mode, passed, failure = "gate") {
  const { active, journal } = workflow;
  if (!active) return;
  const state = journal.cases.get(active);
  if (!passed && (!state || state.phase === "resolved")) {
    appendEvent(journal, active, "open", mode + ":" + failure);
  } else if (state?.phase === "repairing") {
    if (!passed) appendEvent(journal, active, "failed", mode);
    else if (mode === "release" || (mode === "local" && state.mode !== "release")) {
      appendEvent(journal, active, "passed", mode);
    }
  }
}

const postgresImage = "postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf";
export const fastCommands = [
  ["node", ["scripts/secrets.mjs"]],
  ["node", ["scripts/architecture.mjs"]],
  ["node", ["scripts/traceability.mjs"]],
  ["node", ["scripts/design-max.mjs", "--workspace", "."]],
  ["npm", ["run", "test:guardrails"]],
  ["npm", ["run", "typecheck"]],
  ["npm", ["run", "lint"]],
  ["npm", ["test"]],
  ["uvx", ["--python", "3.12", "ruff@0.14.14", "check", "python-workers"]],
  ["uv", ["run", "--project", "python-workers", "--python", "3.12", "--no-sync", "pytest", "python-workers/tests"]],
];

export function command(commandName, args, { capture = false, env = process.env } = {}) {
  const npmWindows = process.platform === "win32" && commandName === "npm";
  // Only npm's Windows .cmd shim needs a command interpreter. All its arguments
  // here are fixed internal strings (never client input).
  const file = npmWindows ? (process.env.ComSpec ?? "cmd.exe") : commandName === "node" ? process.execPath : commandName;
  const fileArgs = npmWindows ? ["/d", "/s", "/c", "npm.cmd", ...args] : args;
  const result = spawnSync(file, fileArgs, {
    env, ...(capture ? { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 } : { stdio: "inherit" }),
  });
  if (result.error) throw new Error(`${commandName} could not run`, { cause: result.error });
  if (result.status !== 0) throw new Error(`${commandName} failed (exit ${result.status ?? result.signal ?? "unknown"})`);
  return capture ? result.stdout.trim() : undefined;
}

async function inspectResponse(request, url, inspect) {
  const controller = new AbortController();
  // Keep the deadline referenced until headers and the inspected body settle.
  const deadline = setTimeout(() => controller.abort(), 5000);
  try {
    return await inspect(await request(url, { signal: controller.signal }));
  } finally {
    clearTimeout(deadline);
  }
}

// All resources have invocation-specific names. Register cleanup immediately
// before the creation attempt, since a tool can fail after creating a resource.
// A failed cleanup never prevents the remaining cleanup steps.
export async function withResources(operation, log = console.error) {
  const cleanup = [];
  let failure;
  let value;
  try { value = await operation((fn) => cleanup.push(fn)); }
  catch (error) { failure = error; }
  const errors = [];
  for (const fn of cleanup.reverse()) {
    try { await fn(); } catch (error) { errors.push(error); log(`Cleanup failed: ${error.message}`); }
  }
  if (failure) throw failure;
  if (errors.length) throw new AggregateError(errors, "Verification resource cleanup failed");
  return value;
}

export async function verifyImage({ execute = command, request = globalThis.fetch, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onImage = () => {}, interrupted = () => false } = {}) {
  const name = `golden-verify-${randomUUID().slice(0, 12)}`;
  const database = `${name}-db`;
  const web = `${name}-web`;
  const image = `golden-skeleton:${name}`;
  const run = (args, capture = false) => {
    if (interrupted()) throw new Error("Verification interrupted");
    return execute("docker", args, { capture });
  };
  const remove = (inspectArgs, removeArgs) => {
    // Missing resources are expected when creation failed. Distinguish this
    // from an unavailable daemon, and never delete resources we did not name.
    try { execute("docker", inspectArgs, { capture: true }); }
    catch {
      execute("docker", ["info"], { capture: true });
      // Query exact names via ls; an inspect error alone is not proof of absence.
      const kind = inspectArgs[0];
      const id = inspectArgs.at(-1);
      const listArgs = kind === "container" ? ["container", "ls", "-a", "--format", "{{.Names}}"] : kind === "network" ? ["network", "ls", "--format", "{{.Name}}"] : ["image", "ls", "--format", "{{.Repository}}:{{.Tag}}"];
      const found = execute("docker", listArgs, { capture: true }).split(/\r?\n/).includes(id);
      if (!found) return;
    }
    execute("docker", removeArgs, { capture: true });
  };
  const ready = async () => {
    for (let i = 0; i < 30; i++) {
      if (interrupted()) throw new Error("Verification interrupted");
      try { run(["exec", database, "pg_isready", "-U", "app", "-d", "app"], true); return; } catch { await pause(1000); }
    }
    throw new Error("Disposable PostgreSQL did not become ready");
  };
  const health = async (url, expected, expectedBody) => {
    for (let i = 0; i < 30; i++) {
      if (interrupted()) throw new Error("Verification interrupted");
      try {
        const { status, body } = await inspectResponse(request, url, async (response) => ({
          status: response.status, body: await response.json(),
        }));
        if (status === expected && body?.status === expectedBody.status && body?.checks?.python === expectedBody.checks.python && body?.checks?.database === expectedBody.checks.database && Object.keys(body).length === 2 && Object.keys(body.checks).length === 2) return;
      } catch { /* bounded startup/recovery retry */ }
      await pause(1000);
    }
    throw new Error(`Built-image health assertion failed (expected ${expected})`);
  };
  return withResources(async (defer) => {
    defer(() => remove(["image", "inspect", image], ["image", "rm", image]));
    run(["build", "-t", image, "."]);
    const identity = run(["image", "inspect", "--format", "{{.Id}}", image], true);
    if (!/^sha256:[a-f0-9]{64}$/.test(identity)) throw new Error("Built image ID is invalid");
    console.log(`Built image identity: ${identity}`);
    defer(() => remove(["network", "inspect", name], ["network", "rm", name]));
    run(["network", "create", name]);
    defer(() => remove(["container", "inspect", database], ["rm", "-f", database]));
    run(["run", "-d", "--name", database, "--network", name, "--network-alias", "db", "-e", "POSTGRES_USER=app", "-e", "POSTGRES_PASSWORD=app", "-e", "POSTGRES_DB=app", postgresImage]);
    await ready();
    defer(() => remove(["container", "inspect", web], ["rm", "-f", web]));
    run(["run", "-d", "--name", web, "--network", name, "-p", "127.0.0.1::10000", "-e", "DATABASE_URL=postgresql://app:app@db:5432/app", identity]);
    const binding = run(["port", web, "10000/tcp"], true);
    if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error("Unexpected Docker smoke port binding");
    const base = `http://${binding}`;
    const ok = { status: "ok", checks: { python: "ok", database: "ok" } };
    await health(`${base}/api/health`, 200, ok);
    if (run(["exec", web, "id", "-u"], true) !== "10001") throw new Error("Container runtime user mismatch");
    const fixtureStatus = await inspectResponse(request, `${base}/design-max-fixture`, async (response) => {
      await response.body?.cancel();
      return response.status;
    });
    if (fixtureStatus !== 404) throw new Error("Production fixture exclusion assertion failed");
    run(["stop", database]);
    await health(`${base}/api/health`, 503, { status: "unavailable", checks: { python: "ok", database: "error" } });
    run(["start", database]);
    await ready();
    await health(`${base}/api/health`, 200, ok);
    console.log("Built-image health, failure/recovery, non-root and fixture exclusion passed.");
    await onImage(identity);
    return identity;
  });
}

export async function timed(label, operation, log = console.log) {
  const start = performance.now();
  try { return await operation(); }
  finally { log(`[timing] ${label}: ${((performance.now() - start) / 1000).toFixed(3)}s`); }
}

export function exportReleaseCandidate(directory, identity, execute = command) {
  execute("node", ["scripts/traceability.mjs", "--release"]);
  const sha = execute("git", ["rev-parse", "HEAD"], { capture: true });
  if (execute("git", ["status", "--porcelain"], { capture: true })) {
    throw new Error("Release image export requires a clean checkout of the candidate SHA");
  }
  mkdirSync(directory);
  execute("docker", ["image", "save", "--output", join(directory, "image.tar"), identity]);
  writeFileSync(join(directory, "candidate.json"), JSON.stringify({ sha, imageId: identity }) + "\n");
}

async function main() {
  const mode = process.argv[2];
  const exportDirectory = process.argv[3] === "--export-image" ? process.argv[4] : undefined;
  const smokeOnly = mode === "--runtime-smoke";
  if (smokeOnly && process.argv.length !== 3) {
    throw new Error("Runtime smoke uses disposable resources only. Run npm run verify:runtime without arguments.");
  }
  if (!smokeOnly && !["fast", "local", "release"].includes(mode) || (process.argv.length !== 3 &&
      !(mode === "release" && exportDirectory && process.argv.length === 5))) {
    throw new Error("Usage: npm run verify -- fast|local|release [--export-image NEW_DIRECTORY (release only)]");
  }
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major !== 22 || minor < 18) throw new Error(`Node 22.18+ on 22.x required; found ${process.versions.node}`);
  const workflow = checkWorkflow(process.cwd());
  const gate = smokeOnly ? "runtime" : mode;
  let check = "runtime";
  let cancelled = false;
  const interrupt = () => { cancelled = true; };
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    if (smokeOnly) {
      await timed("Docker smoke and cleanup", () => verifyImage({ interrupted: () => cancelled }));
      if (cancelled) throw new Error("Verification interrupted");
      recordGateOutcome(workflow, gate, true);
      console.log("Runtime smoke passed (not a Local or Release gate).");
      return;
    }
    for (const [file, args] of fastCommands) {
      if (cancelled) throw new Error("Verification interrupted");
      check = args.at(-1).split(/[\\/]/).pop().replace(/[^\w.-]/g, "-");
      const options = file === "npm" && args[0] === "test" && mode !== "fast"
        ? { env: { ...process.env, FATOORA_TEST_POSTGRES: "1" } }
        : undefined;
      await timed(`${file} ${args.join(" ")}`, () => command(file, args, options));
    }
    if (mode !== "fast") {
      check = "browser";
      await timed("browser", () => command("npm", ["run", "test:ui"]));
      check = "container-release";
      await timed("Docker smoke and cleanup", () => verifyImage({ interrupted: () => cancelled, onImage: async (identity) => {
        if (cancelled) throw new Error("Verification interrupted");
        if (mode === "release") {
          await timed("security", () => command("node", ["scripts/security.mjs", "--image", identity]));
          if (exportDirectory) exportReleaseCandidate(exportDirectory, identity);
        }
      } }));
    }
    if (cancelled) throw new Error("Verification interrupted");
  } catch (error) {
    try { recordGateOutcome(workflow, gate, false, "check-" + check); }
    catch (journalError) { throw new Error(error.message + "; recovery recording failed: " + journalError.message); }
    throw error;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
  recordGateOutcome(workflow, gate, true);
  console.log(`${mode.toUpperCase()} gate passed.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
