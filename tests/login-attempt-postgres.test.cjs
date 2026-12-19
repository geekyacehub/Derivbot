'use strict';
// Real PostgreSQL contention test, with no real provider or credentials.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
(async()=>{
 if(!process.env.ORDER_LEDGER_TEST_DATABASE_URL){console.log('PostgreSQL login attempt test skipped: no dedicated test DB configured');return;}
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='login_attempt_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/login-attempt.sql','utf8'));
  const a=createLoginAttempts(pool),b=createLoginAttempts(pool),handle=await a.begin();
  assert.deepEqual((await Promise.all([a.claim(handle),b.claim(handle)])).sort(),[false,true]);
  assert.equal(await b.cancel(handle),true);assert.equal(await a.finish(handle),false);assert.equal(await a.claim(handle),false);
  const complete=await b.begin();assert.equal(await a.claim(complete),true);assert.equal(await b.finish(complete),true);
  assert.equal(await a.finish(complete),false);assert.equal(await b.cancel(complete),false);
  const expired=await a.begin();
  const expiredDigest=crypto.createHash('sha256').update(expired,'ascii').digest();
  await pool.query("UPDATE app_login_attempt SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day' WHERE handle_digest=$1",[expiredDigest]);
  assert.equal(await b.claim(expired),false);
  const pending=await a.begin();assert.equal(await b.cancel(pending),true);assert.equal(await a.claim(pending),false);
  assert.equal(await a.claim('invalid'),false);
  const rows=await pool.query('SELECT handle_digest FROM app_login_attempt');
  assert.equal(rows.rows.some(r=>r.handle_digest.toString('utf8')===handle),false);
  console.log('PostgreSQL login attempt contention, cancellation and expiry checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
