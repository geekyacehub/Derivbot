'use strict';

// Durable OAuth trading-order ledger and conservative server-side risk gate.
// Each buy is persisted as `submitting` before it is sent. Uncertain results
// remain blocking. Risk is measured conservatively as gross buy price at risk:
// $1.00 account-currency units maximum per order, and an optional $10.00 total per
// UTC day that an operator restores with OAUTH_MAIN_DAILY_GROSS_CAP.
// This is an upper bound for trades routed through this service, not account
// P/L from activity on Deriv or another device outside this service.
const crypto=require('node:crypto');
const ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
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
const MAX_ORDER_STAKE=SCALE;
// The daily gross-buy cap is optional. It used to be a fixed 10.00 per UTC day on every
// routed order; the owner asked for it to be removed on both account modes, so it is no
// longer applied unless the operator asks for it with OAUTH_MAIN_DAILY_GROSS_CAP.
// The per-order cap of 1.00 is always applied, and a ledger row is still required for
// every order. DAILY_LOSS_CAP is kept as the documented default an operator can restore.
const DAILY_LOSS_CAP=10n*SCALE;
// A daily cap passed to the factory. null means none; otherwise the exact amount.
function dailyCapValue(raw){
  if(raw===null||raw===undefined||raw==='')return null;
  const text=typeof raw==='bigint'?amountText(raw):String(raw).trim();
  const parsed=decimal(text);
  if(!parsed)throw Error('Invalid daily exposure cap');
  if(parsed.scaled===0n)return null;
  return parsed.scaled;
}
const BLOCKING_STATES="'prepared','submitting','uncertain','open'";
const sha256=value=>crypto.createHash('sha256').update(value).digest();

function decimal(value){
  const raw=typeof value==='number'&&Number.isFinite(value)?String(value):typeof value==='string'?value:null;
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,8})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const scaled=BigInt(whole)*SCALE+BigInt((fraction+'00000000').slice(0,8));
  const normalizedFraction=fraction.replace(/0+$/,'');
  return {text:normalizedFraction?`${whole}.${normalizedFraction}`:whole,scaled};
}
function amountText(scaled){
  const whole=scaled/SCALE,fraction=(scaled%SCALE).toString().padStart(8,'0').replace(/0+$/,'');
  return fraction?`${whole}.${fraction}`:String(whole);
}
function normalizeIntent(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)||Object.keys(value).some(key=>!ALLOWED_INPUT.has(key)))throw Error('Invalid order intent');
  const {accountId,mode,idempotencyKey,currency,symbol,contractType,duration,proposalId,quoteExpiresAtMs}=value;
  const requestedAmount=decimal(value.requestedAmount),askPrice=decimal(value.askPrice),now=Date.now();
  const barrierContract=BARRIER_CONTRACTS.has(contractType);
  const barrier=barrierContract?(typeof value.barrier==='string'&&/^[0-9]$/.test(value.barrier)?Number(value.barrier):typeof value.barrier==='number'&&Number.isInteger(value.barrier)&&value.barrier>=0&&value.barrier<=9?value.barrier:null):null;
  if(typeof accountId!=='string'||!ACCOUNT.test(accountId)||!['demo','real'].includes(mode)||typeof idempotencyKey!=='string'||!INTENT_KEY.test(idempotencyKey)||typeof currency!=='string'||!CURRENCY.test(currency)||typeof symbol!=='string'||!SYMBOL.test(symbol)||!CONTRACTS.has(contractType)||!Number.isSafeInteger(duration)||duration<1||duration>1000||(barrierContract&&barrier===null)||(!barrierContract&&value.barrier!==undefined&&value.barrier!==null)||!requestedAmount||!askPrice||requestedAmount.scaled<=0n||requestedAmount.scaled>MAX_ORDER_STAKE||askPrice.scaled<=0n||askPrice.scaled>requestedAmount.scaled||typeof proposalId!=='string'||!PROPOSAL_ID.test(proposalId)||!Number.isSafeInteger(quoteExpiresAtMs)||quoteExpiresAtMs<=now||quoteExpiresAtMs-now>MAX_QUOTE_WINDOW_MS)throw Error('Invalid order intent');
  const normalized={accountId,mode,idempotencyKey,currency,symbol,contractType,duration,barrier,requestedAmount:requestedAmount.text,askPrice:askPrice.text,proposalId,quoteExpiresAtMs};
  const fingerprint=sha256(JSON.stringify([accountId,mode,currency,symbol,contractType,duration,barrier,requestedAmount.text,proposalId,askPrice.text,quoteExpiresAtMs]));
  return {normalized,fingerprint,keyHash:sha256(idempotencyKey),stake:requestedAmount.scaled,atRisk:askPrice.scaled};
}
function orderFromRow(row){
  if(!row)return null;
  return {
    orderId:String(row.order_id),accountId:row.account_id,mode:row.mode,state:row.state,
    currency:row.currency,symbol:row.symbol,contractType:row.contract_type,duration:row.duration,
    barrier:row.barrier===null?null:Number(row.barrier),requestedAmount:String(row.requested_amount),
    proposalId:row.proposal_id,askPrice:String(row.ask_price),quoteExpiresAtMs:String(row.quote_expires_ms),contractId:row.contract_id??null,
    createdAt:row.created_at,updatedAt:row.updated_at,settledAt:row.settled_at??null
  };
}
function identity({accountId,orderId}={}){
  if(typeof accountId!=='string'||!ACCOUNT.test(accountId)||typeof orderId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId))throw Error('Invalid order identity');
  return {accountId,orderId};
}
function parseScaled(value){
  const parsed=decimal(typeof value==='string'?value:String(value));
  if(!parsed||parsed.scaled<0n)throw Error('Risk ledger unavailable');
  return parsed.scaled;
}
function createDerivOrderStore({db,schema='main_oauth',dailyCap=null}={}){
  if(!db||typeof db.connect!=='function'||typeof db.query!=='function'||typeof schema!=='string'||!/^[a-z_][a-z0-9_]{0,62}$/.test(schema))throw Error('Transaction-capable order database required');
  const table=`"${schema}"."deriv_order_intent"`;
  const cap=dailyCapValue(dailyCap);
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
    const result=await client.query(`SELECT * FROM ${table} WHERE account_id=$1 AND order_id=$2${lock?' FOR UPDATE':''}`,[accountId,orderId]);
    return result.rows[0]||null;
  }
  async function spentFor(client,{accountId,mode,currency}){
    const result=await client.query(`SELECT COALESCE(SUM(ask_price),0)::text AS spent FROM ${table}
      WHERE account_id=$1 AND mode=$2 AND currency=$3 AND state<>'cancelled'
        AND (created_at >= (date_trunc('day',pg_catalog.timezone('UTC',pg_catalog.clock_timestamp())) AT TIME ZONE 'UTC')
          OR settled_at >= (date_trunc('day',pg_catalog.timezone('UTC',pg_catalog.clock_timestamp())) AT TIME ZONE 'UTC')
          OR state IN (${BLOCKING_STATES}))`,[accountId,mode,currency]);
    if(result.rows.length!==1)throw Error('Risk ledger unavailable');
    return parseScaled(result.rows[0].spent);
  }
  // `budgetLimited` is what the client reads to know whether the daily numbers mean
  // anything: with no operator cap the snapshot reports budgetLimited:false and its
  // daily fields are not a limit, so the page must not print "0.00 remaining" as if the
  // day were spent (audit 149).
  function snapshot(currency,spent){
    if(cap===null)
      return {currency,maxOrderStake:'1',dailyLossCap:'0',dailyUsed:amountText(spent),dailyRemaining:'0',unit:'account-currency gross stake at risk',budgetLimited:false};
    const remaining=cap>spent?cap-spent:0n;
    return {currency,maxOrderStake:'1',dailyLossCap:amountText(cap),dailyUsed:amountText(spent),dailyRemaining:amountText(remaining),unit:'account-currency gross stake at risk',budgetLimited:true};
  }
  async function prepare(input){
    const {normalized:intent,fingerprint,keyHash,stake,atRisk}=normalizeIntent(input),orderId=crypto.randomUUID();
    return transaction(async client=>{
      const prior=await client.query(`SELECT * FROM ${table} WHERE account_id=$1 AND idempotency_key_hash=$2 FOR UPDATE`,[intent.accountId,keyHash]);
      if(prior.rows.length===1){
        const row=prior.rows[0],same=Buffer.isBuffer(row.request_fingerprint)&&row.request_fingerprint.length===32&&crypto.timingSafeEqual(row.request_fingerprint,fingerprint);
        return same?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'idempotency-conflict'};
      }
      const spent=await spentFor(client,intent);
      if(cap!==null && spent+atRisk>cap)return {ok:false,error:'daily-loss-limit',risk:snapshot(intent.currency,spent)};
      const inserted=await client.query(`INSERT INTO ${table}(
        order_id,account_id,mode,state,idempotency_key_hash,request_fingerprint,currency,symbol,contract_type,duration,barrier,
        requested_amount,proposal_id,ask_price,quote_expires_ms)
        SELECT $1::uuid,$2::text,$3::text,'prepared',$4::bytea,$5::bytea,$6::text,$7::text,$8::text,$9::integer,$10::smallint,
          $11::numeric,$12::text,$13::numeric,$14::bigint
        WHERE $14::bigint>floor(extract(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint
        ON CONFLICT DO NOTHING RETURNING *`,[
        orderId,intent.accountId,intent.mode,keyHash,fingerprint,intent.currency,intent.symbol,intent.contractType,intent.duration,
        intent.barrier,intent.requestedAmount,intent.proposalId,intent.askPrice,intent.quoteExpiresAtMs
      ]);
      if(inserted.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(inserted.rows[0]),risk:snapshot(intent.currency,spent+atRisk)};
      const active=await client.query(`SELECT order_id,state FROM ${table} WHERE account_id=$1 AND state IN (${BLOCKING_STATES}) ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,[intent.accountId]);
      if(active.rows.length===1)return {ok:false,error:'active-order',active:{orderId:String(active.rows[0].order_id),state:active.rows[0].state}};
      const usedQuote=await client.query(`SELECT order_id,state FROM ${table} WHERE account_id=$1 AND proposal_id=$2 FOR UPDATE`,[intent.accountId,intent.proposalId]);
      if(usedQuote.rows.length===1)return {ok:false,error:'proposal-reused',orderId:String(usedQuote.rows[0].order_id)};
      const expired=await client.query('SELECT $1::bigint<=floor(extract(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint AS expired',[intent.quoteExpiresAtMs]);
      return expired.rows[0]?.expired?{ok:false,error:'quote-expired'}:{ok:false,error:'order-conflict'};
    });
  }
  async function markSubmitting(input){
    const {accountId,orderId}=identity(input),decisionTime=Date.now();
    if(!Number.isSafeInteger(decisionTime)||decisionTime<0)return {ok:false,error:'clock-invalid'};
    return transaction(async client=>{
      const result=await client.query(`UPDATE ${table} SET state='submitting',updated_at=pg_catalog.clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='prepared'
          AND quote_expires_ms>GREATEST($3::bigint,floor(extract(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint) RETURNING *`,[accountId,orderId,decisionTime]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await client.query(`SELECT state,quote_expires_ms<=GREATEST($3::bigint,floor(extract(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint) AS quote_expired
        FROM ${table} WHERE account_id=$1 AND order_id=$2 FOR UPDATE`,[accountId,orderId,decisionTime]);
      return row.rows[0]?.state==='prepared'&&row.rows[0].quote_expired?{ok:false,error:'quote-expired'}:{ok:false,error:'not-prepared'};
    });
  }
  async function cancelBeforeSend(input){
    const {accountId,orderId}=identity(input);
    return transaction(async client=>{
      const result=await client.query(`UPDATE ${table} SET state='cancelled',updated_at=pg_catalog.clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='prepared' RETURNING *`,[accountId,orderId]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await get(client,accountId,orderId,true);
      return row?.state==='cancelled'?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'not-cancellable'};
    });
  }
  async function markUncertain(input){
    const {accountId,orderId}=identity(input);
    return transaction(async client=>{
      const result=await client.query(`UPDATE ${table} SET state='uncertain',updated_at=pg_catalog.clock_timestamp()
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
        const result=await client.query(`UPDATE ${table} SET state='open',contract_id=$3,updated_at=pg_catalog.clock_timestamp()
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
      const result=await client.query(`UPDATE ${table} SET state='settled',settled_at=pg_catalog.clock_timestamp(),updated_at=pg_catalog.clock_timestamp()
        WHERE account_id=$1 AND order_id=$2 AND state='open' AND contract_id=$3 RETURNING *`,[accountId,orderId,input.contractId]);
      if(result.rows.length===1)return {ok:true,replayed:false,order:orderFromRow(result.rows[0])};
      const row=await get(client,accountId,orderId,true);
      return row?.state==='settled'&&row.contract_id===input.contractId?{ok:true,replayed:true,order:orderFromRow(row)}:{ok:false,error:'not-settleable'};
    });
  }
  async function status(input){
    const {accountId,orderId}=identity(input);
    const result=await db.query(`SELECT * FROM ${table} WHERE account_id=$1 AND order_id=$2`,[accountId,orderId]);
    return orderFromRow(result.rows[0]||null);
  }
  async function blocking(accountId){
    if(typeof accountId!=='string'||!ACCOUNT.test(accountId))throw Error('Invalid account identity');
    const result=await db.query(`SELECT * FROM ${table} WHERE account_id=$1 AND state IN (${BLOCKING_STATES}) ORDER BY created_at DESC LIMIT 1`,[accountId]);
    return orderFromRow(result.rows[0]||null);
  }
  async function riskStatus({accountId,mode,currency}={}){
    if(typeof accountId!=='string'||!ACCOUNT.test(accountId)||!['demo','real'].includes(mode)||typeof currency!=='string'||!CURRENCY.test(currency))throw Error('Invalid risk identity');
    const spent=await spentFor(db,{accountId,mode,currency});
    return snapshot(currency,spent);
  }
  return Object.freeze({prepare,markSubmitting,cancelBeforeSend,markUncertain,markAccepted,markSettled,status,blocking,riskStatus});
}
module.exports={createDerivOrderStore,MAX_ORDER_STAKE:amountText(MAX_ORDER_STAKE),DAILY_LOSS_CAP:amountText(DAILY_LOSS_CAP)};
