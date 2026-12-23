'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// PostgreSQL and synthetic values only. Not connected to Google or Deriv.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL OIDC transaction test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='oidc_transaction_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:8,options:`-c search_path=${schema}`});
  for(const file of ['login-attempt.sql','oidc-transaction.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const key=crypto.randomBytes(32),a=createOidcTransactionStore({db:pool,key,keyId:'test'}),b=createOidcTransactionStore({db:pool,key,keyId:'test'}),attempts=createLoginAttempts(pool);
  const random=()=>crypto.randomBytes(32).toString('base64url');
  const data={state:random(),nonce:random(),verifier:random()};
  const handle=await a.begin(data);
  const row=await pool.query('SELECT ciphertext FROM app_oidc_transaction');
  for(const v of Object.values(data))assert.equal(row.rows[0].ciphertext.includes(Buffer.from(v)),false);
  const results=await Promise.all([a.claim(handle),b.claim(handle)]);
  assert.equal(results.filter(Boolean).length,1);assert.deepEqual(results.find(Boolean),data);
  const hash=s=>crypto.createHash('sha256').update(s,'ascii').digest();
  const remaining=async h=>(await pool.query('SELECT 1 FROM app_oidc_transaction WHERE handle_digest=$1',[hash(h)])).rowCount;
  assert.equal(await remaining(handle),0,'claimed secrets are removed while attempt remains');
  assert.equal((await pool.query('SELECT status FROM app_login_attempt WHERE handle_digest=$1',[hash(handle)])).rows[0].status,'claimed');
  assert.equal(await a.claim(handle),null);
  assert.equal(await attempts.cancel(handle),true);assert.equal(await attempts.finish(handle),false);
  const cancelled=await a.begin(data);assert.equal(await attempts.cancel(cancelled),true);assert.equal(await b.claim(cancelled),null);
  const tampered=await a.begin(data),digest=crypto.createHash('sha256').update(tampered,'ascii').digest();
  await pool.query("UPDATE app_oidc_transaction SET auth_tag=decode(repeat('00',16),'hex') WHERE handle_digest=$1",[digest]);
  assert.equal(await b.claim(tampered),null);assert.equal(await b.claim(tampered),null);assert.equal(await remaining(tampered),0);
  const wrong=await a.begin(data),other=createOidcTransactionStore({db:pool,key:crypto.randomBytes(32),keyId:'test'});
  assert.equal(await other.claim(wrong),null);assert.equal(await a.claim(wrong),null);assert.equal(await remaining(wrong),0);
  const expired=await a.begin(data),expiredDigest=crypto.createHash('sha256').update(expired,'ascii').digest();
  await pool.query("UPDATE app_login_attempt SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day' WHERE handle_digest=$1",[expiredDigest]);
  assert.equal(await b.claim(expired),null);
  await assert.rejects(()=>a.begin({...data,state:'bad'}));
  console.log('PostgreSQL encrypted OIDC transaction contention and integrity checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
