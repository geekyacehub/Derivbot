'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createTradingBridge,validRequest,containsSensitive}=require('../server/trading-bridge.cjs');

class Socket extends EventEmitter{
 constructor(){super();this.readyState=1;this.sent=[];this.bufferedAmount=0;this.closed=false;}
 send(value){this.sent.push(JSON.parse(value));}
 terminate(){if(this.closed)return;this.closed=true;this.readyState=3;this.emit('close');}
 close(){this.terminate();}
 message(value,binary=false){this.emit('message',typeof value==='string'?value:JSON.stringify(value),binary);}
}
function harness(){
 const browser=new Socket(),upstream=new Socket();let live=true,now=100_000,scheduled,cleared=false;
 const manager={getSession:id=>live&&id==='session'?{expires:now+60_000}:null};
 const bridge=createTradingBridge({browser,upstream,session:'session',manager,currency:'USD',now:()=>now,interval:fn=>{scheduled=fn;return 4},clear:()=>{cleared=true}});
 return {browser,upstream,bridge,revoke:()=>{live=false},advance:n=>{now+=n},tick:()=>scheduled(),get cleared(){return cleared;}};
}
const proposal=(req_id,amount=10)=>({proposal:1,amount,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id});
const quote=(req_id,id,ask_price,date_expiry)=>({req_id,proposal:{id,ask_price,payout:9,date_expiry}});
const proposalEcho=(req_id,amount)=>({proposal:1,req_id,amount,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5'});

// The allowlist matches the existing UI's read, quote, contract and purchase requests.
{
 const valid=[
  {active_symbols:'brief',req_id:1},{time:1,req_id:2},{ticks:'R_75',subscribe:1,req_id:3},
  {contracts_for:'R_75',req_id:4},{balance:1,subscribe:1,req_id:5},{balance:1,req_id:6},
  {portfolio:1,req_id:7},{statement:1,limit:100,offset:0,date_from:1,date_to:2,req_id:8},
  proposal(9),{proposal_open_contract:1,contract_id:42,subscribe:1,req_id:10},
  {proposal_open_contract:1,contract_id:42},{forget:'subscription-1',req_id:11},{ping:1}
 ];
 for(const request of valid)assert.equal(validRequest(request,{currency:'USD',quotes:new Map(),now:100_000}),true,JSON.stringify(request));
 const quotes=new Map([['q-1',{askPrice:1.25,createdAt:100_000,expiresAt:160_000}]]);
 assert.equal(validRequest({buy:'q-1',price:1.25,req_id:12},{currency:'USD',quotes,now:100_000}),true);
 assert.equal(quotes.has('q-1'),false,'buy validation consumes the one-use quote');
}

for(const bad of [
 {buy:'quote-id',price:1,req_id:1},{buy:'quote-id',price:1},
 {sell:1,price:1,req_id:1},{authorize:'private-token',req_id:1},{ping:1,buy:1},
 {ping:1,extra:'private'},{time:1,authorize:'private-token'},['ping'],null,
 {ticks:'R_75&x',subscribe:1,req_id:2},{ticks:'R_75',subscribe:0},
 {balance:1,subscribe:true},{statement:1,limit:10000,offset:0,date_to:1},
 {statement:1,limit:100,offset:0,date_from:2,date_to:1,req_id:3},
 {statement:1,limit:100,offset:0,date_from:0,date_to:1,req_id:4},
 {proposal:1,amount:1,basis:'stake',contract_type:'CALL',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:5},
 {proposal:1,amount:1_000_001,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:6},
 {proposal:1,amount:1,basis:'stake',contract_type:'DIGITDIFF',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'15',req_id:7},
 {proposal:1,amount:1,basis:'stake',contract_type:'DIGITOVER',currency:'EUR',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:8},
 {proposal:1,amount:1,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5'},
 {proposal_open_contract:1,contract_id:9007199254740992},{forget:'abc\nheader'},
 {ping:1,req_id:-1}
]){
 assert.equal(validRequest(bad,{currency:'USD',quotes:new Map(),now:100_000}),false,JSON.stringify(bad));
}
assert.equal(validRequest(proposal(1),{currency:'EUR',quotes:new Map(),now:100_000}),false,'quote currency is bound to the session account');
assert.equal(validRequest(proposal(1),{quotes:new Map(),now:100_000}),false,'account currency is mandatory');
assert.equal(validRequest({buy:42,price:1,req_id:1},{currency:'USD',quotes:new Map([['42',{askPrice:1,createdAt:100_000,expiresAt:160_000}]]),now:100_000}),false,'proposal IDs must use the UI-compatible string form');
assert.equal(containsSensitive({access_token:'private'}),true);
assert.equal(containsSensitive({text:'wss://api.derivws.com/trading?otp=private'}),true);
assert.equal(containsSensitive({tick:{symbol:'R_75',quote:123.45}}),false);

// Requests are forwarded only after validation; broker credentials and authorize responses are not relayed.
{
 const h=harness();
 const requests=[{active_symbols:'brief',req_id:1},{ticks:'R_75',subscribe:1,req_id:2},{balance:1,subscribe:1,req_id:3},proposal(4),{buy:'quote-id',price:1,req_id:5}];
 for(const request of requests)h.browser.message(request);
 assert.deepEqual(h.upstream.sent.slice(0,3),requests.slice(0,3));
 assert.equal(h.upstream.sent.length,4,'the proposal request may pass, but a buy needs a matched quote response');
 assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');
 h.upstream.message({msg_type:'authorize',authorize:{loginid:'VRTC123',currency:'USD',balance:100}});
 assert.equal(h.browser.sent.length,1,'authorize responses are not forwarded');
 h.upstream.message({req_id:3,error:{code:'PrivateCode',message:'private provider detail'}});
 assert.deepEqual(h.browser.sent[1],{req_id:3,error:{code:'BrokerError'}});
 h.bridge.close();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);assert.equal(h.cleared,true);
}
{
 const h=harness();h.browser.message({authorize:'private-token',req_id:1});h.browser.message({sell:99,price:1,req_id:2});
 assert.equal(h.upstream.sent.length,0,'browser authorize and sell commands never reach Deriv');
 assert.deepEqual(h.browser.sent.map(x=>x.error.code),['RequestRejected','RequestRejected']);
}

// Quotes must be the response to a current proposal request and stay below the requested stake.
{
 const h=harness();
 h.upstream.message(quote(10,'unrequested',1));
 assert.equal(h.browser.sent.length,0,'unsolicited or uncorrelated proposal response is dropped');
 h.browser.message(proposal(10,1));
 h.browser.message(proposal(10,1));
 assert.equal(h.upstream.sent.length,1,'duplicate pending request ID is not forwarded');
 assert.equal(h.browser.sent[0].error.code,'RequestRejected');
 h.upstream.message(quote(10,'too-expensive',1.01));
 assert.equal(h.browser.sent[1].error.code,'RequestRejected','ask price cannot exceed requested stake');
 h.browser.message(proposal(11,2));
 h.upstream.message(quote(11,'fresh-quote',1.5,120));
 assert.equal(h.browser.sent.at(-1).proposal.id,'fresh-quote');
 h.browser.message(proposal(12,2));
 h.upstream.message({...quote(12,'wrong-echo',1.5),echo_req:proposalEcho(12,1)});
 assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected','echoed proposal amount must match the requested terms');
 h.browser.message(proposal(13,2));
 h.upstream.message({...quote(13,'echoed-quote',1.5),echo_req:{...proposalEcho(13,2),symbol:'R_75'}});
 assert.equal(h.browser.sent.at(-1).proposal.id,'echoed-quote','matching echoed terms are accepted');
 const beforeBuy=h.upstream.sent.length;
 h.browser.message({buy:'fresh-quote',price:1.4,req_id:14});
 assert.equal(h.upstream.sent.length,beforeBuy,'a mismatched purchase price is rejected');
 h.browser.message({buy:'fresh-quote',price:1.5,req_id:13});
 assert.deepEqual(h.upstream.sent.at(-1),{buy:'fresh-quote',price:1.5,req_id:13});
 h.browser.message({buy:'fresh-quote',price:1.5,req_id:14});
 assert.equal(h.upstream.sent.length,beforeBuy+1,'proposal can be bought only once');
 assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');
}

// Broker expiry and bridge freshness both bound quote reuse; pending proposals expire as well.
{
 const h=harness();h.browser.message(proposal(1,10));h.upstream.message(quote(1,'broker-expiry',1,100));
 h.advance(1);h.browser.message({buy:'broker-expiry',price:1,req_id:2});
 assert.equal(h.upstream.sent.length,1,'expired broker quote is rejected');
 const second=harness();second.browser.message(proposal(1,10));second.advance(15_000);second.upstream.message(quote(1,'late-proposal',1));
 assert.equal(second.browser.sent.length,0,'late proposal response is not exposed or cached');
 const third=harness();third.browser.message(proposal(1,10));third.upstream.message(quote(1,'bridge-expiry',1));
 third.advance(60_000);third.browser.message({buy:'bridge-expiry',price:1,req_id:2});
 assert.equal(third.upstream.sent.length,1,'quote older than bridge freshness limit is rejected');
}

// Unknown commands, malformed JSON, binary frames and oversized frames fail closed or are rejected.
for(const [frame,binary,closed] of [
 ['{invalid',false,false],['x'.repeat(17_000),false,true],[{ping:1},true,true]
]){
 const h=harness();h.browser.message(frame,binary);assert.equal(h.browser.closed,closed);
 if(!closed)assert.equal(h.browser.sent[0].error.code,'RequestRejected');
 assert.equal(h.upstream.sent.length,0);
}
for(const secret of [
 {access_token:'private'},{echo_req:{authorization:'Bearer private'}},{data:{otp:'private'}},
 {text:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=private'}
]){
 const h=harness();h.upstream.message(secret);assert.equal(h.browser.sent.length,0);assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);
}
{
 const h=harness();h.upstream.message('x'.repeat(270_000));assert.equal(h.browser.closed,true);assert.equal(h.browser.sent.length,0);
}
{
 const h=harness();h.upstream.message({tick:{quote:1}},true);assert.equal(h.browser.closed,true);assert.equal(h.browser.sent.length,0);
}
{
 const h=harness();h.upstream.bufferedAmount=1_048_577;h.browser.message({ping:1});assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,0);
}

// Per-connection request, quote-cache, pending-request and buy limits are enforced.
{
 const h=harness();for(let i=0;i<300;i++)h.browser.message({ping:1});
 assert.equal(h.upstream.sent.length,300);h.browser.message({ping:1});assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,300);
}
{
 const h=harness();for(let i=1;i<=128;i++)h.browser.message(proposal(i,10));
 h.browser.message(proposal(129,10));assert.equal(h.upstream.sent.length,128);assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');
}
{
 const h=harness();for(let i=1;i<=129;i++){h.browser.message(proposal(i,10));h.upstream.message(quote(i,`cache-${i}`,1));}
 h.browser.message({buy:'cache-1',price:1,req_id:200});assert.equal(h.upstream.sent.length,129,'oldest quote is evicted at the fixed cache bound');
 h.browser.message({buy:'cache-129',price:1,req_id:201});assert.equal(h.upstream.sent.length,130,'newest quote remains usable');
}
{
 const h=harness();h.browser.message(proposal(1,10));h.upstream.message(quote(1,'duplicate-id',1));
 h.browser.message(proposal(2,10));h.upstream.message(quote(2,'duplicate-id',1));
 assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected','duplicate quote IDs are not refreshed');
 h.browser.message({buy:'duplicate-id',price:1,req_id:3});assert.equal(h.upstream.sent.at(-1).buy,'duplicate-id');
}
{
 const h=harness();for(let i=1;i<=21;i++){
  h.browser.message(proposal(i,10));h.upstream.message(quote(i,`quote-${i}`,1));
  h.browser.message({buy:`quote-${i}`,price:1,req_id:100+i});
 }
 assert.equal(h.upstream.sent.filter(x=>x.buy).length,20);assert.equal(h.browser.closed,true);
}
{
 const h=harness();h.advance(60_000);h.browser.message({ping:1});assert.equal(h.upstream.sent.length,1);assert.equal(h.browser.closed,false);
}
{
 const h=harness();h.advance(-1);h.browser.message({ping:1});assert.equal(h.browser.closed,true);assert.equal(h.upstream.sent.length,0);
}
{
 const h=harness();h.revoke();h.tick();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);h.browser.message({ping:1});assert.equal(h.upstream.sent.length,0);
}
{
 const h=harness();h.revoke();h.upstream.message({tick:{quote:1}});assert.equal(h.browser.sent.length,0);assert.equal(h.browser.closed,true);
}
{
 const h=harness();for(const socket of [h.browser,h.upstream])socket.close();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);
}
assert.throws(()=>createTradingBridge({browser:new Socket(),upstream:new Socket(),session:'session',manager:{getSession:()=>({})}}),'account currency is mandatory');
assert.throws(()=>createTradingBridge({browser:new Socket(),upstream:new Socket(),session:'session',manager:{getSession:()=>null},currency:'USD'}));
assert.throws(()=>createTradingBridge({browser:new Socket(),upstream:new Socket(),session:'session',manager:{getSession:()=>({})},currency:'USD',now:()=>-1}));
console.log('OAuth trading bridge checks passed');
