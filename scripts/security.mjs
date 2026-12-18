import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, lstatSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { scanRepository } from "./secrets.mjs";

const trivyVersion = "0.77.0";

function command(file, args) {
  const executable = process.platform === "win32" && file === "npm" ? "npm.cmd" : file;
  const windows = process.platform === "win32" && file === "npm";
  const target = windows ? (process.env.ComSpec ?? "cmd.exe") : executable;
  const targetArgs = windows ? ["/d", "/s", "/c", executable, ...args] : args;
  // The audit does not run install scripts, so avoid inheriting npm's script allowlist.
  const env = file === "npm" ? { ...process.env, npm_config_allow_scripts: "" } : process.env;
  const result = spawnSync(target, targetArgs, { encoding: "utf8", env, shell: false, maxBuffer: 32 * 1024 * 1024 });
  if (result.error) throw result.error;
  return result;
}

function requireTool(name) {
  if (name.includes("\\") || name.includes("/")) {
    if (!existsSync(name)) throw new Error("Configured image scanner is unavailable");
    return;
  }
  const result = command(process.platform === "win32" ? "where.exe" : "which", [name]);
  if (result.status !== 0) throw new Error(`${name} scanner is unavailable`);
}

function scanTrackedSecrets() {
  const findings = scanRepository();
  if (findings.length) {
    for (const finding of findings) console.error(`${JSON.stringify(finding.path)}:${finding.line}: ${finding.rule}`);
    throw new Error("Potential source secrets detected");
  }
}

function auditSourceSecrets(scanner) {
  // Scan a disposable copy of Git's source selection, never ignored local env files.
  // The fast scanner also checks changed staged blobs; this adds Trivy's broader rules.
  const directory = mkdtempSync(join(tmpdir(), "golden-source-audit-"));
  try {
    const listing = command("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
    if (listing.status !== 0) throw new Error("Cannot enumerate source for Trivy secret scan");
    for (const path of new Set(listing.stdout.split("\0").filter(Boolean))) {
      const source = resolve(path);
      const target = join(directory, path);
      if (!existsSync(source)) continue;
      if (!lstatSync(source).isFile()) throw new Error("Non-regular Git source cannot be scanned safely");
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
    const result = command(scanner, ["fs", "--scanners", "secret", "--exit-code", "1", "--format", "json", "--no-progress", "--secret-config", "", directory]);
    let report;
    try { report = JSON.parse(result.stdout); } catch { throw new Error("Trivy source scan did not return valid JSON"); }
    if (!report || typeof report !== "object" || !Number.isInteger(report.SchemaVersion) || (report.Results !== undefined && !Array.isArray(report.Results))) throw new Error("Trivy source scan returned invalid report");
    if (result.status !== 0 || report.Results?.some((entry) => entry.Secrets?.length)) throw new Error("Trivy source secret scan failed or reported findings (values withheld)");
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

function auditNode() {
  const result = command("npm", ["audit", "--audit-level=high", "--json"]);
  let report;
  try { report = JSON.parse(result.stdout); } catch { throw new Error("Node dependency audit did not return valid JSON"); }
  if (!report || typeof report !== "object") throw new Error("Node dependency audit returned an invalid report");
  const vulnerabilities = report.metadata?.vulnerabilities;
  if (!vulnerabilities || !Number.isInteger(vulnerabilities.high) || !Number.isInteger(vulnerabilities.critical)) {
    const code = report.error?.code ?? "unknown";
    throw new Error(`Node dependency audit returned incomplete counts (exit ${result.status ?? "unknown"}; ${code})`);
  }
  if (result.status !== 0) {
    throw new Error(`Node dependency audit failed (exit ${result.status ?? "unknown"})`);
  }
  if (vulnerabilities.high > 0 || vulnerabilities.critical > 0) {
    throw new Error("Node dependency audit reported high or critical advisories");
  }
}

function auditPython() {
  const directory = mkdtempSync(join(tmpdir(), "golden-python-audit-"));
  const requirements = join(directory, "requirements.txt");
  try {
    const exported = command("uv", [
      "export", "--project", "python-workers", "--locked", "--all-groups",
      "--no-emit-project", "--format", "requirements.txt", "--output-file", requirements,
    ]);
    if (exported.status !== 0 || !existsSync(requirements) || statSync(requirements).size === 0) {
      throw new Error("Python lock export failed");
    }

    const result = command("uv", [
      "run", "--project", "python-workers", "--locked", "--group", "audit", "pip-audit", "--strict",
      "--requirement", requirements, "--format", "json",
    ]);
    let report;
    try { report = JSON.parse(result.stdout); } catch { throw new Error("Python dependency audit did not return valid JSON"); }
    if (!report || typeof report !== "object" || !Array.isArray(report.dependencies)) {
      throw new Error("Python dependency audit returned an invalid report");
    }
    const invalidDependency = report.dependencies.some(
      (dependency) => !dependency || typeof dependency !== "object" || !Array.isArray(dependency.vulns),
    );
    if (invalidDependency) throw new Error("Python dependency audit returned an invalid report");
    const findings = report.dependencies.some((dependency) => dependency.vulns.length > 0);
    if (result.status !== 0 || findings) throw new Error("Python dependency audit reported advisories or failed");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function configuredScanner() {
  const scanner = process.env.IMAGE_SCANNER ?? "trivy";
  requireTool(scanner);
  const version = command(scanner, ["--version"]);
  if (version.status !== 0 || !version.stdout.split(/\r?\n/).includes(`Version: ${trivyVersion}`)) throw new Error(`Trivy ${trivyVersion} is unavailable`);
  return scanner;
}

function auditImage(scanner, image) {
  // Explicit content-addressed identity, not a mutable tag left by another run.
  if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw new Error("Security scan requires the exact locally built image ID");
  const result = command(scanner, ["image", "--image-src", "docker", "--scanners", "vuln,secret", "--exit-code", "1", "--severity", "HIGH,CRITICAL", "--format", "json", "--no-progress", image]);
  let report;
  try { report = JSON.parse(result.stdout); } catch { throw new Error("Trivy image scan did not return valid JSON"); }
  if (!report || typeof report !== "object" || !Number.isInteger(report.SchemaVersion) || (report.Results !== undefined && !Array.isArray(report.Results))) throw new Error("Trivy image scan returned invalid report");
  if (result.status !== 0 || report.Results?.some((entry) => entry.Vulnerabilities?.some((v) => ["HIGH", "CRITICAL"].includes(v.Severity)) || entry.Secrets?.length)) throw new Error("Image scan reported findings or failed (values withheld)");
}

try {
  if (process.argv.length !== 4 || process.argv[2] !== "--image" || !/^sha256:[a-f0-9]{64}$/.test(process.argv[3])) throw new Error("Use npm run verify -- release, or npm run security -- --image sha256:<built-image-id>");
  scanTrackedSecrets();
  const scanner = configuredScanner();
  auditSourceSecrets(scanner);
  auditNode();
  auditPython();
  auditImage(scanner, process.argv[3]);
  console.log("Security checks passed for exact image identity.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Security check failed");
  process.exitCode = 1;
}
