'use strict';

// OAuth-session WebSocket upgrade for the production main-site trading path.
// The OTP URL and OAuth token remain server-side. The selected account/mode is
// revalidated through Deriv before the upstream socket and terminal are ready.
const crypto=require('node:crypto');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {parseCookie,SESSION_COOKIE}=require('./oauth-routes.cjs');
const {createTradingBridge,containsSensitive}=require('./trading-bridge.cjs');
const {validSocketUrl}=require('./deriv-accounts.cjs');
const ACCOUNT_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CURRENCY=/^[A-Z0-9]{2,12}$/;
const BALANCE_STRING=/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const MAX_TOTAL=200,MAX_PER_SESSION=1;
// Fixed failure tags only. No account data, cookie, URL or broker text is ever
// reported, so an operator can name the failing stage without leaking secrets.
const FAILURE_STAGES=new Set(['selection','session','bootstrap','upstream','verify','ledger']);
const FAILURE_TAGS=new Set(['invalid','expired','selection','otp','socket-url','unavailable','open-failed','timeout','session']);
const MAX_SELECTION_BYTES=4096,MAX_BROKER_BYTES=256*1024;
const SELECTION_TIMEOUT_MS=45_000,UPSTREAM_TIMEOUT_MS=12_000;
const sessionKey=session=>crypto.createHash('sha256').update(session,'ascii').digest('hex');
// The request-id echo rule lives in one place so the trading path and the public
// smoke test cannot disagree about what identifies a reply.
const {sameRequestId}=require('./request-id.cjs');

function decodeText(data,maxBytes){
  try{
    if(typeof data==='string')return Buffer.byteLength(data)<=maxBytes?data:null;
    if(Buffer.isBuffer(data)&&data.length<=maxBytes)return new TextDecoder('utf-8',{fatal:true}).decode(data);
    return null;
  }catch{return null;}
}
function finiteBalance(value){
  const raw=typeof value==='number'&&Number.isFinite(value)?value:typeof value==='string'&&value.length<=64&&BALANCE_STRING.test(value)?Number(value):NaN;
  return Number.isFinite(raw)?raw:null;
}
function balanceFromMessage(message,account,reqId){
  if(!message||typeof message!=='object'||Array.isArray(message)||!sameRequestId(message.req_id,reqId))return null;
  const value=message.balance;
  if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.currency!=='string'||value.currency!==account.currency)return null;
  const raw=value.balance??value.amount;
  const balance=finiteBalance(raw);
  // The balance must identify the selected account, not merely its currency.
  const loginid=value.loginid??value.account_id??message.loginid;
  if(balance===null||typeof loginid!=='string'||loginid!==account.accountId)return null;
  return balance;
}
function verifyBrokerAccount(upstream,account,alive){
  return new Promise((resolve,reject)=>{
    const reqId=crypto.randomInt(1,2**48);
    let settled=false;
    const cleanup=()=>{clearTimeout(timer);upstream.removeListener('message',onMessage);upstream.removeListener('error',onError);upstream.removeListener('close',onClose);};
    const finish=(error,value)=>{if(settled)return;settled=true;cleanup();error?reject(error):resolve(value);};
    const onMessage=(data,isBinary)=>{
      if(isBinary)return finish(Error('Account verification unavailable'));
      const raw=decodeText(data,MAX_BROKER_BYTES);
      if(raw===null)return finish(Error('Account verification unavailable'));
      let message;try{message=JSON.parse(raw);}catch{return finish(Error('Account verification unavailable'));}
      if(containsSensitive(message))return finish(Error('Account verification unavailable'));
      if(message?.error&&sameRequestId(message.req_id,reqId))return finish(Error('Account verification unavailable'));
      if(!sameRequestId(message?.req_id,reqId))return;
      const balance=balanceFromMessage(message,account,reqId);
      if(balance===null)return finish(Error('Account verification unavailable'));
      Promise.resolve().then(alive).then(active=>active?finish(null,balance):finish(Error('Account session unavailable')),()=>finish(Error('Account session unavailable')));
    };
    const onError=()=>finish(Error('Account verification unavailable'));
    const onClose=()=>finish(Error('Account verification unavailable'));
    const timer=setTimeout(()=>finish(Error('Account verification timed out')),UPSTREAM_TIMEOUT_MS);timer.unref();
    upstream.on('message',onMessage);upstream.once('error',onError);upstream.once('close',onClose);
    try{upstream.send(JSON.stringify({balance:1,req_id:reqId}));}catch{finish(Error('Account verification unavailable'));}
  });
}
// The commit this service was built from, shown to the page so a browser can tell
// which backend build is serving it. Only a hex commit is accepted: anything else is
// reported as 'unknown' rather than echoed (audit 152).
function serverBuildTag(value){
  return typeof value==='string'&&/^[a-f0-9]{7,40}$/.test(value)?value:'unknown';
}
function createTradingUpgrade({origin,clientOrigins=[origin],manager,accounts,orderStore,connectUpstream,now=Date.now,build='unknown',report,reportClose}={}){
  let base;try{base=new URL(origin);}catch{throw Error('Invalid trading upgrade configuration');}
  const requiredOrderMethods=['prepare','markSubmitting','cancelBeforeSend','markUncertain','markAccepted','markSettled','blocking','riskStatus'];
  if(base.origin!==origin||!Array.isArray(clientOrigins)||(base.protocol!=='https:'&&!(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname)))||manager?.redirectUri!==`${origin}/auth/callback`||typeof manager?.getSession!=='function'||typeof accounts?.withAccountSocket!=='function'||!orderStore||requiredOrderMethods.some(method=>typeof orderStore[method]!=='function')||typeof now!=='function')throw Error('Invalid trading upgrade configuration');
  const allowedOrigins=new Set([origin]);
  for(const value of clientOrigins){
    let client;try{client=new URL(value);}catch{throw Error('Invalid trading client origin');}
    if(client.origin!==value||client.username||client.password||client.pathname!=='/'||client.search||client.hash||(client.protocol!=='https:'&&!(client.protocol==='http:'&&['localhost','127.0.0.1'].includes(client.hostname))))throw Error('Invalid trading client origin');
    allowedOrigins.add(value);
  }
  const safeFetchSite=value=>!value||value==='same-origin'||value==='same-site';
  const connect=connectUpstream||((url)=>new WebSocket(url,{maxPayload:MAX_BROKER_BYTES,perMessageDeflate:false,followRedirects:false,handshakeTimeout:UPSTREAM_TIMEOUT_MS}));
  if(typeof connect!=='function')throw Error('Invalid upstream connector');
  if(report!==undefined&&typeof report!=='function')throw Error('Invalid trading failure reporter');
  if(reportClose!==undefined&&typeof reportClose!=='function')throw Error('Invalid trading close reporter');
  const tagForVerification=message=>/timed out/i.test(message)?'timeout':/session/i.test(message)?'session':'unavailable';
  const buildTag=serverBuildTag(build);
  const wss=new WebSocketServer({noServer:true,maxPayload:16*1024,perMessageDeflate:false,clientTracking:false});
  const counts=new Map();let total=0;
  const reject=socket=>{try{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n');}catch{socket.destroy();}};
  async function accept(req,socket,head){
    let session,key;
    try{
      if(req.method!=='GET'||req.url!=='/auth/trading'||req.headers.host!==base.host||!allowedOrigins.has(req.headers.origin)||req.headers['sec-websocket-protocol']||req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||!safeFetchSite(req.headers['sec-fetch-site']))return reject(socket);
      session=parseCookie(req.headers.cookie,SESSION_COOKIE);
      if(!session||!await manager.getSession(session)||total>=MAX_TOTAL)return reject(socket);
      key=sessionKey(session);
      if((counts.get(key)||0)>=MAX_PER_SESSION)return reject(socket);
    }catch{return reject(socket);}
    total++;counts.set(key,(counts.get(key)||0)+1);let released=false;
    const release=()=>{if(released)return;released=true;total--;const n=(counts.get(key)||1)-1;if(n)counts.set(key,n);else counts.delete(key);};
    socket.once('close',release);
    const onSocketError=()=>socket.destroy();socket.on('error',onSocketError);
    try{
      wss.handleUpgrade(req,socket,head,browser=>{
        socket.removeListener('error',onSocketError);
        let upstream=null,closed=false,selected=false,bridge=null,reported=false;
        // Report at most one fixed stage per accepted socket; pre-upgrade
        // rejections stay silent so unauthenticated callers cannot flood logs.
        const reportFailure=(stage,tag)=>{
          if(reported||typeof report!=='function')return;
          reported=true;
          try{report(Object.freeze({stage:FAILURE_STAGES.has(stage)?stage:'unknown',tag:FAILURE_TAGS.has(tag)?tag:null}));}catch{}
        };
        const finish=()=>{
          if(closed)return;closed=true;clearTimeout(deadline);clearInterval(sessionTimer);
          if(bridge)try{bridge.close();}catch{}
          for(const ws of [browser,upstream])if(ws)try{if(ws.readyState!==WebSocket.CLOSED)ws.terminate();}catch{}
        };
        const alive=async()=>{try{return !closed&&browser.readyState===WebSocket.OPEN&&!!await manager.getSession(session);}catch{return false;}};
        const deadline=setTimeout(finish,SELECTION_TIMEOUT_MS);deadline.unref();
        const sessionTimer=setInterval(()=>{void alive().then(active=>{if(!active)finish();});},1000);sessionTimer.unref();
        browser.on('close',finish);browser.on('error',finish);
        const select=(data,isBinary)=>{
          if(selected){finish();return;}
          if(isBinary){finish();return;}
          const raw=decodeText(data,MAX_SELECTION_BYTES);
          if(raw===null){finish();return;}
          let selection;try{selection=JSON.parse(raw);}catch{finish();return;}
          if(!selection||typeof selection!=='object'||Array.isArray(selection)||Object.keys(selection).length!==2||!Object.hasOwn(selection,'accountId')||!Object.hasOwn(selection,'mode')||typeof selection.accountId!=='string'||!ACCOUNT_ID.test(selection.accountId)||!['demo','real'].includes(selection.mode)){reportFailure('selection','invalid');finish();return;}
          selected=true;
          Promise.resolve().then(async()=>{
            if(!await alive()){reportFailure('session','expired');finish();return;}
            let result;
            try{result=await accounts.withAccountSocket(session,selection,async(url,listedAccount)=>{
              if(!await alive()||listedAccount?.accountId!==selection.accountId||listedAccount?.mode!==selection.mode||typeof listedAccount.currency!=='string'||!CURRENCY.test(listedAccount.currency)||!Number.isFinite(listedAccount.balance)||!validSocketUrl(url,selection.mode)){reportFailure('bootstrap','selection');throw Error('Account socket unavailable');}
              upstream=connect(url);
              if(!upstream||typeof upstream.once!=='function')throw Error('Account socket unavailable');
              await new Promise((resolve,rejectOpen)=>{
                let settled=false;
                const cleanup=()=>{clearTimeout(openTimer);upstream.removeListener('open',onOpen);upstream.removeListener('error',onError);upstream.removeListener('close',onClose);};
                const settle=(fn,value)=>{if(settled)return;settled=true;cleanup();fn(value);};
                const onOpen=()=>settle(resolve);
                const failOpen=()=>{reportFailure('upstream','open-failed');settle(rejectOpen,Error('Account socket unavailable'));};
                const onError=()=>failOpen();
                const onClose=()=>failOpen();
                const openTimer=setTimeout(failOpen,UPSTREAM_TIMEOUT_MS);openTimer.unref();
                if(upstream.readyState===WebSocket.OPEN)return onOpen();
                upstream.once('open',onOpen);upstream.once('error',onError);upstream.once('close',onClose);
              });
              if(!await alive()||upstream.readyState!==WebSocket.OPEN){reportFailure('session','expired');throw Error('Account session unavailable');}
              let brokerBalance;
              try{brokerBalance=await verifyBrokerAccount(upstream,listedAccount,alive);}
              catch(error){reportFailure('verify',tagForVerification(String(error?.message||'')));throw error;}
              if(!await alive()||upstream.readyState!==WebSocket.OPEN){reportFailure('session','expired');throw Error('Account session unavailable');}
              let activeOrder,risk;
              try{
                activeOrder=await orderStore.blocking(listedAccount.accountId);
                risk=await orderStore.riskStatus({accountId:listedAccount.accountId,mode:listedAccount.mode,currency:listedAccount.currency});
              }catch{reportFailure('ledger','unavailable');throw Error('Order ledger unavailable');}
              if(!await alive()||upstream.readyState!==WebSocket.OPEN){reportFailure('session','expired');throw Error('Account session unavailable');}
              browser.off('message',select);
              bridge=createTradingBridge({browser,upstream,session,manager,accountId:listedAccount.accountId,mode:listedAccount.mode,currency:listedAccount.currency,orderStore,activeOrder,now,reportClose});
              clearTimeout(deadline);clearInterval(sessionTimer);
              browser.send(JSON.stringify({type:'ready',build:buildTag,account:{accountId:listedAccount.accountId,mode:listedAccount.mode,currency:listedAccount.currency,balance:brokerBalance},risk,activeOrder:activeOrder?{state:activeOrder.state,contractId:activeOrder.contractId??null}:null}));
              bridge.startReconciliation();
              return finish;
            });}
            catch(error){reportFailure('bootstrap','unavailable');throw error;}
            if(!result?.ok){reportFailure('bootstrap',result?.error);finish();}
          }).catch(finish);
        };
        browser.on('message',select);
      });
    }catch{reject(socket);}
  }
  return {accept};
}
module.exports={createTradingUpgrade,serverBuildTag,verifyBrokerAccount,balanceFromMessage,sameRequestId};
