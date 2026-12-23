'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Dedicated PostgreSQL, synthetic sessions and transactions only.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {Pool}=require('pg');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createLoginAttemptCleanup}=require('../server/login-attempt-cleanup.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL cleanup test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1}),schema='cleanup_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const user=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3)',[user,'https://example.test','synthetic']);
  const sessions=createDeviceSessions(pool),device=await sessions.issue(user),attempts=createLoginAttempts(pool),cleanup=createLoginAttemptCleanup({db:pool});
  const random=()=>crypto.randomBytes(32).toString('base64url'),hash=s=>crypto.createHash('sha256').update(s,'ascii').digest();
  const tx=createOidcTransactionStore({db:pool,key:crypto.randomBytes(32),keyId:'test'});
  const stale=await tx.begin({state:random(),nonce:random(),verifier:random()});
  await pool.query('INSERT INTO deriv_link_attempt(handle_digest,session_digest,user_id) VALUES ($1,$2,$3)',[hash(stale),hash(device.token),user]);
  // A lost browser cookie prevents callback processing, but does not itself
  // cancel a database row. Expiry must prevent a later claim or issuance.
  const abandoned=await tx.begin({state:random(),nonce:random(),verifier:random()});
  const inFlight=await tx.begin({state:random(),nonce:random(),verifier:random()});
  assert.ok(await tx.claim(inFlight));
  await pool.query("UPDATE app_login_attempt SET created_at=clock_timestamp()-interval '10 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE handle_digest=ANY($1::bytea[])",[[hash(abandoned),hash(inFlight)]]);
  assert.equal(await tx.claim(abandoned),null);
  assert.equal(await attempts.finishAndIssue(inFlight,user),null);
  assert.equal(await cleanup.prune(10),0); // grace period, not immediate cleanup
  assert.equal((await sessions.lookup(device.token)).user_id,user);
  const recent=await attempts.begin(),active=await attempts.begin(),locked=await attempts.begin();
  await pool.query("UPDATE app_login_attempt SET created_at=clock_timestamp()-interval '3 days',expires_at=clock_timestamp()-interval '2 days' WHERE handle_digest=ANY($1::bytea[])",[[hash(stale),hash(active),hash(locked)]]);
  await pool.query("UPDATE app_login_attempt SET issued_session_digest=$2,status='finished' WHERE handle_digest=$1",[hash(active),hash(device.token)]);
  // Lock one stale row and verify the cleaner skips rather than waits for it.
  const client=await pool.connect();
  try{
   await client.query('BEGIN');await client.query('SELECT 1 FROM app_login_attempt WHERE handle_digest=$1 FOR UPDATE',[hash(locked)]);
   assert.equal(await cleanup.prune(1),1);
   assert.equal((await pool.query('SELECT 1 FROM app_oidc_transaction WHERE handle_digest=$1',[hash(stale)])).rowCount,0);
   assert.equal((await pool.query('SELECT 1 FROM deriv_link_attempt WHERE handle_digest=$1',[hash(stale)])).rowCount,0);
   assert.equal(await cleanup.prune(10),0);
   assert.equal((await pool.query('SELECT 1 FROM app_login_attempt WHERE handle_digest=$1',[hash(recent)])).rowCount,1);
   assert.equal((await pool.query('SELECT 1 FROM app_login_attempt WHERE handle_digest=$1',[hash(active)])).rowCount,1);
   await client.query('COMMIT');
  }finally{try{await client.query('ROLLBACK');}finally{client.release();}}
  assert.equal(await cleanup.prune(1),1);
  // An old attempt correlated with a still-live device session is retained.
  assert.equal(await cleanup.prune(10),0);await sessions.revoke(device.token);
  assert.equal(await cleanup.prune(10),1);
  assert.equal((await pool.query('SELECT 1 FROM app_login_attempt WHERE handle_digest=$1',[hash(recent)])).rowCount,1);
  await assert.rejects(()=>cleanup.prune(0));await assert.rejects(()=>cleanup.prune(501));
  console.log('PostgreSQL bounded login-attempt cleanup checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
