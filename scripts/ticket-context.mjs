import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkWorkflow, validateTraceability } from './traceability.mjs';

export function ticketContext(root = process.cwd(), plan = validateTraceability(root)) {
  if (!plan.applicable) throw new Error('No approved client plan; complete P04/P05 first');
  const read = name => readFileSync(resolve(root, name), 'utf8');
  const { tickets } = JSON.parse(read('.github/traceability.json'));
  const status = read('STATUS.md');
  const states = new Map([...status.matchAll(/^\s*\|\s*(T\d{2,4})\s*\|\s*([^|]+?)\s*\|[^|]*\|\s*$/gm)].map(m => [m[1], m[2]]));
  if ([...states.values()].includes('IN PROGRESS')) throw new Error('Active ticket exists; use P07');
  const ticket = tickets.find(t => states.get(t.id) === 'NOT STARTED' && t.dependsOn.every(id => states.get(id) === 'DONE'));
  if (!ticket) throw new Error('No eligible ticket; review STATUS');
  const sections = text => text.split(/(?=^##\s)/m);
  const has = (text, id) => new RegExp(`\\b${id}\\b`).test(text);
  const prd = sections(read('PRD.md')).filter(s => ticket.requirements.some(id => has(s, id)));
  const architecture = sections(read('ARCHITECTURE.md')).filter(s => has(s, ticket.id) || ticket.requirements.some(id => has(s, id)));
  return [
    'Read-only; not approval. Read AGENTS.md, STATUS, shared constraints and relevant source.',
    JSON.stringify(ticket, null, 1),
    'PRD:', ...prd, 'ARCHITECTURE:', ...architecture,
    ticket.visual ? 'Read DESIGN.md, tokens and accessibility constraints.' : 'Check DESIGN.md applicability.',
    'Expand omitted sections for scope, dependencies or acceptance.',
  ].join('\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const root = process.cwd(); console.log(ticketContext(root, checkWorkflow(root).plan)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
