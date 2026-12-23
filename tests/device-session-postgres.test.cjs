'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createDeviceSessions}=require('../server/device-session.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL device session test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1});
 const schema='session_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:5,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/user-identity.sql','utf8'));await pool.query(fs.readFileSync('server/sql/device-session.sql','utf8'));
  const user=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3)',[user,'https://id.example','test']);
  const a=createDeviceSessions(pool),b=createDeviceSessions(pool);
  const pc=await a.issue(user),phone=await b.issue(user);assert.notEqual(pc.token,phone.token);
  assert.equal((await b.lookup(pc.token)).user_id,user);assert.equal((await a.lookup(phone.token)).user_id,user);
  assert.equal(await a.revoke(pc.token),true);assert.equal(await b.lookup(pc.token),null);assert.equal((await a.lookup(phone.token)).user_id,user);
  const rows=await pool.query('SELECT session_digest FROM app_device_session');assert.equal(rows.rows.length,1);assert.notEqual(rows.rows[0].session_digest.toString('utf8'),phone.token);
  // Explicitly set both timestamps in one statement to satisfy the constraint.
  await pool.query("UPDATE app_device_session SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day'");
  assert.equal(await a.lookup(phone.token),null);
  await assert.rejects(()=>a.issue(crypto.randomUUID()),{code:'23503'});
  console.log('PostgreSQL device session isolation and revocation checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
