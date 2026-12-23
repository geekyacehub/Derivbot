'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Real PostgreSQL contention test, with no real provider or credentials.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL login attempt test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='login_attempt_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  for(const name of ['user-identity.sql','device-session.sql','login-attempt.sql'])await pool.query(fs.readFileSync('server/sql/'+name,'utf8'));
  const user=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3)',[user,'https://example.test','subject']);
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
  const sessions=createDeviceSessions(pool);
  const success=await a.begin();assert.equal(await b.claim(success),true);
  const issued=await a.finishAndIssue(success,user);assert.equal((await sessions.lookup(issued.token)).user_id,user);
  assert.equal(await b.finishAndIssue(success,user),null);assert.equal(await b.cancel(success),false);
  const stopped=await a.begin();assert.equal(await a.claim(stopped),true);assert.equal(await b.cancel(stopped),true);
  assert.equal(await a.finishAndIssue(stopped,user),null);
  // A foreign-key failure must roll the attempt transition back as well.
  const failed=await a.begin();assert.equal(await a.claim(failed),true);
  await assert.rejects(()=>a.finishAndIssue(failed,crypto.randomUUID()),{code:'23503'});
  assert.ok(await b.finishAndIssue(failed,user));
  // Whichever database statement wins, cancellation and session creation cannot both succeed.
  for(let i=0;i<20;i++){
   const attempt=await a.begin();assert.equal(await a.claim(attempt),true);
   const [cancelled,session]=await Promise.all([a.cancel(attempt),b.finishAndIssue(attempt,user)]);
   assert.notEqual(cancelled,Boolean(session));
   if(session)assert.equal((await sessions.lookup(session.token)).user_id,user);
  }
  // Logging out using the pending handle also revokes a just-issued session.
  const independent=await sessions.issue(user);
  const late=await a.begin();assert.equal(await a.claim(late),true);
  const lateSession=await b.finishAndIssue(late,user);assert.ok(await sessions.lookup(lateSession.token));
  assert.equal(await a.cancelAndRevoke(late),true);assert.equal(await sessions.lookup(lateSession.token),null);
  assert.ok(await sessions.lookup(independent.token));assert.equal(await a.cancelAndRevoke(late),false);
  for(let i=0;i<20;i++){
   const attempt=await a.begin();assert.equal(await a.claim(attempt),true);
   const [cancelled,session]=await Promise.all([a.cancelAndRevoke(attempt),b.finishAndIssue(attempt,user)]);
   assert.equal(cancelled,true);if(session)assert.equal(await sessions.lookup(session.token),null);
   assert.equal(await b.finishAndIssue(attempt,user),null);
  }
  const rows=await pool.query('SELECT handle_digest FROM app_login_attempt');
  assert.equal(rows.rows.some(r=>r.handle_digest.toString('utf8')===handle),false);
  console.log('PostgreSQL login attempt contention, cancellation and expiry checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
