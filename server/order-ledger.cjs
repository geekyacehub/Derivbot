'use strict';

// Experimental, unmounted database adapter. Not an authenticated API, worker,
// broker client or production trading system. All identity and broker evidence
// must be verified by a future trusted caller; never accept these values directly
// from a browser. This module deliberately has no automatic buy or retry logic.
const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const CONTRACT=/^[1-9][0-9]{0,19}$/;
function validIdentity(value){
  return value && typeof value==='object' && typeof value.ownerId==='string' && ID.test(value.ownerId) && typeof value.orderId==='string' && ID.test(value.orderId) && typeof value.accountId==='string' && ACCOUNT.test(value.accountId);
}
function createOrderLedger(db){
  if(!db || typeof db.query!=='function') throw Error('Invalid database');
  async function prepare(identity,mode){
    if(!validIdentity(identity) || !['demo','real'].includes(mode)) throw Error('Invalid order identity');
    const {ownerId,orderId,accountId}=identity;
    const result=await db.query("INSERT INTO shared_order_ledger (owner_id,order_id,account_id,mode,state) VALUES ($1,$2,$3,$4,'prepared') RETURNING order_id,account_id,mode,state,contract_id",[ownerId,orderId,accountId,mode]);
    return result.rows[0];
  }
  async function update(identity, action, contractId){
    if(!validIdentity(identity)) throw Error('Invalid order identity');
    const actions={
      'cancel-before-send': {from:['prepared'],to:'cancelled',contract:false},
      'mark-sending': {from:['prepared'],to:'sending',contract:false},
      'outcome-unknown': {from:['sending'],to:'uncertain',contract:false},
      'broker-accepted': {from:['sending','uncertain'],to:'open',contract:true},
      'broker-settled': {from:['open'],to:'settled',contract:true}
    };
    if(typeof action!=='string' || !Object.hasOwn(actions,action)) throw Error('Invalid action');
    const rule=actions[action];
    if(rule.contract ? typeof contractId!=='string' || !CONTRACT.test(contractId) : contractId!==undefined) throw Error('Invalid contract');
    const {ownerId,orderId,accountId}=identity;
    // Conditional update is a single atomic statement. A lost response to
    // mark-sending remains ambiguous: caller must not send or retry blindly.
    const result=await db.query(`UPDATE shared_order_ledger SET state=$4,
      contract_id=CASE WHEN $4='open' THEN $6 ELSE contract_id END, updated_at=now()
      WHERE owner_id=$1 AND order_id=$2 AND account_id=$3 AND state=ANY($5::text[])
      AND ($4 <> 'settled' OR contract_id=$6)
      RETURNING order_id,account_id,mode,state,contract_id`,
      [ownerId,orderId,accountId,rule.to,rule.from,contractId ?? null]);
    return result.rows[0] || null;
  }
  return {prepare,update};
}
module.exports={createOrderLedger};
