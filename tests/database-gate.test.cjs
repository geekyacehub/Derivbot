'use strict';
// The twenty PostgreSQL suites skip themselves without a database so they can run
// in an ordinary checkout. If the ledger job's database variable were ever missing
// or renamed, every suite would print "skipped" and the job would pass green while
// testing nothing. This pins the gate that prevents that, the wiring of every
// suite to it, and the workflow flag that turns skipping into a failure.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const {skipWithoutDatabase}=require('./postgres-gate.cjs');

// The gate itself.
assert.equal(skipWithoutDatabase({ORDER_LEDGER_TEST_DATABASE_URL:'postgres://x'},'label','ORDER_LEDGER_TEST_DATABASE_URL'),false,'a configured database runs the suite');
// The skip message itself is checked end to end further down; keep it out of this log.
const quietly=run=>{const log=console.log;console.log=()=>{};try{return run();}finally{console.log=log;}};
assert.equal(quietly(()=>skipWithoutDatabase({ORDER_LEDGER_TEST_DATABASE_URL:''},'label','ORDER_LEDGER_TEST_DATABASE_URL')),true,'an empty variable is not a database');
assert.equal(quietly(()=>skipWithoutDatabase({},'label','ORDER_LEDGER_TEST_DATABASE_URL')),true);
assert.equal(quietly(()=>skipWithoutDatabase(undefined,'label','ORDER_LEDGER_TEST_DATABASE_URL')),true);
for(const bad of [[{},'label','lower_case'],[{},'','VAR'],[{},'label',''],[{},42,'VAR']]){
  assert.throws(()=>skipWithoutDatabase(...bad),/Invalid database gate arguments/,'a misused gate fails loudly');
}

// Every PostgreSQL suite goes through the gate, and asks about the variable it
// actually reads afterwards, so a suite cannot silently skip in the ledger job.
const suites=fs.readdirSync('tests').filter(name=>name.includes('postgres')&&name.endsWith('.test.cjs'));
assert.equal(suites.length,20,'the ledger job runs twenty PostgreSQL suites');
for(const name of suites){
  const source=fs.readFileSync('tests/'+name,'utf8');
  assert.ok(source.includes("require('./postgres-gate.cjs')"),`${name} uses the shared gate`);
  const call=source.match(/skipWithoutDatabase\(process\.env,'([^']+)','([A-Z][A-Z0-9_]*)'\)/);
  assert.ok(call,`${name} calls the gate with a label and a variable name`);
  assert.ok(source.includes(`process.env.${call[2]}`),`${name} reads the same variable the gate checked`);
  assert.equal(/console\.log\('[^']*skipped/.test(source),false,`${name} no longer decides on its own to skip`);
}

// The workflow sets the flag in the job that runs the suites, so skipping there
// fails the job; and it still runs exactly the twenty that use the gate.
const workflow=fs.readFileSync('.github/workflows/checks.yml','utf8');
const start=workflow.indexOf('\n  ledger-postgres:');
assert.ok(start>0,'the workflow declares the ledger job');
const next=workflow.slice(start+1).search(/\n  [a-z][a-z-]*:/);
const job=next<0?workflow.slice(start):workflow.slice(start,start+1+next);
assert.ok(job.includes("POSTGRES_TESTS_REQUIRED: '1'"),'the ledger job requires its database');
assert.ok(job.includes('ORDER_LEDGER_TEST_DATABASE_URL: postgres://'),'the ledger job supplies the database it requires');
assert.ok(job.includes('MAIN_OAUTH_TEST_DATABASE_URL: postgres://'),'the ledger job supplies the second database variable it requires');
for(const name of suites)assert.ok(job.includes(`node tests/${name}`),`the ledger job runs ${name}`);

// End to end in a real suite: with the flag set and no database, the run fails and
// names the variable; without the flag it still skips cleanly for local work.
const required=spawnSync(process.execPath,['tests/order-ledger-postgres.test.cjs'],{env:{POSTGRES_TESTS_REQUIRED:'1'},encoding:'utf8',timeout:60000});
assert.equal(required.status,1,'a required database that is missing fails the suite');
assert.match(`${required.stdout}${required.stderr}`,/requires ORDER_LEDGER_TEST_DATABASE_URL, which is not set/);
const local=spawnSync(process.execPath,['tests/order-ledger-postgres.test.cjs'],{env:{},encoding:'utf8',timeout:60000});
assert.equal(local.status,0,'an ordinary checkout still skips');
assert.match(`${local.stdout}${local.stderr}`,/skipped: no dedicated test database configured/);
// The same rule applies to the browser suite: one specification needs the
// database, and a skipped spec in the preview job would be a green tick over
// nothing. Each spec that conditionally skips on an environment variable must
// carry a required-mode guard before its first test, and the job must set the flag.
const specs=fs.readdirSync('browser-tests').filter(name=>name.endsWith('.spec.cjs'));
let guarded=0;
for(const name of specs){
  const source=fs.readFileSync('browser-tests/'+name,'utf8');
  const conditional=[...source.matchAll(/test\.skip\(!process\.env\.([A-Z][A-Z0-9_]*)[,)]/g)].map(match=>match[1]);
  if(!conditional.length)continue;
  guarded++;
  const firstTest=source.search(/^\s*test\(/m);
  assert.ok(firstTest>0,`${name} declares its tests`);
  const guard=source.slice(0,firstTest);
  assert.match(guard,/POSTGRES_TESTS_REQUIRED===.1./,`${name} checks POSTGRES_TESTS_REQUIRED before skipping`);
  for(const variable of conditional){
    assert.ok(guard.includes(`process.env.${variable}`),`${name} names the variable it needs`);
    assert.match(guard,/throw Error\(/,`${name} throws rather than skipping when the database is required`);
  }
}
assert.ok(guarded>=1,'the suite still has a database-dependent specification');

const previewStart=workflow.indexOf('\n  browser-preview:');
assert.ok(previewStart>0,'the workflow declares the preview job');
const previewEnd=workflow.indexOf('\n  ledger-postgres:');
const preview=workflow.slice(previewStart,previewEnd);
assert.ok(preview.includes("POSTGRES_TESTS_REQUIRED: '1'"),'the preview job requires the database its spec needs');
assert.ok(preview.includes('npx playwright test'),'the preview job runs the browser suite');
console.log('Database gate checks passed');
