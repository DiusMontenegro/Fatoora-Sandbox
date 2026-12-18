import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

import { appendEvent, approvalText, enrollApprover, requireApprovedTask, stopReasons } from "./recovery-journal.mjs";
import { workflowState } from "./traceability.mjs";

export function promotionDecision(occurrences) {
  if (occurrences.some(ref => !ref.trim())) throw new Error("Empty evidence reference; identify each distinct observed occurrence.");
  return new Set(occurrences.map(ref => ref.trim())).size >= 2
    ? "REVIEW P24: verify distinct occurrences, cause, control gap and regression evidence; approval required"
    : "INSUFFICIENT RECURRENCE: record the occurrence in existing ticket evidence";
}

export function recoveryCommand(root, [action, ticket, value, ...extra]) {
  const { active, journal, rows } = workflowState(root);
  if (!/^T\d{2,4}$/.test(ticket) || !rows.has(ticket) || extra.length) throw new Error("Supply one mapped ticket ID; counts and extra arguments are not accepted.");
  const state = journal.cases.get(ticket);
  if (action === "challenge" && value === undefined) return approvalText(state);
  if (action === "status" && value === undefined) return state ?? { ticket, phase: "clear" };
  if (ticket !== active && !(action === "reopen" && rows.get(ticket).state === "BLOCKED")) throw new Error("Only the active approved ticket can enter recovery.");
  requireApprovedTask(journal, ticket, { enroll: action === "repair" && !state?.anchor });
  if (action === "execute" && value === undefined) {
    if (state && state.phase !== "resolved") throw new Error("Unresolved incident: use P09 to verify the outstanding repair or P10 to escalate.");
    return "Continue the approved ticket; no pending incident.";
  }
  if (action === "open") return appendEvent(journal, ticket, "open", "targeted:" + (value ?? ""));
  if (action === "unsuccessful" && value === undefined) return appendEvent(journal, ticket, "failed", "targeted");
  if (action === "repair" && stopReasons.has(value)) {
    appendEvent(journal, ticket, "stop", value);
    throw new Error("ESCALATE P10: stop recorded.");
  }
  if ((action === "repair" || action === "reopen") && value) return appendEvent(journal, ticket, action, value);
  throw new Error("Use execute/status/challenge TICKET, open TICKET FAILURE, repair TICKET CONDITION or reopen TICKET SIGNATURE.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  try {
    let result;
    if (args[0] === "enroll" && args.length === 1) result = enrollApprover(process.cwd(), readFileSync(0, "utf8"));
    else if (args[0] === "promotion") result = promotionDecision(args.slice(1));
    else result = recoveryCommand(process.cwd(), args);
    console.log(typeof result === "string" ? result : JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
