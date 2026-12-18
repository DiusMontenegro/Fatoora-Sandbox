import { readFileSync, existsSync, lstatSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { command } from './verify.mjs';
import { pathToFileURL } from 'node:url';

export function neonPair(env) {
  const [pool, direct] = [env.DATABASE_URL, env.DATABASE_URL_UNPOOLED].map(value => {
    const url = URL.parse(value || '');
    if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(url.hostname) ||
        !url.username || !url.password || url.pathname.length < 2 || url.hash ||
        url.search !== '?sslmode=verify-full' || !['','5432'].includes(url.port))
      throw Error('Check Neon URLs and use only ?sslmode=verify-full');
    return url;
  });
  if (!pool.hostname.split('.')[0].endsWith('-pooler') ||
      pool.hostname.replace('-pooler.', '.') !== direct.hostname ||
      direct.hostname.split('.')[0].endsWith('-pooler') || pool.pathname !== direct.pathname)
    throw Error('Expected pooled and unpooled URLs for one Neon branch and database');
  return [pool, direct];
}

export async function main(mode, run = command) {
  if (!/^22\./.test(process.versions.node) || Number(process.versions.node.split('.')[1]) < 18)
    throw Error('Use Node 22.18+ on 22.x');
  if (['.env.local','.env.development','.env.development.local','.env.test','.env.test.local','.env.production','.env.production.local'].some(p=>existsSync(p)))
    throw Error('Conflicting environment file. Use a clean checkout with .env only');
  if (mode === 'neon' || mode === 'setup') {
    if (!existsSync('.env') || !lstatSync('.env').isFile()) throw Error('Create a regular .env from .env.example');
    const pair = neonPair(parseEnv(readFileSync('.env','utf8')));
    if (mode === 'neon') {
      const { Client } = await import('pg');
      for (const url of pair) {
        const db = new Client({connectionString:url.href,enableChannelBinding:true,connectionTimeoutMillis:8000,query_timeout:5000});
        try { await db.connect(); await db.query('SELECT 1'); }
        finally { await db.end(); }
      }
      console.log('Neon pooled and unpooled SELECT 1 passed');
      return;
    }
  }
  if (!['setup','local','dev'].includes(mode)) throw Error('Unknown mode');
  for (const key of ['DOCKER_HOST','DOCKER_CONTEXT','COMPOSE_FILE','COMPOSE_PROJECT_NAME','COMPOSE_ENV_FILES','DATABASE_URL','DATABASE_URL_UNPOOLED','NODE_ENV','PORT'])
    if (process.env[key] !== undefined) throw Error('Unset ' + key);
  const local = 'postgresql://app:app@127.0.0.1:5432/app';
  Object.assign(process.env,{DATABASE_URL:local,DATABASE_URL_UNPOOLED:local,PORT:'10000',
    ZATCA_CSID:'',ZATCA_SECRET:'',ZATCA_PRIVATE_KEY_BASE64:'',FATOORA_OFFLINE:'1'});
  if (mode === 'setup') {
    run('git',['rev-parse','--show-toplevel'],{capture:true});
    run('docker',['info'],{capture:true});
    run('docker',['compose','version']);
    run('uv',['--version']);
    run('npm',['ci','--no-audit','--no-fund']);
    run('uv',['sync','--project','python-workers','--locked','--dev','--python','3.12']);
    run('npm',['exec','--offline','--','playwright','install','chromium']);
    run('docker',['compose','--env-file','docker-local.example','-f','docker-compose.yml','up','-d','--wait','db']);
  }
  if (mode === 'dev') run('npm',['run','dev','--','--hostname','127.0.0.1']);
  else run('npm',['run','verify','--','local']);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv[2]).catch(error=>{
    console.error(process.argv[2]==='neon' ? 'Neon check failed. Check credentials, TLS and network.' : error.message);
    process.exitCode=1;
  });
