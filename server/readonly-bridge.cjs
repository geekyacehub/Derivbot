'use strict';

// Isolated READ-ONLY bridge for already authenticated, account-bound sockets.
// The future upgrade handler MUST verify origin, session cookie, selected account,
// demo/real mode and WebSocket handshake before calling this. Not yet deployed.
const MAX_CLIENT=16*1024, MAX_BROKER=256*1024, MAX_BUFFER=1024*1024, MAX_PER_MINUTE=120;
const SYMBOL=/^[A-Za-z0-9_.-]{1,64}$/;
const CURRENCY=/^[A-Z0-9]{2,12}$/;
const TYPES=new Set(['DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT']);
const BARRIER_TYPES=new Set(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF']);
const INT=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const text=(data,max)=>{
  if(typeof data==='string') return Buffer.byteLength(data)<=max?data:null;
  if(Buffer.isBuffer(data)) return data.length<=max?data.toString('utf8'):null;
  return null;
};
function validRequest(message){
  if(!message || typeof message!=='object' || Array.isArray(message))return false;
  if(message.req_id!==undefined && !INT(message.req_id,1,Number.MAX_SAFE_INTEGER))return false;
  const commands=['active_symbols','ticks','balance','portfolio','statement','proposal','proposal_open_contract','forget','ping'];
  const present=commands.filter(k=>Object.hasOwn(message,k));
  if(present.length!==1)return false;
  const cmd=present[0], spec={
    active_symbols:['active_symbols','req_id'], ticks:['ticks','subscribe','req_id'],
    balance:['balance','subscribe','req_id'], portfolio:['portfolio','req_id'],
    statement:['statement','limit','offset','date_from','date_to','req_id'],
    proposal:['proposal','amount','basis','contract_type','currency','duration','duration_unit','underlying_symbol','barrier','req_id'],
    proposal_open_contract:['proposal_open_contract','contract_id','subscribe','req_id'],
    forget:['forget','req_id'], ping:['ping','req_id']
  };
  if(Object.keys(message).some(k=>!spec[cmd].includes(k)))return false;
  if(cmd==='active_symbols')return message.active_symbols==='brief';
  if(cmd==='ticks')return typeof message.ticks==='string' && SYMBOL.test(message.ticks) && message.subscribe===1;
  if(cmd==='balance')return message.balance===1 && (message.subscribe===undefined || message.subscribe===1);
  if(cmd==='portfolio')return message.portfolio===1;
  if(cmd==='statement')return message.statement===1 && INT(message.limit,1,100) && INT(message.offset,0,1000000) && INT(message.date_to,1,Number.MAX_SAFE_INTEGER) && (message.date_from===undefined || INT(message.date_from,1,Number.MAX_SAFE_INTEGER) && message.date_from<=message.date_to);
  if(cmd==='proposal'){
    const requiresBarrier=BARRIER_TYPES.has(message.contract_type);
    return message.proposal===1 && typeof message.amount==='number' && Number.isFinite(message.amount) && message.amount>0 && message.amount<=1e9 && message.basis==='stake' && TYPES.has(message.contract_type) && typeof message.currency==='string' && CURRENCY.test(message.currency) && INT(message.duration,1,1000) && message.duration_unit==='t' && typeof message.underlying_symbol==='string' && SYMBOL.test(message.underlying_symbol) && (requiresBarrier?typeof message.barrier==='string' && /^[0-9]$/.test(message.barrier):message.barrier===undefined);
  }
  if(cmd==='proposal_open_contract')return message.proposal_open_contract===1 && INT(message.contract_id,1,Number.MAX_SAFE_INTEGER) && (message.subscribe===undefined || message.subscribe===1);
  if(cmd==='forget')return typeof message.forget==='string' && /^[\x21-\x7e]{1,256}$/.test(message.forget);
  return cmd==='ping' && message.ping===1;
}
function sensitive(value,depth=0){
  if(depth>30)return true;
  if(typeof value==='string')return /(?:\b(?:access_token|client_secret|authorization|otp)\s*[:=]|\bBearer\s+|wss?:\/\/)/i.test(value);
  if(!value || typeof value!=='object')return false;
  if(Array.isArray(value))return value.some(item=>sensitive(item,depth+1));
  return Object.entries(value).some(([key,item])=>/(?:token|secret|password|authorization|^otp$)/i.test(key) || sensitive(item,depth+1));
}
function createReadOnlyBridge({browser,upstream,session,manager,now=Date.now,interval=setInterval,clear=clearInterval}={}){
  if(!browser || !upstream || !manager || typeof manager.getSession!=='function' || typeof session!=='string' || typeof now!=='function' || browser.readyState!==1 || upstream.readyState!==1 || !manager.getSession(session)) throw Error('Bridge unavailable');
  let closed=false,count=0,windowStart=now(),timer;
  const close=()=>{
    if(closed)return;closed=true;if(timer!==undefined)clear(timer);
    // A peer can ignore the closing handshake. Immediately tear down both
    // transports so revoked sessions cannot retain resources or receive data.
    for(const socket of [browser,upstream])try{
      if(typeof socket.terminate==='function')socket.terminate();else socket.close(1000,'Connection closed');
    }catch{}
  };
  const allowed=()=>{
    try{return !closed && !!manager.getSession(session) && browser.readyState===1 && upstream.readyState===1 && (browser.bufferedAmount||0)<=MAX_BUFFER && (upstream.bufferedAmount||0)<=MAX_BUFFER;}catch{return false;}
  };
  const reject=reqId=>{try{browser.send(JSON.stringify({error:{code:'RequestRejected'},...(INT(reqId,1,Number.MAX_SAFE_INTEGER)?{req_id:reqId}:{})}));}catch{close();}};
  browser.on('message',(data,isBinary)=>{
    if(!allowed()){close();return;}
    const t=now();if(!Number.isFinite(t) || !Number.isFinite(windowStart) || t<windowStart){close();return;}if(t-windowStart>=60000){count=0;windowStart=t;}if(++count>MAX_PER_MINUTE){close();return;}
    const raw=!isBinary && text(data,MAX_CLIENT);if(raw===null || raw===false){close();return;}
    let msg;try{msg=JSON.parse(raw);}catch{reject();return;}
    if(!validRequest(msg)){reject(msg?.req_id);return;}
    try{upstream.send(JSON.stringify(msg));}catch{close();}
  });
  upstream.on('message',(data,isBinary)=>{
    if(!allowed()){close();return;}
    const raw=!isBinary && text(data,MAX_BROKER);if(raw===null || raw===false){close();return;}
    let msg;try{msg=JSON.parse(raw);}catch{close();return;}
    if(!msg || typeof msg!=='object' || Array.isArray(msg) || sensitive(msg)){close();return;}
    // Broker error descriptions are untrusted and may contain credentials.
    if(msg.error)msg.error={code:'BrokerError'};
    try{browser.send(JSON.stringify(msg));}catch{close();}
  });
  for(const socket of [browser,upstream]){socket.on('close',close);socket.on('error',close);}
  timer=interval(()=>{if(!allowed())close();},1000);
  if(timer && typeof timer.unref==='function')timer.unref();
  return {close};
}
module.exports={createReadOnlyBridge,validRequest,sensitive};
