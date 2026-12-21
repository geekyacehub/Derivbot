'use strict';
// Isolated, dependency-injected test assembly. Not an operational backend:
// no listener, environment loading, migrations, scheduler, proxy or rate limits.
// Provider/broker calls MUST be simulated; never use real credentials. Production
// ingress, key provisioning, lifecycle, security review and trading are absent.
const {createSharedOidcLogin}=require('./shared-oidc-login.cjs');
const {createOidcTransactionStore}=require('./oidc-transaction-store.cjs');
const {createLoginAttempts}=require('./login-attempt.cjs');
const {createDeviceSessions}=require('./device-session.cjs');
const {createUserIdentityMapper}=require('./user-identity.cjs');
const {createSharedLoginTestHandler}=require('./shared-login-test-handler.cjs');
const {createSharedAccountTestHandler}=require('./shared-account-test-handler.cjs');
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
const ISSUER='https://accounts.google.com';
function endpoint(value,host){
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname===host&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}
}
function createSharedAccountTestRuntime({origin,providerOrigin,config,db,transactionKey,authorizationKey,derivClientId,derivAppId,brokerFetch,accountFetch,connectUpstream}={}){
 let local;try{local=new URL(providerOrigin);}catch{throw Error('Invalid test provider');}
 if(local.protocol!=='https:'||local.hostname!=='127.0.0.2'||local.origin!==providerOrigin||local.username||local.password||typeof config?.serverMetadata!=='function'||!db||typeof db.query!=='function'||typeof db.connect!=='function'||!Buffer.isBuffer(transactionKey)||transactionKey.length!==32||!Buffer.isBuffer(authorizationKey)||authorizationKey.length!==32||!validDerivAppId(derivAppId)||typeof brokerFetch!=='function'||typeof accountFetch!=='function')throw Error('Invalid test runtime');
 const metadata=config.serverMetadata();
 if(metadata.issuer!==ISSUER||typeof metadata.supportsPKCE!=='function'||!metadata.supportsPKCE('S256')||!endpoint(metadata.authorization_endpoint,'accounts.google.com')||!endpoint(metadata.token_endpoint,'oauth2.googleapis.com')||!endpoint(metadata.jwks_uri,'www.googleapis.com'))throw Error('Invalid simulated provider metadata');
 const sessions=createDeviceSessions(db),attempts=createLoginAttempts(db);
 const transactions=createOidcTransactionStore({db,key:transactionKey,keyId:'test'});
 const oidc=createSharedOidcLogin({config,origin,mapper:createUserIdentityMapper({db,allowedIssuers:[ISSUER]}),transactions,attempts});
 const login={...oidc,begin:async()=>{
  const started=await oidc.begin(),target=new URL(started.authorizationUrl);
  if(target.origin!==ISSUER||target.pathname!=='/o/oauth2/v2/auth'){await attempts.cancel(started.handle);throw Error('Invalid simulated authorization');}
  const mock=new URL('/mock-provider',providerOrigin);mock.search=target.search;
  return {...started,authorizationUrl:mock.href};
 }};
 const loginHandler=createSharedLoginTestHandler({origin,login,sessions,localProviderOrigin:providerOrigin});
 const store=createDerivAuthorizationStore({db,key:authorizationKey,keyId:'auth'});
 const linkAttempts=createDerivLinkAttempts({db,transactions,attempts});
 const binder=createAtomicDerivBinding({db,key:authorizationKey,keyId:'auth'});
 const unlinker=createAtomicDerivUnlink({db,key:authorizationKey,keyId:'auth'});
 const oauth=createSharedDerivOAuth({origin,clientId:derivClientId,linkAttempts,attempts,sessions,store,binder,fetchImpl:brokerFetch});
 // Only list() is used. The compatibility object cannot supply a token.
 const dummy={getSession:()=>null,withAccessToken:async()=>false,logout:()=>false};
 const links=createPersistentDerivLink({manager:dummy,store,fetchImpl:accountFetch,derivAppId});
 const derivHandler=createSharedDerivOAuthRoutes({origin,oauth,attempts:linkAttempts,sessions,links,unlinker});
 const handler=createSharedAccountTestHandler({origin,loginHandler,derivHandler,localProviderOrigin:providerOrigin});
 // Only test callers may opt in, with an injected loopback mock connector. This
 // runtime does not create a listener or implement a live broker connection.
 if(connectUpstream!==undefined){
  if(typeof connectUpstream!=='function')throw Error('Invalid simulated connector');
  const bootstrap=createSharedReadOnlyBootstrap({sessions,store,fetchImpl:accountFetch,derivAppId});
  const upgrade=createSharedReadOnlyUpgrade({origin,sessions,bootstrap,connectUpstream});
  handler.acceptUpgrade=upgrade.accept;handler.closeUpgrade=upgrade.close;
 }
 return handler;
}
module.exports={createSharedAccountTestRuntime};
