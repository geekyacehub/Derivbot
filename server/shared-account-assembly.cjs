'use strict';
// Candidate assembly only: does not listen, read environment variables, perform
// migrations, create a pool, wire trading or enable the shared-account panel.
// Do not expose or use real credentials. Ingress, redaction, quotas, privileges,
// key management, DB lifecycle, provider compatibility and security review are
// unresolved. Injected database, static assets and fetch implementations must
// be trusted. Tests must use synthetic data and mock outbound calls.
const {readSharedAccountConfig}=require('./shared-account-config.cjs');
const {createSharedAccountApi}=require('./shared-account-api.cjs');
const {createSameOriginTestRouter}=require('./same-origin-test-router.cjs');
const {createSharedAccountServer}=require('./shared-account-server.cjs');
async function createSharedAccountAssembly({env,db,assets,googleFetch,brokerFetch,accountFetch,tls,healthy=()=>true,healthProbe=async()=>true,readOnlyTestStream}={}){
 let api;
 try{
  const config=readSharedAccountConfig(env);
  // The injected pool is NOT constructed from config.database here. A future
  // reviewed entry point must enforce those TLS settings and own pool shutdown.
  if(typeof db?.query!=='function'||typeof db?.connect!=='function'||typeof healthy!=='function'||typeof healthProbe!=='function')throw Error('Invalid database');
  api=await createSharedAccountApi({
   origin:config.origin,db,googleClientId:config.googleClientId,googleClientSecret:config.googleClientSecret,derivClientId:config.derivClientId,derivAppId:config.derivAppId,
   transactionKey:config.transactionKey,transactionKeyId:config.transactionKeyId,authorizationKey:config.authorizationKey,authorizationKeyId:config.authorizationKeyId,
   ...(googleFetch===undefined?{}:{googleFetch}),...(brokerFetch===undefined?{}:{brokerFetch}),...(accountFetch===undefined?{}:{accountFetch}),...(readOnlyTestStream===undefined?{}:{readOnlyTestStream})
  });
  const router=createSameOriginTestRouter({origin:config.origin,assets,api});
  const handler=async(req,res)=>{
   let available=false;try{available=healthy()===true;}catch{}
   if(req.url==='/health'&&req.method==='GET'){
    if(available)try{available=await healthProbe()===true&&healthy()===true;}catch{available=false;}
    res.writeHead(available?200:503,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({status:available?'ok':'unavailable'}));return;
   }
   if(!available){res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'});res.end('{"error":"Service unavailable."}');return;}
   return router(req,res);
  };
  // Optional WebSocket support exists only when an explicit loopback mock
  // connector is injected for tests. The production/candidate path rejects
  // upgrades by default; no order or terminal connection is exposed.
  return createSharedAccountServer({origin:config.origin,handler,tls,upgrade:api.acceptUpgrade,upgradeClose:api.closeUpgrade});
 }catch{
  if(typeof api?.closeUpgrade==='function')try{await api.closeUpgrade();}catch{}
  throw Error('Shared account assembly initialization failed');
 }
}
module.exports={createSharedAccountAssembly};
