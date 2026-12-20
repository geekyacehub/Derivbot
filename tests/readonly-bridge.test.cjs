'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createReadOnlyBridge}=require('../server/readonly-bridge.cjs');
class Socket extends EventEmitter{
 constructor(){super();this.readyState=1;this.sent=[];this.bufferedAmount=0;this.closed=false;}
 send(value){this.sent.push(JSON.parse(value));}
 close(){if(this.closed)return;this.closed=true;this.readyState=3;this.emit('close');}
 message(value,binary=false){this.emit('message',typeof value==='string'?value:JSON.stringify(value),binary);}
}
function harness(){
 const browser=new Socket(),upstream=new Socket();let valid=true,now=100000,scheduled,cleared=false;
 const manager={getSession:id=>valid&&id==='session'?{expires:999999}:null};
 const bridge=createReadOnlyBridge({browser,upstream,session:'session',manager,now:()=>now,interval:fn=>{scheduled=fn;return 4},clear:()=>{cleared=true}});
 return {browser,upstream,bridge,revoke:()=>{valid=false},advance:n=>{now+=n},tick:()=>scheduled(),get cleared(){return cleared}};
}
{
 const h=harness();
 const requests=[{active_symbols:'brief',req_id:1},{ticks:'R_75',subscribe:1,req_id:2},{balance:1,subscribe:1,req_id:3},{balance:1,req_id:4},{portfolio:1,req_id:5},{statement:1,limit:100,offset:0,date_from:1699920000,date_to:1700006399,req_id:6},{proposal:1,amount:1,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:7},{proposal_open_contract:1,contract_id:42,subscribe:1},{forget:'subscription-1',req_id:8},{ping:1}];
 requests.forEach(x=>h.browser.message(x));assert.deepEqual(h.upstream.sent,requests);
 h.upstream.message({req_id:2,tick:{symbol:'R_75',quote:123.45,pip_size:2}});assert.equal(h.browser.sent[0].tick.quote,123.45);
 h.upstream.message({req_id:7,error:{code:'PRIVATE',message:'sensitive description',extra:'private'}});assert.deepEqual(h.browser.sent[1],{req_id:7,error:{code:'BrokerError'}});
 h.bridge.close();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);assert.equal(h.cleared,true);
}
for(const bad of [
 {buy:'quote-id',price:1,req_id:1},{sell:1,price:1},{authorize:'secret'},{ping:1,buy:1},{ping:1,extra:'secret'},
 {ticks:'R_75&x',subscribe:1,req_id:2},{ticks:'R_75',subscribe:0},{balance:1,subscribe:true},{statement:1,limit:10000,offset:0,date_to:1},{statement:1,limit:100,offset:0,date_from:2,date_to:1,req_id:3},{statement:1,limit:100,offset:0,date_from:0,date_to:1,req_id:4},{statement:1,limit:100,offset:0,date_to:1,date_from:1,extra:'not-allowed'},
 {proposal:1,amount:1,basis:'stake',contract_type:'CALL',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5'},
 {proposal:1,amount:1,basis:'stake',contract_type:'DIGITDIFF',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'15'},
 {proposal_open_contract:1,contract_id:9007199254740992},{forget:'abc\nheader'}, {ping:1,req_id:-1},['ping']
]){
 const h=harness();h.browser.message(bad);assert.equal(h.upstream.sent.length,0,JSON.stringify(bad));assert.equal(h.browser.sent[0].error.code,'RequestRejected');assert.equal(h.browser.closed,false);
}
{
 const h=harness();h.browser.message('{invalid');assert.equal(h.upstream.sent.length,0);assert.equal(h.browser.sent[0].error.code,'RequestRejected');
}
for(const secret of [{access_token:'private'},{echo_req:{authorization:'private'}},{data:{otp:'private'}},{text:'wss://api.derivws.com/x?otp=private'}]){
 const h=harness();h.upstream.message(secret);assert.equal(h.browser.sent.length,0);assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);
}
{
 const h=harness();h.revoke();h.tick();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);h.browser.message({ping:1});assert.equal(h.upstream.sent.length,0);
}
{
 const h=harness();h.revoke();h.upstream.message({tick:{quote:1}});assert.equal(h.browser.sent.length,0);assert.equal(h.browser.closed,true);
}
{
 const h=harness();h.browser.message({ping:1},true);assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,0);
}
{
 const h=harness();h.browser.message('x'.repeat(17000));assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,0);
}
{
 const h=harness();h.upstream.message('x'.repeat(270000));assert.equal(h.browser.closed,true);assert.equal(h.browser.sent.length,0);
}
{
 const h=harness();h.upstream.bufferedAmount=1048577;h.browser.message({ping:1});assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,0);
}
{
 const h=harness();for(let i=0;i<120;i++)h.browser.message({ping:1});assert.equal(h.upstream.sent.length,120);h.browser.message({ping:1});assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,120);
}
{
 const h=harness();for(let i=0;i<120;i++)h.browser.message({ping:1});h.advance(60000);h.browser.message({ping:1});assert.equal(h.upstream.sent.length,121);assert.equal(h.browser.closed,false);
}
{
 const h=harness();h.advance(-1);h.browser.message({ping:1});assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,0);
}
{
 // A malicious peer may never complete a close handshake: revocation must
 // terminate both transports rather than depending on that handshake.
 const h=harness();for(const socket of [h.browser,h.upstream]){socket.terminate=function(){this.terminated=true;this.readyState=3;this.emit('close')};socket.close=function(){throw Error('close handshake should not be used')}}
 h.revoke();h.tick();assert.equal(h.browser.terminated,true);assert.equal(h.upstream.terminated,true);assert.equal(h.cleared,true);
}
assert.throws(()=>createReadOnlyBridge({browser:new Socket(),upstream:new Socket(),session:'missing',manager:{getSession:()=>null}}));
console.log('Read-only authenticated bridge checks passed');
