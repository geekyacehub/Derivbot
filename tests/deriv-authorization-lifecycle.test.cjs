'use strict';
// Mock-only integration: no real Deriv account or trading calls.
const assert=require('node:assert/strict');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
(async()=>{
 let clock=100000,exchanges=0,accountCalls=0,return401=false,release;
 const manager=createOAuthManager({clientId:'test-client',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>{
  exchanges++;return new Response(JSON.stringify({access_token:'mock-private-token-'+exchanges,token_type:'Bearer',expires_in:2}));
 }});
 const accounts=createDerivAccounts({manager,derivAppId:'test-deriv-app',fetchImpl:async(_url,options)=>{
  assert.equal(options.headers['Deriv-App-ID'],'test-deriv-app');accountCalls++;if(return401)return new Response('{}',{status:401});
  return new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));
 }});
 async function connect(){const tx=manager.begin();return manager.complete({handle:tx.handle,state:new URL(tx.authorizationUrl).searchParams.get('state'),code:'mock-code'});}
 const first=await connect();assert.equal(first.ok,true);assert.equal((await accounts.list(first.session)).ok,true);
 clock+=2000;assert.equal(manager.getSession(first.session),null);
 assert.deepEqual(await accounts.list(first.session),{ok:false,error:'session'});
 assert.equal(exchanges,1,'expired authorization must not auto-refresh');assert.equal(accountCalls,1,'expired authorization must not contact broker');
 const second=await connect(),third=await connect();assert.equal(exchanges,3);
 return401=true;assert.deepEqual(await accounts.list(second.session),{ok:false,error:'session'});assert.equal(manager.getSession(second.session),null);
 const after401=accountCalls;assert.deepEqual(await accounts.list(second.session),{ok:false,error:'session'});assert.equal(accountCalls,after401,'do not retry 401 with revoked session');assert.equal(exchanges,3,'do not silently reauthorize');
 return401=false;assert.equal((await accounts.list(third.session)).ok,true,'unrelated session remains intact');
 const delayedAccounts=createDerivAccounts({manager,derivAppId:'test-deriv-app',fetchImpl:()=>new Promise(r=>{release=r;})});
 const inflight=delayedAccounts.list(third.session);clock+=2000;
 release(new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]})));
 assert.deepEqual(await inflight,{ok:false,error:'session'},'response after expiry must not expose stale account data');
 console.log('Mock Deriv authorization expiry and 401 lifecycle checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
