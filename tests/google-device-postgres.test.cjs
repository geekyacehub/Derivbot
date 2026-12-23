'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Isolated PostgreSQL + simulated Google; no live identity provider or broker.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createGoogleLogin}=require('../server/google-login.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createDeviceLoginRoutes}=require('../server/device-login-routes.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'Google device PostgreSQL test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1});
 const schema='google_device_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:5,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','device-session.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const origin='https://preview.example',issuer='https://accounts.google.com',clientId='123-test.apps.googleusercontent.com';
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
  const jwk={...pair.publicKey.export({format:'jwk'}),kid:'mock',alg:'RS256',use:'sig'};
  const metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256'],authorization_response_iss_parameter_supported:true};
  let nonce;
  const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
  const fetchImpl=async(url,options)=>{
   if(String(url)===issuer+'/.well-known/openid-configuration')return json(metadata);
   if(String(url)===metadata.jwks_uri)return json({keys:[jwk]});
   assert.equal(String(url),metadata.token_endpoint);
   const form=new URLSearchParams(options.body);assert.ok(form.get('code_verifier'));
   const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const h=enc({alg:'RS256',kid:'mock'}),p=enc({iss:issuer,sub:'mock-google-subject',aud:clientId,iat:now,exp:now+300,nonce});
   const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
   return json({access_token:'mock-access',token_type:'Bearer',id_token:h+'.'+p+'.'+sig});
  };
  const makeHandler=async()=>createDeviceLoginRoutes({origin,login:await createGoogleLogin({clientId,clientSecret:'mock-secret',origin,db:pool,fetchImpl}),sessions:createDeviceSessions(pool)});
  const a=await makeHandler(),b=await makeHandler();
  async function call(handler,url,method='GET',headers={}){
   const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
   assert.equal(await handler({url,method,headers:{host:'preview.example',...headers}},res),true);return res;
  }
  const cookie=value=>value.split(';')[0];
  async function signIn(handler){
   const start=await call(handler,'/login/start','POST',{origin});assert.equal(start.status,303);
   const auth=new URL(start.headers.Location);nonce=auth.searchParams.get('nonce');
   const callback='/login/callback?code=mock&state='+encodeURIComponent(auth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer);
   const result=await call(handler,callback,'GET',{cookie:cookie(start.headers['Set-Cookie'])});
   assert.equal(result.headers.Location,'/login/result?status=complete');return cookie(result.headers['Set-Cookie'][1]);
  }
  const pc=await signIn(a),phone=await signIn(b);assert.notEqual(pc,phone);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n,2);
  const restarted=await makeHandler();
  assert.equal(JSON.parse((await call(restarted,'/login/session','GET',{cookie:pc})).body).authenticated,true);
  await call(b,'/login/logout','POST',{origin,cookie:pc});
  assert.equal(JSON.parse((await call(restarted,'/login/session','GET',{cookie:pc})).body).authenticated,false);
  assert.equal(JSON.parse((await call(a,'/login/session','GET',{cookie:phone})).body).authenticated,true);
  console.log('Simulated Google and PostgreSQL device-session integration checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
