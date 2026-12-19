'use strict';
// Dedicated PostgreSQL and synthetic values only; no Google or Deriv contact.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {Pool}=require('pg');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createDerivLinkAttempts}=require('../server/deriv-link-attempt.cjs');
(async()=>{
 if(!process.env.ORDER_LEDGER_TEST_DATABASE_URL){console.log('PostgreSQL Deriv link attempt test skipped: no dedicated test DB configured');return;}
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1}),schema='deriv_attempt_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const user=crypto.randomUUID(),other=crypto.randomUUID();
  await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[user,'https://example.test','user',other,'other']);
  const sessions=createDeviceSessions(pool),pc=await sessions.issue(user),phone=await sessions.issue(user),stranger=await sessions.issue(other),key=crypto.randomBytes(32);
  const attempts=createLoginAttempts(pool),instance=()=>createDerivLinkAttempts({db:pool,attempts,transactions:createOidcTransactionStore({db:pool,key,keyId:'test'})});
  const a=instance(),b=instance(),random=()=>crypto.randomBytes(32).toString('base64url');
  const state=random(),verifier=random(),version=crypto.randomUUID(),data={session:pc.token,userId:user,expectedVersion:version,state,verifier};
  const handle=await a.begin(data);
  assert.equal(await b.claim(handle,phone.token),null);assert.equal(await b.claim(handle,stranger.token),null);
  const results=await Promise.all([a.claim(handle,pc.token),b.claim(handle,pc.token)]);
  assert.equal(results.filter(Boolean).length,1);assert.deepEqual(results.find(Boolean),{userId:user,expectedVersion:version,state,verifier});
  assert.equal(await a.claim(handle,pc.token),null);
  const raw=await pool.query('SELECT b.session_digest,t.ciphertext FROM deriv_link_attempt b JOIN app_oidc_transaction t USING(handle_digest) WHERE b.handle_digest=$1',[crypto.createHash('sha256').update(handle,'ascii').digest()]);
  assert.equal(raw.rows[0].session_digest.includes(Buffer.from(pc.token)),false);
  assert.equal(raw.rows[0].ciphertext.includes(Buffer.from(verifier)),false);
  await assert.rejects(()=>a.begin({...data,userId:other}));
  const revoked=await a.begin({...data,expectedVersion:null});await sessions.revoke(pc.token);assert.equal(await b.claim(revoked,pc.token),null);
  const cancelled=await a.begin({...data,session:phone.token});assert.equal(await attempts.cancel(cancelled),true);assert.equal(await b.claim(cancelled,phone.token),null);
  const damaged=await a.begin({...data,session:phone.token});
  await pool.query("UPDATE app_oidc_transaction SET auth_tag=decode(repeat('00',16),'hex') WHERE handle_digest=$1",[crypto.createHash('sha256').update(damaged,'ascii').digest()]);
  assert.equal(await b.claim(damaged,phone.token),null);assert.equal(await a.claim(damaged,phone.token),null);
  console.log('PostgreSQL shared Deriv link attempt binding and contention checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
