'use strict';

// Isolated OAuth-session WebSocket upgrade boundary. This is not mounted in the
// static site; it offers read-only access only. No trade submission is supported.
const WebSocket = require('ws');
const { WebSocketServer } = WebSocket;
const { parseCookie, SESSION_COOKIE } = require('./oauth-routes.cjs');
const { createReadOnlyBridge } = require('./readonly-bridge.cjs');
const { validSocketUrl } = require('./deriv-accounts.cjs');
const ACCOUNT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_TOTAL=1000, MAX_PER_SESSION=2;
function createReadOnlyUpgrade({origin,manager,accounts,connectUpstream,demoOnly=false,clientOrigins=[origin]}={}){
  let base;try{base=new URL(origin);}catch{throw Error('Invalid public origin');}
  if(typeof demoOnly!=='boolean' || !Array.isArray(clientOrigins) || base.origin!==origin || (base.protocol!=='https:' && !(base.protocol==='http:' && ['localhost','127.0.0.1'].includes(base.hostname))) || manager?.redirectUri!==`${origin}/auth/callback` || typeof manager?.getSession!=='function' || typeof accounts?.withAccountSocket!=='function')throw Error('Invalid upgrade configuration');
  const allowedOrigins=new Set([origin]);
  for(const value of clientOrigins){let candidate;try{candidate=new URL(value);}catch{throw Error('Invalid upgrade origin');}if(candidate.origin!==value||candidate.username||candidate.password||candidate.pathname!=='/'||candidate.search||candidate.hash||(candidate.protocol!=='https:'&&!(candidate.protocol==='http:'&&['localhost','127.0.0.1'].includes(candidate.hostname))))throw Error('Invalid upgrade origin');allowedOrigins.add(value);}
  const safeFetchSite=value=>!value||value==='same-origin'||value==='same-site';
  const connect=connectUpstream || (url=>new WebSocket(url,{maxPayload:256*1024,perMessageDeflate:false,followRedirects:false,handshakeTimeout:12000}));
  if(typeof connect!=='function')throw Error('Invalid upstream connector');
  const wss=new WebSocketServer({noServer:true,maxPayload:16*1024,perMessageDeflate:false,clientTracking:false});
  const counts=new Map();let total=0;
  const reject=socket=>{try{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n');}catch{socket.destroy();}};
  function accept(req,socket,head){
    let session;
    try{
      if(req.method!=='GET' || req.url!=='/auth/stream' || req.headers.host!==base.host || !allowedOrigins.has(req.headers.origin) || req.headers['sec-websocket-protocol'] || req.headers['transfer-encoding'] || (req.headers['content-length']!==undefined && req.headers['content-length']!=='0') || !safeFetchSite(req.headers['sec-fetch-site']))return reject(socket);
      session=parseCookie(req.headers.cookie,SESSION_COOKIE);
      if(!session || !manager.getSession(session) || total>=MAX_TOTAL || (counts.get(session)||0)>=MAX_PER_SESSION)return reject(socket);
    }catch{return reject(socket);}
    total++;counts.set(session,(counts.get(session)||0)+1);let released=false;
    const release=()=>{if(released)return;released=true;total--;const n=(counts.get(session)||1)-1;if(n)counts.set(session,n);else counts.delete(session);};
    socket.once('close',release);
    const onSocketError=()=>{socket.destroy();};
    socket.on('error',onSocketError);
    try{wss.handleUpgrade(req,socket,head,browser=>{
      socket.removeListener('error',onSocketError);
      let upstream=null,closed=false,busy=false,bridge=null;
      const finish=()=>{
        if(closed)return;closed=true;clearTimeout(deadline);clearInterval(sessionTimer);
        if(bridge)bridge.close();
        for(const ws of [browser,upstream])if(ws)try{if(ws.readyState!==WebSocket.CLOSED)ws.terminate();}catch{}
      };
      const alive=()=>{try{return !closed && browser.readyState===WebSocket.OPEN && !!manager.getSession(session);}catch{return false;}};
      const deadline=setTimeout(finish,25000);deadline.unref();
      const sessionTimer=setInterval(()=>{if(!alive())finish();},1000);sessionTimer.unref();
      browser.on('close',finish);browser.on('error',finish);
      const select=(data,isBinary)=>{
        if(!alive() || busy || isBinary || data.length>4096){finish();return;}
        let selection;try{selection=JSON.parse(data.toString());}catch{finish();return;}
        if(!selection || typeof selection!=='object' || Array.isArray(selection) || Object.keys(selection).length!==2 || !Object.hasOwn(selection,'accountId') || !Object.hasOwn(selection,'mode') || typeof selection.accountId!=='string' || !ACCOUNT_ID.test(selection.accountId) || !['demo','real'].includes(selection.mode)){finish();return;}
        busy=true;
        Promise.resolve().then(()=>accounts.withAccountSocket(session,selection,async(url,account)=>{
          if(!alive() || account?.accountId!==selection.accountId || account?.mode!==selection.mode || typeof account.currency!=='string' || !/^[A-Z0-9]{2,12}$/.test(account.currency) || typeof account.balance!=='number' || !Number.isFinite(account.balance) || !validSocketUrl(url,selection.mode))throw Error('Selection changed');
          const safeAccount={accountId:account.accountId,mode:account.mode,currency:account.currency,balance:account.balance};
          upstream=connect(url);
          await new Promise((resolve,rejectOpen)=>{
            if(!upstream || typeof upstream.once!=='function')return rejectOpen();
            upstream.once('open',resolve);upstream.once('error',rejectOpen);upstream.once('close',rejectOpen);
          });
          if(!alive() || upstream.readyState!==WebSocket.OPEN){finish();throw Error('Connection changed');}
          browser.off('message',select);
          bridge=createReadOnlyBridge({browser,upstream,session,manager});
          clearTimeout(deadline);clearInterval(sessionTimer);
          // Account details are from the authenticated account list, not client input.
          browser.send(JSON.stringify({type:'ready',account:safeAccount}));
          return finish;
        })).then(result=>{if(!result?.ok)finish();}).catch(finish);
      };
      browser.on('message',select);
    });}catch{reject(socket);}
  }
  return {accept};
}
module.exports={createReadOnlyUpgrade};
