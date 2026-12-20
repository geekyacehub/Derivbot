'use strict';
// Isolated shared-session bridge experiment. It accepts already-open mock
// sockets and a server-only asynchronous check/close handle. Not mounted or
// approved for real accounts. It only accepts tick subscriptions; account, quote,
// proposal, buy, sell and authorization requests are rejected.
// Checks are not a transactional fence, cannot recall data already forwarded,
// and require independently verified session, link and broker lifecycle.
const {validRequest,sensitive}=require('./readonly-bridge.cjs');
const MAX_CLIENT=16*1024,MAX_BROKER=256*1024,MAX_BUFFER=1024*1024,MAX_PENDING=32,MAX_PER_MINUTE=120;
function read(data,max){if(typeof data==='string')return Buffer.byteLength(data)<=max?data:null;if(Buffer.isBuffer(data))return data.length<=max?data.toString('utf8'):null;return null;}
function createSharedReadOnlyBridge({browser,upstream,lease,now=Date.now,interval=setInterval,clear=clearInterval,checkTimeoutMs=3000}={}){
 if(!browser||!upstream||browser.readyState!==1||upstream.readyState!==1||typeof browser.on!=='function'||typeof upstream.on!=='function'||typeof lease?.check!=='function'||typeof lease?.close!=='function'||typeof now!=='function'||typeof interval!=='function'||typeof clear!=='function'||!Number.isInteger(checkTimeoutMs)||checkTimeoutMs<10||checkTimeoutMs>10000)throw Error('Invalid shared bridge configuration');
 let closed=false,pending=0,tail=Promise.resolve(),count=0,windowStart=now(),timer;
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
  const t=now();if(!Number.isFinite(t)||!Number.isFinite(windowStart)||t<windowStart){close();return;}
  if(t-windowStart>=60000){count=0;windowStart=t;}if(++count>MAX_PER_MINUTE){close();return;}
  const raw=!binary&&read(data,MAX_CLIENT);if(raw===null||raw===false){close();return;}
  enqueue(()=>{let msg;try{msg=JSON.parse(raw);}catch{reject();return;}if(!validRequest(msg)||!Object.hasOwn(msg,'ticks')){reject(msg?.req_id);return;}upstream.send(JSON.stringify(msg));});
 });
 upstream.on('message',(data,binary)=>{
  if(!transportReady()){close();return;}
  const raw=!binary&&read(data,MAX_BROKER);if(raw===null||raw===false){close();return;}
  enqueue(()=>{let msg;try{msg=JSON.parse(raw);}catch{close();return;}if(!msg||typeof msg!=='object'||Array.isArray(msg)||sensitive(msg)){close();return;}if(msg.error)msg.error={code:'BrokerError'};browser.send(JSON.stringify(msg));});
 });
 for(const socket of [browser,upstream]){socket.on('close',close);socket.on('error',close);}
 timer=interval(()=>{verify().then(ok=>{if(!ok)close();}).catch(close);},1000);
 if(timer&&typeof timer.unref==='function')timer.unref();
 return Object.freeze({close});
}
module.exports={createSharedReadOnlyBridge};
