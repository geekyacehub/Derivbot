'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const oidc=require('openid-client');
const {createOidcLogin}=require('../server/oidc-login.cjs');
const {createDeviceLoginRoutes}=require('../server/device-login-routes.cjs');
(async()=>{
 const issuer='https://id.example',origin='https://app.example',clientId='client123';
 const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...pair.publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256',use:'sig'};
 let nonce='',tamper='',tokenRequests=0,receivedVerifier='';
 const config=new oidc.Configuration({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']},clientId,'test-client-secret');
 config[oidc.customFetch]=async(url,options)=>{
  if(String(url)===issuer+'/jwks')return new Response(JSON.stringify({keys:[jwk]}),{status:200,headers:{'content-type':'application/json'}});
  assert.equal(String(url),issuer+'/token'); tokenRequests++;
  const form=new URLSearchParams(options.body);receivedVerifier=form.get('code_verifier');
  const now=Math.floor(Date.now()/1000);
  const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const h=enc({alg:'RS256',kid:'test-key',typ:'JWT'}),p=enc({iss:issuer,sub:'user123',aud:clientId,iat:now,exp:now+300,nonce:tamper==='nonce'?'wrong':nonce});
  const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
  return new Response(JSON.stringify({access_token:'mock-access',token_type:'Bearer',id_token:h+'.'+p+'.'+(tamper==='signature'?sig.slice(0,-4)+'AAAA':sig)}),{status:200,headers:{'content-type':'application/json'}});
 };
 let mapped=0;const mapper={resolveVerifiedSubject:async c=>{mapped++;assert.deepEqual(c,{issuer,subject:'user123'});return 'test-user';}};
 const login=createOidcLogin({config,origin,mapper});
 const first=await login.begin(),auth=new URL(first.authorizationUrl);
 assert.equal(auth.searchParams.get('scope'),'openid');assert.equal(auth.searchParams.get('redirect_uri'),origin+'/login/callback');
 assert.equal(auth.searchParams.get('code_challenge_method'),'S256');nonce=auth.searchParams.get('nonce');
 const callback=origin+'/login/callback?code=mock-code&state='+encodeURIComponent(auth.searchParams.get('state'));
 assert.deepEqual(await login.complete({handle:first.handle,callbackUrl:callback}),{ok:true,userId:'test-user'});
 assert.match(receivedVerifier,/^[A-Za-z0-9_-]{43,128}$/);assert.equal(mapped,1);assert.equal(tokenRequests,1);
 assert.deepEqual(await login.complete({handle:first.handle,callbackUrl:callback}),{ok:false});assert.equal(tokenRequests,1);
 const wrong=await login.begin(),url=new URL(wrong.authorizationUrl);nonce=url.searchParams.get('nonce');
 assert.deepEqual(await login.complete({handle:wrong.handle,callbackUrl:origin+'/login/callback?code=mock&state=wrong'}),{ok:false});assert.equal(mapped,1);
 const invalid=await login.begin(),bad=new URL(invalid.authorizationUrl);nonce=bad.searchParams.get('nonce');tamper='nonce';
 assert.deepEqual(await login.complete({handle:invalid.handle,callbackUrl:origin+'/login/callback?code=mock&state='+encodeURIComponent(bad.searchParams.get('state'))}),{ok:false});assert.equal(mapped,1);
 tamper='signature';const forged=await login.begin(),forgedUrl=new URL(forged.authorizationUrl);nonce=forgedUrl.searchParams.get('nonce');
 assert.deepEqual(await login.complete({handle:forged.handle,callbackUrl:origin+'/login/callback?code=mock&state='+encodeURIComponent(forgedUrl.searchParams.get('state'))}),{ok:false});assert.equal(mapped,1);
 tamper='';const cancelled=await login.begin();login.cancel(cancelled.handle);
 assert.deepEqual(await login.complete({handle:cancelled.handle,callbackUrl:callback}),{ok:false});
 let clock=1000000;const short=createOidcLogin({config,origin,mapper,now:()=>clock});const expired=await short.begin();clock+=300000;
 assert.deepEqual(await short.complete({handle:expired.handle,callbackUrl:callback}),{ok:false});
 // Compose the actual OIDC manager and HTTP handler using a mock provider and
 // an in-memory fake session store. This is not a browser or live provider test.
 const saved=new Map(),browserLogin=createOidcLogin({config,origin,mapper});
 const handler=createDeviceLoginRoutes({origin,login:browserLogin,sessions:{issue:async userId=>{const token=crypto.randomBytes(32).toString('base64url');saved.set(token,userId);return {token,maxAge:28800};},lookup:async token=>saved.has(token)?{expires_at:'test'}:null,revoke:async token=>saved.delete(token)}});
 async function request(url,method,headers={}){const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};await handler({url,method,headers:{host:'app.example',...headers}},res);return res;}
 const firstBrowser=await request('/login/start','POST',{origin});const providerUrl=new URL(firstBrowser.headers.Location);nonce=providerUrl.searchParams.get('nonce');
 const pendingCookie=firstBrowser.headers['Set-Cookie'].split(';')[0];
 const returned=await request('/login/callback?code=mock&state='+encodeURIComponent(providerUrl.searchParams.get('state')),'GET',{cookie:pendingCookie});
 assert.equal(returned.headers.Location,'/login/result?status=complete');const deviceCookie=returned.headers['Set-Cookie'][1].split(';')[0];
 assert.equal(JSON.parse((await request('/login/session','GET',{cookie:deviceCookie})).body).authenticated,true);
 console.log('Unmounted OIDC transaction checks passed with mocked provider');
})().catch(e=>{console.error(e);process.exitCode=1});
