'use strict';
// Mock-only shared-session bridge. No real network, accounts, or orders.
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createSharedReadOnlyBridge}=require('../server/shared-readonly-bridge.cjs');
const {createSharedReadOnlyBootstrap}=require('../server/shared-readonly-bootstrap.cjs');
const crypto=require('node:crypto');
class Socket extends EventEmitter{
 constructor(){super();this.readyState=1;this.bufferedAmount=0;this.sent=[];this.terminated=0;}
 send(x){this.sent.push(JSON.parse(x));}
 terminate(){this.terminated++;this.readyState=3;this.emit('close');}
 message(x,binary=false){this.emit('message',typeof x==='string'?x:JSON.stringify(x),binary);}
}
const flush=()=>new Promise(r=>setImmediate(r));
function harness(){
 const browser=new Socket(),upstream=new Socket();let valid=true,checkImpl=async()=>valid,closed=0,tick,cleared=false,time=100000;
 const lease={check:()=>checkImpl(),close:async()=>{closed++;}};
 const bridge=createSharedReadOnlyBridge({browser,upstream,lease,now:()=>time,interval:fn=>{tick=fn;return 1;},clear:()=>{cleared=true;},checkTimeoutMs:20});
 return {browser,upstream,bridge,deny:()=>{valid=false;},check:fn=>{checkImpl=fn;},tick:()=>tick(),advance:n=>{time+=n;},get closed(){return closed;},get cleared(){return cleared;}};
}
(async()=>{
 {
  const h=harness();h.browser.message({ticks:'R_75',subscribe:1,req_id:1});h.browser.message({buy:'quote',price:1,req_id:2});
  h.browser.message({statement:1,limit:100,offset:0,date_from:1699920000,date_to:1700000000,req_id:3});
  h.upstream.message({tick:{symbol:'R_75',quote:1,epoch:1700000000,pip_size:2,private:'must not pass'},req_id:1});
  h.upstream.message({req_id:3,statement:{transactions:[{action_type:'buy',amount:-1,contract_id:101,transaction_id:201,transaction_time:1700000000,private_note:'not forwarded'}],private:'not forwarded'}});await flush();
  h.browser.message({statement:1,limit:100,offset:100,date_to:1700000000,req_id:4});h.upstream.message({req_id:4,error:{message:'private',code:'X'}});await flush();
  assert.deepEqual(h.upstream.sent,[{ticks:'R_75',subscribe:1,req_id:1},{statement:1,limit:100,offset:0,date_from:1699920000,date_to:1700000000,req_id:3},{statement:1,limit:100,offset:100,date_to:1700000000,req_id:4}]);
  assert.deepEqual(h.browser.sent,[{error:{code:'RequestRejected'},req_id:2},{req_id:1,tick:{symbol:'R_75',quote:1,epoch:1700000000,pip_size:2}},{req_id:3,statement:{transactions:[{action:'buy',amount:-1,time:1700000000,contractId:'101',transactionId:'201'}]}},{req_id:4,error:{code:'BrokerError'}}]);
  h.bridge.close();assert.equal(h.browser.terminated,1);assert.equal(h.upstream.terminated,1);assert.equal(h.closed,1);assert.equal(h.cleared,true);
 }
 {
  const h=harness();h.browser.message({ticks:'R_75',subscribe:1,req_id:1});await flush();h.browser.message({ticks:'R_75',subscribe:1,req_id:1});await flush();
  assert.equal(h.upstream.sent.length,1);assert.equal(h.browser.sent[0].error.code,'RequestRejected');
  h.upstream.message({req_id:1,tick:{symbol:'R_75',quote:5}});await flush();assert.equal(h.browser.sent.at(-1).tick.quote,5);h.bridge.close();
 }
 for(const message of [{buy:'id',price:1},{sell:1,price:1},{authorize:'secret'},{balance:1,req_id:4},{statement:1,limit:10,offset:0,date_to:1700000000,req_id:5},{statement:1,limit:100,offset:50,date_to:1700000000,req_id:8},{statement:1,limit:100,offset:0,date_to:1700000000},{statement:1,limit:100,offset:0,date_from:1700000001,date_to:1700000000,req_id:9},{proposal:1,amount:1,basis:'stake',contract_type:'CALL',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',req_id:6},{active_symbols:'brief',req_id:7},{ping:1,buy:1}]){
  const h=harness();h.browser.message(message);await flush();assert.equal(h.upstream.sent.length,0);assert.equal(h.browser.sent[0].error.code,'RequestRejected');h.bridge.close();
 }
 {
  const h=harness();h.upstream.message({access_token:'secret'});await flush();assert.equal(h.browser.sent.length,0);assert.equal(h.browser.terminated,1);
 }
 {
  const h=harness();let release,started;const reached=new Promise(r=>{started=r;});
  h.check(()=>{started();return new Promise(r=>{release=r;});});h.browser.message({ticks:'R_75',subscribe:1,req_id:1});await reached;release(false);await flush();
  assert.equal(h.upstream.sent.length,0);assert.equal(h.browser.terminated,1);assert.equal(h.closed,1);
 }
 {
  const h=harness();h.deny();h.upstream.message({tick:{quote:1}});await flush();assert.equal(h.browser.sent.length,0);assert.equal(h.upstream.terminated,1);
 }
 {
  const h=harness();h.deny();h.tick();await flush();assert.equal(h.browser.terminated,1);
 }
 {
  const h=harness();h.check(()=>new Promise(()=>{}));h.browser.message({ticks:'R_75',subscribe:1,req_id:1});await new Promise(r=>setTimeout(r,50));
  assert.equal(h.browser.terminated,1);assert.equal(h.upstream.sent.length,0);
 }
 {
  const h=harness();h.check(()=>new Promise(()=>{}));for(let i=0;i<33;i++)h.browser.message({ticks:'R_75',subscribe:1,req_id:1});
  assert.equal(h.browser.terminated,1);assert.equal(h.upstream.sent.length,0);
 }
 {
  const h=harness();h.browser.message({ping:1},true);assert.equal(h.browser.terminated,1);
 }
 {
  const h=harness();h.upstream.message('x'.repeat(270000));assert.equal(h.browser.terminated,1);
 }
 {
  const h=harness();h.upstream.bufferedAmount=1048577;h.browser.message({ticks:'R_75',subscribe:1,req_id:1});assert.equal(h.browser.terminated,1);
 }
 {
  const h=harness();for(let i=1;i<=32;i++)h.browser.message({ticks:'R_75',subscribe:1,req_id:i});await flush();
  assert.equal(h.upstream.sent.length,32);h.browser.message({ticks:'R_75',subscribe:1,req_id:33});await flush();
  assert.equal(h.upstream.sent.length,32);assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');assert.equal(h.browser.terminated,0);
 }
 {
  const h=harness();for(let i=1;i<=7;i++){
   h.browser.message({statement:1,limit:100,offset:0,date_to:1700000000,req_id:i});await flush();
   if(i<=6){h.upstream.message({req_id:i,statement:{transactions:[]}});await flush();}
  }
  assert.equal(h.upstream.sent.length,6);assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');assert.equal(h.browser.sent.at(-1).req_id,7);
 }
 {
  const h=harness();h.advance(-1);h.browser.message({ticks:'R_75',subscribe:1,req_id:1});assert.equal(h.browser.terminated,1);
 }
 {
  // Compose both isolated experiments with mock PC/phone sessions and a mock
  // broker. A shared unlink is noticed on the next explicit periodic check.
  const user=crypto.randomUUID(),version=crypto.randomUUID(),pc=crypto.randomBytes(32).toString('base64url'),phone=crypto.randomBytes(32).toString('base64url');
  const devices=new Map([[pc,user],[phone,user]]);let state='active',cleanup=0;
  const sessions={lookup:async id=>devices.has(id)?{user_id:devices.get(id)}:null};
  const store={status:async()=>({state,version}),withToken:async(_id,cb)=>{await cb('fake-secret',{version,expiresMs:Date.now()+60000});return {ok:true};}};
  const fetchImpl=async (url,options)=>{assert.equal(options.headers['Deriv-App-ID'],'shared-test-app');return new Response(JSON.stringify(url.endsWith('/otp')?{data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock'}}:{data:[{account_id:'DEMO-TEST',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));};
  const bootstrap=createSharedReadOnlyBootstrap({sessions,store,fetchImpl,derivAppId:'shared-test-app'}),bridges=[];
  for(const device of [pc,phone]){
   const browser=new Socket(),upstream=new Socket(),lease=await bootstrap.open(device,{accountId:'DEMO-TEST',mode:'demo'},async()=>async()=>{cleanup++;});
   assert.equal(lease.ok,true);let tick;
   const bridge=createSharedReadOnlyBridge({browser,upstream,lease,interval:fn=>{tick=fn;return 1;},clear:()=>{},checkTimeoutMs:100});
   bridges.push({browser,upstream,bridge,tick:()=>tick()});
  }
  for(const b of bridges)b.browser.message({ticks:'R_75',subscribe:1,req_id:1});await flush();
  for(const b of bridges)assert.deepEqual(b.upstream.sent,[{ticks:'R_75',subscribe:1,req_id:1}]);
  state='unlinked';for(const b of bridges)b.tick();await flush();
  for(const b of bridges){assert.equal(b.browser.terminated,1);assert.equal(b.upstream.terminated,1);}
  assert.equal(cleanup,2);
 }
 assert.throws(()=>createSharedReadOnlyBridge({}));
 console.log('Mock shared read-only bridge checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
