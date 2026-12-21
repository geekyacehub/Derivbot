'use strict';
// Mock-only integration; no real accounts or credentials.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
(async()=>{
 const rows=new Map(),user=crypto.randomUUID(),other=crypto.randomUUID();
 const store={status:async user=>{const r=rows.get(user);return r?{state:r.state,version:r.version}:null;},
  put:async({userId,token,expiresMs,expectedVersion})=>{const old=rows.get(userId);if((old?.version??null)!==expectedVersion)return null;const r={state:'active',version:crypto.randomUUID(),token,expiresMs};rows.set(userId,r);return {version:r.version};},
  withToken:async(user,cb)=>{const r=rows.get(user);if(!r||r.state!=='active'||Date.now()>=r.expiresMs)return {ok:false,error:'reauthorize'};try{await cb(r.token,{version:r.version,expiresMs:r.expiresMs});return {ok:true,version:r.version};}catch{return {ok:false,error:'unavailable'};}},
  invalidate:async(user,v)=>{const r=rows.get(user);if(!r||r.state!=='active'||r.version!==v)return false;rows.set(user,{state:'unlinked',version:crypto.randomUUID()});return true;},
  unlink:async user=>{rows.set(user,{state:'unlinked',version:crypto.randomUUID()});}};
 let exchanges=0,mode='ok',release;
 const manager=createOAuthManager({clientId:'test',origin:'https://example.test',fetchImpl:async()=>new Response(JSON.stringify({access_token:'mock-secret-'+(++exchanges),token_type:'Bearer',expires_in:3600}))});
 assert.throws(()=>createPersistentDerivLink({manager,store,fetchImpl:async()=>new Response('{}')}));
 const link=createPersistentDerivLink({manager,store,derivAppId:'shared-test-app',fetchImpl:async(_url,options)=>{assert.equal(options.headers['Deriv-App-ID'],'shared-test-app');if(mode==='wait')return new Promise(r=>{release=r;});if(mode==='401')return new Response('{}',{status:401});return new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));}});
 async function authorization(){const p=manager.begin();return manager.complete({handle:p.handle,state:new URL(p.authorizationUrl).searchParams.get('state'),code:'mock'});}
 assert.equal(await link.version(user),null);const first=await authorization();assert.equal((await link.bind(user,first.session,null)).ok,true);assert.equal(manager.getSession(first.session),null);
 const pc=await link.list(user),phone=await link.list(user);assert.equal(pc.ok,true);assert.deepEqual(pc,phone);assert.doesNotMatch(JSON.stringify(pc),/mock-secret|token/i);
 assert.deepEqual(await link.list(other),{ok:false,error:'reauthorize'});
 mode='wait';const delayed=link.list(user);await new Promise(r=>setImmediate(r));const previous=await link.version(user),second=await authorization();assert.equal((await link.bind(user,second.session,previous)).ok,true);
 release(new Response('{}',{status:401}));assert.deepEqual(await delayed,{ok:false,error:'changed'});mode='ok';assert.equal((await link.list(user)).ok,true);
 const staleVersion=await link.version(user),staleSession=await authorization();await link.unlink(user);
 assert.deepEqual(await link.bind(user,staleSession.session,staleVersion),{ok:false,error:'changed'});assert.deepEqual(await link.list(user),{ok:false,error:'reauthorize'});
 const v=await link.version(user),third=await authorization();assert.equal((await link.bind(user,third.session,v)).ok,true);mode='401';assert.deepEqual(await link.list(user),{ok:false,error:'reauthorize'});
 assert.equal(rows.get(user).state,'unlinked');assert.equal(rows.get(user).token,undefined);
 console.log('Mock durable read-only Deriv linking checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
