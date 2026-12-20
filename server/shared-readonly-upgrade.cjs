'use strict';
// Unmounted TEST-ONLY WebSocket boundary. An explicitly injected upstream
// connector is mandatory; use loopback mocks only, never real credentials.
// No buy/sell path. Session/link checks are not a broker-side fence and cannot
// recall in-flight data. Ingress, operations, logout/reauthorization races,
// broker compatibility and independent review remain unresolved.
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {parseCookie}=require('./oauth-routes.cjs');
const {createSharedReadOnlyBridge}=require('./shared-readonly-bridge.cjs');
const {validSocketUrl}=require('./deriv-accounts.cjs');
const SESSION='__Host-dbx_session',HANDLE=/^[A-Za-z0-9_-]{43}$/,ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_TOTAL=1000,MAX_PER_SESSION=2;
function createSharedReadOnlyUpgrade({origin,sessions,bootstrap,connectUpstream}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid test upgrade');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof sessions?.lookup!=='function'||typeof bootstrap?.open!=='function'||typeof connectUpstream!=='function')throw Error('Invalid test upgrade');
 const wss=new WebSocketServer({noServer:true,maxPayload:16*1024,perMessageDeflate:false,clientTracking:false});
 const counts=new Map(),pendingSockets=new Set(),pendingLookups=new Set(),active=new Set();let total=0,shuttingDown=false,shutdownFlight=null;
 const reject=socket=>{try{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n');}catch{socket.destroy();}};
 function accept(req,socket,head){
  let session;
  try{
   if(shuttingDown||req.method!=='GET'||req.url!=='/shared/stream'||req.headers.host!==base.host||req.headers.origin!==origin||req.headers['sec-websocket-protocol']||req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return reject(socket);
   session=parseCookie(req.headers.cookie,SESSION);
   if(!session||!HANDLE.test(session)||total>=MAX_TOTAL||(counts.get(session)||0)>=MAX_PER_SESSION)return reject(socket);
  }catch{return reject(socket);}
  total++;counts.set(session,(counts.get(session)||0)+1);let released=false;
  const onError=()=>socket.destroy();
  const release=()=>{if(released)return;released=true;pendingSockets.delete(socket);socket.removeListener('error',onError);total--;const n=(counts.get(session)||1)-1;if(n)counts.set(session,n);else counts.delete(session);};
  pendingSockets.add(socket);socket.once('close',release);socket.on('error',onError);
  const deadline=setTimeout(()=>socket.destroy(),5000);deadline.unref();
  const lookupFlight=Promise.resolve().then(()=>sessions.lookup(session)).then(user=>{
   clearTimeout(deadline);if(socket.destroyed)return;
   if(!user||typeof user.user_id!=='string'){reject(socket);return;}
   try{wss.handleUpgrade(req,socket,head,browser=>{
    socket.removeListener('error',onError);
    let upstream=null,finished=false,busy=false,bridge=null,lease=null,setupFlight=Promise.resolve(),finishFlight=null,setupDeadline;
    const finish=()=>{
     if(finishFlight)return finishFlight;
     finished=true;clearTimeout(setupDeadline);
     let cleanup=Promise.resolve();
     try{if(bridge)cleanup=Promise.resolve(bridge.close());else if(lease)cleanup=Promise.resolve(lease.close());}catch{}
     for(const ws of [browser,upstream])if(ws)try{if(ws.readyState!==WebSocket.CLOSED)ws.terminate();}catch{}
     finishFlight=(async()=>{
      try{await cleanup;}catch{}
      // bootstrap.open may be awaiting a bounded provider request or socket
      // handshake. Await it before the owning service closes its database.
      let candidate;try{candidate=await setupFlight;}catch{}
      if(!bridge&&!lease&&candidate?.ok&&typeof candidate.close==='function')try{await candidate.close();}catch{}
      active.delete(finish);
     })();
     return finishFlight;
    };
    active.add(finish);
    const alive=()=>!finished&&browser.readyState===WebSocket.OPEN;
    setupDeadline=setTimeout(()=>{void finish();},25000);setupDeadline.unref();
    browser.on('close',()=>{void finish();});browser.on('error',()=>{void finish();});
    const select=(data,binary)=>{
     if(!alive()||busy||binary||data.length>4096){void finish();return;}
     let selection;try{selection=JSON.parse(data.toString());}catch{void finish();return;}
     if(!selection||typeof selection!=='object'||Array.isArray(selection)||Object.keys(selection).sort().join(',')!=='accountId,mode'||typeof selection.accountId!=='string'||!ACCOUNT.test(selection.accountId)||!['demo','real'].includes(selection.mode)){void finish();return;}
     busy=true;let safeAccount=null,earlyMessage;
     setupFlight=Promise.resolve().then(()=>bootstrap.open(session,selection,async(url,account)=>{
      if(!alive()||account?.accountId!==selection.accountId||account?.mode!==selection.mode||typeof account.currency!=='string'||!/^[A-Z0-9]{2,12}$/.test(account.currency)||typeof account.balance!=='number'||!Number.isFinite(account.balance)||!validSocketUrl(url,selection.mode))throw Error('Invalid selection');
      safeAccount={accountId:account.accountId,mode:account.mode,currency:account.currency,balance:account.balance};
      upstream=connectUpstream(url);
      if(!upstream||typeof upstream.once!=='function'||typeof upstream.on!=='function')throw Error('Invalid upstream');
      earlyMessage=()=>{void finish();};upstream.on('message',earlyMessage);upstream.on('error',()=>{void finish();});upstream.on('close',()=>{void finish();});
      await new Promise((resolve,rejectOpen)=>{upstream.once('open',resolve);upstream.once('error',rejectOpen);upstream.once('close',rejectOpen);});
      if(!alive()||upstream.readyState!==WebSocket.OPEN){void finish();throw Error('Closed');}
      return finish;
     }));
     void setupFlight.then(async result=>{
      if(!result?.ok){await finish();return;}
      lease=result;if(!alive()){await lease.close();await finish();return;}
      if(!await lease.check()||!alive()||!upstream||upstream.readyState!==WebSocket.OPEN){await finish();return;}
      upstream.off('message',earlyMessage);browser.off('message',select);
      bridge=createSharedReadOnlyBridge({browser,upstream,lease});clearTimeout(setupDeadline);
      browser.send(JSON.stringify({type:'ready',account:safeAccount}));
     }).catch(()=>{void finish();});
    };
    browser.on('message',select);
   });}catch{reject(socket);}
  }).catch(()=>{clearTimeout(deadline);reject(socket);});
  pendingLookups.add(lookupFlight);void lookupFlight.finally(()=>pendingLookups.delete(lookupFlight));
 }
 function close(){
  if(shutdownFlight)return shutdownFlight;
  shuttingDown=true;
  for(const socket of pendingSockets)try{socket.destroy();}catch{}
  const connections=Promise.allSettled([...active].map(finish=>Promise.resolve().then(finish)));
  const lookups=Promise.allSettled([...pendingLookups]);
  const closed=new Promise(resolve=>{try{wss.close(()=>resolve());}catch{resolve();}});
  shutdownFlight=Promise.all([connections,lookups,closed]).then(()=>undefined);
  return shutdownFlight;
 }
 return Object.freeze({accept,close});
}
module.exports={createSharedReadOnlyUpgrade};
