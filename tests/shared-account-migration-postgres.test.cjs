'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Dedicated disposable PostgreSQL only. Creates and removes its own schema.
// Never run against a database with real accounts or existing dbx_shared data.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{Pool}=require('pg');
const {applyCandidateSharedAccountMigration}=require('../server/shared-account-migration.cjs');
const {checkCandidateSharedAccountSchema}=require('../server/shared-account-schema-check.cjs');
const {createUserIdentityMapper}=require('../server/user-identity.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {grantCandidateRuntimePrivileges}=require('../server/shared-account-runtime-grants.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createDerivLinkAttempts}=require('../server/deriv-link-attempt.cjs');
const {createAtomicDerivBinding}=require('../server/atomic-deriv-binding.cjs');
const {createAtomicDerivUnlink}=require('../server/atomic-deriv-unlink.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'Candidate shared migration PostgreSQL checks','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8});let created=false,roleCreated=false,runtime;
 try{
  // Deliberately fail, rather than touching any pre-existing schema.
  await pool.query('CREATE SCHEMA dbx_shared');created=true;
  await assert.rejects(()=>checkCandidateSharedAccountSchema(pool),/Shared account schema unavailable/);
  await pool.query('CREATE TABLE dbx_shared.preexisting(value text)');
  await assert.rejects(()=>applyCandidateSharedAccountMigration({db:pool}),/Shared schema migration failed/);
  assert.equal((await pool.query("SELECT pg_catalog.to_regclass('dbx_shared.preexisting') AS name")).rows[0].name,'dbx_shared.preexisting');
  await pool.query('DROP TABLE dbx_shared.preexisting');
  const failing={connect:async()=>{
   const real=await pool.connect();return {query:(sql,args)=>{if(typeof sql==='string'&&sql.includes('CREATE TABLE app_oidc_transaction'))throw Error('synthetic failure');return real.query(sql,args);},release:()=>real.release()};
  }};
  await assert.rejects(()=>applyCandidateSharedAccountMigration({db:failing}),/Shared schema migration failed/);
  assert.equal((await pool.query("SELECT pg_catalog.to_regclass('dbx_shared.dbx_schema_manifest') AS name")).rows[0].name,null);
  const states=await Promise.all([applyCandidateSharedAccountMigration({db:pool}),applyCandidateSharedAccountMigration({db:pool})]);
  assert.deepEqual(states.map(x=>x.state).sort(),['already-initialized','initialized']);
  const tables=await pool.query("SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='dbx_shared' ORDER BY tablename");
  assert.deepEqual(tables.rows.map(x=>x.tablename),['app_device_session','app_identity','app_login_attempt','app_oidc_transaction','dbx_schema_manifest','deriv_authorization','deriv_link_attempt']);
  assert.equal(await checkCandidateSharedAccountSchema(pool),true);
  await assert.rejects(()=>checkCandidateSharedAccountSchema(pool,{requireRuntimeRole:true}),/Shared account schema unavailable/);
  // Never overwrite or remove a role that existed before this dedicated test.
  await pool.query('CREATE ROLE dbx_shared_runtime LOGIN');roleCreated=true;
  await pool.query('GRANT USAGE ON SCHEMA dbx_shared TO PUBLIC');
  await assert.rejects(()=>grantCandidateRuntimePrivileges({db:pool}),/Shared runtime grants failed/);
  await pool.query('REVOKE USAGE ON SCHEMA dbx_shared FROM PUBLIC');
  await pool.query('GRANT SELECT ON dbx_shared.dbx_schema_manifest TO PUBLIC');
  await assert.rejects(()=>grantCandidateRuntimePrivileges({db:pool}),/Shared runtime grants failed/);
  await pool.query('REVOKE SELECT ON dbx_shared.dbx_schema_manifest FROM PUBLIC');
  await pool.query('GRANT SELECT(subject) ON dbx_shared.app_identity TO PUBLIC');
  await assert.rejects(()=>grantCandidateRuntimePrivileges({db:pool}),/Shared runtime grants failed/);
  await pool.query('REVOKE SELECT(subject) ON dbx_shared.app_identity FROM PUBLIC');
  await pool.query('GRANT SELECT ON dbx_shared.dbx_schema_manifest TO dbx_shared_runtime');
  await assert.rejects(()=>grantCandidateRuntimePrivileges({db:pool}),/Shared runtime grants failed/);
  await pool.query('REVOKE SELECT ON dbx_shared.dbx_schema_manifest FROM dbx_shared_runtime');
  assert.deepEqual(await grantCandidateRuntimePrivileges({db:pool}),{state:'granted'});
  await assert.rejects(()=>grantCandidateRuntimePrivileges({db:pool}),/Shared runtime grants failed/);
  runtime=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:2,options:'-c role=dbx_shared_runtime -c search_path=pg_catalog,dbx_shared,pg_temp'});
  assert.equal((await runtime.query('SELECT current_user AS name')).rows[0].name,'dbx_shared_runtime');
  assert.equal(await checkCandidateSharedAccountSchema(runtime,{requireRuntimeRole:true}),true);
  await pool.query('GRANT DELETE ON dbx_shared.deriv_authorization TO dbx_shared_runtime');
  await assert.rejects(()=>checkCandidateSharedAccountSchema(runtime,{requireRuntimeRole:true}),/Shared account schema unavailable/);
  await pool.query('REVOKE DELETE ON dbx_shared.deriv_authorization FROM dbx_shared_runtime');
  await pool.query('GRANT UPDATE(subject) ON dbx_shared.app_identity TO dbx_shared_runtime');
  await assert.rejects(()=>checkCandidateSharedAccountSchema(runtime,{requireRuntimeRole:true}),/Shared account schema unavailable/);
  await pool.query('REVOKE UPDATE(subject) ON dbx_shared.app_identity FROM dbx_shared_runtime');
  await pool.query('GRANT USAGE ON SCHEMA dbx_shared TO PUBLIC');
  await assert.rejects(()=>checkCandidateSharedAccountSchema(runtime,{requireRuntimeRole:true}),/Shared account schema unavailable/);
  await pool.query('REVOKE USAGE ON SCHEMA dbx_shared FROM PUBLIC');
  assert.equal(await checkCandidateSharedAccountSchema(runtime,{requireRuntimeRole:true}),true);
  // Actual account stores use unqualified table names. Verify they resolve to
  // the dedicated schema under the restricted role, using only synthetic data.
  const mapper=createUserIdentityMapper({db:runtime,allowedIssuers:['https://example.test']});
  const mappedIds=await Promise.all(Array.from({length:10},()=>mapper.resolveVerifiedSubject({issuer:'https://example.test',subject:'synthetic-runtime'})));
  assert.equal(new Set(mappedIds).size,1);const mapped=mappedIds[0];
  const sessions=createDeviceSessions(runtime),session=await sessions.issue(mapped);
  assert.equal((await sessions.lookup(session.token)).user_id,mapped);
  const attempts=createLoginAttempts(runtime),tx=createOidcTransactionStore({db:runtime,key:crypto.randomBytes(32),keyId:'test'}),random=()=>crypto.randomBytes(32).toString('base64url');
  const one=await tx.begin({state:random(),nonce:random(),verifier:random()});assert.ok(await tx.claim(one));assert.ok(await attempts.finishAndIssue(one,mapped));
  const link=createDerivLinkAttempts({db:runtime,transactions:tx,attempts}),state=random(),verifier=random();
  const handle=await link.begin({session:session.token,userId:mapped,expectedVersion:null,state,verifier});assert.ok(await link.claim(handle,session.token));
  const key=crypto.randomBytes(32),binder=createAtomicDerivBinding({db:runtime,key,keyId:'auth'}),unlinker=createAtomicDerivUnlink({db:runtime,key,keyId:'auth'});
  assert.equal(await binder.bind({handle,session:session.token,userId:mapped,expectedVersion:null,token:'synthetic-token',expiresMs:Date.now()+60000}),true);
  assert.equal(await unlinker.unlink(session.token),true);
  await assert.rejects(()=>runtime.query('DELETE FROM dbx_shared.deriv_authorization'));
  await assert.rejects(()=>runtime.query('DELETE FROM dbx_shared.app_identity'));
  await assert.rejects(()=>runtime.query('UPDATE dbx_shared.app_identity SET user_id=$1',[crypto.randomUUID()]));
  await assert.rejects(()=>runtime.query("UPDATE dbx_shared.app_identity SET subject='different'"));
  assert.equal(await sessions.revoke(session.token),true);
  const user=crypto.randomUUID();await pool.query("INSERT INTO dbx_shared.app_identity(user_id,issuer,subject) VALUES ($1,'https://example.test','synthetic')",[user]);
  assert.equal((await applyCandidateSharedAccountMigration({db:pool})).state,'already-initialized');
  await pool.query("UPDATE dbx_shared.dbx_schema_manifest SET checksum='invalid'");
  await assert.rejects(()=>applyCandidateSharedAccountMigration({db:pool}),/Shared schema migration failed/);
  await assert.rejects(()=>checkCandidateSharedAccountSchema(runtime),/Shared account schema unavailable/);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM dbx_shared.app_identity')).rows[0].n,2);
 }finally{if(runtime)await runtime.end();if(created)await pool.query('DROP SCHEMA dbx_shared CASCADE');if(roleCreated)await pool.query('DROP ROLE dbx_shared_runtime');await pool.end();}
 console.log('Candidate shared-account migration checks passed on disposable PostgreSQL');
})().catch(e=>{console.error(e);process.exitCode=1});
