// Render the real interactive page in an isolated dev project. No .env,
// device files or HTTP API routes: T08 intercepts requests, T09 uses private IPC.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const project = resolve(".next", "interactive-preview");
mkdirSync(project, { recursive: true });
rmSync(resolve(project, "src"), { recursive: true, force: true });
for (const name of ["src", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "package.json"]) {
  cpSync(name, resolve(project, name), {
    recursive: true, filter: path => resolve(path) !== resolve("src/app/api"),
  });
}
Object.assign(process.env, {
  FATOORA_OFFLINE: "0", FATOORA_ENABLE_GENERATION: "1",
  FATOORA_DEVICE_ID: "", FATOORA_DEVICE_DIRECTORY: "", FATOORA_ORIGIN: "",
  ZATCA_CSID: "", ZATCA_SECRET: "", ZATCA_PRIVATE_KEY_BASE64: "",
});
process.argv = [process.argv[0], "next", "dev", project, "--webpack", "--hostname", "127.0.0.1", "--port", "10010"];
await import("next/dist/bin/next");
