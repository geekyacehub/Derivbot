'use strict';
// Pure mock broker, sessions and storage. No network, real accounts or orders.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createSharedReadOnlyBootstrap}=require('../server/shared-readonly-bootstrap.cjs');
const handle=()=>crypto.randomBytes(32).toString('base64url');
const json=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
function setup(){
 const pc=handle(),phone=handle(),user=crypto.randomUUID(),version=crypto.randomUUID(),devices=new Map([[pc,user],[phone,user]]);
 let state='active',currentVersion=version,expiresMs=Date.now()+60000,mode='ok',block=null,release=null,notify=null,closed=0,attached=0;
 const sessions={lookup:async s=>devices.has(s)?{user_id:devices.get(s)}:null};
 const store={status:async()=>({state,version:currentVersion}),withToken:async(_user,cb)=>{if(state!=='active'||Date.now()>=expiresMs)return {ok:false,error:'reauthorize'};await cb('fake-secret',{version:currentVersion,expiresMs});return {ok:true};}};
 const paths=[];
 const fetchImpl=async(url,options)=>{
  const parsed=new URL(url);paths.push(parsed.pathname);assert.equal(parsed.origin,'https://api.derivws.com');assert.equal(options.headers.Authorization,'Bearer fake-secret');assert.equal(options.headers['Deriv-App-ID'],'shared-test-app');
  if(block===parsed.pathname){notify();await new Promise(r=>{release=r;});}
  if(mode==='unauthorized')return new Response('{}',{status:401});
  if(parsed.pathname==='/trading/v1/options/accounts')return json({data:[{account_id:'DEMO-TEST',account_type:'demo',currency:'USD',balance:100,status:'active'}]});
  if(parsed.pathname==='/trading/v1/options/accounts/DEMO-TEST/otp')return json({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=synthetic'}});
  throw Error('Unexpected mock request');
 };
 assert.throws(()=>createSharedReadOnlyBootstrap({sessions,store,fetchImpl}));
 const api=createSharedReadOnlyBootstrap({sessions,store,fetchImpl,derivAppId:'shared-test-app'}),selection={accountId:'DEMO-TEST',mode:'demo'};
 const attach=async(url,account)=>{attached++;assert.match(url,/otp=synthetic/);assert.equal(account.accountId,'DEMO-TEST');return async()=>{closed++;};};
 return {api,selection,attach,pc,phone,paths,devices,
  setState:x=>{state=x;},replace:()=>{currentVersion=crypto.randomUUID();},expire:()=>{expiresMs=0;},setMode:x=>{mode=x;},
  hold:path=>{block=path;return new Promise(r=>{notify=r;});},release:()=>release(),get closed(){return closed;},get attached(){return attached;}};
}
(async()=>{
 assert.throws(()=>createSharedReadOnlyBootstrap({}));
 {
  const t=setup();const result=await t.api.open(t.phone,t.selection,t.attach);assert.equal(result.ok,true);
  assert.deepEqual(t.paths,['/trading/v1/options/accounts','/trading/v1/options/accounts/DEMO-TEST/otp']);assert.equal(t.attached,1);
  assert.doesNotMatch(JSON.stringify(result),/fake-secret|otp|synthetic/);assert.equal(await result.check(),true);
  t.devices.delete(t.phone);assert.equal(await result.check(),false);assert.equal(t.closed,1);await result.close();assert.equal(t.closed,1);
  const pc=await t.api.open(t.pc,t.selection,t.attach);assert.equal(pc.ok,true);await pc.close();assert.equal(await pc.check(),false);assert.equal(t.closed,2);
 }
 {
  const t=setup(),result=await t.api.open(t.phone,t.selection,t.attach);assert.equal(result.ok,true);
  t.replace();assert.equal(await result.check(),false);assert.equal(t.closed,1);
 }
 {
  const t=setup(),result=await t.api.open(t.phone,t.selection,t.attach);assert.equal(result.ok,true);
  t.setState('unlinked');assert.equal(await result.check(),false);assert.equal(t.closed,1);
 }
 {
  const t=setup(),wait=t.hold('/trading/v1/options/accounts');const pending=t.api.open(t.phone,t.selection,t.attach);
  await wait;t.devices.delete(t.phone);t.release();const result=await pending;
  assert.equal(result.ok,false);assert.equal(result.error,'changed');assert.equal(t.paths.length,1);assert.equal(t.attached,0);
 }
 {
  const t=setup(),wait=t.hold('/trading/v1/options/accounts/DEMO-TEST/otp');const pending=t.api.open(t.phone,t.selection,t.attach);
  await wait;t.replace();t.release();const result=await pending;assert.equal(result.ok,false);assert.equal(result.error,'changed');assert.equal(t.attached,0);
 }
 {
  const t=setup();let release,started;const entered=new Promise(r=>{started=r;});
  const pending=t.api.open(t.phone,t.selection,async()=>{started();await new Promise(r=>{release=r;});return async()=>{t.called=true;};});
  await entered;t.setState('unlinked');release();const result=await pending;assert.equal(result.ok,false);assert.equal(t.called,true,'in-flight attachment is cleaned up');
 }
 {
  const t=setup(),result=await t.api.open(t.phone,{accountId:'DEMO-TEST',mode:'real'},t.attach);
  assert.equal(result.error,'selection');assert.equal(t.attached,0);assert.equal(t.paths.length,1);
 }
 {
  const t=setup();t.setMode('unauthorized');const result=await t.api.open(t.phone,t.selection,t.attach);
  assert.equal(result.error,'reauthorize');assert.equal(t.attached,0);
 }
 {
  const t=setup();assert.equal((await t.api.open(t.phone,{...t.selection,extra:1},t.attach)).error,'invalid');
  assert.equal((await t.api.open('bad',t.selection,t.attach)).error,'invalid');t.expire();assert.equal((await t.api.open(t.phone,t.selection,t.attach)).error,'reauthorize');
 }
 console.log('Mock shared read-only account bootstrap checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
