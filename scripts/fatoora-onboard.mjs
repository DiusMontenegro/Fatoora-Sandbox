import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { EnrollmentError, enroll, importDevice, preflight, readLocal } from "../src/server/fatoora/onboarding.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = join(homedir(), ".fatoora-sandbox");
const envPath = join(root, ".env");

async function privateOtp() {
  const input = process.stdin;
  const interactive = input.isTTY;
  if (interactive) {
    process.stderr.write("Integration Sandbox dummy OTP (hidden): ");
    input.setRawMode(true);
  }
  let otp = "";
  try {
    for await (const chunk of input.iterator({ destroyOnReturn: false })) {
      for (const byte of chunk) {
        if (byte === 13 || byte === 10) return otp;
        if (byte === 8 || byte === 127) otp = otp.slice(0, -1);
        else if (byte >= 48 && byte <= 57 && otp.length < 6) otp += String.fromCharCode(byte);
        else throw new EnrollmentError("Invalid or cancelled input.");
      }
    }
    return otp;
  } finally {
    if (interactive) {
      input.setRawMode(false);
      process.stderr.write("\n");
    }
    input.pause();
  }
}

async function main() {
  const flag = process.argv[2];
  if (process.argv.length !== 3 || !["--live-sandbox", "--import"].includes(flag)) {
    throw new EnrollmentError("Choose --live-sandbox or local --import.");
  }
  if (realpathSync(".") !== realpathSync(root)) throw new EnrollmentError("Run from the repository root.");
  const local = parseEnv(readLocal(envPath));
  if (flag === "--import") {
    execFileSync("git", ["check-ignore", "--quiet", ".env"], { stdio: "ignore", windowsHide: true });
    importDevice(directory, envPath);
    console.log("Local import complete; no network request.");
    return;
  }
  // Never let one source mask the other's offline flag or existing credentials.
  preflight(local, flag);
  preflight(process.env, flag);
  if (existsSync(directory)) throw new EnrollmentError("Device already reserved; review local state.");
  const binding = await enroll(process.env, flag, await privateOtp(), directory);
  console.log("Integration Sandbox: compliance and issuance HTTP 200 ISSUED; issuance:", binding);
}

main().catch((error) => {
  console.error(error instanceof EnrollmentError ? error.message : "Onboarding stopped. Check policy, local files and permissions.");
  process.exitCode = 1;
});
