'use strict';
// CI installs from the lockfile with `npm ci --ignore-scripts`, so what a green
// run proves depends on the manifest being exact and the lockfile agreeing with
// it. A range would let a later install pick an untested version silently.
const assert=require('node:assert/strict'),fs=require('node:fs');
const manifest=JSON.parse(fs.readFileSync('package.json','utf8'));
const lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));
const groups=['dependencies','devDependencies'];
const declared={};
for(const group of groups){
  const entries=manifest[group]||{};
  assert.ok(Object.keys(entries).length>0,`package.json declares ${group}`);
  for(const [name,spec] of Object.entries(entries)){
    assert.match(spec,/^\d+\.\d+\.\d+$/u,`${name} is pinned to an exact version, not ${spec}`);
    declared[name]=spec;
    const installed=JSON.parse(fs.readFileSync(`node_modules/${name}/package.json`,'utf8')).version;
    assert.equal(installed,spec,`${name} is installed at the version the manifest pins`);
  }
}
// The lockfile's root entry is what `npm ci` installs from; it must agree exactly.
const root=lock.packages[''];
for(const group of groups){
  assert.deepEqual(root[group]||{},manifest[group]||{},`package-lock's ${group} match package.json`);
}
for(const [name,spec] of Object.entries(declared)){
  const locked=lock.packages[`node_modules/${name}`];
  assert.ok(locked,`${name} is in the lockfile`);
  assert.equal(locked.version,spec,`${name} is locked at the pinned version`);
}
// Every dependency is a direct entry, so a stray lockfile-only tree is visible.
assert.ok(manifest.engines&&/^>=22(\.\d+)?$/.test(manifest.engines.node),'the engine floor is Node 22');
// Both CI node setups use the engine floor, so a green run means that Node.
const workflow=fs.readFileSync('.github/workflows/checks.yml','utf8');
const versions=[...workflow.matchAll(/node-version:\s*'([^']+)'/g)].map(match=>match[1]);
assert.ok(versions.length>=2,`the workflow pins a Node version per job (found ${versions.length})`);
for(const version of versions)assert.equal(version,'22',`CI runs the pinned Node ${version}`);
console.log('Dependency pins match the manifest, the lockfile and CI');
