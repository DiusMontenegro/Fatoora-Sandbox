import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const rules = [
  ["private-key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g],
  ["aws-access-key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
  ["gitlab-token", /\bglpat-[A-Za-z0-9_-]{20,}\b/g],
  ["slack-token", /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  ["stripe-secret", /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g],
  ["openai-compatible-key", /\bsk-(?:proj-|or-v1-|ant-api\d+-)?[A-Za-z0-9_-]{24,}\b/g],
  ["google-api-key", /\bAIza[A-Za-z0-9_-]{35}\b/g],
  ["sendgrid-key", /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{30,}\b/g],
  ["npm-token", /\bnpm_[A-Za-z0-9]{30,}\b/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{12,}\b/g],
  ["credential-assignment", /(?:^|[\s"'`])(?:(?:[A-Z][A-Z0-9_]*_)?(?:API_KEY|ACCESS_TOKEN|SECRET_KEY|CLIENT_SECRET|PASSWORD|AUTH_TOKEN|PRIVATE_KEY|TOKEN|SECRET))\s*[=:]\s*["']?([A-Za-z0-9_./+\-=]{16,})/gm],
  ["database-uri", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis(?:s)?):\/\/[^\s"'`<>/:@]+:[^\s"'`<>@]+@[^\s"'`<>]+/gi],
];

const placeholder = /^(?:YOUR_[A-Z0-9_]+|REPLACE_[A-Z0-9_]+|CHANGE_ME|EXAMPLE_[A-Z0-9_]+|PLACEHOLDER_[A-Z0-9_]+|<[^>]+>)$/i;
function knownFixture(path, rule, match) {
  if (rule === "credential-assignment" && placeholder.test(match[1] ?? "")) return true;
  if (rule !== "database-uri") return false;
  // Only exact deliberately public synthetic credentials, not all example or test files.
  const value = match[0];
  if (/^postgresql:\/\/USER:PASSWORD@ENDPOINT-pooler\.REGION\.aws\.neon\.tech\/DB(?:\?sslmode=verify-full)?$/i.test(value)) return true;
  if (/^postgresql:\/\/app:app@(?:127\.0\.0\.1|localhost|db):5432\/app$/.test(value)) return true;
  if (path === "tests/env.test.ts") {
    return /^postgresql:\/\/(?:user:p%40ss@ep-example-pooler\.region\.aws\.neon\.tech\/client|app:app@(?:db\.example\.com:5433\/app|localhost\/app\?host=db\.example\.com|%2Ftmp\/app\?sslmode=verify-full|\$\{host\}:5432\/app)|other:app@db:5432\/app)$/.test(value);
  }
  return false;
}
export function scanText(path, text) {
  const findings = [];
  for (const [rule, pattern] of rules) {
    for (const match of text.matchAll(pattern)) {
      if (knownFixture(path, rule, match)) continue;
      findings.push({ path, line: text.slice(0, match.index).split("\n").length, rule });
    }
  }
  return findings;
}
function git(args, cwd, binary = false) {
  const result = spawnSync("git", args, { cwd, maxBuffer: 32 * 1024 * 1024, ...(binary ? {} : { encoding: "utf8" }) });
  if (result.error || result.status !== 0) throw new Error(`Git secret-scan command failed: ${args[0]}`);
  return result.stdout;
}
const nulList = (value) => value.split("\0").filter(Boolean);
function inspectBuffer(path, bytes) {
  if (/\.(?:p12|pfx|jks|keystore|kdbx)$/i.test(path) || /(?:^|\/)(?:id_rsa|id_ed25519|id_ecdsa|credentials\.json|service-account\.json)$/i.test(path)) return [{ path, line: 1, rule: "credential-file" }];
  if (bytes.includes(0)) return []; // binary assets: deeper Trivy scan at release
  return scanText(path, bytes.toString("utf8"));
}
export function scanRepository(cwd = process.cwd()) {
  const root = git(["rev-parse", "--show-toplevel"], cwd).trim();
  const files = [...new Set(nulList(git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], root)))];
  const staged = nulList(git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], root));
  const findings = [];
  for (const path of files) {
    const absolute = resolve(root, path);
    let stat;
    try { stat = lstatSync(absolute); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
    if (!stat.isFile()) throw new Error(`Secret scan cannot safely inspect non-regular path: ${path}`);
    // Bound memory usage: large binary assets are checked in the release scanner.
    if (stat.size > 16 * 1024 * 1024) {
      if (/\.(?:png|jpe?g|webp|avif|gif|mp4|webm|woff2?|pdf)$/i.test(path)) continue;
      throw new Error(`Secret scan cannot safely inspect oversized source file: ${path}`);
    }
    findings.push(...inspectBuffer(path, readFileSync(absolute)));
  }
  // Catch a secret staged earlier then removed from the worktree.
  for (const path of staged) findings.push(...inspectBuffer(path, git(["show", `:${path}`], root, true)).map((finding) => ({ ...finding, path: `${path} (index)` })));
  return findings;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const findings = scanRepository();
    if (findings.length) {
      for (const { path, line, rule } of findings) console.error(`${JSON.stringify(path)}:${line}: ${rule}`);
      throw new Error("Potential secrets detected; investigate without printing values");
    }
    console.log("Working-tree and staged secret checks passed (pattern-based, not exhaustive).");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
