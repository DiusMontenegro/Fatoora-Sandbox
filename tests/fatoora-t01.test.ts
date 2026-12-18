import { describe, expect, it } from "vitest";
import { createSandboxRequest } from "../src/server/fatoora/config";

const base = "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal";
const clearance = base + "/invoices/clearance/single";
const optIn = "--live-sandbox";

describe("T01 sandbox policy", () => {
  it.each(["/compliance", "/compliance/invoices", "/production/csids", "/invoices/clearance/single"])(
    "prepares only the pinned sandbox target %s without following redirects",
    (path) => {
      const request = createSandboxRequest({}, optIn, base + path);
      expect(request.url).toBe(base + path);
      expect(request.method).toBe("POST");
      expect(request.redirect).toBe("error");
      expect(request.credentials).toBe("omit");
      expect(request.headers.has("authorization")).toBe(false);
    },
  );

  it.each([
    clearance.replace("https:", "http:"),
    clearance.replace("developer-portal", "core"),
    clearance.replace("developer-portal", "simulation"),
    clearance.replace("zatca.gov.sa", "zatca.gov.sa.example.test"),
    clearance.replace("https://", "https://synthetic-user@"),
    clearance.replace(".gov.sa/", ".gov.sa:443/"),
    base + "/invoices/reporting/single",
    base + "/../developer-portal/compliance",
    clearance + "/",
    clearance + "?example=synthetic-marker",
    clearance + "#synthetic-marker",
    clearance + "\n",
  ])("rejects non-exact targets with a fixed error", (target) => {
    expect(() => createSandboxRequest({}, optIn, target))
      .toThrow(/^Unsupported sandbox endpoint\.$/);
  });

  it("requires an explicit command opt-in and gives offline mode priority", () => {
    expect(() => createSandboxRequest({}, undefined, clearance)).toThrow("explicit --live-sandbox");
    expect(() => createSandboxRequest({ FATOORA_OFFLINE: "1" }, optIn, clearance)).toThrow("offline");
    expect(() => createSandboxRequest({ FATOORA_OFFLINE: "typo" }, optIn, clearance)).toThrow("offline");
    expect(createSandboxRequest({ FATOORA_OFFLINE: "0" }, optIn, clearance).url).toBe(clearance);
  });

  it.each(["ZATCA_CSID", "ZATCA_SECRET", "ZATCA_PRIVATE_KEY_BASE64"])(
    "refuses unverified %s regardless of a claimed sandbox source and recovers after removal",
    (key) => {
      const env = { [key]: "synthetic-marker", ZATCA_CREDENTIAL_SOURCE: "sandbox" };
      expect(() => createSandboxRequest(env, optIn, clearance))
        .toThrow(/^Sandbox credentials cannot be loaded from the environment\.$/);
      const cleanEnv = { ...env, [key]: "  " };
      expect(createSandboxRequest(cleanEnv, optIn, clearance).headers.has("authorization")).toBe(false);
    },
  );
});
