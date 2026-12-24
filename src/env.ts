import { isIP } from "node:net";
import type { ClientConfig } from "pg";
import { validSecret } from "./domain/ingress.ts";

type EnvSource = Readonly<Record<string, string | undefined>>;

export function deploymentPolicy(source: EnvSource) {
  if (!["RENDER", "RENDER_SERVICE_ID", "RENDER_EXTERNAL_HOSTNAME", "FATOORA_REQUIRE_INGRESS"]
    .some(key => source[key] !== undefined)) return "local";
  return source["FATOORA_REQUIRE_INGRESS"] === "1" && source["FATOORA_OFFLINE"] === "1" &&
    source["FATOORA_ENABLE_GENERATION"] === "0" && validSecret(source["FATOORA_INGRESS_SECRET"])
    ? "protected" : "invalid";
}

export function parseSandboxEnv(source: EnvSource) {
  const offline = source["FATOORA_OFFLINE"];
  return {
    offline: offline !== undefined && offline !== "0",
    generationEnabled: source["FATOORA_ENABLE_GENERATION"] === "1",
    hasUnverifiedCredentials: ["ZATCA_CSID", "ZATCA_SECRET", "ZATCA_PRIVATE_KEY_BASE64"]
      .some((key) => Boolean(source[key]?.trim())),
  };
}

export interface AppEnv {
  readonly DATABASE_URL: string;
  readonly database: ClientConfig;
  readonly NODE_ENV: "development" | "test" | "production";
  readonly PORT: number;
}

function parseDatabaseUrl(databaseUrl: string): ClientConfig {
  const url = databaseUrl ? URL.parse(databaseUrl) : null;
  if (
    !databaseUrl ||
    databaseUrl !== databaseUrl.trim() ||
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname.length < 2 ||
    url.port === "0" ||
    url.hash
  ) {
    // Never include the input (or a URL parser error) in this message.
    throw new Error("DATABASE_URL must be a PostgreSQL URL with a host and database name.");
  }

  const host = url.hostname.toLowerCase().replace(/^\[(.+)\]$/, "$1").replace(/\.$/, "");
  const ipVersion = isIP(host);
  if (!ipVersion && !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(host)) {
    throw new Error("DATABASE_URL must specify a DNS hostname or IP address.");
  }
  if (host.endsWith(".neon.tech") && !host.split(".")[0]?.endsWith("-pooler")) {
    throw new Error("DATABASE_URL must use the pooled Neon endpoint.");
  }

  const ssl = databaseTls(url, host, ipVersion, databaseUrl);
  try {
    // Pass structured fields to pg; query parameters must not override them.
    return {
      host, port: Number(url.port || 5432), ssl, sslnegotiation: "postgres",
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)),
      enableChannelBinding: Boolean(ssl),
    };
  } catch {
    throw new Error("DATABASE_URL contains invalid percent encoding.");
  }
}

function databaseTls(url: URL, host: string, ipVersion: number, databaseUrl: string) {
  const modes = url.searchParams.getAll("sslmode");
  if (modes.length > 1 || [...url.searchParams.keys()].some((key) => key !== "sslmode")) {
    throw new Error("DATABASE_URL only supports one sslmode parameter and no other query options.");
  }
  if (modes[0] === "verify-full") return { rejectUnauthorized: true };

  const loopback = host === "localhost" || host === "::1"
    || (ipVersion === 4 && host.startsWith("127."));
  const disposableDocker = databaseUrl === "postgresql://app:app@db:5432/app";
  if ((loopback || disposableDocker) && (modes[0] === undefined || modes[0] === "disable")) {
    return false;
  }
  throw new Error("DATABASE_URL requires sslmode=verify-full for remote PostgreSQL.");
}

export function parseEnv(source: EnvSource): AppEnv {
  const nodeEnv = source["NODE_ENV"];
  if (nodeEnv !== "development" && nodeEnv !== "test" && nodeEnv !== "production") {
    throw new Error("NODE_ENV must be development, test, or production.");
  }

  const port = source["PORT"] ?? "10000";
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error("PORT must be an integer from 1 through 65535.");
  }

  const databaseUrl = source["DATABASE_URL"] ?? "";
  return {
    DATABASE_URL: databaseUrl, database: parseDatabaseUrl(databaseUrl),
    NODE_ENV: nodeEnv, PORT: Number(port),
  };
}

// Do not read runtime secrets while Next.js is collecting routes during a build.
export function getEnv(): AppEnv {
  return parseEnv(process.env);
}
