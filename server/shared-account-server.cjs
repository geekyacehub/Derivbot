'use strict';
// Unmounted network boundary for the shared-account API. No listener is started
// here. Test only: no production ingress, distributed limits, log redaction,
// migrations, key provisioning or security review. Never use real credentials.
const http=require('node:http'),https=require('node:https');
const {createRequestLimiter}=require('./request-limiter.cjs');
function createSharedAccountServer({origin,handler,tls,upgrade,upgradeClose}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid server origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof handler!=='function'||(tls!==undefined&&(!tls||typeof tls!=='object'))||(upgrade!==undefined&&typeof upgrade!=='function')||(upgradeClose!==undefined&&(typeof upgradeClose!=='function'||typeof upgrade!=='function')))throw Error('Invalid server configuration');
 const allow=createRequestLimiter({limits:{login:8,accounts:30}});
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Content-Type':'application/json; charset=utf-8'};
 function reject(res,status,message,close=false){if(close)res.setHeader('Connection','close');res.writeHead(status,headers);res.end(JSON.stringify({error:message}));}
 const onRequest=async(req,res)=>{
  try{
   // No current endpoint accepts a body. Close rather than buffering/draining.
   if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')){reject(res,413,'Request body not accepted.',true);return;}
   if(req.headers.host!==base.host){reject(res,403,'Request rejected.');return;}
   if(req.method!=='GET'&&req.method!=='POST'){reject(res,405,'Method not allowed.');return;}
   if(typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')){reject(res,400,'Request rejected.');return;}
   const url=new URL(req.url,origin);if(url.origin!==origin){reject(res,403,'Request rejected.');return;}
   // Peer-only local limiting is defense in depth. Forwarded IP headers are
   // ignored; a trusted deployment must supply separate distributed controls.
   const kind=url.pathname==='/login/start'||url.pathname==='/linked-deriv/start'?'login':url.pathname==='/linked-deriv/accounts'?'accounts':null;
   if(kind&&!allow(req.socket.remoteAddress,kind)){reject(res,429,'Too many requests.');return;}
   await handler(req,res);
  }catch{if(!res.headersSent)reject(res,503,'Service unavailable.',true);else res.destroy();}
 };
 const server=tls===undefined?http.createServer({maxHeaderSize:8192},onRequest):https.createServer({...tls,maxHeaderSize:8192},onRequest);
 server.on('checkContinue',(_req,res)=>reject(res,417,'Expectation not supported.',true));
 server.on('upgrade',(req,socket,head)=>{
  if(!upgrade){socket.destroy();return;}
  try{const result=upgrade(req,socket,head);if(result&&typeof result.then==='function')result.catch(()=>socket.destroy());}catch{socket.destroy();}
 });
 server.headersTimeout=15000;server.requestTimeout=15000;server.keepAliveTimeout=5000;server.maxHeadersCount=64;server.maxConnections=100;server.maxRequestsPerSocket=100;
 Object.defineProperty(server,'shutdownUpgrades',{value:()=>upgradeClose?upgradeClose():Promise.resolve(),enumerable:false});
 return server;
}
module.exports={createSharedAccountServer};
