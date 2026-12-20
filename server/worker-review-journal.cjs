'use strict';
// Isolated, synthetic-only session accounting experiment. This module does not
// verify broker settlements or account ownership, authenticate callers, record
// all account trades, order events by broker time, or authorize purchases. The
// caller supplies sequence and profit; never use with real trades. DB restore,
// alternate writes, ambiguous commits, currency precision, reconciliation,
// immutable audit, account-wide risk and independent review remain unresolved.
const crypto=require('node:crypto');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const CONTRACT=/^[1-9][0-9]{0,19}$/;
const uuid=x=>typeof x==='string'&&UUID.test(x);
function createWorkerReviewJournal(db){
 if(typeof db?.query!=='function')throw Error('Invalid review journal database');
 async function open({ownerId,accountId}={}){
  if(!uuid(ownerId)||typeof accountId!=='string'||!ACCOUNT.test(accountId))throw Error('Invalid review identity');
  const runId=crypto.randomUUID();
  const result=await db.query(`INSERT INTO worker_review_run(run_id,account_id,owner_id,currency)
   SELECT $1,c.account_id,c.owner_id,'USD' FROM worker_account_control c
   WHERE c.account_id=$2 AND c.owner_id=$3 RETURNING run_id,account_id,currency,next_sequence,pnl_cents::text,loss_streak`,[runId,accountId,ownerId]);
  return result.rows[0]||null;
 }
 async function summary({runId,ownerId}={}){
  if(!uuid(runId)||!uuid(ownerId))return null;
  const result=await db.query(`SELECT r.run_id,r.account_id,r.currency,r.next_sequence,r.pnl_cents::text,r.loss_streak
   FROM worker_review_run r JOIN worker_account_control c ON c.account_id=r.account_id AND c.owner_id=r.owner_id
   WHERE r.run_id=$1 AND r.owner_id=$2`,[runId,ownerId]);
  return result.rows[0]||null;
 }
 async function recordSettlement({runId,ownerId,sequence,contractId,profitCents}={}){
  if(!uuid(runId)||!uuid(ownerId)||!Number.isSafeInteger(sequence)||sequence<1||sequence>1000000||typeof contractId!=='string'||!CONTRACT.test(contractId)||!Number.isSafeInteger(profitCents)||Math.abs(profitCents)>1000000000)return null;
  // An insert can win at most once per run/sequence and per account/contract.
  // The insert and aggregate update are one atomic SQL statement. Unknown DB
  // outcomes must be reconciled, never blindly retried as new broker events.
  const result=await db.query(`WITH inserted AS (
   INSERT INTO worker_review_settlement(run_id,account_id,sequence,contract_id,profit_cents)
   SELECT r.run_id,r.account_id,$3,$4,$5 FROM worker_review_run r
   JOIN worker_account_control c ON c.account_id=r.account_id AND c.owner_id=r.owner_id
   WHERE r.run_id=$1 AND r.owner_id=$2 AND r.next_sequence=$3
     AND r.pnl_cents+$5::bigint BETWEEN -1000000000 AND 1000000000
   ON CONFLICT DO NOTHING RETURNING run_id,sequence,profit_cents
  ) UPDATE worker_review_run r SET next_sequence=r.next_sequence+1,
    pnl_cents=r.pnl_cents+i.profit_cents,
    loss_streak=CASE WHEN i.profit_cents<0 THEN r.loss_streak+1 ELSE 0 END
    FROM inserted i WHERE r.run_id=i.run_id AND r.next_sequence=i.sequence
    RETURNING r.run_id,r.account_id,r.currency,r.next_sequence,r.pnl_cents::text,r.loss_streak`,[runId,ownerId,sequence,contractId,profitCents]);
  return result.rows[0]||null;
 }
 return {open,summary,recordSettlement};
}
module.exports={createWorkerReviewJournal};
