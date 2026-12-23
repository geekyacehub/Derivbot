'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Isolated test database only. This test does not place orders.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createWorkerLease}=require('../server/worker-lease.cjs');
const {createOrderLedger}=require('../server/order-ledger.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL worker lease test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL, admin=new Pool({connectionString,max:1});
 const schema='lease_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/worker-lease.sql','utf8'));
  await pool.query(fs.readFileSync('server/sql/order-ledger.sql','utf8'));
  const leases=createWorkerLease(pool), ledger=createOrderLedger(pool);
  const a={accountId:'CR100',workerId:'worker_a'},b={...a,workerId:'worker_b'};
  const contest=await Promise.all([leases.acquire(a,30000),leases.acquire(b,30000)]);
  assert.equal(contest.filter(Boolean).length,1);
  const winner=contest[0]?a:b, loser=contest[0]?b:a, first=contest.find(Boolean);
  assert.equal(first.fence,'1');
  const lease={...winner,fence:first.fence};
  assert.equal(await leases.acquire(loser,30000),null);
  assert.equal(await leases.renew({...loser,fence:first.fence},30000),null);
  assert.equal((await leases.renew(lease,30000)).fence,'1');
  const order={ownerId:'owner',accountId:'CR100',orderId:'order1'};
  await ledger.prepare(order,'real');await ledger.update(order,'mark-sending');await ledger.update(order,'outcome-unknown');
  // Simulate expiration using database time; no test sleeps or fake JS clocks.
  await pool.query("UPDATE worker_account_lease SET expires_at=clock_timestamp()-interval '1 second' WHERE account_id=$1",[winner.accountId]);
  assert.equal(await leases.renew(lease,30000),null);
  const second=await leases.acquire(loser,30000);assert.equal(second.fence,'2');
  assert.equal(await leases.release(lease),null);assert.equal(await leases.renew(lease,30000),null);
  // Lease handoff must not clear or overwrite an uncertain order.
  await assert.rejects(()=>ledger.prepare({...order,orderId:'order2'},'real'),{code:'23505'});
  assert.equal((await pool.query('SELECT state FROM shared_order_ledger WHERE order_id=$1',[order.orderId])).rows[0].state,'uncertain');
  assert.equal((await leases.release({...loser,fence:second.fence})).fence,'2');
  const third=await leases.acquire(winner,30000);assert.equal(third.fence,'3');
  assert.equal(await leases.release({...loser,fence:second.fence}),null);
  const other=await leases.acquire({accountId:'CR200',workerId:'worker_b'},30000);assert.equal(other.fence,'1');
  console.log('PostgreSQL worker lease contention and handoff checks passed');
 }finally{
  if(pool)await pool.end();
  try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
