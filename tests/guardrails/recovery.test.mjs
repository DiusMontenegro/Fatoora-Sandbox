import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkWorkflow } from "../../scripts/traceability.mjs";
import { appendEvent, stopReasons } from "../../scripts/recovery-journal.mjs";
import { recordGateOutcome } from "../../scripts/verify.mjs";

function fixture(t, { beforeEnrollment } = {}) {
  const root = mkdtempSync(join(tmpdir(), "apex-recovery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const put = (name, text) => writeFileSync(join(root, name), text);
  const status = state => put("STATUS.md", `| T01 | ${state} | fixture evidence |\n`);
  const cli = (...args) => spawnSync(process.execPath, [resolve("scripts/recovery.mjs"), ...args], { cwd: root, encoding: "utf8" });
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  git("init", "-q"); git("config", "user.name", "Fixture"); git("config", "user.email", "fixture@example.invalid");
  mkdirSync(join(root, ".github"));
  const enroll = input => spawnSync(process.execPath, [resolve("scripts/recovery.mjs"), "enroll"],
    { cwd: root, input, encoding: "utf8" });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  beforeEnrollment?.({ root, git, enroll, pem, privateKey });
  assert.equal(enroll(pem).status, 0);
  const doc = Array.from({ length: 9 }, (_, i) => `## ${i + 1}. Section\n${i ? "" : "T01 PRD-01-001"}`).join("\n");
  put("PRD.md", doc); put("ARCHITECTURE.md", doc); status("IN PROGRESS");
  put(".github/design-max.activation.json", JSON.stringify({ version: 1, mode: "backend-only", rationale: "No client UI" }));
  put(".github/traceability.json", JSON.stringify({ version: 1, requirements: ["PRD-01-001"], tickets: [
    { id: "T01", requirements: ["PRD-01-001"], dependsOn: [], tests: [], visual: false, manualOnlyReason: "Approved manual check" },
  ] }));
  git("add", "."); git("commit", "-qm", "approved plan");
  const run = (...args) => { const r = cli(...args); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const deny = (...args) => { const r = cli(...args); assert.notEqual(r.status, 0); return r.stderr; };
  return { root, git, run, deny, status, privateKey, put };
}

test("enrollment rejects non-public, mixed, malformed and unsupported material before writing", t => {
  fixture(t, { beforeEnrollment({ root, git, enroll, pem, privateKey }) {
    const secret = privateKey.export({ type: "pkcs8", format: "pem" });
    const encrypted = privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "fixture" });
    const unsupported = generateKeyPairSync("x25519").publicKey.export({ type: "spki", format: "pem" });
    const invalid = [secret, encrypted, pem + secret, secret + pem, pem + pem, "", "malformed", unsupported,
      pem.replace(/\n[A-Za-z0-9+/=]+\n/, "\nAAAA\n"), pem + "unexpected"];
    for (const input of invalid) {
      const result = enroll(input);
      assert.equal(result.status, 1);
      assert.ok(result.stdout === "" && result.stderr.trim() === "Expected one public-only Ed25519 SPKI PEM; no key enrolled.");
      assert.equal(existsSync(join(root, ".github/recovery-approver.pem")), false);
    }
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(git("for-each-ref"), "");
  } });
});

test("fresh processes share the two-attempt budget; only incident-bound human approval reopens it", t => {
  const { root, git, run, deny, status, privateKey } = fixture(t);
  run("execute", "T01");
  recordGateOutcome(checkWorkflow(root), "release", false, "image");
  deny("execute", "T01"); deny("open", "T01", "renamed");
  deny("repair", "T02", "new-diagnosis");
  for (const attempts of [1, 2]) {
    assert.equal(JSON.parse(run("repair", "T01", "new-diagnosis")).attempts, attempts);
    deny("repair", "T01", "new-diagnosis");
    recordGateOutcome(checkWorkflow(root), "local", true);
    assert.equal(JSON.parse(run("status", "T01")).phase, "repairing", "Local cannot resolve a Release failure");
    recordGateOutcome(checkWorkflow(root), "release", false);
  }
  deny("repair", "0", "new-diagnosis"); deny("repair", "T01", "new-diagnosis");
  assert.throws(() => checkWorkflow(root), /blocks execution/);
  for (const state of ["DONE", "NOT STARTED"]) {
    status(state); assert.throws(() => checkWorkflow(root), /cannot reset/);
  }
  status("BLOCKED");
  const challenge = run("challenge", "T01");
  const signature = key => sign(null, Buffer.from(challenge), key).toString("base64");
  deny("reopen", "T01", signature(generateKeyPairSync("ed25519").privateKey));
  run("reopen", "T01", signature(privateKey)); deny("reopen", "T01", signature(privateKey));
  status("IN PROGRESS"); run("repair", "T01", "new-diagnosis");
  assert.match(deny("repair", "T01", "approval"), /ESCALATE/);
  deny("reopen", "T01", signature(privateKey));
  const approved = sign(null, Buffer.from(run("challenge", "T01")), privateKey).toString("base64");
  run("reopen", "T01", approved); run("repair", "T01", "new-diagnosis");
  recordGateOutcome(checkWorkflow(root), "release", true);
  status("DONE"); assert.equal(checkWorkflow(root, { release: true }).plan.tickets, 1);
  assert.equal(git("diff", "--cached", "--name-only"), "");
});

test("journal rejects stale writes, missing trust material, malformed history and missing history", t => {
  const { root, git, run, deny, put, privateKey } = fixture(t);
  const snapshot = checkWorkflow(root).journal;
  run("open", "T01", "fixture-check");
  const branch = git("branch", "--show-current");
  git("switch", "-q", "-c", "stale-session", snapshot.head);
  assert.throws(() => checkWorkflow(root), /history missing/);
  git("switch", "-q", branch);
  assert.throws(() => appendEvent(snapshot, "T01", "open", "targeted:other")); // CAS
  put(".github/recovery-approver.pem", "invalid");
  deny("repair", "T01", "new-diagnosis");
  git("restore", ".github/recovery-approver.pem");
  for (const reason of stopReasons) {
    const state = JSON.parse(run("status", "T01"));
    assert.equal(state.phase, "waiting");
    assert.match(deny("repair", "T01", reason), /ESCALATE/);
    const challenge = run("challenge", "T01");
    // Undoing source-file edits would not remove this stopped event.
    assert.ok(challenge.endsWith(git("rev-parse", "HEAD")));
    run("reopen", "T01", sign(null, Buffer.from(challenge), privateKey).toString("base64"));
  }
  git("commit", "--allow-empty", "-qm", "APEX-Recovery-v1 {invalid");
  assert.throws(() => checkWorkflow(root));
  const shallow = mkdtempSync(join(tmpdir(), "apex-shallow-"));
  t.after(() => rmSync(shallow, { recursive: true, force: true }));
  execFileSync("git", ["clone", "-q", "--depth=1", "--no-local", root, shallow]);
  assert.throws(() => checkWorkflow(shallow), /full history/);
});

test("real verifier failure consumes each reserved attempt and blocks the next invocation", t => {
  const { root, run, deny } = fixture(t);
  const gate = () => spawnSync(process.execPath, [resolve("scripts/verify.mjs"), "fast"], { cwd: root, encoding: "utf8" });
  // No verifier scripts are installed in the disposable client: the first real
  // subprocess fails. No production file, check command or threshold is modified.
  assert.notEqual(gate().status, 0);
  assert.equal(JSON.parse(run("status", "T01")).failure, "check-secrets.mjs");
  for (const attempts of [1, 2]) {
    run("repair", "T01", "new-diagnosis");
    assert.notEqual(gate().status, 0);
    assert.equal(JSON.parse(run("status", "T01")).attempts, attempts);
  }
  assert.match(gate().stderr, /blocks execution/);
  deny("repair", "0", "new-diagnosis");
});
