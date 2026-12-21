'use strict';

// Unmounted OAuth-session WebSocket upgrade for the trading protocol gate.
// This opens an account-bound Deriv OTP socket server-side; the one-use OTP URL
// and OAuth token are never sent to the browser. No production entrypoint mounts it.
const crypto=require('node:crypto');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {parseCookie,SESSION_COOKIE}=require('./oauth-routes.cjs');
const {createTradingBridge}=require('./trading-bridge.cjs');
const {validSocketUrl}=require('./deriv-accounts.cjs');
const ACCOUNT_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CURRENCY=/^[A-Z0-9]{2,12}$/;
const MAX_TOTAL=200,MAX_PER_SESSION=1;
const MAX_SELECTION_BYTES=4096;
const SELECTION_TIMEOUT_MS=45_000;
const UPSTREAM_TIMEOUT_MS=12_000;
const sessionKey=session=>crypto.createHash('sha256').update(session,'ascii').digest('hex');

function decodeText(data,maxBytes){
  try{
    if(typeof data==='string')return Buffer.byteLength(data)<=maxBytes?data:null;
    if(Buffer.isBuffer(data)&&data.length<=maxBytes)return new TextDecoder('utf-8',{fatal:true}).decode(data);
    return null;
  }catch{return null;}
}

function createTradingUpgrade({origin,clientOrigins=[origin],manager,accounts,connectUpstream,now=Date.now}={}){
  let base;try{base=new URL(origin);}catch{throw Error('Invalid trading upgrade configuration');}
  if(base.origin!==origin||!Array.isArray(clientOrigins)||(base.protocol!=='https:'&&!(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname)))||manager?.redirectUri!==`${origin}/auth/callback`||typeof manager?.getSession!=='function'||typeof accounts?.withAccountSocket!=='function'||typeof now!=='function')throw Error('Invalid trading upgrade configuration');
  const allowedOrigins=new Set([origin]);
  for(const value of clientOrigins){
    let client;try{client=new URL(value);}catch{throw Error('Invalid trading client origin');}
    if(client.origin!==value||client.username||client.password||client.pathname!=='/'||client.search||client.hash||(client.protocol!=='https:'&&!(client.protocol==='http:'&&['localhost','127.0.0.1'].includes(client.hostname))))throw Error('Invalid trading client origin');
    allowedOrigins.add(value);
  }
  const safeFetchSite=value=>!value||value==='same-origin'||value==='same-site';
  const connect=connectUpstream||((url)=>new WebSocket(url,{maxPayload:256*1024,perMessageDeflate:false,followRedirects:false,handshakeTimeout:UPSTREAM_TIMEOUT_MS}));
  if(typeof connect!=='function')throw Error('Invalid upstream connector');
  const wss=new WebSocketServer({noServer:true,maxPayload:16*1024,perMessageDeflate:false,clientTracking:false});
  const counts=new Map();let total=0;
  const reject=socket=>{try{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n');}catch{socket.destroy();}};
  function accept(req,socket,head){
    let session,key;
    try{
      if(req.method!=='GET'||req.url!=='/auth/trading'||req.headers.host!==base.host||!allowedOrigins.has(req.headers.origin)||req.headers['sec-websocket-protocol']||req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||!safeFetchSite(req.headers['sec-fetch-site']))return reject(socket);
      session=parseCookie(req.headers.cookie,SESSION_COOKIE);
      if(!session||!manager.getSession(session)||total>=MAX_TOTAL)return reject(socket);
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
        let upstream=null,closed=false,selected=false,bridge=null;
        const finish=()=>{
          if(closed)return;closed=true;clearTimeout(deadline);clearInterval(sessionTimer);
          if(bridge)try{bridge.close();}catch{}
          for(const ws of [browser,upstream])if(ws)try{if(ws.readyState!==WebSocket.CLOSED)ws.terminate();}catch{}
        };
        const alive=()=>{try{return !closed&&browser.readyState===WebSocket.OPEN&&!!manager.getSession(session);}catch{return false;}};
        const deadline=setTimeout(finish,SELECTION_TIMEOUT_MS);deadline.unref();
        const sessionTimer=setInterval(()=>{if(!alive())finish();},1000);sessionTimer.unref();
        browser.on('close',finish);browser.on('error',finish);
        const select=(data,isBinary)=>{
          if(!alive()||selected||isBinary){finish();return;}
          const raw=decodeText(data,MAX_SELECTION_BYTES);
          if(raw===null){finish();return;}
          let selection;try{selection=JSON.parse(raw);}catch{finish();return;}
          if(!selection||typeof selection!=='object'||Array.isArray(selection)||Object.keys(selection).length!==2||!Object.hasOwn(selection,'accountId')||!Object.hasOwn(selection,'mode')||typeof selection.accountId!=='string'||!ACCOUNT_ID.test(selection.accountId)||!['demo','real'].includes(selection.mode)){finish();return;}
          selected=true;
          Promise.resolve().then(()=>accounts.withAccountSocket(session,selection,async(url,account)=>{
            if(!alive()||account?.accountId!==selection.accountId||account?.mode!==selection.mode||typeof account.currency!=='string'||!CURRENCY.test(account.currency)||typeof account.balance!=='number'||!Number.isFinite(account.balance)||!validSocketUrl(url,selection.mode))throw Error('Account socket unavailable');
            upstream=connect(url);
            if(!upstream||typeof upstream.once!=='function')throw Error('Account socket unavailable');
            await new Promise((resolve,rejectOpen)=>{
              let settled=false;
              const cleanup=()=>{clearTimeout(timer);upstream.removeListener('open',onOpen);upstream.removeListener('error',onError);upstream.removeListener('close',onClose);};
              const settle=(fn,value)=>{if(settled)return;settled=true;cleanup();fn(value);};
              const onOpen=()=>settle(resolve);
              const onError=()=>settle(rejectOpen,Error('Account socket unavailable'));
              const onClose=()=>settle(rejectOpen,Error('Account socket unavailable'));
              const timer=setTimeout(()=>settle(rejectOpen,Error('Account socket unavailable')),UPSTREAM_TIMEOUT_MS);timer.unref();
              if(upstream.readyState===WebSocket.OPEN)return onOpen();
              upstream.once('open',onOpen);upstream.once('error',onError);upstream.once('close',onClose);
            });
            if(!alive()||upstream.readyState!==WebSocket.OPEN||!manager.getSession(session)){finish();throw Error('Account session unavailable');}
            browser.off('message',select);
            bridge=createTradingBridge({browser,upstream,session,manager,currency:account.currency,now});
            clearTimeout(deadline);clearInterval(sessionTimer);
            // A distinct bridge handshake, not a fabricated Deriv authorize response.
            // A future UI adapter must explicitly consume this metadata and must not
            // treat it as proof of a direct browser-to-Deriv authorization.
            browser.send(JSON.stringify({type:'ready',account:{accountId:account.accountId,mode:account.mode,currency:account.currency,balance:account.balance}}));
            return finish;
          })).then(result=>{if(!result?.ok)finish();}).catch(finish);
        };
        browser.on('message',select);
      });
    }catch{reject(socket);}
  }
  return {accept};
}
module.exports={createTradingUpgrade};
