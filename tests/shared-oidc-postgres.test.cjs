'use strict';
// Full unmounted shared login composition with PostgreSQL and mocked Google.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const oidc=require('openid-client');
const {Pool}=require('pg');
const {createSharedOidcLogin}=require('../server/shared-oidc-login.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createUserIdentityMapper}=require('../server/user-identity.cjs');
(async()=>{
 if(!process.env.ORDER_LEDGER_TEST_DATABASE_URL){console.log('PostgreSQL shared OIDC test skipped: no dedicated test DB configured');return;}
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='shared_oidc_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:8,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const origin='https://preview.example',issuer='https://accounts.google.com',clientId='123-test.apps.googleusercontent.com';
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...pair.publicKey.export({format:'jwk'}),kid:'mock',alg:'RS256',use:'sig'};
  const metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256'],authorization_response_iss_parameter_supported:true};
  let nonce,waiting,entered;
  const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
  const fetchImpl=async(url,options)=>{
   if(String(url)===issuer+'/.well-known/openid-configuration')return json(metadata);
   if(String(url)===metadata.jwks_uri)return json({keys:[jwk]});
   assert.equal(String(url),metadata.token_endpoint);assert.ok(new URLSearchParams(options.body).get('code_verifier'));
   if(waiting){entered();await waiting;}
   const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const h=enc({alg:'RS256',kid:'mock'}),p=enc({iss:issuer,sub:'mock-subject',aud:clientId,iat:now,exp:now+300,nonce});
   const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
   return json({access_token:'mock-access',token_type:'Bearer',id_token:h+'.'+p+'.'+sig});
  };
  const key=crypto.randomBytes(32);
  async function instance(){
   const config=await oidc.discovery(new URL(issuer),clientId,'mock-secret',undefined,{[oidc.customFetch]:fetchImpl});
   return createSharedOidcLogin({config,origin,mapper:createUserIdentityMapper({db:pool,allowedIssuers:[issuer]}),transactions:createOidcTransactionStore({db:pool,key,keyId:'test'}),attempts:createLoginAttempts(pool)});
  }
  const a=await instance(),b=await instance(),sessions=createDeviceSessions(pool);
  async function start(){const result=await a.begin(),url=new URL(result.authorizationUrl);nonce=url.searchParams.get('nonce');return {handle:result.handle,callbackUrl:origin+'/login/callback?code=mock&state='+encodeURIComponent(url.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer)};}
  const login=await start();const result=await b.complete(login);assert.equal(result.ok,true);assert.ok((await sessions.lookup(result.session.token)).user_id);
  assert.deepEqual(await a.complete(login),{ok:false});
  const wrong=await start();assert.deepEqual(await b.complete({...wrong,callbackUrl:wrong.callbackUrl.replace(/state=[^&]+/,'state=wrong')}),{ok:false});
  assert.deepEqual(await a.complete(wrong),{ok:false});
  const cancelled=await start();assert.equal(await b.cancel(cancelled.handle),true);assert.deepEqual(await a.complete(cancelled),{ok:false});
  const race=await start();let unblock;waiting=new Promise(r=>{unblock=r});let seen;const started=new Promise(r=>{seen=r});entered=seen;
  const inflight=b.complete(race);await started;assert.equal(await a.cancel(race.handle),true);unblock();
  assert.deepEqual(await inflight,{ok:false});waiting=null;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n,1);
  console.log('Simulated cross-instance OIDC login and cancellation checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
