import { Client } from "pg";
import { describe, expect, it, vi } from "vitest";

import { parseEnv } from "../src/env";

const valid = { DATABASE_URL: "postgresql://app:app@localhost:5432/app", NODE_ENV: "test" };

describe("runtime environment", () => {
  it("defaults to the Render port and accepts explicit settings", () => {
    expect(parseEnv(valid)).toMatchObject({ ...valid, PORT: 10000 });
    expect(parseEnv({ ...valid, NODE_ENV: "production", PORT: "443" }).PORT).toBe(443);
  });

  it.each(["", "0", "65536", "-1", "4200ms", "2.5"])("rejects port %j", (port) => {
    expect(() => parseEnv({ ...valid, PORT: port })).toThrow("PORT");
  });

  it.each([undefined, "prod"])("rejects NODE_ENV %j", (nodeEnv) => {
    expect(() => parseEnv({ ...valid, NODE_ENV: nodeEnv })).toThrow("NODE_ENV");
  });

  it.each([undefined, "invalid", "https://localhost/app", "postgres:///app", "postgres://localhost/"])(
    "rejects invalid DATABASE_URL %j",
    (url) => {
      expect(() => parseEnv({ ...valid, DATABASE_URL: url })).toThrow("DATABASE_URL");
    },
  );
});

const neon = "postgresql://user:p%40ss@ep-example-pooler.region.aws.neon.tech/client";
const production = { NODE_ENV: "production" };

describe("effective PostgreSQL connection policy", () => {
  it("passes explicit certificate and hostname verification to pg", () => {
    vi.stubEnv("PGSSLMODE", "no-verify");
    try {
      const client = new Client(parseEnv({
        ...production, DATABASE_URL: neon + "?sslmode=verify-full",
      }).database);
      expect(client.host).toBe("ep-example-pooler.region.aws.neon.tech");
      expect(client.port).toBe(5432);
      expect(client.database).toBe("client");
      expect(client.password).toBe("p@ss");
      expect(client.ssl).toEqual({ rejectUnauthorized: true });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ["127.0.0.1", "127.0.0.1"],
    ["localhost", "localhost"],
    ["[::1]", "::1"],
    ["db", "db"],
  ])("preserves the disposable %s connection in production images", (host, expected) => {
    const client = new Client(parseEnv({
      ...production, DATABASE_URL: `postgresql://app:app@${host}:5432/app`,
    }).database);
    expect(client.host).toBe(expected);
    expect(client.ssl).toBe(false);
  });

  it("requires verified TLS for non-Neon remote databases too", () => {
    const base = "postgresql://app:app@db.example.com:5433/app";
    expect(() => parseEnv({ ...production, DATABASE_URL: base })).toThrow("verify-full");
    const client = new Client(parseEnv({
      ...production, DATABASE_URL: base + "?sslmode=verify-full",
    }).database);
    expect(client.port).toBe(5433);
    expect(client.ssl).toEqual({ rejectUnauthorized: true });
  });

  it.each([
    ["direct Neon", neon.replace("-pooler", "") + "?sslmode=verify-full"],
    ["direct Neon with mixed case and trailing dot", neon.replace("-pooler", "")
      .replace("neon.tech", "NEON.TECH.") + "?sslmode=verify-full"],
    ["missing TLS", neon],
    ["disabled TLS", neon + "?sslmode=disable"],
    ["unverified TLS", neon + "?sslmode=no-verify"],
    ["weak TLS", neon + "?sslmode=require"],
    ["certificate only", neon + "?sslmode=verify-ca"],
    ["duplicate TLS", neon + "?sslmode=verify-full&ssl%6dode=disable"],
    ["SSL override", neon + "?sslmode=verify-full&ssl=no-verify"],
    ["CA override", neon + "?sslmode=verify-full&sslrootcert=local.pem"],
    ["host override", "postgresql://app:app@localhost/app?host=db.example.com"],
    ["socket host", "postgresql://app:app@%2Ftmp/app?sslmode=verify-full"],
    ["non-fixture Docker URL", "postgresql://other:app@db:5432/app"],
    ["invalid password encoding", neon.replace("p%40ss", "%ZZ") + "?sslmode=verify-full"],
  ])("rejects %s without exposing the connection string", (_case, databaseUrl) => {
    expect(() => parseEnv({ ...production, DATABASE_URL: databaseUrl }))
      .toThrow(/^DATABASE_URL [a-z0-9=.-]+(?: [a-z0-9=.-]+)*\.$/i);
  });
});
