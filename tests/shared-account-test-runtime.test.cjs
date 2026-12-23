'use strict';
const assert=require('node:assert/strict');
const {createSharedAccountTestRuntime}=require('../server/shared-account-test-runtime.cjs');
const metadata={issuer:'https://accounts.google.com',authorization_endpoint:'https://accounts.google.com/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',supportsPKCE:v=>v==='S256'};
const input={origin:'https://127.0.0.1:1234',providerOrigin:'https://127.0.0.2:1235',db:{query(){},connect(){}},transactionKey:Buffer.alloc(32),authorizationKey:Buffer.alloc(32),derivClientId:'fake-client',derivAppId:'shared-test-app',config:{serverMetadata:()=>metadata},brokerFetch:()=>{},accountFetch:()=>{}};
assert.throws(()=>createSharedAccountTestRuntime({...input,providerOrigin:'https://example.com'}),/Invalid test/);
assert.throws(()=>createSharedAccountTestRuntime({...input,transactionKey:Buffer.alloc(31)}),/Invalid test/);
assert.throws(()=>createSharedAccountTestRuntime({...input,brokerFetch:undefined}),/Invalid test/);
assert.throws(()=>createSharedAccountTestRuntime({...input,derivAppId:undefined}),/Invalid test runtime/);
for(const field of ['issuer','authorization_endpoint','token_endpoint','jwks_uri']){
 const bad={...metadata,[field]:'https://evil.example/'};
 assert.throws(()=>createSharedAccountTestRuntime({...input,config:{serverMetadata:()=>bad}}),/Invalid simulated provider/);
}
console.log('Isolated shared-account runtime configuration checks passed');

// The runtime had only rejection assertions: no test ever built one. Build it,
// then drive the composed handler the shared-login browser suite depends on. The
// interceptor under test is the one that rewrites the authorization URL away from
// Google to the loopback mock provider, so this catches the case where the browser
// suite would silently be pointed at the real provider.
const oidc=require('openid-client');
const guard=setTimeout(()=>{console.error('Shared-account test runtime checks timed out');process.exit(1);},15000);
const configuration=()=>new oidc.Configuration({issuer:'https://accounts.google.com',
  authorization_endpoint:'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint:'https://oauth2.googleapis.com/token',
  jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',
  response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']},
  'shared-test-client','synthetic-client-secret');
const appOrigin='https://127.0.0.1:1234',providerOrigin='https://127.0.0.2:1235';
// Construction must not touch the database; the transaction insert is the only
// query the start route needs, and it only has to report one written row.
const db={query:async()=>({rows:[{handle_digest:'written'}]}),connect:async()=>{throw Error('No transaction expected');}};
const live={origin:appOrigin,providerOrigin,config:configuration(),db,transactionKey:Buffer.alloc(32,1),authorizationKey:Buffer.alloc(32,2),derivClientId:'fake-client',derivAppId:'shared-test-app',brokerFetch:async()=>{throw Error('No broker call expected');},accountFetch:async()=>{throw Error('No account call expected');}};
function respond(){
  const record={status:0,headers:{},body:''};
  record.writeHead=(status,headers)=>{record.status=status;record.headers=headers||{};};
  record.end=body=>{if(body!==undefined)record.body=typeof body==='string'?body:body.toString('utf8');};
  record.headersSent=false;
  return record;
}
const drive=(handler,{method='GET',url='/',headers={}}={})=>{
  const res=respond();
  const req={method,url,headers:{host:'127.0.0.1:1234',...headers}};
  return handler(req,res).then(()=>{res.headersSent=res.status!==0;return res;});
};
(async()=>{
  const handler=createSharedAccountTestRuntime(live);
  assert.equal(typeof handler,'function','the runtime composes a handler');
  assert.equal(handler.acceptUpgrade,undefined,'nothing is mounted unless the caller opts in');

  // The optional socket mounting is opt-in and refuses a non-function connector.
  const mounted=createSharedAccountTestRuntime({...live,connectUpstream:()=>({})});
  assert.equal(typeof mounted.acceptUpgrade,'function','opting in mounts the upgrade');
  assert.equal(typeof mounted.closeUpgrade,'function','opting in mounts the upgrade close');
  assert.throws(()=>createSharedAccountTestRuntime({...live,connectUpstream:'not a function'}),/Invalid simulated connector/);

  // Both test pages are served, with the mock provider pinned in the policy.
  const ui=await drive(handler,{url:'/account-test'});
  assert.equal(ui.status,200);
  assert.match(ui.headers['Content-Security-Policy'],/form-action 'self' https:\/\/127\.0\.0\.2:1235/,'the loopback provider is the only form target');
  assert.equal((await drive(handler,{url:'/'})).status,200);
  assert.equal((await drive(handler,{url:'/',headers:{host:'evil.example'}})).status,403,'another host is refused');

  // Starting a login hands the browser the mock provider, never Google, and keeps
  // the Google-shaped query (state, PKCE challenge) intact.
  const started=await drive(handler,{method:'POST',url:'/login/start',headers:{origin:appOrigin,'sec-fetch-site':'same-origin'}});
  assert.equal(started.status,303,'the start route redirects');
  const target=new URL(started.headers.Location);
  assert.equal(target.origin,providerOrigin,'the redirect goes to the loopback provider');
  assert.equal(target.pathname,'/mock-provider','the redirect uses the mock provider path');
  assert.notEqual(target.hostname,'accounts.google.com','the browser is never sent to Google');
  assert.equal(target.searchParams.get('code_challenge_method'),'S256');
  assert.match(target.searchParams.get('state')||'',/^[A-Za-z0-9_-]{43}$/);
  assert.match(target.searchParams.get('code_challenge')||'',/^[A-Za-z0-9_-]{43}$/);
  assert.equal(target.searchParams.get('nonce')?.length,43);
  assert.equal(target.searchParams.get('redirect_uri'),appOrigin+'/login/callback');
  assert.match(String(started.headers['Set-Cookie']),/^__Host-dbx_login=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=300$/);
  console.log('Shared-account test runtime build and mock-provider intercept checks passed');
  clearTimeout(guard);
})().catch(error=>{console.error(error);process.exitCode=1;});
