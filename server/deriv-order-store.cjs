'use strict';

// Unmounted, server-only durable order intent store. This is not an OAuth route,
// broker client, risk policy, or reconciliation service. A trusted caller must
// validate the OAuth session, account ownership, live quote and risk policy.
// Persist 'submitting' before sending buy. A lost/ambiguous result must remain
// blocking; this module never retries a broker request or clears uncertainty.
const crypto=require('node:crypto');
const ACCOUNT=/^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const CURRENCY=/^[A-Z0-9]{2,12}$/;
const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
const INTENT_KEY=/^[A-Za-z0-9_-]{43}$/;
const PROPOSAL_ID=/^[\x21-\x7e]{1,256}$/;
const CONTRACT_ID=/^[1-9][0-9]{0,19}$/;
const MAX_QUOTE_WINDOW_MS=60_000;
const CONTRACTS=new Set(['DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT']);
const BARRIER_CONTRACTS=new Set(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF']);
const ALLOWED_INPUT=new Set(['accountId','mode','idempotencyKey','currency','symbol','contractType','duration','barrier','requestedAmount','proposalId','askPrice','quoteExpiresAtMs']);
const SCALE=100_000_000n;
const sha256=value=>crypto.createHash('sha256').update(value).digest();

function decimal(value){
  const raw=typeof value==='number'&&Number.isFinite(value)?String(value):typeof value==='string'?value:null;
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,8})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const scaled=BigInt(whole)*SCALE+BigInt((fraction+'00000000').slice(0,8));
  const normalizedFraction=fraction.replace(/0+$/,'');
  return {text:normalizedFraction?`${whole}.${normalizedFraction}`:whole,scaled};
}
function normalizeIntent(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)||Object.keys(value).some(key=>!ALLOWED_INPUT.has(key)))throw Error('Invalid order intent');
  const {accountId,mode,idempotencyKey,currency,symbol,contractType,duration,proposalId,quoteExpiresAtMs}=value;
  const requestedAmount=decimal(value.requestedAmount),askPrice=decimal(value.askPrice),now=Date.now();
  const barrierContract=BARRIER_CONTRACTS.has(contractType);
  const barrier=barrierContract?(typeof value.barrier==='string'&&/^[0-9]$/.test(value.barrier)?Number(value.barrier):typeof value.barrier==='number'&&Number.isInteger(value.barrier)&&value.barrier>=0&&value.barrier<=9?value.barrier:null):null;
  if(typeof accountId!=='string'||!ACCOUNT.test(accountId)||!['demo','real'].includes(mode)||typeof idempotencyKey!=='string'||!INTENT_KEY.test(idempotencyKey)||typeof currency!=='string'||!CURRENCY.test(currency)||typeof symbol!=='string'||!SYMBOL.test(symbol)||!CONTRACTS.has(contractType)||!Number.isSafeInteger(duration)||duration<1||duration>1000||(barrierContract&&barrier===null)||(!barrierContract&&value.barrier!==undefined&&value.barrier!==null)||!requestedAmount||!askPrice||requestedAmount.scaled<=0n||requestedAmount.scaled>SCALE*1_000_000n||askPrice.scaled<=0n||askPrice.scaled>requestedAmount.scaled||typeof proposalId!=='string'||!PROPOSAL_ID.test(proposalId)||!Number.isSafeInteger(quoteExpiresAtMs)||quoteExpiresAtMs<=now||quoteExpiresAtMs-now>MAX_QUOTE_WINDOW_MS)throw Error('Invalid order intent');
  const normalized={accountId,mode,idempotencyKey,currency,symbol,contractType,duration,barrier,requestedAmount:requestedAmount.text,askPrice:askPrice.text,proposalId,quoteExpiresAtMs};
  const fingerprint=sha256(JSON.stringify([accountId,mode,currency,symbol,contractType,duration,barrier,requestedAmount.text,proposalId,askPrice.text,quoteExpiresAtMs]));
  return {normalized,fingerprint,keyHash:sha256(idempotencyKey)};
}
function orderFromRow(row){
  if(!row)return null;
  return {
    orderId:String(row.order_id),accountId:row.account_id,mode:row.mode,state:row.state,
    currency:row.currency,symbol:row.symbol,contractType:row.contract_type,duration:row.duration,
    barrier:row.barrier===null?null:Number(row.barrier),requestedAmount:String(row.requested_amount),
    proposalId:row.proposal_id,askPrice:String(row.ask_price),quoteExpiresAtMs:String(row.quote_expires_ms),contractId:row.contract_id??null,
    createdAt:row.created_at,updatedAt:row.updated_at
  };
}
function identity({accountId,orderId}={}){
  if(typeof accountId!=='string'||!ACCOUNT.test(accountId)||typeof orderId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId))throw Error('Invalid order identity');
  return {accountId,orderId};
}
function createDerivOrderStore({db}={}){
  if(!db||typeof db.connect!=='function')throw Error('Transaction-capable order database required');
  async function transaction(action){
    const client=await db.connect();let inTransaction=false;
    try{
      await client.query('BEGIN');inTransaction=true;
      const result=await action(client);
      await client.query('COMMIT');inTransaction=false;
      return result;
    }catch(error){if(inTransaction)try{await client.query('ROLLBACK');}catch{}throw error;}
    finally{client.release();}
  }
  async function get(client,accountId,orderId,lock=false){
    const result=await client.query(`SELECT * FROM deriv_order_intent WHERE account_id=$1 AND order_id=$2${lock?' FOR UPDATE':''}`,[accountId,orderId]);
    return result.rows[0]||null;
  }
  async function prepare(input){
    const {normalized:intent,fingerprint,keyHash}=normalizeIntent(input),orderId=crypto.randomUUID();
    return transaction(async client=>{
      const inserted=await client.query(`INSERT INTO deriv_order_intent(
        order_id,account_id,mode,state,idempotency_key_hash,request_fingerprint,currency,symbol,contract_type,duration,barrier,
        requested_amount,proposal_id,ask_price,quote_expires_ms)
        SELECT $1,$2,$3,'prepared',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::bigint
        WHERE $14::bigint>floor(extract(epoch FROM clock_timestamp())*1000)::bigint
        ON CONFLICT DO NOTHING RETURNING *`,[
        orderId,intent.accountId,intent.mode,keyHash,fingerprint,intent.currency,intent.symbol,intent.contractType,intent.duration,
        intent.barrier,intent.requestedAmount,intent.proposalId,intent.askPrice,intent.quoteExpiresAtMs
      ]);
      if(inserted.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(inserted.rows[0])};
      const prior=await client.query('SELECT * FROM deriv_order_intent WHERE account_id=$1 AND idempotency_key_hash=$2 FOR UPDATE',[intent.accountId,keyHash]);
      if(prior.rows.length===1){
        const row=prior.rows[0],same=Buffer.isBuffer(row.request_fingerprint)&&row.request_fingerprint.length===32&&crypto.timingSafeEqual(row.request_fingerprint,fingerprint);
        return same?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'idempotency-conflict'};
      }
      const active=await client.query(`SELECT order_id,state FROM deriv_order_intent WHERE account_id=$1 AND state IN ('prepared','submitting','uncertain','open') ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,[intent.accountId]);
      if(active.rows.length===1)return {ok:false,error:'active-order',active:{orderId:String(active.rows[0].order_id),state:active.rows[0].state}};
      const usedQuote=await client.query('SELECT order_id,state FROM deriv_order_intent WHERE account_id=$1 AND proposal_id=$2 FOR UPDATE',[intent.accountId,intent.proposalId]);
      if(usedQuote.rows.length===1)return {ok:false,error:'proposal-reused',orderId:String(usedQuote.rows[0].order_id)};
      const expired=await client.query('SELECT $1::bigint<=floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS expired',[intent.quoteExpiresAtMs]);
      return expired.rows[0]?.expired?{ok:false,error:'quote-expired'}:{ok:false,error:'order-conflict'};
    });
  }
  async function markSubmitting(input){
    const {accountId,orderId}=identity(input),decisionTime=Date.now();
    if(!Number.isSafeInteger(decisionTime)||decisionTime<0)return {ok:false,error:'clock-invalid'};
    return transaction(async client=>{
      const result=await client.query(`UPDATE deriv_order_intent SET state='submitting',updated_at=clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='prepared'
          AND quote_expires_ms>GREATEST($3::bigint,floor(extract(epoch FROM clock_timestamp())*1000)::bigint) RETURNING *`,[accountId,orderId,decisionTime]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await client.query(`SELECT state,quote_expires_ms<=GREATEST($3::bigint,floor(extract(epoch FROM clock_timestamp())*1000)::bigint) AS quote_expired
        FROM deriv_order_intent WHERE account_id=$1 AND order_id=$2 FOR UPDATE`,[accountId,orderId,decisionTime]);
      return row.rows[0]?.state==='prepared'&&row.rows[0].quote_expired?{ok:false,error:'quote-expired'}:{ok:false,error:'not-prepared'};
    });
  }
  async function cancelBeforeSend(input){
    const {accountId,orderId}=identity(input);
    return transaction(async client=>{
      const result=await client.query(`UPDATE deriv_order_intent SET state='cancelled',updated_at=clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='prepared' RETURNING *`,[accountId,orderId]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await get(client,accountId,orderId,true);
      return row?.state==='cancelled'?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'not-cancellable'};
    });
  }
  async function markUncertain(input){
    const {accountId,orderId}=identity(input);
    return transaction(async client=>{
      const result=await client.query(`UPDATE deriv_order_intent SET state='uncertain',updated_at=clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='submitting' RETURNING *`,[accountId,orderId]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await get(client,accountId,orderId,true);
      return row?.state==='uncertain'?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'not-submitting'};
    });
  }
  async function markAccepted(input){
    const {accountId,orderId}=identity(input);
    if(typeof input.contractId!=='string'||!CONTRACT_ID.test(input.contractId))throw Error('Invalid broker contract ID');
    try{
      return await transaction(async client=>{
        const result=await client.query(`UPDATE deriv_order_intent SET state='open',contract_id=$3,updated_at=clock_timestamp()
          WHERE account_id=$1 AND order_id=$2 AND state IN ('submitting','uncertain') AND contract_id IS NULL RETURNING *`,[accountId,orderId,input.contractId]);
        if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
        const row=await get(client,accountId,orderId,true);
        return row&&['open','settled'].includes(row.state)&&row.contract_id===input.contractId?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'not-accepting'};
      });
    }catch(error){if(error?.code==='23505')return {ok:false,error:'contract-conflict'};throw error;}
  }
  async function markSettled(input){
    const {accountId,orderId}=identity(input);
    if(typeof input.contractId!=='string'||!CONTRACT_ID.test(input.contractId))throw Error('Invalid broker contract ID');
    return transaction(async client=>{
      const result=await client.query(`UPDATE deriv_order_intent SET state='settled',updated_at=clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='open' AND contract_id=$3 RETURNING *`,[accountId,orderId,input.contractId]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await get(client,accountId,orderId,true);
      return row?.state==='settled'&&row.contract_id===input.contractId?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'not-settleable'};
    });
  }
  async function status(input){
    const {accountId,orderId}=identity(input);
    const result=await db.query('SELECT * FROM deriv_order_intent WHERE account_id=$1 AND order_id=$2',[accountId,orderId]);
    return orderFromRow(result.rows[0]||null);
  }
  return {prepare,markSubmitting,cancelBeforeSend,markUncertain,markAccepted,markSettled,status};
}
module.exports={createDerivOrderStore};
