'use strict';
// Unmounted shared-account API composition. No listener, frontend, environment
// loading, scheduler or trade path. Do not deploy or use real credentials yet:
// ingress, abuse protection, callback logging, key provisioning, migrations,
// session/response races, provider compatibility and independent review remain.
const crypto=require('node:crypto');
const {createSharedGoogleLogin}=require('./google-login.cjs');
const {createOidcTransactionStore}=require('./oidc-transaction-store.cjs');
const {createLoginAttempts}=require('./login-attempt.cjs');
const {createDeviceSessions}=require('./device-session.cjs');
const {createSharedDeviceLoginRoutes}=require('./shared-device-login-routes.cjs');
const {createDerivLinkAttempts}=require('./deriv-link-attempt.cjs');
const {createDerivAuthorizationStore}=require('./deriv-authorization-store.cjs');
const {createAtomicDerivBinding}=require('./atomic-deriv-binding.cjs');
const {createAtomicDerivUnlink}=require('./atomic-deriv-unlink.cjs');
const {createSharedDerivOAuth}=require('./shared-deriv-oauth.cjs');
const {createSharedDerivOAuthRoutes}=require('./shared-deriv-oauth-routes.cjs');
const {createPersistentDerivLink}=require('./persistent-deriv-link.cjs');
const {validDerivAppId}=require('./deriv-accounts.cjs');
const {createSharedReadOnlyBootstrap}=require('./shared-readonly-bootstrap.cjs');
const {createSharedReadOnlyUpgrade}=require('./shared-readonly-upgrade.cjs');
async function createSharedAccountApi({origin,db,googleClientId,googleClientSecret,derivClientId,derivAppId,transactionKey,transactionKeyId,authorizationKey,authorizationKeyId,googleFetch,brokerFetch=globalThis.fetch,accountFetch=globalThis.fetch,readOnlyTestStream}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid shared account API configuration');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof db?.query!=='function'||typeof db?.connect!=='function'||!Buffer.isBuffer(transactionKey)||transactionKey.length!==32||!Buffer.isBuffer(authorizationKey)||authorizationKey.length!==32||crypto.timingSafeEqual(transactionKey,authorizationKey)||typeof brokerFetch!=='function'||typeof accountFetch!=='function'||!validDerivAppId(derivAppId))throw Error('Invalid shared account API configuration');
 if(readOnlyTestStream!==undefined&&(!readOnlyTestStream||readOnlyTestStream.mode!=='loopback-mock'||typeof readOnlyTestStream.connectUpstream!=='function'||Object.keys(readOnlyTestStream).sort().join(',')!=='connectUpstream,mode'))throw Error('Invalid shared account API configuration');
 const sessions=createDeviceSessions(db),attempts=createLoginAttempts(db);
 const transactions=createOidcTransactionStore({db,key:transactionKey,keyId:transactionKeyId});
 const store=createDerivAuthorizationStore({db,key:authorizationKey,keyId:authorizationKeyId});
 const linkAttempts=createDerivLinkAttempts({db,transactions,attempts});
 const binder=createAtomicDerivBinding({db,key:authorizationKey,keyId:authorizationKeyId});
 const unlinker=createAtomicDerivUnlink({db,key:authorizationKey,keyId:authorizationKeyId});
 const deriv=createSharedDerivOAuth({origin,clientId:derivClientId,linkAttempts,attempts,sessions,store,binder,fetchImpl:brokerFetch});
 // list() does not use this compatibility manager; it cannot access a token.
 const dummy={getSession:()=>null,withAccessToken:async()=>false,logout:()=>false};
 const links=createPersistentDerivLink({manager:dummy,store,fetchImpl:accountFetch,derivAppId});
 const derivRoutes=createSharedDerivOAuthRoutes({origin,oauth:deriv,attempts:linkAttempts,sessions,links,unlinker});
 const google=await createSharedGoogleLogin({origin,clientId:googleClientId,clientSecret:googleClientSecret,db,transactions,attempts,fetchImpl:googleFetch});
 const loginRoutes=createSharedDeviceLoginRoutes({origin,login:google,sessions});
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
 const handle=async function handle(req,res){
  if(!res||typeof res.writeHead!=='function'||typeof res.end!=='function')throw Error('Invalid response');
  if(!req||!req.headers||req.headers.host!==base.host||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(403,headers);res.end();return;}
  let url;try{url=new URL(req.url,origin);}catch{res.writeHead(400,headers);res.end();return;}
  if(url.origin!==origin){res.writeHead(403,headers);res.end();return;}
  try{
   if(await loginRoutes(req,res))return;
   if(await derivRoutes(req,res))return;
   res.writeHead(404,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end('{"error":"Not found."}');
  }catch{if(!res.headersSent)res.writeHead(503,headers);res.end();}
 };
 if(readOnlyTestStream){
  // Explicit injection point for synthetic loopback integration tests only.
  // Production and candidate startup do not construct or mount this stream.
  const bootstrap=createSharedReadOnlyBootstrap({sessions,store,fetchImpl:accountFetch,derivAppId});
  const stream=createSharedReadOnlyUpgrade({origin,sessions,bootstrap,connectUpstream:readOnlyTestStream.connectUpstream});
  Object.defineProperties(handle,{acceptUpgrade:{value:stream.accept},closeUpgrade:{value:stream.close}});
 }
 return handle;
}
module.exports={createSharedAccountApi};
