import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setup } from '../../scripts/setup.mjs';
import { ticketContext } from '../../scripts/ticket-context.mjs';
import { promotionDecision } from '../../scripts/recovery.mjs';
import { timed } from '../../scripts/verify.mjs';
function fixture(t) { const root = mkdtempSync(join(tmpdir(), 'golden-execution-')); t.after(() => rmSync(root, { recursive: true, force: true })); return root; }
function setupFixture(t) { const root = fixture(t); copyFileSync('docker-local.example', join(root, 'docker-local.example')); const calls = []; return { root, calls, options: { root, env: {}, version: '22.18.0', execute: (...args) => calls.push(args) } }; }
test('setup installs both locks, browser, DB and full Local Gate in order; repeat preserves env', t => {
  const {root, calls, options} = setupFixture(t); setup(options);
  const commands = calls.map(([name, args]) => [name, ...args].join(' '));
  assert.deepEqual(commands.slice(-5), ['npm ci --no-audit --no-fund', 'uv sync --project python-workers --locked --dev --python 3.12', 'npm exec --offline -- playwright install chromium', 'docker compose -f docker-compose.yml up -d --wait db', 'npm run verify -- local']);
  const original = readFileSync(join(root, '.env.local'), 'utf8'); setup(options); assert.equal(readFileSync(join(root, '.env.local'), 'utf8'), original);
});
test('setup refuses custom env and old Node before any commands', t => {
  const {root, calls, options} = setupFixture(t); assert.throws(() => setup({...options, version:'22.16.0'}), /Node/);
  assert.throws(() => setup({...options, env:{DATABASE_URL:'custom'}}), /Unset/);
  writeFileSync(join(root,'.env.local'),'custom'); assert.throws(() => setup(options), /Custom environment/); assert.equal(calls.length,0); assert.equal(readFileSync(join(root,'.env.local'),'utf8'),'custom');
});
test('setup stops on failed dependency command', t => {
  const {options, calls} = setupFixture(t); assert.throws(() => setup({...options, execute:(name) => {calls.push(name); if(name==='npm') throw Error('install failed');}}), /install failed/); assert.equal(calls.at(-1),'npm'); assert.equal(calls.filter(x=>x==='npm').length,1);
});
function plan(t) {
  const root = fixture(t); mkdirSync(join(root,'.github')); const write=(name,text)=>writeFileSync(join(root,name),text);
  const doc = lines => Array.from({length:9},(_,i)=>`## ${i+1}. Section\n${lines[i]??'unrelated content'}`).join('\n');
  write('PRD.md',doc(['PRD-01-001 first','PRD-02-001 second'])); write('ARCHITECTURE.md',doc(['T01 PRD-01-001','T02 PRD-02-001']));
  write('.github/design-max.activation.json',JSON.stringify({version:1,mode:'backend-only',rationale:'No UI in approved scope'}));
  write('.github/traceability.json',JSON.stringify({version:1,requirements:['PRD-01-001','PRD-02-001'],tickets:[{id:'T02',requirements:['PRD-02-001'],dependsOn:['T01'],tests:[],visual:false,manualOnlyReason:'Approved manual check'},{id:'T01',requirements:['PRD-01-001'],dependsOn:[],tests:[],visual:false,manualOnlyReason:'Approved manual check'}]}));
  const status=(a,b)=>write('STATUS.md',`| T01 | ${a} | verified evidence |\n| T02 | ${b} | - |\n`); status('NOT STARTED','NOT STARTED'); return {root,status};
}
test('context respects dependencies, selects relevant sections, leaves ledger unchanged',t=>{const {root,status}=plan(t); const before=readFileSync(join(root,'STATUS.md'),'utf8'); const first=ticketContext(root); assert.match(first,/"id": "T01"/); assert.doesNotMatch(first,/second|unrelated content/); assert.equal(readFileSync(join(root,'STATUS.md'),'utf8'),before); status('DONE','NOT STARTED'); assert.match(ticketContext(root),/"id": "T02"/);});
test('one eligible ticket retrieves its existing six feature mappings without unrelated scope', t => {
  const {root} = plan(t);
  const path = join(root, 'ARCHITECTURE.md');
  const mapping = [
    'Entry: src/app/api/health/route.ts GET',
    'Role: anonymous read-only',
    'Acceptance: PRD-01-001 returns 503 on dependency loss',
    'Fixture: disposable PostgreSQL',
    'Command: npm run verify:runtime',
    'Evidence: observed 200/503/200 statuses and exit code',
  ];
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, original.replace('T01 PRD-01-001', ['T01 PRD-01-001', ...mapping].join('\n')));
  const context = ticketContext(root);
  for (const field of mapping) assert.ok(context.includes(field));
  assert.doesNotMatch(context, /T02|PRD-02-001/);
});

test('context refuses active or absent plan',t=>{const {root,status}=plan(t); status('IN PROGRESS','NOT STARTED'); assert.throws(()=>ticketContext(root),/P07/); assert.throws(()=>ticketContext(fixture(t)),/No approved/);});
test('duplicate reports are not recurrence and distinct evidence permits review, not promotion', () => {
  assert.match(promotionDecision([]), /INSUFFICIENT/);
  assert.match(promotionDecision(['T01 run A', ' T01 run A ']), /INSUFFICIENT/);
  assert.match(promotionDecision(['T01 run A', 'T02 run B']), /REVIEW P24.*approval required/);
});

test('timing preserves return and failure',async()=>{const logs=[]; assert.equal(await timed('ok',()=>42,x=>logs.push(x)),42); await assert.rejects(timed('bad',()=>{throw Error('failure');},x=>logs.push(x)),/failure/); assert.equal(logs.length,2); assert.match(logs[1],/bad: \d+\.\d+s/);});
