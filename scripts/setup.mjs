import { existsSync, lstatSync, readFileSync, copyFileSync, constants } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { command } from './verify.mjs';

export function setup({ root = process.cwd(), execute = command, env = process.env, version = process.versions.node } = {}) {
  const [major, minor] = version.split('.').map(Number);
  if (major !== 22 || minor < 18) throw new Error('Node 22.18+ on 22.x required');
  const local = 'postgresql://app:app@127.0.0.1:5432/app';
  const target = resolve(root, '.env.local');
  const template = resolve(root, 'docker-local.example');
  // Refuse overrides rather than risk running tests against a remote database.
  for (const key of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'NODE_ENV', 'PORT', 'COMPOSE_FILE', 'COMPOSE_PROJECT_NAME', 'COMPOSE_ENV_FILES', 'DOCKER_HOST', 'DOCKER_CONTEXT']) {
    if (env[key] !== undefined) throw new Error(`Unset ${key} before local setup; custom environments require manual setup`);
  }
  for (const name of ['.env', '.env.development', '.env.development.local', '.env.test', '.env.test.local', 'compose.override.yml', 'compose.override.yaml', 'docker-compose.override.yml', 'docker-compose.override.yaml', 'compose.yml', 'compose.yaml']) {
    if (existsSync(resolve(root, name))) throw new Error(`Custom configuration ${name}: use manual setup`);
  }
  const expected = { DATABASE_URL: local, DATABASE_URL_UNPOOLED: local, NODE_ENV: 'development', PORT: '10000' };
  function validate(path) {
    if (!lstatSync(path).isFile()) throw new Error('Environment must be a regular file');
    const rows = readFileSync(path, 'utf8').split(/\r?\n/).filter(line => line.trim() && !line.trim().startsWith('#'));
    if (rows.length !== 4 || Object.entries(expected).some(([key, value]) => !rows.includes(`${key}=${value}`))) throw new Error('Custom environment: use manual setup; no values changed');
  }
  validate(template);
  if (existsSync(target)) validate(target);
  execute('git', ['rev-parse', '--show-toplevel'], { capture: true });
  execute('docker', ['info'], { capture: true });
  execute('docker', ['compose', 'version'], { capture: true });
  execute('uv', ['--version']);
  if (!existsSync(target)) copyFileSync(template, target, constants.COPYFILE_EXCL);
  execute('npm', ['ci', '--no-audit', '--no-fund']);
  execute('uv', ['sync', '--project', 'python-workers', '--locked', '--dev', '--python', '3.12']);
  execute('npm', ['exec', '--offline', '--', 'playwright', 'install', 'chromium']);
  execute('docker', ['compose', '-f', 'docker-compose.yml', 'up', '-d', '--wait', 'db']);
  execute('npm', ['run', 'verify', '--', 'local']);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { if (process.argv.length !== 2) throw new Error('Usage: npm run setup'); setup(); console.log('Local setup passed. Run npm run dev and inspect /api/health.'); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
