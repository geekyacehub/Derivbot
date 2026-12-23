'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Requires a dedicated test PostgreSQL database; never point at production.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createOrderLedger}=require('../server/order-ledger.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL order ledger integration','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL;
 const admin=new Pool({connectionString,max:1});
 const schema='ledger_test_'+crypto.randomBytes(8).toString('hex');
 let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/sql/order-ledger.sql','utf8'));
  const ledger=createOrderLedger(pool), base={ownerId:'owner1',accountId:'CR100',orderId:'order1'};
  // Contending devices/users cannot prepare two active orders for one account.
  const contested=await Promise.allSettled([ledger.prepare(base,'real'),ledger.prepare({...base,ownerId:'owner2',orderId:'order2'},'real')]);
  assert.equal(contested.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(contested.find(x=>x.status==='rejected').reason.code,'23505');
  const winner=contested[0].status==='fulfilled'?base:{...base,ownerId:'owner2',orderId:'order2'};
  assert.equal(await ledger.update({...winner,ownerId:'other'},'mark-sending'),null);
  const attempts=await Promise.all([ledger.update(winner,'mark-sending'),ledger.update(winner,'mark-sending')]);
  assert.equal(attempts.filter(Boolean).length,1);
  assert.equal(await ledger.update(winner,'cancel-before-send'),null);
  assert.equal((await ledger.update(winner,'outcome-unknown')).state,'uncertain');
  await assert.rejects(()=>ledger.prepare({...winner,orderId:'order3'},'real'),{code:'23505'});
  assert.equal((await ledger.update(winner,'broker-accepted','12345')).state,'open');
  assert.equal(await ledger.update(winner,'broker-settled','54321'),null);
  assert.equal((await ledger.update(winner,'broker-settled','12345')).state,'settled');
  const next={...winner,orderId:'order3'};
  await ledger.prepare(next,'real'); await ledger.update(next,'mark-sending');
  await assert.rejects(()=>ledger.update(next,'broker-accepted','12345'),{code:'23505'});
  assert.equal((await pool.query('SELECT state FROM shared_order_ledger WHERE order_id=$1',[next.orderId])).rows[0].state,'sending');
  console.log('PostgreSQL ledger concurrency and recovery checks passed');
 }finally{
  if(pool)await pool.end();
  try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
