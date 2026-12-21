'use strict';
// Isolated loopback HTTP; all provider data and credentials are synthetic.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {createSharedAccountAssembly}=require('../server/shared-account-assembly.cjs');
(async()=>{
 const env={SHARED_ORIGIN:'https://app.example',SHARED_DATABASE_URL:'postgresql://fake:synthetic-password@db.example/dbx',SHARED_GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',SHARED_GOOGLE_CLIENT_SECRET:'synthetic-google-secret',SHARED_DERIV_CLIENT_ID:'fake-client',SHARED_DERIV_APP_ID:'shared-test-app',SHARED_TRANSACTION_KEY:Buffer.alloc(32,1).toString('base64url'),SHARED_TRANSACTION_KEY_ID:'tx',SHARED_AUTHORIZATION_KEY:Buffer.alloc(32,2).toString('base64url'),SHARED_AUTHORIZATION_KEY_ID:'auth'};
 const assets={index:fs.readFileSync('index.html'),script:fs.readFileSync('app.js'),style:fs.readFileSync('style.css')};
 const issuer='https://accounts.google.com';let discovered=0,queries=0;
 const googleFetch=async url=>{assert.equal(String(url),issuer+'/.well-known/openid-configuration');discovered++;return new Response(JSON.stringify({issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']}),{status:200,headers:{'content-type':'application/json'}});};
 const db={query:async()=>{queries++;return {rows:[{}]};},connect:async()=>{throw Error('No database transaction expected');}};
 const brokerFetch=async()=>{throw Error('Broker must not be contacted');};
 await assert.rejects(()=>createSharedAccountAssembly({env:{...env,SHARED_DATABASE_URL:env.SHARED_DATABASE_URL+'?sslmode=disable'},db,assets,googleFetch}),/Shared account assembly initialization failed/);assert.equal(discovered,0);
 await assert.rejects(()=>createSharedAccountAssembly({env,db,assets,googleFetch:async()=>{throw Error('synthetic-google-secret');}}),e=>e.message==='Shared account assembly initialization failed');
 let healthy=true,reachable=true,probes=0;const server=await createSharedAccountAssembly({env,db,assets,googleFetch,brokerFetch,accountFetch:brokerFetch,healthy:()=>healthy,healthProbe:async()=>{probes++;return reachable;}});
 assert.equal(server.listening,false);assert.equal(discovered,1);assert.equal(queries,0);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 async function request(path,method='GET',headers={}){return new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,path,method,headers:{host:'app.example',...headers}},res=>{let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('error',reject);req.end();
 });}
 try{
  const health=await request('/health');assert.equal(health.status,200);assert.deepEqual(JSON.parse(health.body),{status:'ok'});assert.equal(health.headers['cache-control'],'no-store');assert.equal(probes,1);
  reachable=false;assert.equal((await request('/health')).status,503);reachable=true;assert.equal(probes,2);
  const home=await request('/');assert.equal(home.status,200);assert.match(home.body,/id="sharedAccountPanel" data-enabled="false" hidden/);
  const session=await request('/login/session');assert.equal(session.status,200);assert.deepEqual(JSON.parse(session.body),{authenticated:false});
  const cross=await request('/login/start','POST',{origin:'https://evil.example'});assert.equal(cross.status,403);assert.equal(queries,0);
  const start=await request('/login/start','POST',{origin:env.SHARED_ORIGIN});assert.equal(start.status,303);assert.equal(new URL(start.headers.location).origin,issuer);assert.equal(queries,1);
  const unknown=await request('/secret');assert.equal(unknown.status,404);
  healthy=false;assert.equal((await request('/health')).status,503);assert.equal((await request('/login/session')).status,503);assert.equal((await request('/')).status,503);
  for(const response of [health,home,session,cross,start,unknown])assert.doesNotMatch(JSON.stringify(response),/synthetic-password|synthetic-google-secret/);
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('Unmounted shared account service assembly checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
