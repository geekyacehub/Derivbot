'use strict';
// Identity-only candidate API for a future same-origin DerivBot service.
// It has no Deriv OAuth, broker-token, account-link, socket, or trading routes.
// It does not listen, load environment secrets, migrate a database, or establish
// that keys, ingress, logging, retention, or session operations are production-safe.
// Do not expose it publicly or use real credentials before independent review.
const {createSharedGoogleLogin}=require('./google-login.cjs');
const {createOidcTransactionStore}=require('./oidc-transaction-store.cjs');
const {createLoginAttempts}=require('./login-attempt.cjs');
const {createDeviceSessions}=require('./device-session.cjs');
const {createSharedDeviceLoginRoutes}=require('./shared-device-login-routes.cjs');
const PATHS=new Set(['/login/start','/login/callback','/login/session','/login/logout']);
function createGoogleIdentityApi({origin,db,clientId,clientSecret,transactionKey,transactionKeyId,fetchImpl}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid Google identity API configuration');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof db?.query!=='function'||typeof db?.connect!=='function'||!Buffer.isBuffer(transactionKey)||transactionKey.length!==32||(fetchImpl!==undefined&&typeof fetchImpl!=='function'))throw Error('Invalid Google identity API configuration');
 return (async()=>{
  try{
   const sessions=createDeviceSessions(db),attempts=createLoginAttempts(db);
   const transactions=createOidcTransactionStore({db,key:transactionKey,keyId:transactionKeyId});
   const login=await createSharedGoogleLogin({origin,clientId,clientSecret,db,transactions,attempts,...(fetchImpl===undefined?{}:{fetchImpl})});
   const routes=createSharedDeviceLoginRoutes({origin,login,sessions});
   const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Content-Type':'application/json; charset=utf-8'};
   function send(res,status,body){res.writeHead(status,headers);res.end(JSON.stringify(body));}
   return async function handleGoogleIdentityApi(req,res){
    if(!res||typeof res.writeHead!=='function'||typeof res.end!=='function')throw Error('Invalid response');
    if(!req?.headers||req.headers.host!==base.host||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){send(res,403,{error:'Request rejected.'});return true;}
    let url;try{url=new URL(req.url,origin);}catch{send(res,400,{error:'Request rejected.'});return true;}
    if(url.origin!==origin||req.url.split('?')[0]!==url.pathname){send(res,403,{error:'Request rejected.'});return true;}
    if(!PATHS.has(url.pathname)){send(res,404,{error:'Not found.'});return true;}
    try{
     if(await routes(req,res))return true;
     send(res,404,{error:'Not found.'});return true;
    }catch{
     if(!res.headersSent)send(res,503,{error:'Sign-in temporarily unavailable.'});
     else try{res.end();}catch{}
     return true;
    }
   };
  }catch{throw Error('Google identity API initialization failed');}
 })();
}
module.exports={createGoogleIdentityApi};
