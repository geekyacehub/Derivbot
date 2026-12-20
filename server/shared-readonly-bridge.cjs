'use strict';
// Isolated shared-session bridge experiment. It accepts already-open mock
// sockets and a server-only asynchronous check/close handle. Not mounted or
// approved for real accounts. It only accepts tick subscriptions and bounded
// statement pages; all account, quote, proposal, buy, sell and auth requests
// are rejected. Statement responses are reduced to explicit safe fields.
// Checks are not a transactional fence, cannot recall data already forwarded,
// and require independently verified session, link and broker lifecycle.
const {validRequest,sensitive}=require('./readonly-bridge.cjs');
const MAX_CLIENT=16*1024,MAX_BROKER=256*1024,MAX_BUFFER=1024*1024,MAX_PENDING=32,MAX_PER_MINUTE=120,MAX_STATEMENTS_PER_MINUTE=6;
const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
function read(data,max){if(typeof data==='string')return Buffer.byteLength(data)<=max?data:null;if(Buffer.isBuffer(data))return data.length<=max?data.toString('utf8'):null;return null;}
function safeId(value){
 let n;if(typeof value==='number')n=value;else if(typeof value==='string'&&/^\d{1,16}$/.test(value))n=Number(value);else return '';
 return Number.isSafeInteger(n)&&n>0?String(n):'';
}
function safeStatementRow(row){
 if(!row||typeof row!=='object'||Array.isArray(row))return null;
 const rawAction=row.action_type,action=typeof rawAction==='string'&&/^[A-Za-z0-9 _-]{1,40}$/.test(rawAction)?rawAction:'unknown';
 return {action,amount:typeof row.amount==='number'&&Number.isFinite(row.amount)?row.amount:null,time:Number.isSafeInteger(row.transaction_time)&&row.transaction_time>=0&&row.transaction_time<=9999999999?row.transaction_time:null,contractId:safeId(row.contract_id),transactionId:safeId(row.transaction_id)};
}
function createSharedReadOnlyBridge({browser,upstream,lease,now=Date.now,interval=setInterval,clear=clearInterval,checkTimeoutMs=3000}={}){
 if(!browser||!upstream||browser.readyState!==1||upstream.readyState!==1||typeof browser.on!=='function'||typeof upstream.on!=='function'||typeof lease?.check!=='function'||typeof lease?.close!=='function'||typeof now!=='function'||typeof interval!=='function'||typeof clear!=='function'||!Number.isInteger(checkTimeoutMs)||checkTimeoutMs<10||checkTimeoutMs>10000)throw Error('Invalid shared bridge configuration');
 let closed=false,pending=0,tail=Promise.resolve(),count=0,windowStart=now(),statementCount=0,statementWindowStart=windowStart,timer;
 const requests=new Map();let statementInFlight=null;
 let closeFlight=Promise.resolve();
 function close(){
  if(closed)return closeFlight;closed=true;if(timer!==undefined)clear(timer);
  for(const socket of [browser,upstream])try{if(typeof socket.terminate==='function')socket.terminate();else socket.close();}catch{}
  try{closeFlight=Promise.resolve(lease.close()).catch(()=>{});}catch{closeFlight=Promise.resolve();}
  return closeFlight;
 }
 function transportReady(){return !closed&&browser.readyState===1&&upstream.readyState===1&&(browser.bufferedAmount||0)<=MAX_BUFFER&&(upstream.bufferedAmount||0)<=MAX_BUFFER;}
 async function verify(){
  if(!transportReady())return false;
  let timeout;
  try{
   const allowed=await Promise.race([Promise.resolve().then(()=>lease.check()),new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),checkTimeoutMs);})]);
   return allowed===true&&transportReady();
  }catch{return false;}finally{clearTimeout(timeout);}
 }
 function enqueue(fn){
  if(!transportReady()||pending>=MAX_PENDING){close();return;}
  pending++;
  tail=tail.then(async()=>{if(!await verify()){close();return;}await fn();}).catch(close).finally(()=>{pending--;});
 }
 function reject(id){browser.send(JSON.stringify({error:{code:'RequestRejected'},...(Number.isSafeInteger(id)&&id>0?{req_id:id}:{})}));}
 browser.on('message',(data,binary)=>{
  if(!transportReady()){close();return;}
  let t;try{t=now();}catch{close();return;}
  if(!Number.isFinite(t)||!Number.isFinite(windowStart)||t<windowStart){close();return;}
  if(t-windowStart>=60000){count=0;windowStart=t;}if(++count>MAX_PER_MINUTE){close();return;}
  const raw=!binary&&read(data,MAX_CLIENT);if(raw===null||raw===false){close();return;}
  enqueue(()=>{
   let msg;try{msg=JSON.parse(raw);}catch{reject();return;}
   const req=msg&&typeof msg==='object'&&!Array.isArray(msg)?msg.req_id:null;
   if(!validRequest(msg)||!Number.isSafeInteger(req)||req<1){reject(req);return;}
   const command=Object.hasOwn(msg,'ticks')?'ticks':Object.hasOwn(msg,'statement')?'statement':null;
   if(!command){reject(req);return;}
   if(command==='statement'){
    if(msg.limit!==100||msg.offset%100!==0||statementInFlight!==null){reject(req);return;}
    let at;try{at=now();}catch{close();return;}
    if(!Number.isFinite(at)||!Number.isFinite(statementWindowStart)||at<statementWindowStart){close();return;}
    if(at-statementWindowStart>=60000){statementCount=0;statementWindowStart=at;}
    if(++statementCount>MAX_STATEMENTS_PER_MINUTE){reject(req);return;}
    statementInFlight=req;
   }
   if(requests.has(req)||requests.size>=MAX_PENDING){if(command==='statement'&&statementInFlight===req)statementInFlight=null;reject(req);return;}
   requests.set(req,command);
   upstream.send(JSON.stringify(msg));
  });
 });
 upstream.on('message',(data,binary)=>{
  if(!transportReady()){close();return;}
  const raw=!binary&&read(data,MAX_BROKER);if(raw===null||raw===false){close();return;}
  enqueue(()=>{
   let msg;try{msg=JSON.parse(raw);}catch{close();return;}
   if(!msg||typeof msg!=='object'||Array.isArray(msg)||sensitive(msg)||!Number.isSafeInteger(msg.req_id)||msg.req_id<1){close();return;}
   const command=requests.get(msg.req_id);if(!command){close();return;}
   if(msg.error){
    requests.delete(msg.req_id);if(command==='statement')statementInFlight=null;
    browser.send(JSON.stringify({req_id:msg.req_id,error:{code:'BrokerError'}}));return;
   }
   if(command==='statement'){
    const rows=msg.statement?.transactions;
    if(!msg.statement||typeof msg.statement!=='object'||Array.isArray(msg.statement)||!Array.isArray(rows)||rows.length>100){close();return;}
    const transactions=rows.map(safeStatementRow);if(transactions.some(row=>!row)){close();return;}
    requests.delete(msg.req_id);statementInFlight=null;
    browser.send(JSON.stringify({req_id:msg.req_id,statement:{transactions}}));return;
   }
   if(msg.tick){
    const tick=msg.tick;
    if(!tick||typeof tick!=='object'||Array.isArray(tick)||typeof tick.symbol!=='string'||!SYMBOL.test(tick.symbol)||typeof tick.quote!=='number'||!Number.isFinite(tick.quote)){close();return;}
    const safeTick={symbol:tick.symbol,quote:tick.quote};
    if(tick.epoch!==undefined){if(!Number.isSafeInteger(tick.epoch)||tick.epoch<0||tick.epoch>9999999999){close();return;}safeTick.epoch=tick.epoch;}
    if(tick.pip_size!==undefined){if(!Number.isSafeInteger(tick.pip_size)||tick.pip_size<0||tick.pip_size>20){close();return;}safeTick.pip_size=tick.pip_size;}
    const response={req_id:msg.req_id,tick:safeTick};
    if(msg.subscription!==undefined){const id=msg.subscription?.id;if(typeof id!=='string'||!/^[A-Za-z0-9_.-]{1,256}$/.test(id)){close();return;}response.subscription={id};}
    browser.send(JSON.stringify(response));return;
   }
   if(command==='ticks'&&msg.subscription&&typeof msg.subscription.id==='string'&&/^[A-Za-z0-9_.-]{1,256}$/.test(msg.subscription.id)){
    browser.send(JSON.stringify({req_id:msg.req_id,subscription:{id:msg.subscription.id}}));return;
   }
   close();
  });
 });
 for(const socket of [browser,upstream]){socket.on('close',close);socket.on('error',close);}
 timer=interval(()=>{verify().then(ok=>{if(!ok)close();}).catch(close);},1000);
 if(timer&&typeof timer.unref==='function')timer.unref();
 return Object.freeze({close});
}
module.exports={createSharedReadOnlyBridge};
