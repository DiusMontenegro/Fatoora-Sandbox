import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { scanRepository, scanText } from "../../scripts/secrets.mjs";
import { ESLint } from "eslint";
import { inspectArchitecture } from "../../scripts/architecture.mjs";
import { ticketContext } from "../../scripts/ticket-context.mjs";
import { validateTraceability } from "../../scripts/traceability.mjs";
import { exportReleaseCandidate, fastCommands, withResources, verifyImage } from "../../scripts/verify.mjs";
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "golden-guardrails-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function put(root, path, text) {
  const file = join(root, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text);
}
function git(root, ...args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}
test("release export records the scanned ID only after saving it from a clean checkout", (t) => {
  const directory = join(workspace(t), "candidate");
  const identity = "sha256:" + "a".repeat(64);
  const sha = "b".repeat(40);
  let dirty = true;
  let failSave = true;
  const execute = (file, args) => {
    if (file === "node") return assert.deepEqual(args, ["scripts/traceability.mjs", "--release"]);
    if (file === "git" && args[0] === "rev-parse") return sha;
    if (file === "git" && args[0] === "status") return dirty ? " M Dockerfile" : "";
    assert.equal(file, "docker");
    assert.deepEqual(args, ["image", "save", "--output", join(directory, "image.tar"), identity]);
    if (failSave) throw new Error("save failed");
  };
  assert.throws(() => exportReleaseCandidate(directory, identity, execute), /clean checkout/);
  assert.equal(existsSync(directory), false);
  dirty = false;
  assert.throws(() => exportReleaseCandidate(directory, identity, execute), /save failed/);
  assert.equal(existsSync(join(directory, "candidate.json")), false);
  failSave = false;
  // A retry must use a fresh directory so incomplete artifacts cannot be reused.
  assert.throws(() => exportReleaseCandidate(directory, identity, execute), /EEXIST/);
  const fresh = join(workspace(t), "candidate");
  exportReleaseCandidate(fresh, identity, (file, args) => {
    if (file !== "docker") return execute(file, args);
    assert.deepEqual(args, ["image", "save", "--output", join(fresh, "image.tar"), identity]);
  });
  assert.deepEqual(JSON.parse(readFileSync(join(fresh, "candidate.json"), "utf8")), { sha, imageId: identity });
});
const token = () => ["ghp", "_", "a".repeat(36)].join("");
test("secret patterns flag test-looking tokens, keys, and remote database credentials without leaking values", () => {
  const values = [token(), ["-----BEGIN", " PRIVATE KEY-----"].join(""), ["sk", "-", "b".repeat(40)].join(""), ["postgresql:", "//user:unsafecredential@database.example.com/db"].join("")];
  for (const value of values) {
    const hits = scanText(".env.example", value);
    assert.ok(hits.length); assert.ok(!JSON.stringify(hits).includes(value));
  }
  assert.deepEqual(scanText("README.md", "postgresql://app:app@127.0.0.1:5432/app"), []);
});
test("working-tree scan catches untracked and staged secrets but not ignored local env", (t) => {
  const root = workspace(t); git(root, "init", "-q");
  put(root, ".gitignore", ".env.local\n");
  put(root, ".env.local", token());
  put(root, "staged.txt", token()); git(root, "add", "staged.txt");
  put(root, "staged.txt", "removed from worktree");
  put(root, "untracked.txt", token());
  const paths = scanRepository(root).map((x) => x.path);
  assert.ok(paths.includes("staged.txt (index)")); assert.ok(paths.includes("untracked.txt")); assert.ok(!paths.includes(".env.local"));
});
function makeArchitecture(t) {
  const root = workspace(t);
  put(root, "tsconfig.json", JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", baseUrl: ".", paths: { "@/*": ["src/*"] } }, include: ["src/**/*"] }));
  put(root, "src/server/db.ts", "export const db = 1;");
  put(root, "src/domain/rules.ts", "export const rule = 2;");
  return root;
}
test("edit-time lint rejects framework imports in the domain but permits pure imports and server I/O", async () => {
  const lint = new ESLint();
  const diagnostics = async (filePath, code) => {
    const [result] = await lint.lintText(code, { filePath });
    return result.messages.filter((message) => message.ruleId === "no-restricted-imports");
  };
  for (const name of ["node:fs", "pg", "next/headers", "react"]) {
    const [finding] = await diagnostics("src/domain/example.ts", `import "${name}";`);
    assert.match(finding.message, /pass plain values/);
    assert.equal(finding.line, 1);
  }
  assert.deepEqual(await diagnostics("src/domain/example.ts", 'import "./rules";'), []);
  assert.deepEqual(await diagnostics("src/server/example.ts", 'import "node:fs";'), []);
});

test("architecture allows pure domain imports from a client", (t) => {
  const root = makeArchitecture(t);
  put(root, "src/components/Card.ts", '"use client"; import { rule } from "@/domain/rules"; export {rule};');
  assert.deepEqual(inspectArchitecture(root), []);
});
test("architecture rejects a transitive aliased server import from client", (t) => {
  const root = makeArchitecture(t);
  put(root, "src/components/Card.ts", '"use client"; export {db} from "./bridge";');
  put(root, "src/components/bridge.ts", 'export {db} from "@/server/db";');
  assert.match(inspectArchitecture(root).join("\n"), /bridge\.ts:1:18: client boundary reaches .*origin: src\/components\/Card\.ts.*pass serializable data/);
});
test("architecture rejects Node I/O and app imports in pure domain", (t) => {
  const root = makeArchitecture(t);
  put(root, "src/domain/rules.ts", 'import "node:fs"; import "../server/db";');
  assert.equal(inspectArchitecture(root).length, 2);
});
test("architecture rejects non-literal imports in client boundary", (t) => {
  const root = makeArchitecture(t);
  put(root, "src/components/Card.ts", '"use client"; export const load = (path: string) => import(path);');
  assert.match(inspectArchitecture(root).join("\n"), /non-literal/);
});
function makeProject(t, mode = "backend-only") {
  const root = workspace(t);
  const sections = Array.from({ length: 9 }, (_, i) => `## ${i + 1}. Section\n${i === 0 ? "PRD-01-001" : ""}`).join("\n");
  put(root, "PRD.md", sections);
  put(root, "ARCHITECTURE.md", sections + "\nT01\nT02");
  put(root, "STATUS.md", "| T01 | NOT STARTED | - |\n| T02 | NOT STARTED | - |\n");
  const activation = mode === "ui"
    ? { version: 1, mode, prdDocument: "PRD.md", architectureDocument: "ARCHITECTURE.md", designDocument: "DESIGN.md", statusDocument: "STATUS.md" }
    : { version: 1, mode, rationale: "The approved scope has no UI." };
  if (mode === "ui") put(root, "DESIGN.md", "# Approved design");
  put(root, ".github/design-max.activation.json", JSON.stringify(activation));
  const manifest = { version: 1, requirements: ["PRD-01-001"], tickets: [
    { id: "T01", requirements: ["PRD-01-001"], dependsOn: [], tests: [mode === "ui" ? "tests/e2e/client.spec.ts" : "tests/feature.test.ts"], visual: mode === "ui", manualOnlyReason: "" },
    { id: "T02", requirements: [], dependsOn: ["T01"], tests: [], visual: false, manualOnlyReason: "Manual documentation review" },
  ] };
  const save = () => put(root, ".github/traceability.json", JSON.stringify(manifest)); save();
  return { root, manifest, save };
}
test("ticket selection checks the complete workspace activation before suggesting work", (t) => {
  const ui = makeProject(t, "ui").root;
  assert.match(ticketContext(ui), /"id": "T01"/);
  rmSync(join(ui, "DESIGN.md"));
  assert.throws(() => ticketContext(ui), /missing documents/);

  const backend = makeProject(t).root;
  assert.match(ticketContext(backend), /"id": "T01"/);
  put(backend, "DESIGN.md", "# Conflicting design");
  assert.throws(() => ticketContext(backend), /cannot coexist/);
  put(backend, ".github/design-max.activation.json", JSON.stringify({ mode: "backend-only" }));
  assert.throws(() => ticketContext(backend), /version/);
});

test("traceability skips only an untouched starter and accepts a valid plan", (t) => {
  assert.deepEqual(validateTraceability(workspace(t)), { applicable: false });
  const { root } = makeProject(t); assert.deepEqual(validateTraceability(root), { applicable: true, requirements: 1, tickets: 2 });
});
test("traceability rejects unmapped requirements and dependency cycles", (t) => {
  const { root, manifest, save } = makeProject(t); manifest.tickets[0].requirements = []; save();
  assert.throws(() => validateTraceability(root), /No implementation ticket/);
  manifest.tickets[0].requirements = ["PRD-01-001"]; manifest.tickets[0].dependsOn = ["T02"]; save();
  assert.throws(() => validateTraceability(root), /Cyclic/);
});
test("traceability rejects premature work, missing evidence, and incomplete release", (t) => {
  const { root } = makeProject(t);
  assert.throws(() => validateTraceability(root, { release: true }), /incomplete ticket/);
  put(root, "STATUS.md", "| T01 | NOT STARTED | - |\n| T02 | IN PROGRESS | - |\n");
  assert.throws(() => validateTraceability(root), /dependency/);
  put(root, "STATUS.md", "| T01 | DONE | - |\n| T02 | NOT STARTED | - |\n");
  assert.throws(() => validateTraceability(root), /completion evidence/);
  put(root, "STATUS.md", "| T01 | DONE | Local Gate passed |\n| T02 | DONE | Human review completed |\n");
  assert.throws(() => validateTraceability(root), /Missing test/);
  put(root, "tests/feature.test.ts", "// test fixture");
  assert.equal(validateTraceability(root, { release: true }).applicable, true);
});
test("UI ticket completion requires a client screenshot comparison test", (t) => {
  const { root } = makeProject(t, "ui");
  put(root, "STATUS.md", "| T01 | DONE | Local Gate passed |\n| T02 | NOT STARTED | - |\n");
  put(root, "tests/e2e/client.spec.ts", "// no comparison");
  assert.throws(() => validateTraceability(root), /client screenshot/);
  put(root, "tests/e2e/client.spec.ts", 'await expect(page).toHaveScreenshot("client.png");');
  assert.equal(validateTraceability(root).applicable, true);
});
test("resource cleanup is reverse order, attempts all steps, preserves primary failure", async () => {
  const calls = []; const logs = [];
  await assert.rejects(withResources(async (defer) => {
    defer(() => calls.push("network")); defer(() => { calls.push("db"); throw new Error("db cleanup"); }); defer(() => calls.push("web")); throw new Error("primary");
  }, (message) => logs.push(message)), /primary/);
  assert.deepEqual(calls, ["web", "db", "network"]); assert.equal(logs.length, 1);
});
test("cleanup-only failures fail the gate", async () => {
  await assert.rejects(withResources(async (defer) => { defer(() => { throw new Error("cleanup"); }); }, () => {}), /cleanup failed/);
});
test("failed Docker creation triggers independent cleanup of earlier resources", async () => {
  const calls = [];
  const execute = (_file, args) => {
    calls.push(args);
    if (args[0] === "build") return;
    if (args[0] === "image" && args[1] === "inspect" && args.includes("--format")) return `sha256:${"a".repeat(64)}`;
    if (args[0] === "run") throw new Error("create failed");
    return "";
  };
  await assert.rejects(verifyImage({ execute, pause: async () => {} }), /create failed/);
  assert.ok(calls.some((a) => a[0] === "rm" && a.at(-1).endsWith("-db")));
  assert.ok(calls.some((a) => a[0] === "network" && a[1] === "rm"));
  assert.ok(calls.some((a) => a[0] === "image" && a[1] === "rm"));
});
test("focused runtime command rejects arguments instead of accepting external resources", () => {
  const result = spawnSync(process.execPath, ["scripts/verify.mjs", "--runtime-smoke", "--image", "other"], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /disposable resources only/);
  assert.doesNotMatch(result.stdout, /gate passed|Built image/);
});

test("a stalled probe with no active socket must reach its deadline and run cleanup", () => {
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { verifyImage } from "./scripts/verify.mjs";
    let expired = false;
    let cleaned = false;
    globalThis.fetch = (_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => { expired = true; reject(signal.reason); });
    });
    await assert.rejects(verifyImage({
      interrupted: () => expired,
      pause: async () => {},
      execute(_file, args) {
        if (args.includes("{{.Id}}")) return "sha256:" + "a".repeat(64);
        if (args[0] === "port") return "127.0.0.1:12345";
        if (args[0] === "image" && args[1] === "rm") cleaned = true;
        return "";
      },
    }), /interrupted/);
    assert.ok(expired && cleaned);
  `], { encoding: "utf8", timeout: 15000 });
  assert.equal(child.status, 0, child.stderr);
});

test("Fast Gate excludes browser and Docker while retaining guardrail checks", () => {
  const commands = JSON.stringify(fastCommands);
  assert.ok(!commands.includes("test:ui") && !commands.includes("docker"));
  for (const name of ["secrets", "architecture", "traceability", "test:guardrails"]) assert.ok(commands.includes(name));
});
test("generic credential assignments are checked without blanket example exclusion", () => {
  const value = "z".repeat(24);
  assert.equal(scanText(".env.example", `API_KEY=${value}`)[0]?.rule, "credential-assignment");
  assert.equal(scanText(".env.example", `MY_CLIENT_SECRET=${value}`)[0]?.rule, "credential-assignment");
  assert.deepEqual(scanText(".env.example", "API_KEY=YOUR_REPLACE_ME_KEY"), []);
});
test("mocked Docker smoke verifies exact built image, 200/503/200 and cleans up", async () => {
  const identity = `sha256:${"b".repeat(64)}`;
  const calls = []; let dbRunning = true; let scanned;
  const execute = (_file, args) => {
    calls.push(args);
    if (args[0] === "image" && args[1] === "inspect" && args.includes("--format")) return identity;
    if (args[0] === "port") return "127.0.0.1:43210";
    if (args[0] === "exec" && args.includes("id")) return "10001";
    if (args[0] === "stop") dbRunning = false;
    if (args[0] === "start") dbRunning = true;
    return "";
  };
  const request = async (url) => url.endsWith("design-max-fixture") ? { status: 404 } : {
    status: dbRunning ? 200 : 503,
    json: async () => ({ status: dbRunning ? "ok" : "unavailable", checks: { python: "ok", database: dbRunning ? "ok" : "error" } }),
  };
  assert.equal(await verifyImage({ execute, request, pause: async () => {}, onImage: (id) => { scanned = id; } }), identity);
  assert.equal(scanned, identity);
  assert.ok(calls.some((a) => a[0] === "run" && a.at(-1) === identity));
  assert.equal(calls.filter((a) => a[0] === "rm").length, 2);
  assert.ok(calls.some((a) => a[0] === "image" && a[1] === "rm"));
});
