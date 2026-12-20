'use strict';
// Real OIDC library with simulated Google discovery/token/JWKS responses.
// No Google account, client credentials or live network access is used.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createGoogleLogin,createGoogleLoginSmoke,createSharedGoogleLogin}=require('../server/google-login.cjs');
const {createDeviceLoginRoutes}=require('../server/device-login-routes.cjs');
(async()=>{
 const issuer='https://accounts.google.com',origin='https://preview.example',clientId='123-test.apps.googleusercontent.com';
 const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...pair.publicKey.export({format:'jwk'}),kid:'mock-google',alg:'RS256',use:'sig'};
 const metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256'],authorization_response_iss_parameter_supported:true};
 let nonce='',requests=[],stored=[],badSignature=false;
 const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
 const fetchImpl=async(url,options)=>{
  requests.push(String(url));
  if(String(url)===issuer+'/.well-known/openid-configuration')return json(metadata);
  if(String(url)===metadata.jwks_uri)return json({keys:[jwk]});
  assert.equal(String(url),metadata.token_endpoint);
  const form=new URLSearchParams(options.body);assert.ok(form.get('code_verifier'));assert.equal(form.get('redirect_uri'),origin+'/login/callback');
  const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const h=enc({alg:'RS256',kid:'mock-google'}),p=enc({iss:issuer,sub:'google-subject-123',aud:clientId,iat:now,exp:now+300,nonce,email:'ignored@example.test'});
  const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
  return json({access_token:'mock-google-access',token_type:'Bearer',id_token:h+'.'+p+'.'+(badSignature?sig.slice(0,-4)+'AAAA':sig)});
 };
 const db={query:async(_sql,args)=>{stored.push(args);return {rows:[{user_id:'00000000-0000-4000-8000-000000000001'}]};}};
 for(const bad of ['wrong','x.apps.googleusercontent.com.evil.test','https://x.apps.googleusercontent.com'])await assert.rejects(()=>createGoogleLogin({clientId:bad,clientSecret:'mock-secret',origin,db,fetchImpl}));
 await assert.rejects(()=>createGoogleLogin({clientId,clientSecret:'mock-secret',origin,fetchImpl}),/Google login initialization failed/);
 await assert.rejects(()=>createGoogleLogin({clientId,clientSecret:'mock-secret',origin:'http://example.test',db,fetchImpl}));assert.equal(requests.length,0);
 const login=await createGoogleLogin({clientId,clientSecret:'mock-secret',origin,db,fetchImpl});
 const first=await login.begin(),auth=new URL(first.authorizationUrl);assert.equal(auth.origin,issuer);assert.equal(auth.searchParams.get('scope'),'openid email');assert.equal(auth.searchParams.get('redirect_uri'),origin+'/login/callback');
 nonce=auth.searchParams.get('nonce');const callback=origin+'/login/callback?code=mock&state='+encodeURIComponent(auth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer);
 const result=await login.complete({handle:first.handle,callbackUrl:callback});assert.deepEqual(result,{ok:true,userId:'00000000-0000-4000-8000-000000000001'});
 const storedBeforeSmoke=stored.length,smoke=await createGoogleLoginSmoke({clientId,clientSecret:'mock-secret',origin,fetchImpl}),smokeStart=await smoke.begin(),smokeAuth=new URL(smokeStart.authorizationUrl);
 assert.equal(smokeAuth.searchParams.get('scope'),'openid email');assert.equal(smokeAuth.searchParams.get('redirect_uri'),origin+'/login/callback');nonce=smokeAuth.searchParams.get('nonce');
 const smokeResult=await smoke.complete({handle:smokeStart.handle,callbackUrl:origin+'/login/callback?code=mock&state='+encodeURIComponent(smokeAuth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer)});
 assert.deepEqual(smokeResult,{ok:true,userId:'google-login-smoke'});assert.equal(stored.length,storedBeforeSmoke);assert.doesNotMatch(JSON.stringify(smokeResult),/email|mock-secret|mock-google-access/);
 assert.deepEqual(stored[0].slice(1),[issuer,'google-subject-123']);assert.doesNotMatch(JSON.stringify(result)+JSON.stringify(stored),/mock-secret|mock-google-access|ignored@example/);
 // Exercise the Google adapter through the actual unmounted device HTTP routes.
 // The session store is simulated; neither real Google nor Deriv is contacted.
 const issued=new Map();
 const sessions={issue:async userId=>{const token=crypto.randomBytes(32).toString('base64url');issued.set(token,userId);return {token,maxAge:28800};},lookup:async token=>issued.has(token)?{user_id:issued.get(token),expires_at:'test'}:null,revoke:async token=>issued.delete(token)};
 const handler=createDeviceLoginRoutes({origin,login,sessions});
 async function call(url,method='GET',headers={}){const response={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};assert.equal(await handler({url,method,headers:{host:'preview.example',...headers}},response),true);return response;}
 const cookie=value=>value.split(';')[0];
 async function signIn(){
  const start=await call('/login/start','POST',{origin});assert.equal(start.status,303);
  const authorization=new URL(start.headers.Location);nonce=authorization.searchParams.get('nonce');
  const pending=cookie(start.headers['Set-Cookie']);
  const url='/login/callback?code=mock&state='+encodeURIComponent(authorization.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer);
  const result=await call(url,'GET',{cookie:pending});assert.equal(result.headers.Location,'/login/result?status=complete');
  return {session:cookie(result.headers['Set-Cookie'][1]),pending,url};
 }
 const pc=await signIn(),phone=await signIn();assert.notEqual(pc.session,phone.session);
 assert.equal(issued.size,2);assert.equal(new Set(issued.values()).size,1);
 assert.equal(JSON.parse((await call('/login/session','GET',{cookie:pc.session})).body).authenticated,true);
 assert.equal((await call('/login/callback'+pc.url.slice('/login/callback'.length),'GET',{cookie:pc.pending})).headers.Location,'/login/result?status=failed');
 await call('/login/logout','POST',{origin,cookie:pc.session});
 assert.equal(JSON.parse((await call('/login/session','GET',{cookie:pc.session})).body).authenticated,false);
 assert.equal(JSON.parse((await call('/login/session','GET',{cookie:phone.session})).body).authenticated,true);
 const savedCount=stored.length;
 badSignature=true;const second=await login.begin(),a2=new URL(second.authorizationUrl);nonce=a2.searchParams.get('nonce');
 assert.deepEqual(await login.complete({handle:second.handle,callbackUrl:origin+'/login/callback?code=mock&state='+encodeURIComponent(a2.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer)}),{ok:false});assert.equal(stored.length,savedCount);
 const malicious=async()=>json({...metadata,token_endpoint:'https://evil.example/token'});
 await assert.rejects(()=>createGoogleLogin({clientId,clientSecret:'mock-secret',origin,db,fetchImpl:malicious}),/Google login initialization failed/);
 const mismatch=async()=>json({...metadata,issuer:'https://evil.example'});
 await assert.rejects(()=>createGoogleLogin({clientId,clientSecret:'mock-secret',origin,db,fetchImpl:mismatch}),/Google login initialization failed/);
 // The shared adapter must validate its required distributed stores and pin
 // Google's metadata before exposing a login flow. All responses are mocked.
 let savedTx;const transactions={begin:async value=>{savedTx=value;return crypto.randomBytes(32).toString('base64url');},claim:async()=>null};
 const attempts={cancel:async()=>true,cancelAndRevoke:async()=>true,finishAndIssue:async()=>null};
 const options={clientId,clientSecret:'mock-secret',origin,db,fetchImpl,transactions,attempts};
 await assert.rejects(()=>createSharedGoogleLogin({...options,transactions:undefined}),/Invalid shared/);
 await assert.rejects(()=>createSharedGoogleLogin({...options,fetchImpl:malicious}),/Google login initialization failed/);
 await assert.rejects(()=>createSharedGoogleLogin({...options,fetchImpl:mismatch}),/Google login initialization failed/);
 const shared=await createSharedGoogleLogin(options),sharedStart=await shared.begin(),sharedAuth=new URL(sharedStart.authorizationUrl);
 assert.equal(sharedAuth.origin,issuer);assert.equal(sharedAuth.searchParams.get('redirect_uri'),origin+'/login/callback');
 assert.equal(sharedAuth.searchParams.get('state'),savedTx.state);assert.ok(savedTx.verifier);assert.ok(savedTx.nonce);
 assert.doesNotMatch(JSON.stringify(sharedStart),/mock-secret|mock-google-access/);
 console.log('Unmounted Google OIDC adapter checks passed using mock provider');
})().catch(e=>{console.error(e);process.exitCode=1});
