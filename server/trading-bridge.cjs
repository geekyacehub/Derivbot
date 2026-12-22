'use strict';

// Server-side OAuth trading protocol gate. OAuth access tokens and the OTP URL
// never leave the backend. Every buy is checked against the durable account
// ledger and $1/order, $10/UTC-day gross-at-risk limits before it is forwarded.
// The gross cap is deliberately stricter than net P/L and covers only orders
// routed through this service; independent account activity is not observable.
const crypto=require('node:crypto');
const MAX_CLIENT=16*1024;
const MAX_BROKER=256*1024;
const MAX_BUFFER=1024*1024;
const MAX_MESSAGES_PER_MINUTE=300;
const MAX_BUYS_PER_MINUTE=20;
const MAX_QUOTES=128;
const MAX_PENDING_PROPOSALS=128;
const MAX_PROPOSAL_AGE_MS=15_000;
const MAX_QUOTE_AGE_MS=60_000;
const MAX_PROPOSAL_AMOUNT=1_000_000;
const BUY_ACK_TIMEOUT_MS=15_000;
const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
const CURRENCY=/^[A-Z0-9]{2,12}$/;
const ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CONTRACTS=new Set(['DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT']);
const BARRIER_CONTRACTS=new Set(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF']);
const BLOCKING_STATES=new Set(['prepared','submitting','uncertain','open']);
const int=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const quoteId=value=>typeof value==='string'&&/^[\x21-\x7e]{1,256}$/.test(value);
const contractId=value=>{
  const raw=typeof value==='string'&&/^[1-9][0-9]{0,19}$/.test(value)?value:Number.isSafeInteger(value)&&value>0?String(value):null;
  if(!raw)return null;
  const numeric=Number(raw);
  return Number.isSafeInteger(numeric)&&numeric>0?String(numeric):null;
};

function validRequest(message,{currency,quotes,now=Date.now()}={}){
  if(typeof currency!=='string'||!CURRENCY.test(currency)||!message||typeof message!=='object'||Array.isArray(message))return false;
  if(message.req_id!==undefined&&!int(message.req_id,1,Number.MAX_SAFE_INTEGER))return false;
  const keys=Object.keys(message);
  const commands=['active_symbols','time','ticks','contracts_for','balance','portfolio','statement','proposal','proposal_open_contract','forget','ping','buy'];
  const present=commands.filter(key=>Object.hasOwn(message,key));
  if(present.length!==1)return false;
  const command=present[0];
  const spec={
    active_symbols:['active_symbols','req_id'],time:['time','req_id'],ticks:['ticks','subscribe','req_id'],
    contracts_for:['contracts_for','req_id'],balance:['balance','subscribe','req_id'],portfolio:['portfolio','req_id'],
    statement:['statement','limit','offset','date_from','date_to','req_id'],
    proposal:['proposal','amount','basis','contract_type','currency','duration','duration_unit','underlying_symbol','barrier','req_id'],
    proposal_open_contract:['proposal_open_contract','contract_id','subscribe','req_id'],forget:['forget','req_id'],
    ping:['ping','req_id'],buy:['buy','price','req_id']
  };
  if(keys.some(key=>!spec[command].includes(key)))return false;
  if(command==='active_symbols')return message.active_symbols==='brief';
  if(command==='time')return message.time===1;
  if(command==='ticks')return typeof message.ticks==='string'&&SYMBOL.test(message.ticks)&&message.subscribe===1;
  if(command==='contracts_for')return typeof message.contracts_for==='string'&&SYMBOL.test(message.contracts_for);
  if(command==='balance')return message.balance===1&&(message.subscribe===undefined||message.subscribe===1);
  if(command==='portfolio')return message.portfolio===1;
  if(command==='statement')return message.statement===1&&int(message.limit,1,100)&&int(message.offset,0,1_000_000)&&int(message.date_to,1,Number.MAX_SAFE_INTEGER)&&(message.date_from===undefined||(int(message.date_from,1,Number.MAX_SAFE_INTEGER)&&message.date_from<=message.date_to));
  if(command==='proposal'){
    const hasBarrier=BARRIER_CONTRACTS.has(message.contract_type);
    return int(message.req_id,1,Number.MAX_SAFE_INTEGER)&&message.proposal===1&&typeof message.amount==='number'&&Number.isFinite(message.amount)&&message.amount>0&&message.amount<=MAX_PROPOSAL_AMOUNT&&message.basis==='stake'&&CONTRACTS.has(message.contract_type)&&typeof message.currency==='string'&&message.currency===currency&&int(message.duration,1,1000)&&message.duration_unit==='t'&&typeof message.underlying_symbol==='string'&&SYMBOL.test(message.underlying_symbol)&&(hasBarrier?typeof message.barrier==='string'&&/^[0-9]$/.test(message.barrier):message.barrier===undefined);
  }
  if(command==='proposal_open_contract')return message.proposal_open_contract===1&&int(message.contract_id,1,Number.MAX_SAFE_INTEGER)&&(message.subscribe===undefined||message.subscribe===1);
  if(command==='forget')return typeof message.forget==='string'&&/^[\x21-\x7e]{1,256}$/.test(message.forget);
  if(command==='ping')return message.ping===1;
  if(command==='buy'){
    if(!quoteId(message.buy)||typeof message.price!=='number'||!Number.isFinite(message.price)||message.price<=0||!quotes||!int(message.req_id,1,Number.MAX_SAFE_INTEGER))return false;
    const quote=quotes.get(String(message.buy));
    if(!quote||now<quote.createdAt||now>=quote.expiresAt||message.price!==quote.askPrice)return false;
    // A quote is single-use even if the later durable risk check rejects it.
    quotes.delete(String(message.buy));
    return true;
  }
  return false;
}

function proposalEchoMatches(message,request,reqId){
  const echo=message?.echo_req;
  if(echo===undefined)return true;
  if(!echo||typeof echo!=='object'||Array.isArray(echo))return false;
  const sameText=(key,value)=>echo[key]===undefined||(typeof echo[key]==='string'&&echo[key]===value);
  const sameNumber=(key,value)=>{
    if(echo[key]===undefined)return true;
    const raw=echo[key];return (typeof raw==='number'||(typeof raw==='string'&&raw.trim()!==''))&&Number.isFinite(Number(raw))&&Number(raw)===value;
  };
  const sameBarrier=request.barrier===undefined?echo.barrier===undefined:sameNumber('barrier',Number(request.barrier));
  return sameNumber('req_id',reqId)&&sameNumber('proposal',1)&&sameNumber('amount',request.amount)&&sameText('basis','stake')&&sameText('contract_type',request.contractType)&&sameText('currency',request.currency)&&sameNumber('duration',request.duration)&&sameText('duration_unit','t')&&sameText('symbol',request.symbol)&&sameText('underlying_symbol',request.symbol)&&sameBarrier;
}

function containsSensitive(value,depth=0){
  if(depth>30)return true;
  if(typeof value==='string')return /\bBearer\s+|access[_-]?token\s*[:=]|refresh[_-]?token\s*[:=]|client[_-]?secret\s*[:=]|otp\s*[:=]|wss?:\/\/[^\s]*[?&]otp=/i.test(value);
  if(!value||typeof value!=='object')return false;
  if(Array.isArray(value))return value.some(item=>containsSensitive(item,depth+1));
  return Object.entries(value).some(([key,item])=>/(?:token|secret|password|authorization|^otp$|code_verifier)/i.test(key)||containsSensitive(item,depth+1));
}
function decimalAmount(value){
  const raw=typeof value==='number'&&Number.isFinite(value)?String(value):typeof value==='string'?value:null;
  return typeof raw==='string'&&/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,8})?$/.test(raw)&&Number(raw)>0?Number(raw):null;
}
function isFinalContract(message){
  const contract=message?.proposal_open_contract;
  if(!contract||typeof contract!=='object'||Array.isArray(contract))return false;
  if(contract.is_sold===true||contract.is_sold===1)return true;
  return ['won','lost','sold','expired'].includes(contract.status)||['won','lost','sold','expired'].includes(contract.contract_status);
}

// Fixed close reasons only: an operator can tell a rate limit from a session
// end without any frame, account data or broker text reaching the log.
const CLOSE_REASONS=new Set(['session','client-rate','client-frame','buy-rate','clock','protocol','broker-frame','broker-protocol','upstream-send','browser-send','ledger','socket','unknown']);

function createTradingBridge({browser,upstream,session,manager,accountId,mode,currency,orderStore,activeOrder=null,now=Date.now,interval=setInterval,clear=clearInterval,reportClose}={}){
  const methods=['prepare','markSubmitting','cancelBeforeSend','markUncertain','markAccepted','markSettled','blocking','riskStatus'];
  if(!browser||!upstream||!manager||typeof manager.getSession!=='function'||typeof session!=='string'||!ACCOUNT.test(accountId)||!['demo','real'].includes(mode)||typeof now!=='function'||typeof interval!=='function'||typeof clear!=='function'||browser.readyState!==1||upstream.readyState!==1||typeof currency!=='string'||!CURRENCY.test(currency)||!orderStore||methods.some(method=>typeof orderStore[method]!=='function'))throw Error('Trading bridge unavailable');
  let closed=false,count=0,buyCount=0,windowStart=now(),lastTime=windowStart,timer;
  if(!Number.isSafeInteger(windowStart)||windowStart<0)throw Error('Trading bridge unavailable');
  const quotes=new Map(),pendingProposals=new Map(),pendingBuys=new Map(),contractOrders=new Map();
  let clientQueue=Promise.resolve(),upstreamQueue=Promise.resolve(),ready=false,sessionCheckAt=-Infinity,sessionCached=true,sessionCheckPromise=null;
  const sessionAlive=async(force=false)=>{
    const mono=Number(process.hrtime.bigint()/1_000_000n);
    if(!force&&mono-sessionCheckAt<1000)return sessionCached;
    if(sessionCheckPromise)return sessionCheckPromise;
    sessionCheckAt=mono;
    sessionCheckPromise=Promise.resolve().then(()=>manager.getSession(session)).then(value=>{sessionCached=!!value;return sessionCached;},()=>{sessionCached=false;return false;}).finally(()=>{sessionCheckPromise=null;});
    return sessionCheckPromise;
  };
  let closeReason='';
  const close=(reason)=>{
    if(closed)return;
    if(typeof reason==='string'&&CLOSE_REASONS.has(reason))closeReason=reason;
    closed=true;
    if(timer!==undefined)clear(timer);
    for(const record of pendingBuys.values()){
      clearTimeout(record.timeout);
      void orderStore.markUncertain(record.order).catch(()=>{});
    }
    quotes.clear();pendingProposals.clear();pendingBuys.clear();
    for(const socket of [browser,upstream])try{if(typeof socket.terminate==='function')socket.terminate();else socket.close(1000,'Connection closed');}catch{}
    if(closeReason&&typeof reportClose==='function')try{reportClose(closeReason);}catch{}
  };
  const socketsReady=()=>!closed&&browser.readyState===1&&upstream.readyState===1&&(browser.bufferedAmount||0)<=MAX_BUFFER&&(upstream.bufferedAmount||0)<=MAX_BUFFER;
  const reject=(reqId,code='RequestRejected')=>{
    try{browser.send(JSON.stringify({error:{code},...(Number.isSafeInteger(reqId)&&reqId>0?{req_id:reqId}:{})}));}catch{close();}
  };
  const fail=()=>{close('ledger');return false;};
  // The durable ledger, not this process, decides whether a purchase may start.
  let blockingSnapshot=activeOrder?{state:activeOrder.state,contractId:activeOrder.contractId??null}:null;
  const lastBlocking=()=>blockingSnapshot;
  const sendRisk=risk=>{
    if(!risk||!socketsReady())return;
    try{browser.send(JSON.stringify({type:'risk',risk,activeOrder:lastBlocking()}));}catch{close();}
  };
  // Report risk and the blocking order together so the UI never keeps a stale
  // unresolved-order warning after the ledger has reconciled it.
  const pushStatus=async()=>{
    const risk=await orderStore.riskStatus({accountId,mode,currency}).catch(()=>null);
    if(!risk)return fail();
    let blocking;try{blocking=await orderStore.blocking(accountId);}catch{return fail();}
    if(closed||!socketsReady())return fail();
    blockingSnapshot=blocking?{state:blocking.state,contractId:blocking.contractId??null}:null;
    try{browser.send(JSON.stringify({type:'risk',risk,activeOrder:blockingSnapshot}));}catch{return fail();}
    return true;
  };
  const currentTime=()=>{
    let value;try{value=now();}catch{return null;}
    if(!Number.isSafeInteger(value)||value<lastTime)return null;
    lastTime=value;
    if(value-windowStart>=60_000){count=0;buyCount=0;windowStart=value;}
    return value;
  };
  const prunePending=time=>{
    for(const [reqId,record] of pendingProposals)if(time<record.createdAt||time>=record.expiresAt)pendingProposals.delete(reqId);
  };
  const rememberQuote=(message,request,time)=>{
    const proposal=message?.proposal;
    if(!proposal||typeof proposal!=='object'||Array.isArray(proposal)||!quoteId(proposal.id))return false;
    const askPrice=decimalAmount(proposal.ask_price);
    if(askPrice===null||askPrice>request.amount)return false;
    const rawExpiry=Number(proposal.date_expiry);
    const expiresAt=Number.isSafeInteger(rawExpiry)&&rawExpiry>0?Math.min(rawExpiry*1000,time+MAX_QUOTE_AGE_MS):time+MAX_QUOTE_AGE_MS;
    if(expiresAt<=time||quotes.has(String(proposal.id)))return false;
    while(quotes.size>=MAX_QUOTES)quotes.delete(quotes.keys().next().value);
    quotes.set(String(proposal.id),{askPrice,createdAt:time,expiresAt,...request,proposalId:String(proposal.id)});
    return true;
  };
  const markUncertain=async record=>{
    clearTimeout(record.timeout);
    try{await orderStore.markUncertain(record.order);}catch{}
    pendingBuys.delete(record.reqId);
  };
  const sendUpstream=message=>{
    if(!socketsReady())throw Error('Socket unavailable');
    upstream.send(JSON.stringify(message));
  };
  async function buy(message,quote){
    if(!quote||pendingBuys.has(message.req_id)){reject(message.req_id);return;}
    // The user-selected account identity and currency come only from the
    // server-side account revalidation and OTP bootstrap, never this frame.
    if(!await sessionAlive(true)){close('session');return;}
    const prepared=await orderStore.prepare({
      accountId,mode,idempotencyKey:crypto.randomBytes(32).toString('base64url'),currency,
      symbol:quote.symbol,contractType:quote.contractType,duration:quote.duration,barrier:quote.barrier,
      requestedAmount:quote.amount,proposalId:quote.proposalId,askPrice:quote.askPrice,quoteExpiresAtMs:quote.expiresAt
    });
    if(!prepared?.ok){
      reject(message.req_id,prepared?.error==='daily-loss-limit'?'RiskLimitExceeded':'RequestRejected');
      if(!await pushStatus())return;
      return;
    }
    if(prepared.replayed){reject(message.req_id);return;}
    if(!socketsReady()||!await sessionAlive()){
      await orderStore.cancelBeforeSend(prepared.order).catch(()=>{});
      close('session');return;
    }
    const submitting=await orderStore.markSubmitting(prepared.order);
    if(!submitting?.ok){
      await orderStore.cancelBeforeSend(prepared.order).catch(()=>{});
      reject(message.req_id);
      // The reservation is released, so report the corrected exposure instead
      // of leaving the browser with an inflated daily-used figure.
      await pushStatus();return;
    }
    if(!socketsReady()||!await sessionAlive(true)){
      await orderStore.markUncertain(submitting.order).catch(()=>{});
      close('session');return;
    }
    const record={reqId:message.req_id,order:submitting.order,quote,timeout:null};
    record.timeout=setTimeout(()=>{void markUncertain(record).finally(close);},BUY_ACK_TIMEOUT_MS);
    if(record.timeout&&typeof record.timeout.unref==='function')record.timeout.unref();
    pendingBuys.set(record.reqId,record);
    try{sendUpstream(message);}catch{await markUncertain(record);close('upstream-send');return;}
    await pushStatus();
  }
  async function handleClient(data,isBinary){
    if(!socketsReady()||!sessionCached){close('session');return;}
    const time=currentTime();if(time===null){close('clock');return;}
    prunePending(time);
    if(++count>MAX_MESSAGES_PER_MINUTE){close('client-rate');return;}
    const raw=isBinary?null:(typeof data==='string'?Buffer.byteLength(data)<=MAX_CLIENT?data:null:Buffer.isBuffer(data)&&data.length<=MAX_CLIENT?data.toString('utf8'):null);
    if(raw===null){close('client-frame');return;}
    let message;try{message=JSON.parse(raw);}catch{reject();return;}
    const hasBuy=message&&typeof message==='object'&&!Array.isArray(message)&&Object.hasOwn(message,'buy');
    if(hasBuy&&++buyCount>MAX_BUYS_PER_MINUTE){close('buy-rate');return;}
    const quote=hasBuy&&quoteId(message.buy)?quotes.get(String(message.buy)):null;
    if(!validRequest(message,{currency,quotes,now:time})){reject(message?.req_id);return;}
    if(Object.hasOwn(message,'proposal')){
      if(pendingProposals.has(message.req_id)||pendingProposals.size>=MAX_PENDING_PROPOSALS){reject(message.req_id);return;}
      const proposalRequest={amount:message.amount,contractType:message.contract_type,currency:message.currency,duration:message.duration,symbol:message.underlying_symbol,barrier:message.barrier,createdAt:time,expiresAt:time+MAX_PROPOSAL_AGE_MS};
      pendingProposals.set(message.req_id,proposalRequest);
    }
    if(hasBuy){
      if(!quote||quote.askPrice!==message.price){reject(message.req_id);return;}
      if(quote.amount>1||quote.askPrice>1){reject(message.req_id,'RiskLimitExceeded');return;}
      try{await buy(message,quote);}catch{reject(message.req_id);close('protocol');}
      return;
    }
    try{sendUpstream(message);}catch{close();}
  }
  async function handleBroker(data,isBinary){
    if(!socketsReady()||!sessionCached){close('session');return;}
    const raw=isBinary?null:(typeof data==='string'?Buffer.byteLength(data)<=MAX_BROKER?data:null:Buffer.isBuffer(data)&&data.length<=MAX_BROKER?data.toString('utf8'):null);
    if(raw===null){close('broker-frame');return;}
    let message;try{message=JSON.parse(raw);}catch{close('broker-frame');return;}
    if(!message||typeof message!=='object'||Array.isArray(message)||containsSensitive(message)){close('broker-protocol');return;}
    // Never relay an upstream authorize envelope to the browser.
    if(message.authorize||message.msg_type==='authorize')return;
    const time=currentTime();if(time===null){close('clock');return;}
    const reqId=message.req_id;
    if(message.proposal!==undefined){
      if(!int(reqId,1,Number.MAX_SAFE_INTEGER))return;
      const request=pendingProposals.get(reqId);
      if(!request||time<request.createdAt||time>=request.expiresAt){pendingProposals.delete(reqId);return;}
      pendingProposals.delete(reqId);
      if(!proposalEchoMatches(message,request,reqId)||!rememberQuote(message,request,time)){reject(reqId);return;}
    }
    const pending=Number.isSafeInteger(reqId)?pendingBuys.get(reqId):null;
    if(message.buy&&!pending){close('broker-protocol');return;}
    if(pending&&message.buy){
      const id=contractId(message.buy.contract_id);
      if(!id){await markUncertain(pending);close('broker-protocol');return;}
      clearTimeout(pending.timeout);
      const accepted=await orderStore.markAccepted({accountId,orderId:pending.order.orderId,contractId:id}).catch(()=>null);
      if(!accepted?.ok){pendingBuys.delete(pending.reqId);close('ledger');return;}
      pendingBuys.delete(pending.reqId);
      contractOrders.set(id,{order:accepted.order,contractId:id});
      try{sendUpstream({proposal_open_contract:1,contract_id:Number(id),subscribe:1});}catch{close('upstream-send');return;}
      if(!await pushStatus())return;
    }else if(pending&&message.error){await markUncertain(pending);}
    const p=message.proposal_open_contract;
    const pId=p&&typeof p==='object'&&!Array.isArray(p)?contractId(p.contract_id):null;
    const tracked=pId?contractOrders.get(pId):null;
    if(tracked&&isFinalContract(message)){
      const settled=await orderStore.markSettled({accountId,orderId:tracked.order.orderId,contractId:pId}).catch(()=>null);
      if(!settled?.ok){close('ledger');return;}
      contractOrders.delete(pId);
      if(!await pushStatus())return;
    }
    if(message.error)message.error={code:'BrokerError'};
    try{browser.send(JSON.stringify(message));}catch{close();}
  }

  browser.on('message',(data,isBinary)=>{clientQueue=clientQueue.then(()=>handleClient(data,isBinary)).catch(close);});
  upstream.on('message',(data,isBinary)=>{upstreamQueue=upstreamQueue.then(()=>handleBroker(data,isBinary)).catch(close);});
  for(const socket of [browser,upstream]){socket.on('close',()=>close('socket'));socket.on('error',()=>close('socket'));}
  timer=interval(()=>{
    if(!socketsReady()){close('session');return;}
    let result;try{result=manager.getSession(session);}catch{sessionCached=false;close('session');return;}
    if(result&&typeof result.then==='function')void Promise.resolve(result).then(active=>{sessionCached=!!active;if(!sessionCached)close('session');}).catch(()=>{sessionCached=false;close('session');});
    else{sessionCached=!!result;if(!sessionCached)close('session');}
  },1000);
  if(timer&&typeof timer.unref==='function')timer.unref();
  if(activeOrder&&activeOrder.state==='open'&&contractId(activeOrder.contractId))contractOrders.set(String(activeOrder.contractId),{order:activeOrder,contractId:String(activeOrder.contractId)});
  const startReconciliation=()=>{
    if(ready||closed)return;
    ready=true;
    if(activeOrder&&activeOrder.state==='open'&&contractId(activeOrder.contractId)){
      try{sendUpstream({proposal_open_contract:1,contract_id:Number(activeOrder.contractId),subscribe:1});}catch{close('upstream-send');}
    }
  };
  return {close,startReconciliation,sendRisk};
}
module.exports={createTradingBridge,validRequest,containsSensitive,proposalEchoMatches};
