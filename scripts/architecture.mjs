import { createRequire } from "node:module";
import { builtinModules } from "node:module";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
const loadModule = createRequire(import.meta.url);
const builtins = new Set(builtinModules.flatMap((name) => [name, name.replace(/^node:/, "")]));
const normalize = (p) => p.split(sep).join("/");
const serverPath = (p) => /^(?:src\/(?:server|infra)\/|src\/env\.[cm]?[jt]s$)/.test(p);
const serverPackage = (p) => p.startsWith("node:") || builtins.has(p) || builtins.has(p.split("/")[0]) || /^(?:pg|server-only|next\/(?:server|headers|cache))(?:\/|$)/.test(p);
const domainForbidden = (p) => /^(?:src\/(?:app|server|services|infra|components)\/|src\/env\.[cm]?[jt]s$)/.test(p);
function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Unsupported source symlink: ${path}`);
    return entry.isDirectory() ? walk(path) : /\.[cm]?[jt]sx?$/.test(entry.name) && !/\.d\.[cm]?ts$/.test(entry.name) ? [path] : [];
  });
}
export function inspectArchitecture(root, ts = loadModule("typescript")) {
  const config = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
  if (config.error) throw new Error("Cannot read TypeScript configuration");
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  if (parsed.errors.length) throw new Error("Invalid TypeScript configuration");
  const sources = walk(resolve(root, "src"));
  const sourceSet = new Set(sources);
  const graph = new Map();
  const cache = ts.createModuleResolutionCache(root, (p) => p, parsed.options);
  const problems = new Set();
  const relativePath = (file) => normalize(relative(root, file));
  for (const file of sources) {
    const ast = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const edges = [];
    const location = (node) => {
      const { line, character } = ast.getLineAndCharacterOfPosition(node.getStart(ast));
      return `${relativePath(file)}:${line + 1}:${character + 1}`;
    };
    let client = false;
    for (const statement of ast.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
      if (statement.expression.text === "use client") client = true;
    }
    const visit = (node) => {
      let specifier;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
      else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) specifier = node.moduleReference.expression;
      else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        specifier = node.arguments[0];
        if (!specifier || !ts.isStringLiteralLike(specifier)) edges.push({ dynamic: true, location: location(specifier ?? node) });
      }
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const name = specifier.text;
        const result = ts.resolveModuleName(name, file, parsed.options, ts.sys, cache).resolvedModule;
        const resolved = result && !result.isExternalLibraryImport ? resolve(result.resolvedFileName) : null;
        const path = resolved ? normalize(relative(root, resolved)) : null;
        edges.push({ name, location: location(specifier), resolved: path?.startsWith("src/") && sourceSet.has(resolved) ? resolved : null, path });
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    graph.set(file, { client, edges });
  }
  const traverse = (origin, mode) => {
    const seen = new Set();
    const visit = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const edge of graph.get(file)?.edges ?? []) {
        const boundary = `${mode} boundary`;
        const originPath = relativePath(origin);
        if (edge.dynamic) {
          problems.add(`${edge.location}: ${boundary} has a non-literal import/require (origin: ${originPath}). Its dependencies cannot be verified; use explicit literal imports.`);
          continue;
        }
        if (serverPackage(edge.name) || (mode === "domain" && /^(?:react|next)(?:\/|$)/.test(edge.name)) || (edge.path && (mode === "domain" ? domainForbidden(edge.path) : serverPath(edge.path)))) {
          const remedy = mode === "client"
            ? "Server-only code cannot ship to the browser. Perform the work on the server and pass serializable data to the client."
            : "Domain rules must be independent of infrastructure and UI. Pass plain values into the domain from the calling layer.";
          problems.add(`${edge.location}: ${boundary} reaches ${edge.name} (origin: ${originPath}). ${remedy}`);
        } else if (edge.resolved) visit(edge.resolved);
      }
    };
    visit(origin);
  };
  for (const [file, node] of graph) {
    if (node.client) traverse(file, "client");
    if (normalize(relative(root, file)).startsWith("src/domain/")) traverse(file, "domain");
  }
  return [...problems];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!existsSync("src")) throw new Error("Run architecture check from repository root");
    const findings = inspectArchitecture(process.cwd());
    if (findings.length) { for (const finding of findings) console.error(finding); throw new Error("Architecture boundary check failed"); }
    console.log("Static client/domain import-boundary checks passed (not a full security audit).");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
