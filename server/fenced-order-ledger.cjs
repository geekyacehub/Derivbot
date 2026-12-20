'use strict';
// Isolated test-only DB coordination. No worker, broker request, trade or
// authentication. Callers must independently verify ownership, account mode,
// risk, consent, session, scan, quote and settlement. A DB lease cannot fence
// Deriv, recall a sent request, or stop direct-browser/old-ledger orders.
// Lost/ambiguous commits must be reconciled without retrying a broker buy.
// Never use with real accounts without complete design and security review.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const NUMBER=/^[1-9][0-9]{0,18}$/;
const seq=x=>typeof x==='string'&&NUMBER.test(x)&&BigInt(x)<=9223372036854775807n;
function valid(x){return x&&typeof x.ownerId==='string'&&UUID.test(x.ownerId)&&typeof x.accountId==='string'&&ACCOUNT.test(x.accountId)&&typeof x.orderId==='string'&&ID.test(x.orderId)&&typeof x.workerId==='string'&&ID.test(x.workerId)&&seq(x.fence)&&seq(x.controlGeneration)&&['demo','real'].includes(x.mode);}
function createFencedOrderLedger(db){
 if(typeof db?.connect!=='function')throw Error('Invalid fenced ledger database');
 async function perform(input,action){
  if(!valid(input))throw Error('Invalid fenced order identity');
  const {ownerId,accountId,orderId,workerId,fence,controlGeneration,mode}=input,client=await db.connect();
  try{
   await client.query('BEGIN');
   // Every operation locks in the same order: control, then lease. A stop or
   // handoff that commits first makes this transition fail closed.
   const control=await client.query(`SELECT 1 FROM worker_account_control WHERE account_id=$1 AND owner_id=$2 AND mode=$3
    AND state='requested' AND generation=$4::bigint AND request_expires_at>clock_timestamp() FOR UPDATE`,[accountId,ownerId,mode,controlGeneration]);
   if(control.rows.length!==1){await client.query('ROLLBACK');return null;}
   const lease=await client.query(`SELECT 1 FROM worker_account_lease WHERE account_id=$1 AND worker_id=$2 AND fence=$3::bigint
    AND expires_at>clock_timestamp() FOR UPDATE`,[accountId,workerId,fence]);
   if(lease.rows.length!==1){await client.query('ROLLBACK');return null;}
   const args=[ownerId,accountId,orderId,workerId,fence,controlGeneration,mode];let result;
   if(action==='prepare'){
    result=await client.query(`INSERT INTO shared_order_ledger(owner_id,account_id,order_id,worker_id,worker_fence,control_generation,mode,state)
     SELECT $1,$2,$3,$4,$5::bigint,$6::bigint,$7,'prepared'
     WHERE EXISTS (SELECT 1 FROM worker_account_control WHERE account_id=$2 AND request_expires_at>clock_timestamp())
       AND EXISTS (SELECT 1 FROM worker_account_lease WHERE account_id=$2 AND expires_at>clock_timestamp())
     ON CONFLICT DO NOTHING RETURNING order_id,account_id,mode,state`,args);
   }else{
    result=await client.query(`UPDATE shared_order_ledger SET state='sending',updated_at=clock_timestamp()
     WHERE owner_id=$1 AND account_id=$2 AND order_id=$3 AND worker_id=$4 AND worker_fence=$5::bigint
       AND control_generation=$6::bigint AND mode=$7 AND state='prepared'
       AND EXISTS (SELECT 1 FROM worker_account_control WHERE account_id=$2 AND request_expires_at>clock_timestamp())
       AND EXISTS (SELECT 1 FROM worker_account_lease WHERE account_id=$2 AND expires_at>clock_timestamp())
     RETURNING order_id,account_id,mode,state`,args);
   }
   if(result.rows.length!==1){await client.query('ROLLBACK');return null;}
   await client.query('COMMIT');return result.rows[0];
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}
  finally{client.release();}
 }
 return {prepare:input=>perform(input,'prepare'),markSending:input=>perform(input,'sending')};
}
module.exports={createFencedOrderLedger};
