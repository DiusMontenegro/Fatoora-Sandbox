import {test} from 'node:test';
import assert from 'node:assert/strict';
import {neonPair} from '../../scripts/fatoora.mjs';
test('Neon pair must target one branch with verified TLS and correct roles',()=>{
  const url = new URL('postgresql://ep-demo.region.aws.neon.tech/demo?sslmode=verify-full');
  url.username='fixture'; url.password='fixture';
  const direct=url.href, pooled=direct.replace('demo.', 'demo-pooler.');
  const check=(a,b)=>neonPair({DATABASE_URL:a,DATABASE_URL_UNPOOLED:b});
  assert.equal(check(pooled,direct).length,2);
  for(const wrong of [pooled,'',direct.replace('full','ca'),direct.replace('ep-demo','ep-other'),direct.replace('/demo?', '/other?')])
    assert.throws(()=>check(pooled,wrong));
  assert.throws(()=>check(direct,pooled));
});

import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {main} from '../../scripts/fatoora.mjs';
test('project setup preserves .env and drives the Local Gate with offline settings',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'fatoora-'));
  const cwd=process.cwd(), env=process.env;
  t.after(()=>{process.chdir(cwd);process.env=env;rmSync(dir,{recursive:true,force:true});});
  process.chdir(dir); process.env={};
  const calls=[];
  const run=(cmd,args)=>{
    assert.equal(process.env.FATOORA_OFFLINE,'1');
    assert.match(process.env.DATABASE_URL,/127\.0\.0\.1/);
    assert.equal(process.env.DATABASE_URL_UNPOOLED,process.env.DATABASE_URL);
    assert.equal(process.env.ZATCA_SECRET,'');
    calls.push([cmd,...args].join(' '));
  };
  await assert.rejects(main('setup',run),/regular/);
  const url=new URL('postgresql://ep-demo.region.aws.neon.tech/demo?sslmode=verify-full');
  url.username='fixture';url.password='fixture';
  const file='DATABASE_URL='+url.href.replace('demo.','demo-pooler.')+'\nDATABASE_URL_UNPOOLED='+url.href;
  writeFileSync('.env',file);
  await main('setup',run);
  assert.equal(readFileSync('.env','utf8'),file);
  assert.equal(calls.at(-1),'npm run verify -- local');
  assert.ok(calls.some(line=>line.endsWith('up -d --wait db')));
});
