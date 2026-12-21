'use strict';
// Mock-only read-only experiment. No real account, credentials or trades.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const {createDerivLink}=require('../server/deriv-link.cjs');
(async()=>{
 let clock=100000,exchanges=0,requests=0,mode='ok',release;
 const manager=createOAuthManager({clientId:'test',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>new Response(JSON.stringify({access_token:'mock-secret-'+(++exchanges),token_type:'Bearer',expires_in:3}))});
 const body=()=>new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));
 const accounts=createDerivAccounts({manager,derivAppId:'test-deriv-app',fetchImpl:async(_url,options)=>{assert.equal(options.headers['Deriv-App-ID'],'test-deriv-app');requests++;if(mode==='wait')return new Promise(r=>{release=r;});if(mode==='401')return new Response('{}',{status:401});return body();}});
 const links=createDerivLink({manager,accounts}),user=crypto.randomUUID(),other=crypto.randomUUID();
 async function connect(){const tx=manager.begin();return manager.complete({handle:tx.handle,state:new URL(tx.authorizationUrl).searchParams.get('state'),code:'mock-code'});}
 assert.deepEqual(await links.list(user),{ok:false,error:'reauthorize'});
 assert.deepEqual(await links.list('invalid'),{ok:false,error:'authentication'});
 assert.equal(links.bind(user,'bad'),false);
 const first=await connect();assert.equal(links.bind(user,first.session),true);assert.equal(links.bind(other,first.session),false);
 // Two device sessions resolving to the same authenticated user see the same
 // read-only linked account without receiving the broker token/session handle.
 const pc=await links.list(user),phone=await links.list(user);assert.equal(pc.ok,true);assert.deepEqual(pc,phone);
 assert.equal(JSON.stringify(pc).includes('mock-secret'),false);assert.equal(JSON.stringify(pc).includes(first.session),false);
 assert.deepEqual(await links.list(other),{ok:false,error:'reauthorize'});
 // An old delayed response must not erase or expose the replacement link.
 mode='wait';const oldRequest=links.list(user);const replacement=await connect();assert.equal(links.bind(user,replacement.session),true);assert.equal(manager.getSession(first.session),null);
 release(body());assert.deepEqual(await oldRequest,{ok:false,error:'changed'});mode='ok';assert.equal((await links.list(user)).ok,true);
 // 401 invalidates this link only and is not blindly retried.
 const ownOther=await connect();assert.equal(links.bind(other,ownOther.session),true);mode='401';assert.deepEqual(await links.list(user),{ok:false,error:'reauthorize'});
 const count=requests;assert.deepEqual(await links.list(user),{ok:false,error:'reauthorize'});assert.equal(requests,count);mode='ok';assert.equal((await links.list(other)).ok,true);
 assert.equal(links.unlink(other),true);assert.equal(manager.getSession(ownOther.session),null);assert.equal(links.unlink(other),false);
 const expiring=await connect();assert.equal(links.bind(user,expiring.session),true);clock+=3000;
 assert.deepEqual(await links.list(user),{ok:false,error:'reauthorize'});assert.equal(manager.getSession(expiring.session),null);
 assert.equal(exchanges,4,'expiration or 401 does not silently reauthorize');
 console.log('Mock shared read-only Deriv account link checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
