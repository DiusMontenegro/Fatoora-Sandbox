import { existsSync, readFileSync, lstatSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { readWorkspaceActivation } from "./design-max.mjs";
import { readJournal, checkCaseStates, requireApprovedTask } from "./recovery-journal.mjs";
const idPattern = /^PRD-0[1-9]-\d{3}$/;
const ticketPattern = /^T\d{2,4}$/;
const states = ["NOT STARTED", "IN PROGRESS", "BLOCKED", "DONE"];
const idsIn = (text) => new Set(text.match(/\bPRD-0[1-9]-\d{3}\b/g) ?? []);
const requireCondition = (condition, message) => { if (!condition) throw new Error(message); };
const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const unique = (items) => Array.isArray(items) && items.every((x) => typeof x === "string") && new Set(items).size === items.length;
function exactKeys(value, keys) { return record(value) && Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k)); }
function checkNineSections(text, name) {
  const sections = [...text.matchAll(/^##\s+([1-9])(?:[.)]|\s|:)(?:\s*).*$/gm)].map((m) => Number(m[1]));
  requireCondition(sections.length === 9 && sections.every((n, i) => n === i + 1), `${name} must contain nine ordered numbered ## sections`);
}
function checkPath(root, path) {
  requireCondition(typeof path === "string" && (path.startsWith("tests/") || path.startsWith("python-workers/tests/")) && !path.includes("\\") && !path.split("/").includes("..") && !isAbsolute(path), `Invalid test path: ${path}`);
  const file = resolve(root, path);
  requireCondition(!relative(root, file).startsWith("..") && existsSync(file) && lstatSync(file).isFile(), `Missing test evidence file: ${path}`);
}
export function validateTraceability(root, { release = false, inspectRows } = {}) {
  const docs = ["PRD.md", "ARCHITECTURE.md", "STATUS.md"];
  const manifestPath = resolve(root, ".github/traceability.json");
  if (!docs.some((name) => existsSync(resolve(root, name))) && !existsSync(manifestPath)) return { applicable: false };
  requireCondition(docs.every((name) => existsSync(resolve(root, name))) && existsSync(manifestPath), "Client project requires PRD, ARCHITECTURE, STATUS and .github/traceability.json");
  const [prd, architecture, status] = docs.map((name) => readFileSync(resolve(root, name), "utf8"));
  checkNineSections(prd, "PRD.md"); checkNineSections(architecture, "ARCHITECTURE.md");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  requireCondition(exactKeys(manifest, ["version", "requirements", "tickets"]) && manifest.version === 1 && unique(manifest.requirements) && manifest.requirements.length > 0 && manifest.requirements.every((id) => idPattern.test(id)) && Array.isArray(manifest.tickets) && manifest.tickets.length > 0, "Invalid traceability manifest");
  const requirements = new Set(manifest.requirements);
  for (const id of idsIn(prd)) requireCondition(requirements.has(id), `Unmapped PRD ID: ${id}`);
  for (const id of requirements) requireCondition(idsIn(prd).has(id) && idsIn(architecture).has(id), `Requirement absent from PRD or architecture: ${id}`);
  for (const id of idsIn(architecture)) requireCondition(requirements.has(id), `Architecture references unknown PRD ID: ${id}`);
  const tickets = new Map(); const coverage = new Set();
  const activation = readWorkspaceActivation(root);
  for (const ticket of manifest.tickets) {
    requireCondition(exactKeys(ticket, ["id", "requirements", "dependsOn", "tests", "visual", "manualOnlyReason"]) && ticketPattern.test(ticket.id) && !tickets.has(ticket.id) && unique(ticket.requirements) && unique(ticket.dependsOn) && unique(ticket.tests) && typeof ticket.visual === "boolean" && typeof ticket.manualOnlyReason === "string" && (ticket.tests.length > 0 || ticket.manualOnlyReason.trim().length >= 12) && (!ticket.visual || (activation.mode === "ui" && ticket.tests.some((path) => path.startsWith("tests/e2e/") && !path.startsWith("tests/e2e/design-max.")))), "Invalid or duplicate ticket mapping");
    requireCondition(new RegExp(`\\b${ticket.id}\\b`).test(architecture), `Ticket missing from architecture: ${ticket.id}`);
    for (const id of ticket.requirements) { requireCondition(requirements.has(id), `${ticket.id} references unknown requirement ${id}`); coverage.add(id); }
    tickets.set(ticket.id, ticket);
  }
  for (const id of requirements) requireCondition(coverage.has(id), `No implementation ticket covers ${id}`);
  requireCondition(activation.mode !== "ui" || [...tickets.values()].some((t) => t.visual), "UI projects require at least one client visual ticket");
  const visited = new Set(); const visiting = new Set();
  function visit(id) {
    requireCondition(tickets.has(id), `Unknown ticket dependency: ${id}`);
    requireCondition(!visiting.has(id), `Cyclic dependency at ${id}`);
    if (visited.has(id)) return;
    visiting.add(id); for (const dep of tickets.get(id).dependsOn) visit(dep); visiting.delete(id); visited.add(id);
  }
  for (const id of tickets.keys()) visit(id);
  const rows = new Map();
  for (const line of status.split(/\r?\n/)) {
    const match = /^\s*\|\s*(T\d{2,4})\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*$/.exec(line);
    if (!match) continue;
    const [, id, state, evidence] = match;
    requireCondition(tickets.has(id) && !rows.has(id) && states.includes(state), `Unknown/duplicate ticket or invalid status: ${id}`);
    rows.set(id, { state, evidence });
  }
  requireCondition(rows.size === tickets.size, "STATUS must contain one exact three-column row per mapped ticket");
  requireCondition([...rows.values()].filter((row) => row.state === "IN PROGRESS").length <= 1, "More than one active ticket");
  for (const [id, ticket] of tickets) {
    const { state, evidence } = rows.get(id);
    if (state === "IN PROGRESS" || state === "DONE") for (const dep of ticket.dependsOn) requireCondition(rows.get(dep).state === "DONE", `${id} is active before dependency ${dep} is DONE`);
    if (release) requireCondition(state === "DONE", `Release blocked by incomplete ticket ${id}`);
    if (state === "DONE") {
      requireCondition(evidence.trim().length > 0 && !/^(?:-|pending|n\/a|todo|none)$/i.test(evidence.trim()), `${id} has no completion evidence`);
      // Requirements may be verified manually; do not force fake test files for docs-only work.
      for (const path of ticket.tests) checkPath(root, path);
      if (ticket.visual) requireCondition(ticket.tests.some((path) => path.startsWith("tests/e2e/") && !path.startsWith("tests/e2e/design-max.") && /\.toHaveScreenshot\s*\(/.test(readFileSync(resolve(root, path), "utf8"))), `${id} needs a client screenshot comparison test (not only the starter fixture)`);
    }
  }
  inspectRows?.(rows);
  return { applicable: true, requirements: requirements.size, tickets: tickets.size };
}
// Structural validation is also used by planning fixtures. Workflow entry points
// additionally require the complete Git journal, including on an apparent starter.
export function workflowState(root, { release = false } = {}) {
  let rows = new Map();
  const plan = validateTraceability(root, { release, inspectRows: result => { rows = result; } });
  const journal = readJournal(root);
  checkCaseStates(journal, rows);
  const active = [...rows].find(([, row]) => row.state === "IN PROGRESS")?.[0];
  return { plan, journal, rows, active };
}

export function checkWorkflow(root, options) {
  const workflow = workflowState(root, options);
  if (workflow.active) requireApprovedTask(workflow.journal, workflow.active);
  for (const [ticket, state] of workflow.journal.cases) {
    if (state.phase !== "resolved" && !(ticket === workflow.active && state.phase === "repairing")) {
      throw new Error(ticket + ": recovery blocks execution (" + state.phase + "); consult P09/P10.");
    }
  }
  return workflow;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const { plan: result } = checkWorkflow(process.cwd(), { release: process.argv.includes("--release") }); console.log(result.applicable ? `Traceability structure passed (${result.requirements} requirements, ${result.tickets} tickets); semantic coverage still requires review.` : "Traceability: NOT APPLICABLE (untouched starter)"); }
  catch (error) { console.error(`Traceability failed: ${error.message}`); process.exitCode = 1; }
}
