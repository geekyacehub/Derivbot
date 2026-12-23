'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Synthetic PostgreSQL coordination only. No worker or broker calls are made.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {Pool}=require('pg');
const {createWorkerControl}=require('../server/worker-control.cjs');
const {createWorkerLease}=require('../server/worker-lease.cjs');
const {createFencedOrderLedger}=require('../server/fenced-order-ledger.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL fenced ledger test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1}),schema='fenced_order_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:10,options:`-c search_path=${schema}`});
  for(const f of ['user-identity.sql','worker-control.sql','worker-lease.sql','order-ledger.sql','fenced-order-ledger.sql'])await pool.query(fs.readFileSync('server/sql/'+f,'utf8'));
  const ownerId=crypto.randomUUID(),other=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[ownerId,'https://example.test','owner',other,'other']);
  const control=createWorkerControl(pool),leases=createWorkerLease(pool),ledger=createFencedOrderLedger(pool);
  async function setup(accountId,mode='demo'){
   await control.registerVerifiedAccount({ownerId,accountId,mode});
   const requested=await control.requestStart({ownerId,accountId,expectedGeneration:'1',realConfirmed:mode==='real'});assert.ok(requested);
   const lease=await leases.acquire({accountId,workerId:'worker_a'},30000);assert.ok(lease);
   return {ownerId,accountId,workerId:'worker_a',fence:lease.fence,controlGeneration:requested.generation,mode,orderId:'order_'+accountId};
  }
  const first=await setup('VRTC_A');
  assert.equal(await ledger.prepare({...first,ownerId:other}),null);assert.equal(await ledger.prepare({...first,mode:'real'}),null);
  assert.equal(await ledger.prepare({...first,fence:'2'}),null);
  const contenders=await Promise.all([ledger.prepare(first),ledger.prepare({...first,orderId:'other_order'})]);
  assert.equal(contenders.filter(Boolean).length,1);const winning=contenders[0]?first:{...first,orderId:'other_order'};
  assert.equal(await ledger.markSending({...winning,workerId:'worker_b'}),null);
  const sends=await Promise.all([ledger.markSending(winning),ledger.markSending(winning)]);assert.equal(sends.filter(Boolean).length,1);
  await control.stop({ownerId,accountId:first.accountId});
  assert.equal((await pool.query('SELECT state FROM shared_order_ledger WHERE order_id=$1',[winning.orderId])).rows[0].state,'sending');
  assert.equal(await ledger.prepare({...first,orderId:'after_stop'}),null);
  const stopped=await setup('VRTC_STOP');assert.equal((await ledger.prepare(stopped)).state,'prepared');await control.stop(stopped);
  assert.equal(await ledger.markSending(stopped),null);assert.equal((await pool.query('SELECT state FROM shared_order_ledger WHERE order_id=$1',[stopped.orderId])).rows[0].state,'prepared');
  const old=await setup('VRTC_HANDOFF');assert.ok(await ledger.prepare(old));
  await pool.query("UPDATE worker_account_lease SET expires_at=clock_timestamp()-interval '1 second' WHERE account_id=$1",[old.accountId]);
  const next=await leases.acquire({accountId:old.accountId,workerId:'worker_b'},30000);assert.equal(next.fence,'2');
  assert.equal(await ledger.markSending(old),null);
  const replacement={...old,workerId:'worker_b',fence:next.fence};
  assert.equal(await ledger.markSending(replacement),null);assert.equal(await ledger.prepare({...replacement,orderId:'replacement'}),null);
  const expired=await setup('VRTC_EXPIRED');
  await pool.query("UPDATE worker_account_control SET request_expires_at=clock_timestamp()-interval '1 second' WHERE account_id=$1",[expired.accountId]);
  assert.equal(await ledger.prepare(expired),null);
  const real=await setup('CR_SYNTHETIC','real');assert.ok(await ledger.prepare(real));
  // Stop and mark-sending serialize. The final control is stopped; if sending
  // won first, it remains an uncertain external boundary, never auto-cleared.
  for(let i=0;i<8;i++){
   const order=await setup('VRTC_RACE_'+i);assert.ok(await ledger.prepare(order));
   const [mark,stop]=await Promise.all([ledger.markSending(order),control.stop(order)]);
   assert.equal(stop.state,'stopped');assert.equal((await control.status(order)).state,'stopped');
   const row=(await pool.query('SELECT state FROM shared_order_ledger WHERE order_id=$1',[order.orderId])).rows[0];
   assert.equal(row.state,mark?'sending':'prepared');
  }
  console.log('PostgreSQL isolated fenced order coordination checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
