import { execFileSync } from "node:child_process";
import { createPublicKey, verify } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const prefix = "APEX-Recovery-v1 ";
export const stopReasons = new Set(["same-failure", "scope", "security", "integrity", "destructive", "approval"]);
const modes = new Set(["fast", "local", "release", "runtime", "targeted"]);
const keyPath = ".github/recovery-approver.pem";

function gitOutput(root, ...args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
}
function git(root, ...args) {
  return gitOutput(root, ...args).trimEnd();
}
function requireState(condition, message) {
  if (!condition) throw new Error(message);
}

function approverKey(pem) {
  const invalid = "Expected one public-only Ed25519 SPKI PEM; no key enrolled.";
  const match = /^-----BEGIN PUBLIC KEY-----\r?\n([A-Za-z0-9+/=]+(?:\r?\n[A-Za-z0-9+/=]+)*)\r?\n-----END PUBLIC KEY-----(?:\r?\n)?(?![\s\S])/.exec(pem);
  requireState(match, invalid);
  const body = match[1].replace(/[\r\n]/g, "");
  let key;
  try {
    key = createPublicKey({ key: Buffer.from(body, "base64"), format: "der", type: "spki" });
  } catch { throw new Error(invalid); }
  // Compare the entire input payload: DER parsers may ignore trailing bytes.
  requireState(key.asymmetricKeyType === "ed25519" &&
    key.export({ format: "der", type: "spki" }).toString("base64") === body, invalid);
  return key;
}

export function enrollApprover(root, pem) {
  const key = approverKey(pem);
  writeFileSync(join(root, keyPath), key.export({ format: "pem", type: "spki" }), { flag: "wx" });
  return "Public approver key validated; review and commit it with the approved plan.";
}

export function requireApprovedTask(journal, ticket, { enroll = false } = {}) {
  const { root, head } = journal;
  const manifest = ".github/traceability.json";
  git(root, "diff", "--exit-code", "--quiet", head, "--", manifest, keyPath);
  const plan = JSON.parse(git(root, "show", head + ":" + manifest));
  requireState(plan.tickets.some(entry => entry.id === ticket), "Ticket absent from committed approved plan.");
  if (!enroll) return;
  approverKey(gitOutput(root, "show", head + ":" + keyPath));
}

export function approvalText(state) {
  requireState(state?.phase === "stopped", "Only a stopped case can be reopened.");
  return `APEX reopen ${state.ticket} ${state.failure} ${state.last}`;
}

function transition(root, previous, event, parent) {
  const { ticket, action, value, prior } = event;
  requireState(Object.keys(event).sort().join(",") === "action,prior,ticket,value" &&
    /^T\d{2,4}$/.test(ticket) && typeof value === "string" && prior === (previous?.last ?? null),
    "Invalid or conflicting recovery history; restore the authoritative branch and escalate P10.");
  if (action === "open") {
    requireState(!previous || previous.phase === "resolved", "Existing case cannot be replaced; consult P10.");
    const [mode, failure, ...extra] = value.split(":");
    requireState(modes.has(mode) && /^[a-zA-Z][\w.-]{0,79}$/.test(failure ?? "") && !extra.length,
      "Identify the failed check with a stable label, not a count or payload.");
    return { ticket, failure, mode, anchor: null, attempts: 0, phase: "waiting" };
  }
  requireState(previous && previous.phase !== "resolved", "No open recovery case; reproduce and record the failure.");
  const state = { ...previous };
  switch (action) {
    case "repair":
      requireState(value === "new-diagnosis" && state.phase === "waiting" && state.attempts < 2,
        "No new repair authorized: verify the outstanding attempt or escalate P10.");
      state.anchor ??= parent;
      state.attempts++;
      state.phase = "repairing";
      break;
    case "failed":
      requireState(state.phase === "repairing" && modes.has(value), "Failure must belong to an outstanding repair.");
      if (value === "release") state.mode = "release";
      state.phase = state.attempts >= 2 ? "stopped" : "waiting";
      break;
    case "passed":
      requireState(state.phase === "repairing" && (value === "release" || (value === "local" && state.mode !== "release")),
        "A successful applicable full gate is required to resolve the case.");
      state.phase = "resolved";
      break;
    case "stop":
      requireState(stopReasons.has(value) && state.phase !== "stopped", "Invalid or repeated stop; escalate P10.");
      state.anchor ??= parent;
      state.phase = "stopped";
      break;
    case "reopen": {
      const message = approvalText(state);
      const key = approverKey(gitOutput(root, "show", `${state.anchor}:${keyPath}`));
      requireState(/^[A-Za-z0-9+/]{86}==$/.test(value) &&
        verify(null, Buffer.from(message), key, Buffer.from(value, "base64")), "Invalid human approval for this stopped case.");
      state.attempts = 0;
      state.phase = "waiting";
      break;
    }
    default: throw new Error("Unknown recovery transition; escalate P10.");
  }
  return state;
}

// The branch's complete reachable history is the journal. An empty full history of
// recovery events means no incident. Missing Git objects or a shallow clone do not.
export function readJournal(root) {
  requireState(git(root, "rev-parse", "--is-shallow-repository") === "false", "Fetch full history before checking recovery state.");
  const head = git(root, "rev-parse", "--verify", "HEAD");
  const records = git(root, "log", "--topo-order", "--reverse", "--format=%H%x00%P%x00%B%x00",
    "--grep=^APEX-Recovery-v1", head);
  const cases = new Map();
  if (records) {
    const fields = records.split("\0");
    requireState(fields.pop() === "" && fields.length % 3 === 0, "Incomplete recovery history.");
    for (let i = 0; i < fields.length; i += 3) {
      const [hash, parent, body] = fields.slice(i, i + 3).map(field => field.trim());
      requireState(body.startsWith(prefix) && /^[a-f0-9]{40,64}$/.test(parent), "Malformed recovery commit; escalate P10.");
      const event = JSON.parse(body.slice(prefix.length));
      const state = transition(root, cases.get(event.ticket), event, parent);
      cases.set(event.ticket, { ...state, last: hash });
    }
  }
  // Linked worktrees share these local high-water marks. A checkout predating
  // exhaustion must not silently turn an existing ticket into a new incident.
  const anchors = new Map();
  const refs = git(root, "for-each-ref", "--format=%(refname:strip=3) %(objectname)", "refs/apex/recovery/");
  for (const line of refs.split("\n").filter(Boolean)) {
    const [ticket, hash] = line.split(" ");
    requireState(cases.has(ticket), "Required recovery history missing for " + ticket + "; restore the authoritative branch.");
    git(root, "merge-base", "--is-ancestor", hash, cases.get(ticket).last);
    anchors.set(ticket, hash);
  }
  return { root, head, cases, anchors };
}

export function appendEvent(journal, ticket, action, value) {
  const { root, head, cases } = journal;
  const previous = cases.get(ticket);
  const event = { ticket, action, value, prior: previous?.last ?? null };
  const state = transition(root, previous, event, head);
  const ref = git(root, "symbolic-ref", "HEAD");
  const tree = git(root, "rev-parse", head + "^{tree}");
  const hash = git(root, "commit-tree", tree, "-p", head, "-m", prefix + JSON.stringify(event));
  // Atomic compare-and-swap: two processes cannot spend the same attempt.
  const anchor = journal.anchors.get(ticket);
  const anchorRef = "refs/apex/recovery/" + ticket;
  const advanceAnchor = anchor ? `update ${anchorRef} ${hash} ${anchor}` : `create ${anchorRef} ${hash}`;
  execFileSync("git", ["update-ref", "--stdin", "-m", "APEX recovery: " + action], {
    cwd: root, stdio: ["pipe", "pipe", "pipe"], encoding: "utf8",
    input: `start\nupdate ${ref} ${hash} ${head}\n${advanceAnchor}\nprepare\ncommit\n`,
  });
  return { ...state, last: hash };
}

export function checkCaseStates(journal, rows) {
  for (const [ticket, state] of journal.cases) {
    const row = rows.get(ticket);
    requireState(row, `Recovery ticket ${ticket} missing from plan; restore the ledger.`);
    if (state.phase === "resolved") continue;
    requireState(row.state === "IN PROGRESS" || row.state === "BLOCKED",
      `${ticket} has unresolved recovery; cannot reset, replace or complete it.`);
    requireState(![...rows].some(([id, r]) => id !== ticket && r.state === "IN PROGRESS"),
      "Resolve the existing recovery case before starting another ticket.");
  }
}
