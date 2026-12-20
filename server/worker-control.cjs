'use strict';
// Isolated test-only durable intent control; NO worker, order, quote, listener,
// ownership verification, market data or trading. Callers must authenticate
// and verify the user owns the broker account before registration/operations.
// A requested start is NOT permission to trade. Broker fencing, ambiguous buys,
// risk/strategy parity, durable accounting, consent UX and independent review
// are prerequisites. Do not use with real accounts.
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const GENERATION=/^[1-9][0-9]{0,18}$/;
const validIdentity=(ownerId,accountId)=>typeof ownerId==='string'&&UUID.test(ownerId)&&typeof accountId==='string'&&ACCOUNT.test(accountId);
const validGeneration=v=>typeof v==='string'&&GENERATION.test(v)&&BigInt(v)<=9223372036854775807n;
function createWorkerControl(db){
 if(!db||typeof db.query!=='function')throw Error('Invalid worker control database');
 // Trusted server-only caller: never derive ownership or mode from the browser.
 async function registerVerifiedAccount({ownerId,accountId,mode}={}){
  if(!validIdentity(ownerId,accountId)||!['demo','real'].includes(mode))throw Error('Invalid verified account');
  const result=await db.query(`INSERT INTO worker_account_control(account_id,owner_id,mode)
   VALUES ($1,$2,$3) ON CONFLICT (account_id) DO NOTHING
   RETURNING account_id,mode,state,generation::text`,[accountId,ownerId,mode]);
  return result.rows[0]||null;
 }
 async function status({ownerId,accountId}={}){
  if(!validIdentity(ownerId,accountId))return null;
  const result=await db.query(`SELECT account_id,mode,generation::text,request_expires_at,
    CASE WHEN state='requested' AND request_expires_at<=clock_timestamp() THEN 'expired' ELSE state END AS state
    FROM worker_account_control WHERE account_id=$1 AND owner_id=$2`,[accountId,ownerId]);
  return result.rows[0]||null;
 }
 // A short-lived, single pending intent. It does not start a worker or carry
 // strategy/risk settings. Real requires explicit confirmation from trusted UI.
 async function requestStart({ownerId,accountId,expectedGeneration,realConfirmed=false}={}){
  if(!validIdentity(ownerId,accountId)||!validGeneration(expectedGeneration)||typeof realConfirmed!=='boolean')return null;
  const result=await db.query(`UPDATE worker_account_control SET state='requested',
    request_expires_at=clock_timestamp()+interval '1 minute',real_confirmed=(mode='real'),updated_at=clock_timestamp()
    WHERE account_id=$1 AND owner_id=$2 AND generation=$3::bigint AND state='stopped'
      AND (mode='demo' OR $4::boolean=true)
    RETURNING account_id,mode,state,generation::text,request_expires_at`,[accountId,ownerId,expectedGeneration,realConfirmed]);
  return result.rows[0]||null;
 }
 // Increment even if already stopped: stale start requests can never undo it.
 async function stop({ownerId,accountId}={}){
  if(!validIdentity(ownerId,accountId))return null;
  const result=await db.query(`UPDATE worker_account_control SET state='stopped',generation=generation+1,
    request_expires_at=NULL,real_confirmed=false,updated_at=clock_timestamp()
    WHERE account_id=$1 AND owner_id=$2
    RETURNING account_id,mode,state,generation::text`,[accountId,ownerId]);
  return result.rows[0]||null;
 }
 return {registerVerifiedAccount,status,requestStart,stop};
}
module.exports={createWorkerControl};
