import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, generateKeyPairSync, randomUUID, X509Certificate } from "node:crypto";
import {
  closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync,
  rmdirSync, unlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createSandboxRequest } from "./config.ts";

const base = "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal";
// DER SHA-256 of the public ONBOARDING Swagger example, not a credential.
// The Integration Sandbox returned this exact shared certificate for Basic auth.
const testCertificate = "a286d287b24fffc052bbe200b10cb3b3eee4e58d21c9d47fe40b94644c757069";
const isWindows = process.platform === "win32";
export const openssl = isWindows ? "C:/Program Files/Git/usr/bin/openssl.exe" : "/usr/bin/openssl";
const config = fileURLToPath(new URL("./sandbox.cnf", import.meta.url));
type Source = Parameters<typeof createSandboxRequest>[0];
type Send = (request: Request) => Promise<Response>;

export class EnrollmentError extends Error {}

function makeDevice(keyPath: string) {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "secp256k1" });
  const key = privateKey.export({ format: "pem", type: "pkcs8" });
  writePrivate(keyPath, key);
  const pem = execFileSync(openssl, ["req", "-new", "-sha256", "-config", config, "-key", keyPath], {
    env: { DEVICE_UUID: randomUUID(), NODE_ENV: "production" }, windowsHide: true, stdio: "pipe",
    timeout: 5000, maxBuffer: 8192,
  });
  return { key, csr: pem.toString("base64") };
}

// Set the ACL before any secret bytes are written. Windows ignores Unix mode bits.
function restrictWindows(path: string, directory: boolean) {
  if (!isWindows) return;
  const options = { windowsHide: true, timeout: 5000, stdio: "pipe" } as const;
  const user = execFileSync("C:/Windows/System32/whoami.exe", ["/user", "/fo", "csv", "/nh"], options);
  const sid = user.toString().match(/S-1-\d+(?:-\d+)+/)?.[0];
  if (!sid) throw new EnrollmentError("Operator identity unavailable.");
  execFileSync("C:/Windows/System32/icacls.exe", [
    path, "/inheritance:r", "/grant:r", "*" + sid + (directory ? ":(OI)(CI)F" : ":F"),
  ], options);
}

export function writePrivate(path: string, value: string | Buffer) {
  const fd = openSync(path, "wx", 0o600);
  try {
    // Protect each file independently of later changes to inherited directory ACLs.
    restrictWindows(path, false);
    writeFileSync(fd, value);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decode(value: unknown): Buffer {
  if (typeof value !== "string" || !value || value.length > 16384) throw new Error();
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw new Error();
  return bytes;
}

function credentials(body: unknown, key: string | Buffer, stage: "compliance" | "issuance") {
  if (!object(body) || body["dispositionMessage"] !== "ISSUED" ||
      (body["errors"] != null && (!Array.isArray(body["errors"]) || body["errors"].length))) throw new Error();
  const id = body["requestID"];
  const token = body["binarySecurityToken"];
  const secret = body["secret"];
  if (!(typeof id === "number" && Number.isSafeInteger(id) && id > 0 ||
        typeof id === "string" && /^[1-9]\d{0,19}$/.test(id)) ||
      typeof token !== "string" || typeof secret !== "string") throw new Error();
  // Both linked examples wrap a Base64 DER certificate in another Base64 layer.
  const der = decode(decode(token).toString("utf8"));
  const cert = new X509Certificate(der);
  const san = cert.subjectAltName?.replaceAll("\\u002c", ",");
  if (!cert.raw.equals(der) || !san?.includes("UID=399999999900003,") ||
      Date.now() < Date.parse(cert.validFrom) || Date.now() > Date.parse(cert.validTo) ||
      decode(secret).length !== 32) throw new Error();
  const published = createHash("sha256").update(der).digest("hex") === testCertificate;
  if (published) {
    if (stage !== "issuance") throw new Error();
  } else if (!cert.checkPrivateKey(createPrivateKey(key)) || !san.includes("title=1000,")) {
    throw new Error();
  }
  return {
    requestID: String(id), binarySecurityToken: token, secret, dispositionMessage: "ISSUED",
    binding: published ? "sandbox-auth-only" : "device-key",
  };
}

export async function readJson(response: Response, limit = 65536): Promise<unknown> {
  if (!response.body) throw new Error();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(value);
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

async function post(send: Send, target: Request, auth: Record<string, string>,
  data: Record<string, string>, key: string | Buffer, stage: "compliance" | "issuance") {
  let status: number | undefined;
  try {
    const response = await send(new Request(target, {
      headers: { "Accept-Version": "V2", Accept: "application/json", "Content-Type": "application/json", ...auth },
      body: JSON.stringify(data), signal: AbortSignal.timeout(30000),
    }));
    status = response.status;
    const body = await readJson(response);
    if (status === 200) return credentials(body, key, stage);
    if (status === 400 && object(body) && Array.isArray(body["errors"])) {
      const codes = body["errors"].map((e: unknown) => object(e) && e["code"]);
      if (stage === "compliance" && codes.includes("Invalid-OTP")) throw new EnrollmentError("OTP refused.");
      if (codes.includes("Invalid-CSR")) throw new EnrollmentError("CSR refused.");
      if (codes.includes("Missing-ComplianceSteps")) throw new EnrollmentError("Compliance steps required.");
    }
  } catch (error) {
    if (error instanceof EnrollmentError) throw error;
    // Never forward transport, parser or certificate diagnostics.
  }
  throw new EnrollmentError(stage + (status ? " HTTP " + status : " transport") + ": unconfirmed; review before retry.");
}

export function preflight(source: Source, flag: string | undefined) {
  if (source["NODE_TLS_REJECT_UNAUTHORIZED"] === "0") throw new EnrollmentError("TLS verification required.");
  return {
    compliance: createSandboxRequest(source, flag, base + "/compliance"),
    issuance: createSandboxRequest(source, flag, base + "/production/csids"),
  };
}

export async function enroll(source: Source, flag: string | undefined, otp: string,
  directory: string, send: Send = fetch) {
  const targets = preflight(source, flag);
  if (!/^\d{6}$/.test(otp)) throw new EnrollmentError("Expected six digits.");
  // Exclusive directory reserves this one device, including across ambiguous failures.
  mkdirSync(directory, { mode: 0o700 });
  restrictWindows(directory, true);
  const keyPath = join(directory, "device.pem");
  const { key, csr } = makeDevice(keyPath);
  const compliance = await post(send, targets.compliance, { OTP: otp }, { csr }, key, "compliance")
    .catch((error: unknown) => {
      if (error instanceof EnrollmentError && error.message === "OTP refused.") {
        unlinkSync(keyPath);
        rmdirSync(directory);
      }
      throw error;
    });
  writePrivate(join(directory, "compliance.json"), JSON.stringify(compliance));
  const basic = Buffer.from(compliance.binarySecurityToken + ":" + compliance.secret).toString("base64");
  const issued = await post(send, targets.issuance, { Authorization: "Basic " + basic },
    { compliance_request_id: compliance.requestID }, key, "issuance");
  return saveIssuance(directory, issued);
}

function verifiedPair(directory: string, response: unknown) {
  if (!lstatSync(directory).isDirectory()) throw new EnrollmentError("Unsafe device location.");
  const key = readLocal(join(directory, "device.pem"));
  const compliance = credentials(JSON.parse(readLocal(join(directory, "compliance.json"))), key, "compliance");
  const issued = credentials(response, key, "issuance");
  if (compliance.binarySecurityToken === issued.binarySecurityToken) {
    throw new EnrollmentError("Issuance returned the compliance certificate.");
  }
  return issued;
}

export function saveIssuance(directory: string, response: unknown) {
  const issued = verifiedPair(directory, response);
  writePrivate(join(directory, "issued.json"), JSON.stringify(issued));
  return issued.binding;
}

export function readLocal(path: string) {
  const file = lstatSync(path);
  if (!file.isFile() || file.nlink !== 1 || file.size > 65536) throw new EnrollmentError("Unsafe local file.");
  return readFileSync(path, "utf8");
}

function readIssued(directory: string) {
  return verifiedPair(directory, JSON.parse(readLocal(join(directory, "issued.json"))));
}

export function sandboxAuthorization(directory: string) {
  const issued = readIssued(directory);
  return "Basic " + Buffer.from(issued.binarySecurityToken + ":" + issued.secret).toString("base64");
}

export function importDevice(directory: string, envPath: string) {
  const issued = readIssued(directory);
  const before = readLocal(envPath);
  let next = before;
  const values = {
    ZATCA_CSID: issued.binarySecurityToken,
    ZATCA_SECRET: issued.secret,
    // Import authentication only. Never pair a shared test certificate with a device key.
    ZATCA_PRIVATE_KEY_BASE64: "",
  };
  const parsed = parseEnv(before);
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp("^" + name + "=[ \\t]*(?:\"\"|'')?[ \\t]*$", "gm");
    if (parsed[name] !== "" || next.match(line)?.length !== 1 ||
        next.match(new RegExp("^[ \\t]*(?:export[ \\t]+)?" + name + "[ \\t]*=", "gm"))?.length !== 1) {
      throw new EnrollmentError("Expected unique blank credential slots.");
    }
    next = next.replace(line, name + "=" + value);
  }
  const result = parseEnv(next);
  if (Object.entries(values).some(([name, value]) => result[name] !== value)) throw new Error();
  const temp = envPath + ".fatoora-" + randomUUID();
  writePrivate(temp, next);
  try {
    if (readLocal(envPath) !== before) throw new EnrollmentError("Environment changed; import cancelled.");
    renameSync(temp, envPath);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}
