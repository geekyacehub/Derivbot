'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Isolated PostgreSQL control intents; no worker, broker, real accounts or trades.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {Pool}=require('pg');
const {createWorkerControl}=require('../server/worker-control.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL worker control test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1}),schema='worker_control_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','worker-control.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const ownerId=crypto.randomUUID(),other=crypto.randomUUID();
  await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[ownerId,'https://example.test','owner',other,'other']);
  const a=createWorkerControl(pool),b=createWorkerControl(pool),demo={ownerId,accountId:'VRTC_TEST'},real={ownerId,accountId:'CR_TEST'};
  const registration=await a.registerVerifiedAccount({...demo,mode:'demo'});assert.equal(registration.state,'stopped');assert.equal(registration.generation,'1');
  assert.equal(await b.registerVerifiedAccount({ownerId:other,accountId:demo.accountId,mode:'demo'}),null);
  assert.equal(await b.status({ownerId:other,accountId:demo.accountId}),null);
  assert.equal(await b.stop({ownerId:other,accountId:demo.accountId}),null);
  assert.equal(await b.requestStart({...demo,ownerId:other,expectedGeneration:'1'}),null);
  await a.registerVerifiedAccount({...real,mode:'real'});
  assert.equal(await a.requestStart({...real,expectedGeneration:'1'}),null);
  assert.equal((await a.requestStart({...real,expectedGeneration:'1',realConfirmed:true})).state,'requested');
  assert.equal((await b.stop(real)).state,'stopped');assert.equal(await a.requestStart({...real,expectedGeneration:'1',realConfirmed:true}),null);
  const starts=await Promise.all([a.requestStart({...demo,expectedGeneration:'1'}),b.requestStart({...demo,expectedGeneration:'1'})]);
  assert.equal(starts.filter(Boolean).length,1);assert.equal((await a.status(demo)).state,'requested');
  await pool.query("UPDATE worker_account_control SET request_expires_at=clock_timestamp()-interval '1 second' WHERE account_id=$1",[demo.accountId]);
  assert.equal((await b.status(demo)).state,'expired');assert.equal(await b.requestStart({...demo,expectedGeneration:'1'}),null);
  await b.stop(demo);
  // An explicit stop wins whether the concurrent stale start commits first or
  // second; every stop increments the generation to invalidate older intents.
  for(let i=0;i<12;i++){
   const before=await a.status(demo);
   const [,stopped]=await Promise.all([a.requestStart({...demo,expectedGeneration:before.generation}),b.stop(demo)]);
   assert.equal(stopped.state,'stopped');const after=await b.status(demo);assert.equal(after.state,'stopped');
   assert.equal(BigInt(after.generation),BigInt(before.generation)+1n);
   assert.equal(await a.requestStart({...demo,expectedGeneration:before.generation}),null);
  }
  assert.equal(await a.requestStart({...demo,expectedGeneration:'-1'}),null);
  assert.equal(await a.status({...demo,accountId:'bad account'}),null);
  console.log('PostgreSQL worker-control intent isolation and stop races passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
