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
async function createSharedAccountAssembly({env,db,assets,googleFetch,brokerFetch,accountFetch,tls}={}){
 try{
  const config=readSharedAccountConfig(env);
  // The injected pool is NOT constructed from config.database here. A future
  // reviewed entry point must enforce those TLS settings and own pool shutdown.
  if(typeof db?.query!=='function'||typeof db?.connect!=='function')throw Error('Invalid database');
  const api=await createSharedAccountApi({
   origin:config.origin,db,googleClientId:config.googleClientId,googleClientSecret:config.googleClientSecret,derivClientId:config.derivClientId,
   transactionKey:config.transactionKey,transactionKeyId:config.transactionKeyId,authorizationKey:config.authorizationKey,authorizationKeyId:config.authorizationKeyId,
   ...(googleFetch===undefined?{}:{googleFetch}),...(brokerFetch===undefined?{}:{brokerFetch}),...(accountFetch===undefined?{}:{accountFetch})
  });
  const router=createSameOriginTestRouter({origin:config.origin,assets,api});
  // The network boundary rejects all WebSocket upgrades. This assembly cannot
  // connect the terminal, place orders or provide background operation.
  return createSharedAccountServer({origin:config.origin,handler:router,tls});
 }catch{throw Error('Shared account assembly initialization failed');}
}
module.exports={createSharedAccountAssembly};
