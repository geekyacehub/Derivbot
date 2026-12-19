'use strict';
// Dedicated test PostgreSQL database and synthetic tokens only.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createDerivAuthorizationStore}=require('../server/deriv-authorization-store.cjs');
(async()=>{
 if(!process.env.ORDER_LEDGER_TEST_DATABASE_URL){console.log('PostgreSQL encrypted authorization test skipped: no dedicated test DB configured');return;}
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='authorization_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/user-identity.sql','utf8'));await pool.query(fs.readFileSync('server/sql/deriv-authorization.sql','utf8'));
  const user=crypto.randomUUID(),other=crypto.randomUUID(),key=crypto.randomBytes(32);
  await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[user,'https://id.example','alice',other,'bob']);
  const one=createDerivAuthorizationStore({db:pool,keyId:'testkey',key}),two=createDerivAuthorizationStore({db:pool,keyId:'testkey',key});
  const expiresMs=Date.now()+60000,attempts=await Promise.all([one.put({userId:user,token:'mock-secret-a',expiresMs,expectedVersion:null}),two.put({userId:user,token:'mock-secret-b',expiresMs,expectedVersion:null})]);
  assert.equal(attempts.filter(Boolean).length,1);const first=attempts.find(Boolean);let seen;
  assert.equal((await two.withToken(user,token=>{seen=token;})).ok,true);assert.ok(['mock-secret-a','mock-secret-b'].includes(seen));
  const row=(await pool.query('SELECT ciphertext FROM deriv_authorization WHERE user_id=$1',[user])).rows[0];assert.equal(row.ciphertext.includes(Buffer.from(seen)),false);
  const replaced=await Promise.all([one.put({userId:user,token:'next-one',expiresMs,expectedVersion:first.version}),two.put({userId:user,token:'next-two',expiresMs,expectedVersion:first.version})]);
  assert.equal(replaced.filter(Boolean).length,1);const second=replaced.find(Boolean);
  assert.equal(await one.invalidate(user,first.version),false);assert.equal((await one.withToken(user,()=>{})).version,second.version);
  assert.deepEqual(await two.withToken(other,()=>{}),{ok:false,error:'reauthorize'});
  // Modifying expiry independently makes authentication fail rather than extending access.
  await pool.query('UPDATE deriv_authorization SET expires_ms=expires_ms+1000 WHERE user_id=$1',[user]);
  assert.deepEqual(await one.withToken(user,()=>{throw Error('Unexpected token');}),{ok:false,error:'unavailable'});
  await pool.query('UPDATE deriv_authorization SET expires_ms=expires_ms-1000 WHERE user_id=$1',[user]);
  assert.equal(await one.invalidate(user,second.version),true);
  assert.equal(await one.put({userId:user,token:'expired',expiresMs:Date.now()-5000,expectedVersion:null}),null);
  console.log('PostgreSQL encrypted authorization persistence and concurrency checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
