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
 const counts=new Map();let total=0;
 const reject=socket=>{try{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n');}catch{socket.destroy();}};
 function accept(req,socket,head){
  let session;
  try{
   if(req.method!=='GET'||req.url!=='/shared/stream'||req.headers.host!==base.host||req.headers.origin!==origin||req.headers['sec-websocket-protocol']||req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return reject(socket);
   session=parseCookie(req.headers.cookie,SESSION);
   if(!session||!HANDLE.test(session)||total>=MAX_TOTAL||(counts.get(session)||0)>=MAX_PER_SESSION)return reject(socket);
  }catch{return reject(socket);}
  total++;counts.set(session,(counts.get(session)||0)+1);let released=false;
  const release=()=>{if(released)return;released=true;total--;const n=(counts.get(session)||1)-1;if(n)counts.set(session,n);else counts.delete(session);};
  socket.once('close',release);const onError=()=>socket.destroy();socket.on('error',onError);
  const deadline=setTimeout(()=>socket.destroy(),5000);deadline.unref();
  Promise.resolve().then(()=>sessions.lookup(session)).then(user=>{
   clearTimeout(deadline);if(socket.destroyed)return;
   if(!user||typeof user.user_id!=='string'){reject(socket);return;}
   try{wss.handleUpgrade(req,socket,head,browser=>{
    socket.removeListener('error',onError);
    let upstream=null,closed=false,busy=false,bridge=null,lease=null;
    const finish=()=>{
     if(closed)return;closed=true;clearTimeout(setupDeadline);
     if(bridge)bridge.close();else if(lease)try{Promise.resolve(lease.close()).catch(()=>{});}catch{}
     for(const ws of [browser,upstream])if(ws)try{if(ws.readyState!==WebSocket.CLOSED)ws.terminate();}catch{}
    };
    const alive=()=>!closed&&browser.readyState===WebSocket.OPEN;
    const setupDeadline=setTimeout(finish,25000);setupDeadline.unref();
    browser.on('close',finish);browser.on('error',finish);
    const select=(data,binary)=>{
     if(!alive()||busy||binary||data.length>4096){finish();return;}
     let selection;try{selection=JSON.parse(data.toString());}catch{finish();return;}
     if(!selection||typeof selection!=='object'||Array.isArray(selection)||Object.keys(selection).sort().join(',')!=='accountId,mode'||typeof selection.accountId!=='string'||!ACCOUNT.test(selection.accountId)||!['demo','real'].includes(selection.mode)){finish();return;}
     busy=true;let safeAccount=null,earlyMessage;
     Promise.resolve().then(()=>bootstrap.open(session,selection,async(url,account)=>{
      if(!alive()||account?.accountId!==selection.accountId||account?.mode!==selection.mode||typeof account.currency!=='string'||!/^[A-Z0-9]{2,12}$/.test(account.currency)||typeof account.balance!=='number'||!Number.isFinite(account.balance)||!validSocketUrl(url,selection.mode))throw Error('Invalid selection');
      safeAccount={accountId:account.accountId,mode:account.mode,currency:account.currency,balance:account.balance};
      upstream=connectUpstream(url);
      if(!upstream||typeof upstream.once!=='function'||typeof upstream.on!=='function')throw Error('Invalid upstream');
      earlyMessage=()=>finish();upstream.on('message',earlyMessage);upstream.on('error',finish);upstream.on('close',finish);
      await new Promise((resolve,rejectOpen)=>{upstream.once('open',resolve);upstream.once('error',rejectOpen);upstream.once('close',rejectOpen);});
      if(!alive()||upstream.readyState!==WebSocket.OPEN){finish();throw Error('Closed');}
      return finish;
     })).then(async result=>{
      if(!result?.ok){finish();return;}
      lease=result;if(!alive()){await lease.close();return;}
      if(!await lease.check()||!alive()||!upstream||upstream.readyState!==WebSocket.OPEN){finish();return;}
      upstream.off('message',earlyMessage);browser.off('message',select);
      bridge=createSharedReadOnlyBridge({browser,upstream,lease});clearTimeout(setupDeadline);
      browser.send(JSON.stringify({type:'ready',account:safeAccount}));
     }).catch(finish);
    };
    browser.on('message',select);
   });}catch{reject(socket);}
  }).catch(()=>{clearTimeout(deadline);reject(socket);});
 }
 return {accept};
}
module.exports={createSharedReadOnlyUpgrade};
