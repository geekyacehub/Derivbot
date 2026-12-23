'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Disposable PostgreSQL schema and synthetic data only. Never use real accounts.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {Pool}=require('pg');
const {initializeTestAccountSchema}=require('../server/test-account-schema.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'Test account schema PostgreSQL checks','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8}),schemas=[];
 async function makeSchema(){const name='dbx_test_'+crypto.randomBytes(8).toString('hex');await pool.query(`CREATE SCHEMA "${name}"`);schemas.push(name);return name;}
 try{
  const schema=await makeSchema();
  const first=await Promise.all([initializeTestAccountSchema({db:pool,schema}),initializeTestAccountSchema({db:pool,schema})]);
  assert.deepEqual(first.map(x=>x.state).sort(),['already-initialized','initialized']);
  const tables=await pool.query('SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname=$1 ORDER BY tablename',[schema]);
  assert.deepEqual(tables.rows.map(x=>x.tablename),['app_device_session','app_identity','app_login_attempt','app_oidc_transaction','deriv_authorization','deriv_link_attempt','test_schema_manifest']);
  const user=crypto.randomUUID();await pool.query(`INSERT INTO "${schema}".app_identity(user_id,issuer,subject) VALUES ($1,$2,$3)`,[user,'https://example.test','synthetic']);
  assert.equal((await initializeTestAccountSchema({db:pool,schema})).state,'already-initialized');
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "${schema}".app_identity`)).rows[0].n,1);
  await pool.query(`UPDATE "${schema}".test_schema_manifest SET checksum='invalid' WHERE name='device-session.sql'`);
  await assert.rejects(initializeTestAccountSchema({db:pool,schema}),/manifest mismatch/);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "${schema}".app_identity`)).rows[0].n,1);
  const occupied=await makeSchema();await pool.query(`CREATE TABLE "${occupied}".existing(value text)`);
  await assert.rejects(initializeTestAccountSchema({db:pool,schema:occupied}),/not empty/);
  assert.ok((await pool.query('SELECT pg_catalog.to_regclass($1) AS name',[occupied+'.existing'])).rows[0].name);
  const rollback=await makeSchema();
  const failing={connect:async()=>{
   const real=await pool.connect();return {query:(sql,args)=>{if(typeof sql==='string'&&sql.includes('CREATE TABLE app_oidc_transaction'))throw Error('synthetic migration failure');return real.query(sql,args);},release:()=>real.release()};
  }};
  await assert.rejects(initializeTestAccountSchema({db:failing,schema:rollback}),/synthetic migration failure/);
  const remaining=await pool.query('SELECT count(*)::int AS n FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1',[rollback]);assert.equal(remaining.rows[0].n,0);
  assert.equal((await initializeTestAccountSchema({db:pool,schema:rollback})).state,'initialized');
 }finally{for(const schema of schemas)await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await pool.end();}
 console.log('Isolated PostgreSQL account schema initialization checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
