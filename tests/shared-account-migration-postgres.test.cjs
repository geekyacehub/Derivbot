'use strict';
// Dedicated disposable PostgreSQL only. Creates and removes its own schema.
// Never run against a database with real accounts or existing dbx_shared data.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{Pool}=require('pg');
const {applyCandidateSharedAccountMigration}=require('../server/shared-account-migration.cjs');
const {checkCandidateSharedAccountSchema}=require('../server/shared-account-schema-check.cjs');
const {createUserIdentityMapper}=require('../server/user-identity.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
(async()=>{
 if(!process.env.ORDER_LEDGER_TEST_DATABASE_URL){console.log('Candidate shared migration PostgreSQL checks skipped: no dedicated test DB');return;}
 const pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8});let created=false,runtime;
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
  runtime=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:2,options:'-c search_path=pg_catalog,dbx_shared,pg_temp'});
  // Actual account stores use unqualified table names. Verify they resolve to
  // the dedicated schema, using only synthetic identity and session data.
  const mapper=createUserIdentityMapper({db:runtime,allowedIssuers:['https://example.test']});
  const mapped=await mapper.resolveVerifiedSubject({issuer:'https://example.test',subject:'synthetic-runtime'});
  const sessions=createDeviceSessions(runtime),session=await sessions.issue(mapped);
  assert.equal((await sessions.lookup(session.token)).user_id,mapped);
  const user=crypto.randomUUID();await pool.query("INSERT INTO dbx_shared.app_identity(user_id,issuer,subject) VALUES ($1,'https://example.test','synthetic')",[user]);
  assert.equal((await applyCandidateSharedAccountMigration({db:pool})).state,'already-initialized');
  await pool.query("UPDATE dbx_shared.dbx_schema_manifest SET checksum='invalid'");
  await assert.rejects(()=>applyCandidateSharedAccountMigration({db:pool}),/Shared schema migration failed/);
  await assert.rejects(()=>checkCandidateSharedAccountSchema(runtime),/Shared account schema unavailable/);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM dbx_shared.app_identity')).rows[0].n,2);
 }finally{if(runtime)await runtime.end();if(created)await pool.query('DROP SCHEMA dbx_shared CASCADE');await pool.end();}
 console.log('Candidate shared-account migration checks passed on disposable PostgreSQL');
})().catch(e=>{console.error(e);process.exitCode=1});
