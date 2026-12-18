import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, expect, it, vi } from "vitest";
import { enroll, importDevice, openssl, saveIssuance } from "../src/server/fatoora/onboarding";

const flag = "--live-sandbox";
const otp = "000000"; // supplied only to offline fakes
const base = "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal";
const directories: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "t02-"));
  directories.push(root);
  return { dir: join(root, "device"), env: join(root, ".env") };
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("rejects malformed OTP before generating or sending anything", async () => {
  const send = vi.fn();
  await expect(enroll({}, "--live-sandbox", "short", "unused", send)).rejects.toThrow("six digits");
  expect(send).not.toHaveBeenCalled();
});

it.each([
  [{ FATOORA_OFFLINE: "1" }, flag], [{}, undefined], [{ ZATCA_SECRET: "existing" }, flag],
  [{ NODE_TLS_REJECT_UNAUTHORIZED: "0" }, flag],
] as const)("fails closed before reserving a device (%#)", async (source, option) => {
  const { dir } = fixture();
  const send = vi.fn();
  await expect(enroll(source, option, otp, dir, send)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  expect(existsSync(dir)).toBe(false);
});

it("refuses a bad OTP without issuance, echoes or a stuck reservation", async () => {
  const { dir } = fixture();
  const send = vi.fn(async () => Response.json({ errors: [{ code: "Invalid-OTP", message: "sensitive" }] }, { status: 400 }));
  await expect(enroll({}, flag, otp, dir, send)).rejects.toThrow(/^OTP refused\.$/);
  expect(send).toHaveBeenCalledTimes(1);
  expect(existsSync(dir)).toBe(false);
});

it.each([
  () => new Response("sensitive", { status: 302 }),
  () => new Response("sensitive", { status: 503 }),
  () => new Response("sensitive"),
  () => new Response("x".repeat(65537)),
  () => Response.json({ dispositionMessage: "ISSUED", requestID: 1, binarySecurityToken: "bad", secret: "bad" }),
  () => { throw new Error("sensitive"); },
])("redacts failures and prevents blind retries (%#)", async (reply) => {
  const { dir } = fixture();
  const send = vi.fn(async () => reply());
  await expect(enroll({}, flag, otp, dir, send)).rejects.toThrow(/^compliance (HTTP \d+|transport): unconfirmed; review before retry\.$/);
  await expect(enroll({}, flag, otp, dir, send)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
  expect(existsSync(join(dir, "issued.json"))).toBe(false);
});

function syntheticCertificate(dir: string, pem: Buffer, serial = "1") {
  const der = execFileSync(openssl, ["x509", "-req", "-signkey", join(dir, "device.pem"),
    "-copy_extensions", "copy", "-set_serial", serial, "-outform", "DER", "-days", "1"], { input: pem, stdio: "pipe" });
  return {
    requestID: 1234567890123, dispositionMessage: "ISSUED",
    binarySecurityToken: Buffer.from(der.toString("base64")).toString("base64"),
    secret: randomBytes(32).toString("base64"),
  };
}

async function readCsr(request: Request) {
  const body: unknown = await request.json();
  if (!body || typeof body !== "object" || !("csr" in body) || typeof body.csr !== "string") throw new Error();
  return Buffer.from(body.csr, "base64");
}

it("preserves partial state and refuses import when issuance requires compliance steps", async () => {
  const { dir, env } = fixture();
  const send = vi.fn(async (request: Request) => {
    if (request.url === base + "/compliance") return Response.json(syntheticCertificate(dir, await readCsr(request)));
    return Response.json({ errors: [{ code: "Missing-ComplianceSteps" }] }, { status: 400 });
  });
  await expect(enroll({}, flag, otp, dir, send)).rejects.toThrow("Compliance steps required.");
  expect(send).toHaveBeenCalledTimes(2);
  expect(existsSync(join(dir, "compliance.json"))).toBe(true);
  const previous = JSON.parse(readFileSync(join(dir, "compliance.json"), "utf8"));
  expect(() => saveIssuance(dir, previous)).toThrow("compliance certificate");
  expect(() => saveIssuance(dir, { ...previous, secret: "invalid" })).toThrow();
  expect(() => saveIssuance(dir, { ...previous, dispositionMessage: "FAILED" })).toThrow();
  expect(() => importDevice(dir, env)).toThrow();
  expect(existsSync(env)).toBe(false);
});

it("rejects an unrelated certificate even with the same synthetic VAT and profile", async () => {
  const first = fixture();
  const second = fixture();
  let foreign: unknown;
  await expect(enroll({}, flag, otp, first.dir, async request => {
    foreign = syntheticCertificate(first.dir, await readCsr(request));
    return Response.json({ errors: [{ code: "Invalid-OTP" }] }, { status: 400 });
  })).rejects.toThrow("OTP refused");
  await expect(enroll({}, flag, otp, second.dir, async request => {
    if (request.url === base + "/compliance") {
      return Response.json(syntheticCertificate(second.dir, await readCsr(request)));
    }
    return Response.json(foreign);
  })).rejects.toThrow("issuance HTTP 200: unconfirmed");
  expect(existsSync(join(second.dir, "issued.json"))).toBe(false);
});

it("verifies the signed standard-only CSR, V2 exchange, exclusive storage and blank-only import", async () => {
  const { dir, env } = fixture();
  const requests: Request[] = [];
  let expectedAuth = "";
  let details = "";
  let matches = false;
  let issued: unknown;
  const send = async (request: Request) => {
    requests.push(request);
    if (requests.length === 1) {
      const pem = await readCsr(request);
      details = execFileSync(openssl, ["req", "-noout", "-verify", "-text"],
        { input: pem, stdio: "pipe" }).toString();
      const compliance = syntheticCertificate(dir, pem);
      issued = syntheticCertificate(dir, pem, "2");
      expectedAuth = "Basic " + Buffer.from(compliance.binarySecurityToken + ":" + compliance.secret).toString("base64");
      return Response.json(compliance);
    }
    matches = request.headers.get("authorization") === expectedAuth;
    return Response.json(issued);
  };
  expect(await enroll({}, flag, otp, dir, send)).toBe("device-key");
  expect(requests.map(r => r.url)).toEqual([base + "/compliance", base + "/production/csids"]);
  for (const request of requests) {
    expect(request.method).toBe("POST");
    expect(request.redirect).toBe("error");
    expect(request.credentials).toBe("omit");
    expect(request.headers.get("Accept-Version")).toBe("V2");
  }
  expect(requests[0]?.headers.has("Authorization")).toBe(false);
  expect(requests[0]?.headers.get("OTP") === otp).toBe(true);
  expect(requests[1]?.headers.has("OTP")).toBe(false);
  expect(matches).toBe(true);
  expect(await requests[1]?.json()).toEqual({ compliance_request_id: "1234567890123" });
  for (const field of ["secp256k1", "ecdsa-with-SHA256", "ZATCA-Code-Signing", "UID=399999999900003",
    "title=1000", "SN=1-TST|2-TST|3-", "registeredAddress=RRRD2929", "businessCategory=Supply activities"]) {
    expect(details.includes(field)).toBe(true);
  }
  if (process.platform !== "win32") expect(statSync(dir).mode & 0o077).toBe(0);
  const blank = 'OTHER=untouched\r\nZATCA_CSID=\r\nZATCA_SECRET=""\r\nZATCA_PRIVATE_KEY_BASE64=\r\n';
  writeFileSync(env, blank + "ZATCA_SECRET=existing\n");
  expect(() => importDevice(dir, env)).toThrow("blank");
  writeFileSync(env, blank);
  importDevice(dir, env);
  const imported = readFileSync(env, "utf8");
  const result = parseEnv(imported);
  expect(result["OTHER"]).toBe("untouched");
  expect(Boolean(result["ZATCA_CSID"] && result["ZATCA_SECRET"])).toBe(true);
  expect(result["ZATCA_PRIVATE_KEY_BASE64"] === "").toBe(true);
  await expect(enroll({}, flag, otp, dir, send)).rejects.toThrow();
  expect(requests).toHaveLength(2);
  expect(() => importDevice(dir, env)).toThrow("blank");
  expect(readFileSync(env, "utf8") === imported).toBe(true);
});
