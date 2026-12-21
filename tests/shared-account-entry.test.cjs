'use strict';
// Loopback only: synthetic database, provider responses and credentials.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),{EventEmitter}=require('node:events');
const {startCandidateSharedAccount,candidatePort}=require('../server/shared-account-entry.cjs');
const {createManagedSharedAccount}=require('../server/shared-account-managed.cjs');
const {candidateVersion,candidateChecksum}=require('../server/shared-account-migration.cjs');
const {privilegeRows}=require('./shared-privilege-fixture.cjs');
const env={ENABLE_SHARED_ACCOUNT_CANDIDATE:'1',SHARED_ORIGIN:'https://app.example',SHARED_DATABASE_URL:'postgresql://fake:synthetic-password@db.example/dbx',SHARED_GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',SHARED_GOOGLE_CLIENT_SECRET:'synthetic-secret',SHARED_DERIV_CLIENT_ID:'fake',SHARED_DERIV_APP_ID:'shared-test-app',SHARED_TRANSACTION_KEY:Buffer.alloc(32,1).toString('base64url'),SHARED_TRANSACTION_KEY_ID:'tx',SHARED_AUTHORIZATION_KEY:Buffer.alloc(32,2).toString('base64url'),SHARED_AUTHORIZATION_KEY_ID:'auth'};
const assets={index:fs.readFileSync('index.html'),script:fs.readFileSync('app.js'),style:fs.readFileSync('style.css')};
class FakePool extends EventEmitter{
 static instance;
 constructor(){super();this.ended=0;FakePool.instance=this;}
 async query(sql,args){
  if(sql==='SELECT 1 AS ready')return {rows:[{ready:1}]};
  if(sql.includes('pg_stat_ssl'))return {rows:[{ssl:true}]};
  if(sql.includes('FROM pg_catalog.pg_roles r'))return {rows:[{rolname:'dbx_shared_runtime',safe:true}]};
  const privileges=privilegeRows(sql);if(privileges)return privileges;
  if(sql.includes('pg_catalog.pg_class'))return {rows:args[0].map(relname=>({relname,relkind:'r'}))};
  if(sql.includes('dbx_schema_manifest'))return {rows:[{version:candidateVersion,checksum:candidateChecksum}]};
  throw Error('Unexpected query');
 }
 async connect(){throw Error('No transaction expected');}
 async end(){this.ended++;}
}
(async()=>{
 assert.equal(candidatePort('3000'),3000);for(const bad of ['0','-1','1.5','65536','0123',' 3000',''])assert.throws(()=>candidatePort(bad));
 let called=0;const notCalled=async()=>{called++;throw Error('synthetic-secret');};
 await assert.rejects(()=>startCandidateSharedAccount({env:{},assets,port:0,createService:notCalled}),/Shared account startup failed/);
 await assert.rejects(()=>startCandidateSharedAccount({env,assets,port:0,host:'0.0.0.0',createService:notCalled}),/Shared account startup failed/);
 const unsafe={...assets,index:Buffer.from(assets.index.toString().replace('id="sharedAccountPanel" data-enabled="false" hidden','id="sharedAccountPanel" data-enabled="true" hidden'))};
 await assert.rejects(()=>startCandidateSharedAccount({env,assets:unsafe,port:0,createService:notCalled}),/Shared account startup failed/);
 await assert.rejects(()=>startCandidateSharedAccount({env:{...env,SHARED_ACCOUNT_PANEL_MODE:'enabled'},assets,port:0,createService:notCalled}),/Shared account startup failed/);assert.equal(called,0);
 await assert.rejects(()=>startCandidateSharedAccount({env,assets,port:0,createService:notCalled}),e=>e.message==='Shared account startup failed');assert.equal(called,1);
 const issuer='https://accounts.google.com',googleFetch=async()=>new Response(JSON.stringify({issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']}),{status:200,headers:{'content-type':'application/json'}});
 const createTestService=opts=>createManagedSharedAccount({...opts,PoolClass:FakePool,googleFetch});
 let service=await startCandidateSharedAccount({env,assets,port:0,createService:createTestService});
 async function request(path){return new Promise((resolve,reject)=>{const r=http.request({host:'127.0.0.1',port:service.server.address().port,path,headers:{host:'app.example'}},res=>{let body='';res.setEncoding('utf8');res.on('data',v=>body+=v);res.on('end',()=>resolve({status:res.statusCode,body}));});r.on('error',reject);r.end();});}
 try{
  assert.equal((await request('/health')).status,200);assert.match((await request('/')).body,/data-enabled="false" hidden/);
  assert.deepEqual(JSON.parse((await request('/login/session')).body),{authenticated:false});
  FakePool.instance.emit('error',Error('synthetic-password'));
  assert.equal((await request('/health')).status,503);assert.equal((await request('/login/session')).status,503);
 }finally{await service.close();}
 assert.equal(FakePool.instance.ended,1);assert.equal(service.server.listening,false);
 service=await startCandidateSharedAccount({env:{...env,SHARED_ACCOUNT_PANEL_MODE:'candidate-test'},assets,port:0,createService:createTestService});
 try{
  const html=(await request('/')).body;assert.match(html,/id="sharedAccountPanel" data-enabled="true" hidden/);assert.match(html,/<span class="badge">Test only<\/span>/);
  assert.match(assets.index.toString(),/id="sharedAccountPanel" data-enabled="false" hidden/);
 }finally{await service.close();}
 assert.equal(FakePool.instance.ended,1);
 console.log('Candidate shared service startup and health checks passed on loopback');
})().catch(e=>{console.error(e);process.exitCode=1});
