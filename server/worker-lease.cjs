'use strict';

// Experimental, unmounted PostgreSQL lease primitive. It neither authorizes an
// account nor fences a Deriv socket/order by itself. The future worker must
// enforce the fencing generation in every authoritative state transition and
// must stop when the DB outcome is ambiguous. Never use this to trade.
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const WORKER=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const FENCE=/^[1-9][0-9]{0,18}$/;
function identity(input,needsFence){
  if(!input || typeof input.accountId!=='string' || !ACCOUNT.test(input.accountId) || typeof input.workerId!=='string' || !WORKER.test(input.workerId)) throw Error('Invalid lease identity');
  if(needsFence && (typeof input.fence!=='string' || !FENCE.test(input.fence) || BigInt(input.fence)>9223372036854775807n)) throw Error('Invalid lease generation');
  return input;
}
function duration(ms){
  if(!Number.isSafeInteger(ms) || ms<10000 || ms>60000) throw Error('Invalid lease duration');
  return ms;
}
function createWorkerLease(db){
  if(!db || typeof db.query!=='function') throw Error('Invalid database');
  async function acquire(input,ms){
    const {accountId,workerId}=identity(input,false); duration(ms);
    // Account row is retained on expiry/release so the generation increases.
    // A failed or timed-out query is ambiguous, never permission to continue.
    const result=await db.query(`INSERT INTO worker_account_lease (account_id,worker_id,fence,expires_at)
      VALUES ($1,$2,1,clock_timestamp()+($3::integer * interval '1 millisecond'))
      ON CONFLICT (account_id) DO UPDATE SET worker_id=EXCLUDED.worker_id,
        fence=worker_account_lease.fence+1,
        expires_at=clock_timestamp()+($3::integer * interval '1 millisecond')
      WHERE worker_account_lease.expires_at<=clock_timestamp()
      RETURNING account_id,worker_id,fence::text,expires_at`,[accountId,workerId,ms]);
    return result.rows[0] || null;
  }
  async function renew(input,ms){
    const {accountId,workerId,fence}=identity(input,true); duration(ms);
    const result=await db.query(`UPDATE worker_account_lease SET expires_at=clock_timestamp()+($4::integer * interval '1 millisecond')
      WHERE account_id=$1 AND worker_id=$2 AND fence=$3::bigint AND expires_at>clock_timestamp()
      RETURNING account_id,worker_id,fence::text,expires_at`,[accountId,workerId,fence,ms]);
    return result.rows[0] || null;
  }
  async function release(input){
    const {accountId,workerId,fence}=identity(input,true);
    const result=await db.query(`UPDATE worker_account_lease SET expires_at=clock_timestamp()
      WHERE account_id=$1 AND worker_id=$2 AND fence=$3::bigint AND expires_at>clock_timestamp()
      RETURNING account_id,worker_id,fence::text,expires_at`,[accountId,workerId,fence]);
    return result.rows[0] || null;
  }
  return {acquire,renew,release};
}
module.exports={createWorkerLease};
