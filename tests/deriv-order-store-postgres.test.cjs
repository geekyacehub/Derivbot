'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Isolated PostgreSQL order-state tests only. No OAuth, broker, WebSocket or trade calls.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createDerivOrderStore}=require('../server/deriv-order-store.cjs');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const key=()=>crypto.randomBytes(32).toString('base64url');
function intent(overrides={}){
 return {accountId:'CR_STORE_A',mode:'real',idempotencyKey:key(),currency:'USD',symbol:'R_75',contractType:'DIGITOVER',duration:1,barrier:'5',requestedAmount:1,proposalId:'quote_'+crypto.randomBytes(8).toString('hex'),askPrice:0.5,quoteExpiresAtMs:Date.now()+30_000,...overrides};
}
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL Deriv order store test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1});
 const schema='deriv_intent_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:12,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/deriv-order-intent.sql','utf8'));
  const firstStore=createDerivOrderStore({db:pool,schema}),secondStore=createDerivOrderStore({db:pool,schema});

  const maximumProposal=await firstStore.prepare(intent({accountId:'CR_MAX_PROPOSAL',proposalId:'x'.repeat(256)}));
  assert.equal(maximumProposal.ok,true,'the printable 256-character proposal ID limit is accepted by PostgreSQL');

  // Concurrent independent clients still get one durable active-order slot.
  const concurrentA=intent({accountId:'CR_RACE_A'}),concurrentB=intent({accountId:'CR_RACE_A'});
  const race=await Promise.all([firstStore.prepare(concurrentA),secondStore.prepare(concurrentB)]);
  assert.equal(race.filter(result=>result.ok).length,1);
  const winnerIndex=race.findIndex(result=>result.ok),winnerInput=winnerIndex===0?concurrentA:concurrentB,winner=race[winnerIndex].order;
  const loser=race[1-winnerIndex];assert.equal(loser.error,'active-order');

  // Same idempotency key and terms returns the same row; changed terms conflict.
  const replay=await secondStore.prepare(winnerInput);assert.equal(replay.ok,true);assert.equal(replay.replayed,true);assert.equal(replay.order.orderId,winner.orderId);
  const altered=await secondStore.prepare({...winnerInput,requestedAmount:0.9});assert.deepEqual(altered,{ok:false,error:'idempotency-conflict'});
  const stored=(await pool.query('SELECT idempotency_key_hash,request_fingerprint,state FROM deriv_order_intent WHERE order_id=$1',[winner.orderId])).rows[0];
  assert.equal(stored.idempotency_key_hash.length,32);assert.equal(stored.request_fingerprint.length,32);assert.equal(stored.state,'prepared');
  assert.equal(stored.idempotency_key_hash.toString('base64url'),crypto.createHash('sha256').update(winnerInput.idempotencyKey).digest('base64url'),'only a digest of the intent key is persisted');

  // Persist the submission barrier before any external buy; repeated attempts cannot send twice.
  const submitRace=await Promise.all([firstStore.markSubmitting(winner),secondStore.markSubmitting(winner)]);
  assert.equal(submitRace.filter(result=>result.ok).length,1);
  assert.ok(submitRace.some(result=>!result.ok));
  const blocked=await firstStore.prepare(intent({accountId:'CR_RACE_A'}));assert.equal(blocked.error,'active-order');assert.equal(blocked.active.state,'submitting');
  const uncertain=await secondStore.markUncertain(winner);assert.equal(uncertain.order.state,'uncertain');
  assert.equal((await firstStore.markUncertain(winner)).replayed,true);
  const stillBlocked=await firstStore.prepare(intent({accountId:'CR_RACE_A'}));assert.equal(stillBlocked.error,'active-order');assert.equal(stillBlocked.active.state,'uncertain');

  // A late broker acceptance may move an uncertain intent to open; duplicate
  // acknowledgments are idempotent, but conflicting contracts are not accepted.
  const accepted=await firstStore.markAccepted({...winner,contractId:'123456789'});assert.equal(accepted.order.state,'open');
  assert.equal((await secondStore.markAccepted({...winner,contractId:'123456789'})).replayed,true);
  assert.equal((await secondStore.markAccepted({...winner,contractId:'987654321'})).ok,false);
  const openBlocked=await secondStore.prepare(intent({accountId:'CR_RACE_A'}));assert.equal(openBlocked.error,'active-order');assert.equal(openBlocked.active.state,'open');
  assert.equal((await firstStore.markSettled({...winner,contractId:'987654321'})).ok,false);
  const settled=await secondStore.markSettled({...winner,contractId:'123456789'});assert.equal(settled.order.state,'settled');
  assert.equal((await firstStore.markSettled({...winner,contractId:'123456789'})).replayed,true);

  // Resolved settlement frees the active-account slot, but never makes an old quote reusable.
  const reused=await firstStore.prepare({...intent({accountId:'CR_RACE_A',proposalId:winnerInput.proposalId}),idempotencyKey:key()});
  assert.deepEqual(reused,{ok:false,error:'proposal-reused',orderId:winner.orderId});
  const nextInput=intent({accountId:'CR_RACE_A'}),next=await firstStore.prepare(nextInput);assert.equal(next.ok,true);
  const duplicateContract=await firstStore.markSubmitting(next.order);assert.equal(duplicateContract.ok,true);
  assert.deepEqual(await secondStore.markAccepted({...next.order,contractId:'123456789'}),{ok:false,error:'contract-conflict'});
  assert.equal((await firstStore.status(next.order)).state,'submitting','a reused contract ID leaves the order blocking');

  // Gross buy cost is conservatively counted as the UTC day's routed exposure, and
  // that figure is what a configured cap is measured against. Profitable outcomes do
  // not increase it and settlement cannot clear the already-used exposure from the
  // purchase day.
  for(let i=0;i<10;i++){
   const daily=await firstStore.prepare(intent({accountId:'CR_DAILY',requestedAmount:1,askPrice:1}));assert.equal(daily.ok,true);
   const dailySubmitting=await firstStore.markSubmitting(daily.order);assert.equal(dailySubmitting.ok,true);assert.equal(dailySubmitting.order.state,'submitting');
   const acceptedDaily=await firstStore.markAccepted({...daily.order,contractId:String(700000000+i)});assert.equal(acceptedDaily.ok,true);
   assert.equal((await firstStore.markSettled({...daily.order,contractId:String(700000000+i)})).ok,true);
  }
  // No daily cap is configured for this ledger, so ten orders of exposure do not stop
  // an eleventh on either account mode — only the per-order cap and the ledger do
  // (audit 149). A ledger the operator creates with a cap still refuses the eleventh.
  const dailyStatus=await firstStore.riskStatus({accountId:'CR_DAILY',mode:'real',currency:'USD'});
  assert.deepEqual(dailyStatus,{currency:'USD',maxOrderStake:'1',dailyLossCap:'0',dailyUsed:'10',dailyRemaining:'0',unit:'account-currency gross stake at risk',budgetLimited:false});
  // The same ledger built with a cap reports one, and refuses the order that would
  // take the day past it. The cap is a property of the store, not of the spend.
  const cappedStore=createDerivOrderStore({db:pool,schema,dailyCap:'10.00'});
  const cappedStatus=await cappedStore.riskStatus({accountId:'CR_DAILY',mode:'real',currency:'USD'});
  assert.deepEqual(cappedStatus,{currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'10',dailyRemaining:'0',unit:'account-currency gross stake at risk',budgetLimited:true});
  // The eleventh order goes through the store with no cap, on the same account with
  // the same 10.00 already spent: only the per-order ceiling is left to refuse it.
  const eleventh=await secondStore.prepare(intent({accountId:'CR_DAILY',requestedAmount:1,askPrice:1}));
  assert.equal(eleventh.ok,true,'an eleventh real order is accepted with no daily cap configured');
  const overDaily=await cappedStore.prepare(intent({accountId:'CR_DAILY',requestedAmount:1,askPrice:0.01}));
  assert.equal(overDaily.ok,false);assert.equal(overDaily.error,'daily-loss-limit');assert.equal(overDaily.risk.dailyRemaining,'0');
  // The daily cap protects real money. A virtual account has none to protect, so the
  // same ladder on a demo account keeps being accepted past 10.00 of gross exposure
  // while the per-order cap still refuses a stake above 1.00 (audit 148).
  for(let i=0;i<14;i++){
   const demoDaily=await firstStore.prepare(intent({accountId:'CR_DAILY_DEMO',mode:'demo',requestedAmount:1,askPrice:1}));
   assert.equal(demoDaily.ok,true,`demo order ${i+1} after 10.00 of exposure: ${JSON.stringify(demoDaily)}`);
   assert.equal((await firstStore.markSubmitting(demoDaily.order)).ok,true);
   assert.equal((await firstStore.markAccepted({...demoDaily.order,contractId:String(800000000+i)})).ok,true);
   assert.equal((await firstStore.markSettled({...demoDaily.order,contractId:String(800000000+i)})).ok,true);
  }
  const demoStatus=await firstStore.riskStatus({accountId:'CR_DAILY_DEMO',mode:'demo',currency:'USD'});
  assert.deepEqual(demoStatus,{currency:'USD',maxOrderStake:'1',dailyLossCap:'0',dailyUsed:'14',dailyRemaining:'0',unit:'account-currency gross stake at risk',budgetLimited:false});
  await assert.rejects(()=>firstStore.prepare(intent({accountId:'CR_DAILY_DEMO',mode:'demo',requestedAmount:1.01,askPrice:1})),/Invalid order intent/,'a demo order above the per-order cap is still rejected');

  // Definitely pre-send intents may be cancelled; post-send ambiguity has no
  // automatic release operation and therefore blocks further orders.
  const cancelInput=intent({accountId:'CR_CANCEL'}),cancelOrder=await firstStore.prepare(cancelInput);assert.equal(cancelOrder.ok,true);
  assert.equal((await secondStore.cancelBeforeSend(cancelOrder.order)).order.state,'cancelled');
  assert.equal((await firstStore.cancelBeforeSend(cancelOrder.order)).replayed,true);
  const quoteReuse=await secondStore.prepare({...intent({accountId:'CR_CANCEL',proposalId:cancelInput.proposalId}),idempotencyKey:key()});
  assert.deepEqual(quoteReuse,{ok:false,error:'proposal-reused',orderId:cancelOrder.order.orderId});

  // The quote's server-derived expiry is persisted and rechecked by PostgreSQL
  // immediately before the caller may send. Expiry cannot silently reset state.
  const expiringInput=intent({accountId:'CR_EXPIRE',quoteExpiresAtMs:Date.now()+3_000});
  const expiring=await firstStore.prepare(expiringInput);assert.equal(expiring.ok,true);
  await wait(3_100);
  assert.deepEqual(await secondStore.markSubmitting(expiring.order),{ok:false,error:'quote-expired'});
  assert.equal((await firstStore.cancelBeforeSend(expiring.order)).order.state,'cancelled');

  // The budget is per UTC day, per mode and per currency. Settlement on a later
  // day frees that day's budget, but any unresolved order keeps consuming it and
  // keeps blocking new buys regardless of when it was created.
  {
   const oldSettled=await firstStore.prepare(intent({accountId:'CR_DAY',askPrice:1}));
   assert.equal(oldSettled.ok,true);
   await firstStore.markSubmitting(oldSettled.order);
   await firstStore.markAccepted({...oldSettled.order,contractId:'555000001'});
   await firstStore.markSettled({...oldSettled.order,contractId:'555000001'});
   await pool.query("UPDATE deriv_order_intent SET created_at=created_at-interval '3 days', settled_at=settled_at-interval '3 days', updated_at=updated_at-interval '3 days' WHERE order_id=$1",[oldSettled.order.orderId]);
   let status=await firstStore.riskStatus({accountId:'CR_DAY',mode:'real',currency:'USD'});
   assert.equal(status.dailyUsed,'0','an order settled on an earlier UTC day no longer consumes today\'s budget');
   // No daily cap is configured here, so there is no remainder to report — the used
   // figure is still the day's, which is what this check is about (audit 149).
   assert.equal(status.dailyRemaining,'0');
   assert.equal(status.budgetLimited,false);

   const oldOpen=await firstStore.prepare(intent({accountId:'CR_DAY_OPEN',askPrice:1}));
   assert.equal(oldOpen.ok,true);
   await firstStore.markSubmitting(oldOpen.order);
   await pool.query("UPDATE deriv_order_intent SET created_at=created_at-interval '3 days', updated_at=updated_at-interval '3 days' WHERE order_id=$1",[oldOpen.order.orderId]);
   status=await firstStore.riskStatus({accountId:'CR_DAY_OPEN',mode:'real',currency:'USD'});
   assert.equal(status.dailyUsed,'1','an unresolved order from an earlier UTC day still consumes the budget');
   const blockedByOld=await firstStore.prepare(intent({accountId:'CR_DAY_OPEN'}));
   assert.equal(blockedByOld.error,'active-order','an unresolved order from an earlier UTC day still blocks new buys');
   assert.equal((await firstStore.markUncertain(oldOpen.order)).order.state,'uncertain');

   const demoOrder=await firstStore.prepare(intent({accountId:'CR_SCOPE_DEMO',mode:'demo',askPrice:1}));
   assert.equal(demoOrder.ok,true);
   status=await firstStore.riskStatus({accountId:'CR_SCOPE_DEMO',mode:'real',currency:'USD'});
   assert.equal(status.dailyUsed,'0','a demo purchase does not consume the real budget');
   const eurOrder=await firstStore.prepare(intent({accountId:'CR_SCOPE_EUR',currency:'EUR',askPrice:1}));
   assert.equal(eurOrder.ok,true);
   status=await firstStore.riskStatus({accountId:'CR_SCOPE_EUR',mode:'real',currency:'USD'});
   assert.equal(status.dailyUsed,'0','a EUR purchase does not consume the USD budget');
   status=await firstStore.riskStatus({accountId:'CR_SCOPE_EUR',mode:'real',currency:'EUR'});
   assert.equal(status.dailyUsed,'1','the EUR purchase counts against the EUR budget');
  }

  const noBarrier=await firstStore.prepare(intent({accountId:'CR_CALL',contractType:'CALL',barrier:undefined}));assert.equal(noBarrier.ok,true);
  assert.equal(await firstStore.status({...noBarrier.order,accountId:'CR_OTHER'}),null,'order reads are scoped by canonical account ID');
  console.log('PostgreSQL Deriv order state, account lock, idempotency and quote expiry checks passed');
 }finally{
  if(pool)await pool.end();
  try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
})().catch(error=>{console.error(error);process.exitCode=1});
