'use strict';
// Synthetic pool/provider only. No database, real credentials or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),{EventEmitter}=require('node:events');
const {openSharedAccountDatabase}=require('../server/shared-account-database.cjs');
const {createManagedSharedAccount}=require('../server/shared-account-managed.cjs');
const {candidateVersion,candidateChecksum}=require('../server/shared-account-migration.cjs');
const {privilegeRows}=require('./shared-privilege-fixture.cjs');
const env={SHARED_ORIGIN:'https://app.example',SHARED_DATABASE_URL:'postgresql://fake:synthetic-password@db.example/dbx',SHARED_GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',SHARED_GOOGLE_CLIENT_SECRET:'synthetic-secret',SHARED_DERIV_CLIENT_ID:'fake',SHARED_DERIV_APP_ID:'shared-test-app',SHARED_TRANSACTION_KEY:Buffer.alloc(32,1).toString('base64url'),SHARED_TRANSACTION_KEY_ID:'tx',SHARED_AUTHORIZATION_KEY:Buffer.alloc(32,2).toString('base64url'),SHARED_AUTHORIZATION_KEY_ID:'auth'};
class FakePool extends EventEmitter{
 static latest;static ssl=true;static fail=false;static schema=true;static role=true;static probeReady=true;static pending=null;
 constructor(config){super();this.config=config;this.ended=0;this.probes=0;FakePool.latest=this;}
 async query(sql,args){
  if(FakePool.fail)throw Error('synthetic-password');
  if(sql==='SELECT 1 AS ready'){this.probes++;if(FakePool.pending)return FakePool.pending;return {rows:[{ready:FakePool.probeReady?1:0}]};}
  if(sql.includes('pg_stat_ssl'))return {rows:[{ssl:FakePool.ssl}]};
  if(sql.includes('FROM pg_catalog.pg_roles r'))return {rows:[{rolname:'dbx_shared_runtime',safe:FakePool.role}]};
  const privileges=privilegeRows(sql);if(privileges)return privileges;
  if(sql.includes('pg_catalog.pg_class'))return {rows:FakePool.schema?args[0].map(relname=>({relname,relkind:'r'})):[]};
  if(sql.includes('dbx_schema_manifest'))return {rows:[{version:candidateVersion,checksum:candidateChecksum}]};
  throw Error('Unexpected query');
 }
 async connect(){throw Error('No database transaction expected');}
 async end(){this.ended++;}
}
(async()=>{
 let clock=1000,db=await openSharedAccountDatabase({env,PoolClass:FakePool,probeTimeoutMs:10,now:()=>clock});
 assert.equal(FakePool.latest.config.ssl.rejectUnauthorized,true);assert.equal(FakePool.latest.config.connectionString,env.SHARED_DATABASE_URL);assert.equal(FakePool.latest.config.options,'-c search_path=pg_catalog,dbx_shared,pg_temp');assert.equal(FakePool.latest.config.max,8);assert.equal(db.healthy(),true);
 const first=FakePool.latest;assert.deepEqual(await Promise.all([db.probe(),db.probe()]),[true,true]);assert.equal(first.probes,1);
 assert.equal(await db.probe(),true);assert.equal(first.probes,1,'brief cache prevents repeated database queries');
 clock=3000;FakePool.probeReady=false;assert.equal(await db.probe(),false);assert.equal(first.probes,2);
 clock=5000;let unblock;FakePool.pending=new Promise(resolve=>{unblock=resolve;});
 assert.equal(await db.probe(),false);assert.equal(first.probes,3);clock=7000;assert.equal(await db.probe(),false);assert.equal(first.probes,3,'timed-out query is not duplicated');
 FakePool.pending=null;FakePool.probeReady=true;unblock({rows:[{ready:1}]});await new Promise(resolve=>setImmediate(resolve));clock=9000;assert.equal(await db.probe(),true);assert.equal(first.probes,4);
 await Promise.all([db.close(),db.close()]);assert.equal(first.ended,1);assert.equal(db.healthy(),false);assert.equal(await db.probe(),false);
 FakePool.ssl=false;await assert.rejects(()=>openSharedAccountDatabase({env,PoolClass:FakePool}),e=>e.message==='Shared account database unavailable');assert.equal(FakePool.latest.ended,1);FakePool.ssl=true;
 FakePool.fail=true;await assert.rejects(()=>openSharedAccountDatabase({env,PoolClass:FakePool}),e=>e.message==='Shared account database unavailable');assert.equal(FakePool.latest.ended,1);FakePool.fail=false;
 FakePool.schema=false;await assert.rejects(()=>openSharedAccountDatabase({env,PoolClass:FakePool}),e=>e.message==='Shared account database unavailable');assert.equal(FakePool.latest.ended,1);FakePool.schema=true;
 FakePool.role=false;await assert.rejects(()=>openSharedAccountDatabase({env,PoolClass:FakePool}),e=>e.message==='Shared account database unavailable');assert.equal(FakePool.latest.ended,1);FakePool.role=true;
 const previous=FakePool.latest;await assert.rejects(()=>openSharedAccountDatabase({env:{...env,SHARED_DATABASE_URL:env.SHARED_DATABASE_URL+'?sslmode=disable'},PoolClass:FakePool}),/Shared account database unavailable/);assert.equal(FakePool.latest,previous);
 db=await openSharedAccountDatabase({env,PoolClass:FakePool});const idle=FakePool.latest;idle.emit('error',Error('synthetic-password'));assert.equal(db.healthy(),false);await db.close();assert.equal(idle.ended,1);
 const issuer='https://accounts.google.com';
 const googleFetch=async()=>new Response(JSON.stringify({issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']}),{status:200,headers:{'content-type':'application/json'}});
 const assets={index:fs.readFileSync('index.html'),script:fs.readFileSync('app.js'),style:fs.readFileSync('style.css')};
 const service=await createManagedSharedAccount({env,assets,PoolClass:FakePool,googleFetch});const active=FakePool.latest;
 assert.equal(service.server.listening,false);assert.equal(service.healthy(),true);await Promise.all([service.close(),service.close()]);assert.equal(active.ended,1);
 await assert.rejects(()=>createManagedSharedAccount({env,assets,PoolClass:FakePool,googleFetch:async()=>{throw Error('synthetic-secret');}}),e=>e.message==='Shared account service unavailable');assert.equal(FakePool.latest.ended,1);
 console.log('Shared account database TLS and managed lifecycle checks passed with a synthetic pool');
})().catch(e=>{console.error(e);process.exitCode=1});
