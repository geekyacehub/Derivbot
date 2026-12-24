'use strict';
// The main OAuth service is started by running server/main-trading-entry.cjs, and
// when it refuses to start the only thing an operator sees is one line naming the
// stage. Those stage names are a hand-maintained table, so this pins them to the
// codes the modules actually throw and runs the entry point for real.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {spawnSync}=require('node:child_process');

const entry=fs.readFileSync('server/main-trading-entry.cjs','utf8');
const storage=fs.readFileSync('server/main-oauth-pg.cjs','utf8');
const stages=group=>new Set([...entry.matchAll(new RegExp(`^\\s{6}(MAIN_OAUTH_${group}_[A-Z_]+):`,'gm'))].map(match=>match[1]));
const configurationStages=stages('CONFIG'),storageStages=stages('STORAGE');
assert.ok(configurationStages.size>10,'the entry names its configuration stages');
assert.ok(storageStages.size>3,'the entry names its storage stages');
for(const [code,label] of [...entry.matchAll(/^\s{6}(MAIN_OAUTH_[A-Z_]+):'([^']+)',$/gm)].map(m=>[m[1],m[2]])){
  assert.ok(label.trim().length>5,`${code} has a human-readable stage`);
}

// Every configuration code either module can raise has its own stage, so an
// operator is told which variable is wrong rather than "configuration validation".
const configCodes=new Set([
  ...[...entry.matchAll(/configError\('([A-Z_]+)'/g)].map(match=>`MAIN_OAUTH_CONFIG_${match[1]}`),
  ...[...storage.matchAll(/invalid\('([A-Z_]+)'\)/g)].map(match=>`MAIN_OAUTH_CONFIG_${match[1]}`)
]);
assert.ok(configCodes.size>=15,`the modules raise ${configCodes.size} configuration codes`);
for(const code of configCodes)assert.ok(configurationStages.has(code),`${code} has a named stage`);

// Every storage code has its own stage: the fixed ones raised inline, and the
// schema-check codes the storage module passes through from its checks.
const storageCodes=new Set([
  ...[...storage.matchAll(/failureCode='([A-Z_]+)'/g)].map(match=>`MAIN_OAUTH_STORAGE_${match[1]}`),
  ...([...storage.matchAll(/MAIN_OAUTH_STORAGE_SCHEMA_\(\?:([A-Z_|]+)\)/g)][0]?.[1]||'').split('|').map(name=>`MAIN_OAUTH_STORAGE_SCHEMA_${name}`)
]);
assert.ok(storageCodes.size>=8,`the storage module raises ${storageCodes.size} codes`);
for(const code of storageCodes)assert.ok(storageStages.has(code),`${code} has a named stage`);

// Run the entry point for real: it must refuse with the specific stage, exit
// non-zero, never claim to have started and never echo a secret.
const BACKEND='https://oauth.derivbot.geekyacedigitalhub.com';
const UI='https://derivbot.geekyacedigitalhub.com';
const storageKey=Buffer.alloc(32,17).toString('base64url');
const databasePassword='synthetic-password-do-not-print';
const env={OAUTH_MAIN_ENABLE:'1',OAUTH_MAIN_ORIGIN:BACKEND,OAUTH_MAIN_UI_ORIGIN:UI,OAUTH_MAIN_RETURN_URL:UI+'/',OAUTH_MAIN_CLIENT_ID:'oauth-client-test',OAUTH_MAIN_DATABASE_URL:`postgresql://derivbot_main_oauth_runtime:${databasePassword}@db.example:5432/main_oauth`,OAUTH_MAIN_STORAGE_KEY:storageKey,OAUTH_MAIN_STORAGE_KEY_ID:'v1',OAUTH_MAIN_LISTEN:'127.0.0.1',OAUTH_MAIN_DERIV_APP_ID:'3537r7fsf72xi3NPXfIaH'};
const run=overrides=>{
  const childEnv={PATH:process.env.PATH||'',...overrides};
  const result=spawnSync(process.execPath,['server/main-trading-entry.cjs'],{env:childEnv,encoding:'utf8',timeout:30000});
  const output=`${result.stdout}${result.stderr}`;
  assert.equal(result.status,1,`the entry exits non-zero (${output.trim()||'no output'})`);
  assert.doesNotMatch(output,/started/,'nothing claims the service started');
  assert.equal(output.includes(databasePassword),false,'the database password is never printed');
  assert.equal(output.includes(storageKey),false,'the storage key is never printed');
  return output;
};
assert.match(run({}),/Main OAuth startup failed during OAUTH_MAIN_ENABLE validation\./,'an unconfigured environment names the enable variable');
assert.match(run({...env,OAUTH_MAIN_ORIGIN:'https://example.test'}),/Main OAuth startup failed during OAUTH_MAIN_ORIGIN validation\./);
const withoutAppId={...env};delete withoutAppId.OAUTH_MAIN_DERIV_APP_ID;
assert.match(run(withoutAppId),/Main OAuth startup failed during OAUTH_MAIN_DERIV_APP_ID validation\./,'a missing app id names its own variable, not a generic stage');
assert.match(run({...env,OAUTH_MAIN_DERIV_APP_ID:'not a valid id'}),/Main OAuth startup failed during OAUTH_MAIN_DERIV_APP_ID validation\./);
assert.match(run({...env,OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:synthetic-password-do-not-print@db.example:5432/main_oauth?unknown=1'}),/Main OAuth startup failed during OAUTH_MAIN_DATABASE_URL connection-options validation\./);
assert.match(run({...env,OAUTH_MAIN_STORAGE_KEY:'short'}),/Main OAuth startup failed during OAUTH_MAIN_STORAGE_KEY validation\./);
console.log('Main OAuth startup stages and refusal checks passed');
