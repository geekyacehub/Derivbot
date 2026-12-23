'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Disposable PostgreSQL + simulated Google only; no live identity provider,
// Deriv account, broker token, or order. Requires ORDER_LEDGER_TEST_DATABASE_URL.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createGoogleIdentityApi}=require('../server/google-identity-api.cjs');
const {createGoogleIdentityTestHandler,loadMainAppAssets}=require('../server/google-identity-test-handler.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'Google identity-only PostgreSQL integration','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='google_identity_only_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:8,options:`-c search_path=${schema}`});
  await pool.query(fs.readFileSync('server/migrations/001-google-identity-only.sql','utf8'));
  const origin='https://identity.example',host='identity.example',issuer='https://accounts.google.com',clientId='123-test.apps.googleusercontent.com';
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
  const jwk={...pair.publicKey.export({format:'jwk'}),kid:'mock-google',alg:'RS256',use:'sig'};
  const metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256'],authorization_response_iss_parameter_supported:true};
  let nonce='',fetches=[];
  const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});
  const fetchImpl=async(url,options)=>{
   fetches.push(String(url));
   if(String(url)===issuer+'/.well-known/openid-configuration')return json(metadata);
   if(String(url)===metadata.jwks_uri)return json({keys:[jwk]});
   assert.equal(String(url),metadata.token_endpoint);
   const form=new URLSearchParams(options.body);
   assert.ok(form.get('code_verifier'));assert.equal(form.get('redirect_uri'),origin+'/login/callback');
   const now=Math.floor(Date.now()/1000),enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
   const header=enc({alg:'RS256',kid:'mock-google'}),claims=enc({iss:issuer,sub:'identity-only-subject',aud:clientId,iat:now,exp:now+300,nonce,email:'do-not-store@example.test',email_verified:true});
   const signature=crypto.sign('RSA-SHA256',Buffer.from(header+'.'+claims),pair.privateKey).toString('base64url');
   return json({access_token:'synthetic-google-access-token',token_type:'Bearer',id_token:header+'.'+claims+'.'+signature});
  };
  const transactionKey=crypto.randomBytes(32);
  const createApi=()=>createGoogleIdentityApi({origin,db:pool,clientId,clientSecret:'synthetic-google-client-secret',transactionKey,transactionKeyId:'identity-test',fetchImpl});
  const apiA=await createApi(),apiB=await createApi(),apiAfterReconstruction=await createApi();
  const assets=loadMainAppAssets();
  const routerA=createGoogleIdentityTestHandler({origin,api:apiA,assets,panelMode:'identity-test'});
  const routerB=createGoogleIdentityTestHandler({origin,api:apiB,assets,panelMode:'identity-test'});
  const routerAfterReconstruction=createGoogleIdentityTestHandler({origin,api:apiAfterReconstruction,assets,panelMode:'identity-test'});
  async function call(handler,url,method='GET',headers={}){
   const response={writeHead(status,responseHeaders){this.status=status;this.headers=responseHeaders;},end(body){this.body=body;}};
   await handler({url,method,headers:{host,...headers}},response);return response;
  }
  const cookie=value=>value.split(';')[0];
  async function start(handler){
   const response=await call(handler,'/login/start','POST',{origin});assert.equal(response.status,303);
   const authorization=new URL(response.headers.Location);
   assert.equal(authorization.origin,issuer);assert.equal(authorization.searchParams.get('redirect_uri'),origin+'/login/callback');
   assert.equal(authorization.searchParams.get('scope'),'openid email');assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
   assert.ok(authorization.searchParams.get('code_challenge'));nonce=authorization.searchParams.get('nonce');
   const pending=response.headers['Set-Cookie'];assert.match(pending,/^__Host-dbx_login=.*; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=300$/);
   const state=authorization.searchParams.get('state');
   return {pending:cookie(pending),callback:'/login/callback?code=synthetic-code&state='+encodeURIComponent(state)+'&iss='+encodeURIComponent(issuer)};
  }
  async function complete(handler,flow){
   const response=await call(handler,flow.callback,'GET',{cookie:flow.pending});
   assert.equal(response.status,303);assert.equal(response.headers.Location,'/login/result?status=complete');
   assert.equal(response.headers['Cache-Control'],'no-store');assert.equal(response.headers['Referrer-Policy'],'no-referrer');
   const cookies=response.headers['Set-Cookie'];assert.equal(cookies.length,2);
   assert.match(cookies[0],/^__Host-dbx_login=;/);assert.match(cookies[1],/^__Host-dbx_session=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800$/);
   assert.doesNotMatch(cookies.join(' '),/synthetic-google-access-token|client-secret|do-not-store/);
   return cookie(cookies[1]);
  }
  const home=await call(routerA,'/');assert.equal(home.status,200);assert.match(home.body.toString(),/id="googleIdentityPanel" data-enabled="true" hidden/);assert.match(home.body.toString(),/Google sign-in identifies you to DerivBot on this device/);assert.match(home.body.toString(),/action="\/login\/prepare"/);assert.match(home.body.toString(),/id="sharedAccountPanel" data-enabled="false" hidden/);
  const prepare=await call(routerA,'/login/prepare');assert.equal(prepare.status,200);assert.equal(prepare.headers['Referrer-Policy'],'same-origin');assert.match(prepare.headers['Content-Security-Policy'],/form-action 'self' https:\/\/accounts\.google\.com/);assert.match(prepare.body,/action="\/login\/start"/);
  assert.deepEqual(JSON.parse((await call(routerA,'/login/session')).body),{authenticated:false});
  const identityCountBefore=(await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n;
  assert.equal((await call(routerA,'/login/start','POST',{origin:'https://evil.example'})).status,403);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n,identityCountBefore);
  assert.equal((await call(routerA,'/login/start')).status,403,'login initiation must be a same-origin POST');
  const pcFlow=await start(routerA),pcSession=await complete(routerB,pcFlow);
  const pcStatus=await call(routerAfterReconstruction,'/login/session','GET',{cookie:pcSession});
  assert.equal(pcStatus.status,200);assert.equal(JSON.parse(pcStatus.body).authenticated,true);
  assert.doesNotMatch(pcStatus.body,/identity-only-subject|do-not-store|synthetic-google-access-token|user_id|token/i);
  const phoneFlow=await start(routerB),phoneSession=await complete(routerA,phoneFlow);assert.notEqual(pcSession,phoneSession);
  assert.equal(JSON.parse((await call(routerB,'/login/session','GET',{cookie:phoneSession})).body).authenticated,true);
  const identityRows=await pool.query('SELECT issuer,subject FROM app_identity');assert.equal(identityRows.rows.length,1);
  assert.deepEqual(identityRows.rows[0],{issuer,subject:'identity-only-subject'});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_login_attempt WHERE status=\'finished\'')).rows[0].n,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_oidc_transaction')).rows[0].n,0);
  const tables=await pool.query('SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname=$1 ORDER BY tablename',[schema]);
  assert.deepEqual(tables.rows.map(row=>row.tablename),['app_device_session','app_identity','app_login_attempt','app_oidc_transaction']);
  for(const path of ['/linked-deriv/accounts','/linked-deriv/start','/linked-deriv/unlink','/auth/callback','/shared/stream'])assert.equal((await call(routerA,path)).status,404);
  assert.equal((await call(routerA,'/login/logout','POST',{origin:'https://evil.example',cookie:pcSession})).status,403);
  assert.equal(JSON.parse((await call(routerA,'/login/session','GET',{cookie:pcSession})).body).authenticated,true);
  const loggedOut=await call(routerB,'/login/logout','POST',{origin,cookie:pcSession});assert.equal(loggedOut.status,200);assert.deepEqual(JSON.parse(loggedOut.body),{authenticated:false});
  assert.match(loggedOut.headers['Set-Cookie'][1],/^__Host-dbx_session=;/);
  assert.equal(JSON.parse((await call(routerAfterReconstruction,'/login/session','GET',{cookie:pcSession})).body).authenticated,false);
  assert.equal(JSON.parse((await call(routerAfterReconstruction,'/login/session','GET',{cookie:phoneSession})).body).authenticated,true);
  const resultPage=await call(routerAfterReconstruction,'/login/result?status=complete');assert.equal(resultPage.status,303);assert.equal(resultPage.headers.Location,'/#google-identity');
  assert.ok(fetches.includes(issuer+'/.well-known/openid-configuration'));
  console.log('Google identity-only API, persistent device sessions, and real-app test routing passed with mocked Google/PostgreSQL');
 }finally{
  if(pool)await pool.end();
  try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
})().catch(error=>{console.error(error);process.exitCode=1});
