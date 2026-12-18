export type UiDesignActivation = {
  readonly version: 1;
  readonly mode: "ui";
  readonly prdDocument: "PRD.md";
  readonly architectureDocument: "ARCHITECTURE.md";
  readonly designDocument: "DESIGN.md";
  readonly statusDocument: "STATUS.md";
};

export type BackendOnlyDesignActivation = {
  readonly version: 1;
  readonly mode: "backend-only";
  readonly rationale: string;
};

export type DesignActivation = UiDesignActivation | BackendOnlyDesignActivation;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function validRationale(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 500;
}

export function parseDesignActivation(value: unknown): DesignActivation {
  if (!isRecord(value) || value["version"] !== 1 || typeof value["mode"] !== "string") {
    throw new Error("Invalid Design MAX activation version or mode; select work only after P05 supplies version 1 and an approved mode.");
  }

  if (value["mode"] === "ui") {
    if (
      !hasOnlyKeys(value, [
        "version",
        "mode",
        "prdDocument",
        "architectureDocument",
        "designDocument",
        "statusDocument",
      ])
    ) throw new Error("UI activation metadata contains unknown fields; use only the approved P05 document references.");
    if (
      value["prdDocument"] !== "PRD.md" ||
      value["architectureDocument"] !== "ARCHITECTURE.md" ||
      value["designDocument"] !== "DESIGN.md" ||
      value["statusDocument"] !== "STATUS.md"
    ) {
      throw new Error("UI activation references malformed or missing plan names; use PRD.md, ARCHITECTURE.md, DESIGN.md and STATUS.md to identify the approved UI scope.");
    }

    return {
      version: 1,
      mode: "ui",
      prdDocument: "PRD.md",
      architectureDocument: "ARCHITECTURE.md",
      designDocument: "DESIGN.md",
      statusDocument: "STATUS.md",
    };
  }

  if (value["mode"] === "backend-only") {
    if (
      !hasOnlyKeys(value, ["version", "mode", "rationale"]) ||
      !validRationale(value["rationale"])
    ) {
      throw new Error("Backend-only activation needs an approved rationale to exclude UI checks; use version, mode and a rationale of 1-500 characters only.");
    }

    return {
      version: 1,
      mode: "backend-only",
      rationale: value["rationale"].trim(),
    };
  }

  throw new Error("Invalid Design MAX activation mode; identify the applicable checks using ui or backend-only from the approved plan.");
}
