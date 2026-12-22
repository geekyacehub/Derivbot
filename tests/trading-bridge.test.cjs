'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {EventEmitter}=require('node:events');
const {createTradingBridge,validRequest,containsSensitive}=require('../server/trading-bridge.cjs');

class Socket extends EventEmitter{
 constructor(){super();this.readyState=1;this.sent=[];this.bufferedAmount=0;this.closed=false;}
 send(value){this.sent.push(JSON.parse(value));}
 terminate(){if(this.closed)return;this.closed=true;this.readyState=3;this.emit('close');}
 close(){this.terminate();}
 message(value,binary=false){this.emit('message',typeof value==='string'?value:JSON.stringify(value),binary);}
}
function fakeOrderStore({used=0}={}){
 const orders=new Map(),daily=new Map();let initialUsed=used,failSubmit=false;
 const active=accountId=>[...orders.values()].find(order=>order.accountId===accountId&&['prepared','submitting','uncertain','open'].includes(order.state));
 const riskStatus=({accountId,currency})=>{const spent=daily.has(accountId)?daily.get(accountId):initialUsed;return {currency,maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(spent),dailyRemaining:String(Math.max(0,5-spent)),unit:'account-currency gross stake at risk'};};
 const clone=value=>value?{...value}:null;
 return {
  async prepare(input){
   if(input.requestedAmount>1||input.askPrice>1)return {ok:false,error:'order-limit'};
   if(active(input.accountId))return {ok:false,error:'active-order',active:{state:active(input.accountId).state}};
   const spent=daily.has(input.accountId)?daily.get(input.accountId):initialUsed;
   if(spent+input.askPrice>5)return {ok:false,error:'daily-loss-limit',risk:riskStatus({accountId:input.accountId,currency:input.currency})};
   const order={...input,orderId:crypto.randomUUID(),state:'prepared',contractId:null,settledAt:null};
   orders.set(order.orderId,order);daily.set(input.accountId,spent+input.askPrice);
   return {ok:true,replayed:false,order:clone(order),risk:riskStatus({accountId:input.accountId,currency:input.currency})};
  },
  async markSubmitting(order){const row=orders.get(order.orderId);if(!row||row.state!=='prepared'||failSubmit)return {ok:false,error:failSubmit?'quote-expired':undefined};row.state='submitting';return {ok:true,replayed:false,order:clone(row)};},
  async cancelBeforeSend(order){const row=orders.get(order.orderId);if(!row||row.state!=='prepared')return {ok:false};row.state='cancelled';const spent=daily.has(row.accountId)?daily.get(row.accountId):initialUsed;daily.set(row.accountId,Math.max(0,spent-row.askPrice));return {ok:true,order:clone(row)};},
  async markUncertain(order){const row=orders.get(order.orderId);if(!row||row.state!=='submitting')return {ok:false};row.state='uncertain';return {ok:true,order:clone(row)};},
  async markAccepted({accountId,orderId,contractId}){const row=orders.get(orderId);if(!row||row.accountId!==accountId||!['submitting','uncertain'].includes(row.state))return {ok:false};row.state='open';row.contractId=contractId;return {ok:true,order:clone(row)};},
  async markSettled({accountId,orderId,contractId}){const row=orders.get(orderId);if(!row||row.accountId!==accountId||row.state!=='open'||row.contractId!==contractId)return {ok:false};row.state='settled';row.settledAt=new Date();return {ok:true,order:clone(row)};},
  async blocking(accountId){return clone(active(accountId));},
  async riskStatus(input){return riskStatus(input);},
  failSubmit(){failSubmit=true;},
  _orders:orders
 };
}
function harness({dailyUsed=0}={}){
 const browser=new Socket(),upstream=new Socket();let live=true,now=100_000,scheduled,cleared=false;
 const manager={getSession:id=>live&&id==='session'?{expires:now+60_000}:null};
 const orderStore=fakeOrderStore({used:dailyUsed}),closes=[];
 const bridge=createTradingBridge({browser,upstream,session:'session',manager,accountId:'VRTC123',mode:'demo',currency:'USD',orderStore,now:()=>now,interval:fn=>{scheduled=fn;return 4},clear:()=>{cleared=true;},reportClose:reason=>closes.push(reason)});
 return {browser,upstream,bridge,orderStore,closes,revoke:()=>{live=false;},advance:n=>{now+=n;},tick:()=>scheduled(),get cleared(){return cleared;}};
}
const proposal=(req_id,amount=1)=>({proposal:1,amount,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id});
const quote=(req_id,id,ask_price,date_expiry)=>({req_id,proposal:{id,ask_price,payout:2,date_expiry}});
const proposalEcho=(req_id,amount)=>({proposal:1,req_id,amount,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5'});
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
const sentMessage=(socket,predicate)=>socket.sent.find(predicate);

// The allowlist matches account data, market, contract, quote and buy requests.
{
 const valid=[
  {active_symbols:'brief',req_id:1},{time:1,req_id:2},{ticks:'R_75',subscribe:1,req_id:3},
  {contracts_for:'R_75',req_id:4},{balance:1,subscribe:1,req_id:5},{balance:1,req_id:6},
  {portfolio:1,req_id:7},{statement:1,limit:100,offset:0,date_from:1,date_to:2,req_id:8},
  proposal(9),{proposal_open_contract:1,contract_id:42,subscribe:1,req_id:10},
  {proposal_open_contract:1,contract_id:42},{forget:'subscription-1',req_id:11},{ping:1}
 ];
 for(const request of valid)assert.equal(validRequest(request,{currency:'USD',quotes:new Map(),now:100_000}),true,JSON.stringify(request));
 const quotes=new Map([['q-1',{askPrice:0.75,createdAt:100_000,expiresAt:160_000}]]);
 assert.equal(validRequest({buy:'q-1',price:0.75,req_id:12},{currency:'USD',quotes,now:100_000}),true);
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
])assert.equal(validRequest(bad,{currency:'USD',quotes:new Map(),now:100_000}),false,JSON.stringify(bad));
assert.equal(validRequest(proposal(1),{currency:'EUR',quotes:new Map(),now:100_000}),false,'quote currency is bound to the session account');
assert.equal(validRequest(proposal(1),{quotes:new Map(),now:100_000}),false,'account currency is mandatory');
assert.equal(validRequest({buy:42,price:1,req_id:1},{currency:'USD',quotes:new Map([['42',{askPrice:1,createdAt:100_000,expiresAt:160_000}]]),now:100_000}),false,'proposal IDs must use the UI-compatible string form');
assert.equal(containsSensitive({access_token:'private'}),true);
assert.equal(containsSensitive({text:'wss://api.derivws.com/trading?otp=private'}),true);
assert.equal(containsSensitive({tick:{symbol:'R_75',quote:123.45}}),false);

(async()=>{
 // Requests are forwarded only after validation; authorization is never relayed.
 {
  const h=harness();h.browser.message({active_symbols:'brief',req_id:1});await flush();
  assert.deepEqual(h.upstream.sent[0],{active_symbols:'brief',req_id:1});
  h.browser.message({authorize:'private-token',req_id:2});h.browser.message({sell:99,price:1,req_id:3});await flush();
  assert.deepEqual(h.browser.sent.slice(-2).map(x=>x.error.code),['RequestRejected','RequestRejected']);
  h.upstream.message({msg_type:'authorize',authorize:{loginid:'VRTC123',currency:'USD',balance:100}});await flush();
  assert.equal(h.browser.sent.filter(x=>x.msg_type==='authorize').length,0);
  h.upstream.message({req_id:1,error:{code:'PrivateCode',message:'private provider detail'}});await flush();
  assert.deepEqual(h.browser.sent.at(-1),{req_id:1,error:{code:'BrokerError'}});
  h.bridge.close();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);assert.equal(h.cleared,true);
 }

 // A valid one-use proposal is durably reserved and submitted before the buy is forwarded.
 {
  const h=harness();
  h.browser.message(proposal(10,1));await flush();h.upstream.message(quote(10,'fresh-quote',0.75,160));await flush();
  assert.equal(h.browser.sent.at(-1).proposal.id,'fresh-quote');
  h.browser.message({buy:'fresh-quote',price:0.75,req_id:11});await flush();
  const buyRequest=h.upstream.sent.find(message=>message.buy==='fresh-quote');assert.ok(buyRequest);
  const row=[...h.orderStore._orders.values()][0];assert.equal(row.state,'submitting');
  h.upstream.message({msg_type:'buy',req_id:11,buy:{contract_id:12345}});await flush();
  assert.equal(row.state,'open');
  assert.equal(sentMessage(h.upstream,m=>m.proposal_open_contract)?.contract_id,12345,'the server independently subscribes for settlement');
  const openStatus=h.browser.sent.findLast(message=>message.type==='risk');
  assert.deepEqual(openStatus.activeOrder,{state:'open',contractId:'12345'},'the UI is told which order blocks new purchases');
  h.upstream.message({msg_type:'proposal_open_contract',proposal_open_contract:{contract_id:12345,is_sold:1,status:'won'}});await flush();
  assert.equal(row.state,'settled','trusted broker settlement releases the active-order lock');
  assert.equal(h.browser.sent.findLast(message=>message.type==='risk').activeOrder,null,'settlement clears the blocking-order warning');
  assert.ok(h.browser.sent.some(message=>message.buy?.contract_id===12345));
  h.browser.message({buy:'fresh-quote',price:0.75,req_id:12});await flush();
  assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected','quotes are single-use');
  h.bridge.close();
 }

 // Risk is server-enforced, independent of browser limits.
 {
  const tooLarge=harness();tooLarge.browser.message(proposal(1,2));await flush();tooLarge.upstream.message(quote(1,'large-quote',0.75,160));await flush();
  tooLarge.browser.message({buy:'large-quote',price:0.75,req_id:2});await flush();
  assert.equal(tooLarge.upstream.sent.some(message=>message.buy),false,'requested stake above 1.00 is never sent to Deriv');
  assert.equal(tooLarge.browser.sent.at(-1).error.code,'RiskLimitExceeded');tooLarge.bridge.close();

  const daily=harness({dailyUsed:4.75});daily.browser.message(proposal(1,1));await flush();daily.upstream.message(quote(1,'daily-quote',0.5,160));await flush();
  daily.browser.message({buy:'daily-quote',price:0.5,req_id:2});await flush();
  assert.equal(daily.upstream.sent.some(message=>message.buy),false,'gross stake at risk cannot exceed the $5.00 server-side daily budget');
  assert.equal(daily.browser.sent.findLast(message=>message.error)?.error.code,'RiskLimitExceeded');daily.bridge.close();
 }

 // A reserved order that cannot reach the submission barrier is cancelled and
 // the released exposure is reported, so the UI's remaining figure stays true.
 {
  const h=harness();h.orderStore.failSubmit();
  h.browser.message(proposal(20,1));await flush();h.upstream.message(quote(20,'cancelled-quote',0.5,160));await flush();
  h.browser.message({buy:'cancelled-quote',price:0.5,req_id:21});await flush();
  assert.equal(h.upstream.sent.some(message=>message.buy),false,'an unsubmittable reservation never reaches Deriv');
  assert.equal(h.browser.sent.findLast(message=>message.error)?.error.code,'RequestRejected');
  const status=h.browser.sent.findLast(message=>message.type==='risk');
  assert.equal(status.risk.dailyUsed,'0','a cancelled reservation no longer counts as used exposure');
  assert.equal(status.activeOrder,null);
  h.bridge.close();
 }

 // A closed socket reports one fixed reason, so an operator can tell a rate
 // limit from a session end or a peer disconnect.
 {
  const h=harness();h.revoke();h.tick();await flush();
  assert.deepEqual(h.closes,['session']);
  assert.equal(h.browser.closed,true);
 }
 {
  const h=harness();
  for(let i=0;i<301;i++)h.browser.message({ping:1});
  await flush();
  assert.deepEqual(h.closes,['client-rate'],'a client that exceeds the per-minute cap closes with a rate reason');
 }
 {
  const h=harness();h.upstream.terminate();await flush();
  assert.deepEqual(h.closes,['socket'],'a peer close is reported distinctly');
 }

 // Broker quote must match the fresh proposal and echoed terms.
 {
  const h=harness();h.upstream.message(quote(10,'unrequested',0.5,160));await flush();assert.equal(h.browser.sent.length,0);
  h.browser.message(proposal(10,1));await flush();h.browser.message(proposal(10,1));await flush();
  assert.equal(h.upstream.sent.filter(message=>message.proposal).length,1);
  assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');
  h.upstream.message(quote(10,'too-expensive',1.01,160));await flush();assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');
  h.browser.message(proposal(11,1));await flush();h.upstream.message({...quote(11,'wrong-echo',0.5,160),echo_req:proposalEcho(11,0.9)});await flush();
  assert.equal(h.browser.sent.at(-1).error.code,'RequestRejected');
  h.browser.message(proposal(12,1));await flush();h.upstream.message({...quote(12,'echoed-quote',0.5,160),echo_req:{...proposalEcho(12,1),symbol:'R_75'}});await flush();
  assert.equal(h.browser.sent.at(-1).proposal.id,'echoed-quote');h.bridge.close();
 }

 // Expiry, framing, credentials, backpressure, rates, and session revocation fail closed.
 {
  const expired=harness();expired.browser.message(proposal(1,1));await flush();expired.upstream.message(quote(1,'expired-quote',0.5,100));await flush();
  expired.advance(1);expired.browser.message({buy:'expired-quote',price:0.5,req_id:2});await flush();
  assert.equal(expired.upstream.sent.some(message=>message.buy),false);
  const stale=harness();stale.browser.message(proposal(1,1));await flush();stale.upstream.message(quote(1,'stale-quote',0.5));await flush();
  stale.advance(60_000);stale.browser.message({buy:'stale-quote',price:0.5,req_id:2});await flush();
  assert.equal(stale.upstream.sent.some(message=>message.buy),false);

  for(const frame of ['{invalid','x'.repeat(17_000)]){
   const h=harness();h.browser.message(frame);await flush();
   if(frame==='{invalid')assert.equal(h.browser.sent[0].error.code,'RequestRejected');else assert.equal(h.browser.closed,true);
  }
  for(const secret of [{access_token:'private'},{echo_req:{authorization:'Bearer private'}},{data:{otp:'private'}},{text:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=private'}]){
   const h=harness();h.upstream.message(secret);await flush();assert.equal(h.browser.closed,true);assert.equal(h.upstream.closed,true);
  }
  const binary=harness();binary.browser.message({ping:1},true);await flush();assert.equal(binary.browser.closed,true);
  const oversized=harness();oversized.upstream.message('x'.repeat(270_000));await flush();assert.equal(oversized.browser.closed,true);
  const backpressure=harness();backpressure.upstream.bufferedAmount=1_048_577;backpressure.browser.message({ping:1});await flush();assert.equal(backpressure.browser.closed,true);

  const limited=harness();for(let i=0;i<300;i++)limited.browser.message({ping:1});await flush();
  assert.equal(limited.upstream.sent.length,300);limited.browser.message({ping:1});await flush();assert.equal(limited.browser.closed,true);assert.equal(limited.upstream.sent.length,300);
  const pending=harness();for(let i=1;i<=128;i++)pending.browser.message(proposal(i,1));await flush();pending.browser.message(proposal(129,1));await flush();
  assert.equal(pending.upstream.sent.filter(message=>message.proposal).length,128);assert.equal(pending.browser.sent.at(-1).error.code,'RequestRejected');
  const cached=harness();for(let i=1;i<=129;i++){cached.browser.message(proposal(i,1));await flush();cached.upstream.message(quote(i,`cache-${i}`,0.5,160));await flush();}
  cached.browser.message({buy:'cache-1',price:0.5,req_id:200});await flush();assert.equal(cached.upstream.sent.some(message=>message.buy),false,'oldest quote is evicted at the fixed cache bound');
  cached.browser.message({buy:'cache-129',price:0.5,req_id:201});await flush();assert.equal(cached.upstream.sent.filter(message=>message.buy).length,1,'newest quote remains usable');cached.bridge.close();

  const revoked=harness();revoked.revoke();revoked.tick();assert.equal(revoked.browser.closed,true);assert.equal(revoked.upstream.closed,true);
 }
 assert.throws(()=>createTradingBridge({browser:new Socket(),upstream:new Socket(),session:'session',manager:{getSession:()=>({})},accountId:'VRTC123',mode:'demo',currency:'USD',orderStore:fakeOrderStore(),now:()=>-1}));
 console.log('OAuth trading bridge protocol, durable buy barrier, server risk and session checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
