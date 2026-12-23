'use strict';
// The audit states how much was verified. A number that drifts silently makes the
// whole snapshot decorative, so this recomputes each count from the repository and
// fails when the paragraph and the code disagree.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');

const audit=fs.readFileSync('AUDIT.md','utf8');
const start=audit.indexOf('### Verification snapshot');
assert.ok(start>0,'the audit must carry a verification snapshot');
const snapshot=audit.slice(start,audit.indexOf('\n### ',start+5));
assert.ok(snapshot.length>200,'the snapshot paragraph must be present');

const stated=pattern=>{
  const match=snapshot.match(pattern);
  assert.ok(match,`the snapshot must state ${pattern}`);
  return Number(match[1]);
};

const scripts=fs.readdirSync('tests').filter(name=>name.endsWith('.test.cjs'));
const postgres=scripts.filter(name=>name.includes('postgres'));
assert.equal(stated(/All (\d+) Node test scripts passed/),scripts.length,'the stated test-script count is the number of test files');
assert.equal(stated(/the (\d+) PostgreSQL-dependent checks/),postgres.length,'the stated PostgreSQL count is the number of PostgreSQL test files');

// The ledger job is the only place those twenty run against a real server.
const workflow=fs.readFileSync('.github/workflows/checks.yml','utf8');
const ciPostgres=[...workflow.matchAll(/node tests\/([A-Za-z0-9-]+\.test\.cjs)/g)].map(match=>match[1]).sort();
assert.deepEqual(ciPostgres,postgres.slice().sort(),'the ledger job runs every PostgreSQL test, and nothing else');

// The preview job is the only place the pages are opened in a browser.
const specs=fs.readdirSync('browser-tests').filter(name=>name.endsWith('.spec.cjs'));
const specTests=specs.reduce((total,name)=>total+fs.readFileSync(path.join('browser-tests',name),'utf8')
  .split('\n').filter(line=>/^\s*test\(/.test(line)).length,0);
assert.equal(stated(/runs (\d+) Playwright specs/),specs.length,'the stated spec count is the number of spec files');
const testsStated=Number(snapshot.match(/holding (\d+) tests/)?.[1]);
assert.equal(testsStated,specTests,'the stated test count is the number of test blocks');
assert.ok(workflow.includes('playwright test'),'the preview job runs Playwright');
// The snapshot used to say the preview job "serves the built site". Most specs
// serve the source files directly and only one builds and drives dist/, so the
// sentence is now pinned to how many specs actually touch the build.
const builtSpecs=specs.filter(name=>/['"]dist['"]|dist\//.test(fs.readFileSync(path.join('browser-tests',name),'utf8'))).length;
assert.ok(snapshot.includes(`(${builtSpecs}/${specs.length} drive \`dist/\`,`),`the snapshot states how many specs drive the build (${builtSpecs}/${specs.length})`);
assert.ok(snapshot.includes('ledger-postgres')&&snapshot.includes('browser-preview'),'the snapshot names every job it counts');

// The closing note names the guards that hold the pass together, and the item
// list stays contiguous: a new entry must take the next number, not a new one.
const closing=audit.slice(audit.indexOf('### What this audit covered'));
assert.ok(closing.length>500,'the audit must close with what the pass covered');
for(const guard of ['tests/views.test.cjs','tests/copy-constants.test.cjs','tests/audit-snapshot.test.cjs']){
  assert.ok(closing.includes(guard),`the closing note names ${guard}`);
}
const pass=audit.slice(audit.indexOf('### Fixed in this pass'),audit.indexOf('### Cap change'));
const numbers=[...pass.matchAll(/^(\d+)\. \*\*/gm)].map(match=>Number(match[1]));
assert.ok(numbers.length>0,'the item list must exist');
assert.deepEqual(numbers,numbers.map((_,index)=>index+1),'the item list is numbered 1..n with no gaps');
// The closing note states how many items the pass holds; a stale range would make
// the summary claim less than the list does.
const range=closing.match(/Items (\d+)–(\d+) of \*Fixed in this pass\*/);
assert.ok(range,'the closing note states the item range');
assert.equal(Number(range[2]),numbers.length,'the closing range ends at the last item');
assert.equal(Number(range[1]),1,'the closing range starts at the first item');

// Tracked scripts, when the checkout carries its history (CI does; a tarball need not).
let tracked=null;
try{ tracked=execFileSync('git',['ls-files'],{encoding:'utf8'}).split('\n').filter(Boolean); }catch{ tracked=null; }
if(tracked){
  const scriptsOnDisk=tracked.filter(file=>/\.(c|m)?js$/.test(file));
  assert.equal(stated(/for (\d+) tracked JavaScript\/CommonJS files/),scriptsOnDisk.length,'the stated tracked-script count is the number of tracked JS/CJS files');
  for(const name of scripts) assert.ok(tracked.includes(`tests/${name}`),`${name} is tracked, so CI runs it`);
  for(const name of specs) assert.ok(tracked.includes(`browser-tests/${name}`),`${name} is tracked, so CI runs it`);
  // The syntax check derives its list from git, so it cannot fall behind the tree
  // the way a hand-maintained list did twice.
  assert.ok(workflow.includes(`git ls-files -z '*.js' '*.cjs' | while IFS= read -r -d '' f; do node --check "$f"; done`),
    'the syntax check derives its list from git and checks every tracked script');
  assert.equal(/for f in app\.js /.test(workflow),false,'the hand-maintained syntax-check list is gone');
}
console.log('Audit snapshot counts match the repository.');
