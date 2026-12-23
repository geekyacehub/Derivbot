'use strict';
// The shared sign-in composition (server/shared-oidc-login.cjs) is loaded by the
// Google login route and by the shared-account test runtime, but has no test of
// its own while its sibling server/oidc-login.cjs has a thorough one. This covers
// what it must refuse and what it must hand to its stores, without any network.
const assert=require('node:assert/strict');
const oidc=require('openid-client');
const {createSharedOidcLogin}=require('../server/shared-oidc-login.cjs');

const issuer='https://id.example',origin='https://app.example',clientId='client-shared';
function config({providerIssuer=issuer,pkce=true}={}){
  const issuer=providerIssuer;
  return new oidc.Configuration({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks',
    response_types_supported:['code'],code_challenge_methods_supported:pkce?['S256']:[],id_token_signing_alg_values_supported:['RS256']},clientId,'test-client-secret');
}
function stores(){
  const begun=[],claimed=[],cancelled=[],revoked=[],issued=[];
  return {begun,claimed,cancelled,revoked,issued,
    mapper:{resolveVerifiedSubject:async()=>{throw Error('no network expected');}},
    transactions:{begin:async record=>{begun.push(record);return {id:'handle-1',...record};},claim:async handle=>{claimed.push(handle);return null;}},
    attempts:{cancel:async handle=>{cancelled.push(handle);},cancelAndRevoke:async handle=>{revoked.push(handle);},finishAndIssue:async(...args)=>{issued.push(args);return null;}}};
}
const build=(overrides={})=>{const s=stores();const login=createSharedOidcLogin({config:config(),origin,mapper:s.mapper,transactions:s.transactions,attempts:s.attempts,...overrides});return {login,s};};

// Configuration is refused before anything else can be trusted.
for(const [label,overrides] of [
  ['an http origin',{origin:'http://app.example'}],
  ['an origin with a path',{origin:'https://app.example/login'}],
  ['an origin with credentials',{origin:'https://user:pass@app.example'}],
  ['a missing mapper',{mapper:undefined}],
  ['a mapper without subject resolution',{mapper:{}}],
  ['missing transactions',{transactions:undefined}],
  ['transactions without claim',{transactions:{begin:async()=>({})}}],
  ['missing attempts',{attempts:undefined}],
  ['attempts without revoke',{attempts:{cancel:async()=>{},finishAndIssue:async()=>null}}],
  ['an unsupported scope',{scope:'openid profile'}],
]){
  const s=stores();
  assert.throws(()=>createSharedOidcLogin({config:config(),origin,mapper:s.mapper,transactions:s.transactions,attempts:s.attempts,...overrides}),/Invalid login configuration/,label);
}
assert.throws(()=>createSharedOidcLogin({config:config({providerIssuer:'http://id.example'}),origin,mapper:stores().mapper,transactions:stores().transactions,attempts:stores().attempts}),/Invalid provider configuration/,'an insecure issuer is refused');
assert.throws(()=>createSharedOidcLogin({config:config({pkce:false}),origin,mapper:stores().mapper,transactions:stores().transactions,attempts:stores().attempts}),/Invalid provider configuration/,'a provider without S256 is refused');

(async()=>{
// What a start hands to the transaction store must be the state, nonce and the
// verifier whose challenge went into the URL.
{
 const {login,s}=build();
 const {handle,authorizationUrl}=await login.begin();
 const url=new URL(authorizationUrl);
 assert.equal(url.searchParams.get('redirect_uri'),origin+'/login/callback');
 assert.equal(url.searchParams.get('scope'),'openid email','the default scope is the wider one');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert.equal(url.searchParams.get('response_type'),'code');
 assert.equal(s.begun.length,1,'the transaction is recorded before the redirect is returned');
 const record=s.begun[0];
 assert.equal(handle.state,record.state);
 assert.equal(record.nonce,url.searchParams.get('nonce'));
 assert.equal(await oidc.calculatePKCECodeChallenge(record.verifier),url.searchParams.get('code_challenge'),'the stored verifier matches the challenge sent');
 assert.match(record.state,/^[A-Za-z0-9_-]{16,}$/);
}
// A callback that is not this origin's login path is refused before the store is
// consulted, so a hostile URL cannot consume a pending transaction.
{
 const {login,s}=build();
 for(const [label,callbackUrl] of [
  ['another origin','https://evil.example/login/callback?code=x&state=y'],
  ['another path',origin+'/auth/callback?code=x&state=y'],
  ['a fragment',origin+'/login/callback?code=x&state=y#frag'],
  ['credentials',origin.replace('https://','https://user:pass@')+'/login/callback?code=x&state=y'],
  ['nothing','not a url'],
 ]){
  assert.deepEqual(await login.complete({handle:{id:'handle-1'},callbackUrl}),{ok:false},label);
 }
 assert.equal(s.claimed.length,0,'no transaction is claimed for a refused callback');
 assert.equal(s.cancelled.length,0);
}
// A callback with no pending record ends unknown, and nothing is issued.
{
 const {login,s}=build();
 assert.deepEqual(await login.complete({handle:{id:'missing'},callbackUrl:origin+'/login/callback?code=x&state=y'}),{ok:false});
 assert.deepEqual(s.claimed,[{id:'missing'}]);
 assert.equal(s.issued.length,0,'no session is issued without a claimed transaction');
}
// Cancelling delegates to the store that owns the records.
{
 const {login,s}=build();
 await login.cancel({id:'handle-a'});await login.cancelForLogout({id:'handle-b'});
 assert.deepEqual(s.cancelled,[{id:'handle-a'}]);
 assert.deepEqual(s.revoked,[{id:'handle-b'}]);
}
console.log('Shared OIDC login composition checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
