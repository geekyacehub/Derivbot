'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Dedicated PostgreSQL and synthetic settlements only; no broker or trades.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {Pool}=require('pg');
const {createWorkerControl}=require('../server/worker-control.cjs');
const {createWorkerReviewJournal}=require('../server/worker-review-journal.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL worker review journal test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1}),schema='worker_journal_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8,options:`-c search_path=${schema}`});
  for(const f of ['user-identity.sql','worker-control.sql','worker-review-journal.sql'])await pool.query(fs.readFileSync('server/sql/'+f,'utf8'));
  const ownerId=crypto.randomUUID(),other=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[ownerId,'https://example.test','owner',other,'other']);
  const control=createWorkerControl(pool),a=createWorkerReviewJournal(pool),b=createWorkerReviewJournal(pool),accountId='VRTC_TEST';
  await control.registerVerifiedAccount({ownerId,accountId,mode:'demo'});
  assert.equal(await a.open({ownerId:other,accountId}),null);
  const run=await a.open({ownerId,accountId}),runId=run.run_id;assert.equal(run.next_sequence,1);assert.equal(run.pnl_cents,'0');
  assert.equal(await b.summary({ownerId:other,runId}),null);
  const event={runId,ownerId,sequence:1,contractId:'101',profitCents:-100};
  assert.equal(await b.recordSettlement({...event,ownerId:other}),null);
  assert.equal(await b.recordSettlement({...event,sequence:2}),null);
  const contested=await Promise.all([a.recordSettlement(event),b.recordSettlement({...event,contractId:'102',profitCents:-200})]);
  assert.equal(contested.filter(Boolean).length,1);const first=contested.find(Boolean);
  assert.equal(first.next_sequence,2);assert.equal(first.loss_streak,1);assert.ok(['-100','-200'].includes(first.pnl_cents));
  assert.equal((await b.summary({runId,ownerId})).pnl_cents,first.pnl_cents);
  assert.equal(await a.recordSettlement(event),null);
  const flat=await a.recordSettlement({...event,sequence:2,contractId:'103',profitCents:0});assert.equal(flat.loss_streak,0);assert.equal(flat.pnl_cents,first.pnl_cents);
  const loss=await b.recordSettlement({...event,sequence:3,contractId:'104',profitCents:-100});assert.equal(loss.loss_streak,1);
  const loss2=await a.recordSettlement({...event,sequence:4,contractId:'105',profitCents:-100});assert.equal(loss2.loss_streak,2);
  const another=await a.open({ownerId,accountId});
  assert.equal(await a.recordSettlement({runId:another.run_id,ownerId,sequence:1,contractId:'103',profitCents:100}),null);
  assert.equal((await a.summary({runId:another.run_id,ownerId})).next_sequence,1);
  await control.registerVerifiedAccount({ownerId,accountId:'VRTC_OTHER',mode:'demo'});
  const otherAccount=await a.open({ownerId,accountId:'VRTC_OTHER'});
  assert.ok(await a.recordSettlement({runId:otherAccount.run_id,ownerId,sequence:1,contractId:'103',profitCents:100}));
  assert.equal(await a.recordSettlement({...event,sequence:5,contractId:'106',profitCents:NaN}),null);
  assert.equal(await a.recordSettlement({...event,sequence:5,contractId:'0',profitCents:100}),null);
  const tooLarge=await a.open({ownerId,accountId});
  assert.ok(await a.recordSettlement({runId:tooLarge.run_id,ownerId,sequence:1,contractId:'107',profitCents:1000000000}));
  assert.equal(await a.recordSettlement({runId:tooLarge.run_id,ownerId,sequence:2,contractId:'108',profitCents:1}),null);
  assert.equal((await a.summary({runId:tooLarge.run_id,ownerId})).next_sequence,2);
  console.log('PostgreSQL synthetic worker review journal checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
