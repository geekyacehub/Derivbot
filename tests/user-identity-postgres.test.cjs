'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Isolated test database only; no live identities or credentials.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createUserIdentityMapper}=require('../server/user-identity.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL identity mapping test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='identity_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/user-identity.sql','utf8'));
  const mapper=createUserIdentityMapper({db:pool,allowedIssuers:['https://id.example','https://other.example']});
  const claims={issuer:'https://id.example',subject:'User123'};
  const devices=await Promise.all(Array.from({length:10},()=>mapper.resolveVerifiedSubject(claims)));
  assert.equal(new Set(devices).size,1);
  assert.notEqual(await mapper.resolveVerifiedSubject({...claims,subject:'user123'}),devices[0]);
  assert.notEqual(await mapper.resolveVerifiedSubject({...claims,issuer:'https://other.example'}),devices[0]);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n,3);
  console.log('PostgreSQL identity mapping concurrency and isolation checks passed');
 }finally{
  if(pool)await pool.end();
  try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
