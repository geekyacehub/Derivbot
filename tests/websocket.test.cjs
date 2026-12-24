'use strict';
// Mock-transport integration tests exercise the actual socket event handlers.
// They do not connect to Deriv and cannot establish API compatibility.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const appSource = fs.readFileSync('app.js', 'utf8');
const source = appSource.replace('const REAL_DATA_ONLY=true;', 'const REAL_DATA_ONLY=false;');
function harness(store=new Map(), tabStore=new Map(), productionMode=false){
  const elements=new Map(), sockets=[];
  function el(id){
    if(!elements.has(id)) elements.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},classList:{add(){},remove(){}},appendChild(){}});
    return elements.get(id);
  }
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  class FakeWebSocket {
    constructor(url){this.url=url;this.readyState=0;this.sent=[];sockets.push(this);}
    send(msg){if(this.readyState!==1) throw Error('closed');this.sent.push(JSON.parse(msg));}
    open(){this.readyState=1;this.onopen?.();}
    message(msg){this.onmessage?.({data:JSON.stringify(msg)});}
    close(){this.readyState=3;this.onclose?.({code:1000,reason:''});}
  }
  const sessionStorage={getItem:k=>tabStore.get(k)??null,setItem:(k,v)=>tabStore.set(k,String(v)),removeItem:k=>tabStore.delete(k)};
  const ctx=vm.createContext({console,URL,URLSearchParams,location:{origin:'https://example.test',pathname:'/app'},WebSocket:FakeWebSocket,localStorage,sessionStorage,document:{getElementById:el,createElement(){return el('created')},addEventListener(){}},window:{confirm:()=>true},setTimeout(){return 1},clearTimeout(){}});
  vm.runInContext(productionMode?appSource:source,ctx);
  const run=code=>vm.runInContext(code,ctx);
  // Rendering is not under test; keep the real transport and order handlers.
  run('onTick=()=>{}; initMock()');
  const controls={autoStake:'1',autoMaxTrades:'3',autoTP:'10',autoSL:'10',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'};
  for(const [id,value] of Object.entries(controls)) el(id).value=value;
  return {ctx,run,el,sockets,store};
}
function authenticateLegacy(h,isVirtual=1){
  h.run("tryConnect('demo-token')");
  const ws=h.sockets.at(-1); ws.open();
  assert.ok(ws.sent.some(r=>r.authorize==='demo-token' && r.req_id===3));
  ws.message({req_id:3,authorize:{loginid:isVirtual?'VRTC123':'CR123',is_virtual:isVirtual,balance:10000,currency:'USD'}});
  return ws;
}
// The window every bot fixture starts from carries a real, countable bias: the
// automatic path refuses a contract whose held ticks do not support it, and a
// uniform 0-9 cycle is exactly the case it refuses.
function feed(ws){for(let i=0;i<100;i++) ws.message({tick:{symbol:'R_75',quote:100+(i%10<9?0.09:0.02),pip_size:2}});}
// Exercise the unmodified production data-mode build through a verified Real
// authorization, fresh quote, confirmation, write-ahead marker, buy and settlement.
// The fake WebSocket prevents all external network or broker activity.
{
  const h=harness(new Map(),new Map(),true), ws=authenticateLegacy(h,0);
  assert.equal(h.run('REAL_DATA_ONLY'),true);
  assert.equal(h.run('S.isDemo'),false);
  assert.equal(h.run('verifiedRealConnection.accountId'),'CR123');
  h.run("S.activeMarkets=['R_75']; S.selected='R_75'");
  for(const [id,value] of Object.entries({contractType:'DIGITEVEN',barrier:'5',stake:'1',duration:'5'})) h.el(id).value=value;
  let confirmation=''; h.ctx.window.confirm=message=>{confirmation=message;return true;};
  h.run('buyContract()');
  const proposal=ws.sent.find(x=>x.proposal); assert.ok(proposal);
  assert.equal(proposal.underlying_symbol,'R_75');
  let markerPresentBeforeBuy=false;
  const send=ws.send.bind(ws);
  ws.send=message=>{
    const request=JSON.parse(message);
    if(request.buy){
      const raw=h.store.get('dbx_uncertain_order');
      markerPresentBeforeBuy=!!raw && JSON.parse(raw).accountId==='CR123';
    }
    send(message);
  };
  ws.message({req_id:proposal.req_id,proposal:{id:'real-manual-quote',ask_price:1,payout:1.95}});
  assert.match(confirmation,/ACCOUNT TRADE \(REAL\)/);
  const buy=ws.sent.find(x=>x.buy); assert.ok(buy);
  assert.equal(buy.buy,'real-manual-quote');
  assert.equal(buy.price,1);
  assert.equal(markerPresentBeforeBuy,true,'the uncertain-order marker must be saved before the purchase request');
  ws.message({req_id:buy.req_id,buy:{contract_id:654321}});
  assert.equal(h.run('S.uncertainOrder'),null);
  assert.equal(h.run('S.accountContracts[0].status'),'OPEN');
  ws.message({proposal_open_contract:{contract_id:654321,is_sold:1,profit:.95}});
  assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');
  assert.equal(h.run('S.accountContracts[0].profit'),.95);
  assert.equal(h.run('S.openContracts.length'),0,'the Real order must not enter the simulator');
}
// Declining a Real quote is not an order and never writes an uncertain-buy marker.
{
  const h=harness(new Map(),new Map(),true), ws=authenticateLegacy(h,0);
  h.run("S.activeMarkets=['R_75']; S.selected='R_75'");
  for(const [id,value] of Object.entries({contractType:'CALL',barrier:'5',stake:'1',duration:'5'})) h.el(id).value=value;
  h.ctx.window.confirm=()=>false;
  h.run('buyContract()'); const proposal=ws.sent.find(x=>x.proposal); assert.ok(proposal);
  ws.message({req_id:proposal.req_id,proposal:{id:'declined-real-quote',ask_price:1,payout:1.95}});
  assert.equal(ws.sent.some(x=>x.buy),false);
  assert.equal(h.run('S.manualOrder'),null);
  assert.equal(h.run('S.uncertainOrder'),null);
}
{
  const h=harness(), ws=authenticateLegacy(h);
  assert.equal(h.run('S.connected'),true);
  assert.equal(h.run('S.feed'),'deriv');
  assert.equal(ws.sent.filter(r=>r.ticks).length,h.run('SYMBOLS.length'));
  ws.message({req_id:3,authorize:{loginid:'VRTC123',is_virtual:1,balance:10000,currency:'USD'}});
  assert.equal(ws.sent.filter(r=>r.ticks).length,h.run('SYMBOLS.length'),'duplicate authorization must not resubscribe');
  feed(ws);
  h.run('startAutoTrader(); autoTick()');
  const proposal=ws.sent.at(-1);
  assert.equal(proposal.proposal,1);
  ws.message({req_id:proposal.req_id,proposal:{id:'proposal-a',ask_price:1,payout:1.95}});
  const buy=ws.sent.at(-1); assert.equal(buy.buy,'proposal-a');
  ws.message({req_id:buy.req_id,buy:{contract_id:456}});
  assert.equal(h.run('S.auto.trades'),1);
  assert.equal(ws.sent.at(-1).proposal_open_contract,1);
  ws.message({proposal_open_contract:{contract_id:456,is_sold:1,profit:.95},subscription:{id:'subscription-a'}});
  assert.equal(h.run('S.auto.wins'),1);
  assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');
  assert.match(h.el('autoLog').innerHTML,/✅ WIN R_75 DIGIT(ODD|EVEN) · 5 ticks · contract 456 — USD \+0\.95/,'the settlement names the contract it settled, not only its type');
  assert.equal(ws.sent.at(-1).forget,'subscription-a');
  ws.close();
  assert.equal(h.run('S.auto.running'),false);
  assert.equal(h.run('S.feed'),'simulation');
  const sentAfterClose=ws.sent.length;
  ws.message({req_id:3,authorize:{loginid:'VRTC123',is_virtual:1,balance:10000,currency:'USD'}});
  assert.equal(ws.sent.length,sentAfterClose,'closed sockets must not be able to reauthorize');
  assert.equal(h.run('S.connected'),false);
}
{
  const h=harness(), ws=authenticateLegacy(h); feed(ws);
  h.run('startAutoTrader(); autoTick()'); const proposal=ws.sent.at(-1);
  ws.message({req_id:proposal.req_id,proposal:{id:'proposal-b',ask_price:1,payout:1.95}});
  assert.equal(ws.sent.at(-1).buy,'proposal-b');
  ws.close();
  assert.equal(h.run('S.auto.running'),false);
  assert.ok(h.run('S.uncertainOrder'));
  const reloaded=harness(h.store);
  assert.ok(reloaded.run('S.uncertainOrder'),'unknown purchase must survive reload');
  const newWs=authenticateLegacy(reloaded); feed(newWs);
  reloaded.run('startAutoTrader()');
  assert.equal(reloaded.run('S.auto.running'),false,'unknown order must block a restarted bot');
}
{
  const h=harness();
  h.run("openNewDerivWS('wss://api.derivws.com/trading/v1/options/ws/demo?otp=test',{account_id:'VRTC999',account_type:'demo',balance:5000,currency:'USD'})");
  const ws=h.sockets.at(-1);ws.open();
  assert.equal(h.run('S.connected'),true);
  assert.equal(h.run('S.isDemo'),true);
  feed(ws);h.run('startAutoTrader(); autoTick()');
  const proposal=ws.sent.at(-1);
  ws.message({req_id:proposal.req_id,error:{message:'Rejected'}});
  assert.equal(h.run('S.auto.running'),false,'proposal errors must stop the bot');
  assert.equal(h.run('S.uncertainOrder'),null);
}
// A correlated buy error is not proof that the broker did not execute the purchase.
for(const mode of ['manual','auto']){
  const h=harness(), ws=authenticateLegacy(h); feed(ws);
  if(mode==='auto') h.run('startAutoTrader(); autoTick()');
  else { for(const [id,value] of Object.entries({contractType:'DIGITEVEN',barrier:'5',stake:'1',duration:'5'})) h.el(id).value=value; h.run('buyContract()'); }
  const proposal=ws.sent.at(-1); assert.equal(proposal.proposal,1);
  ws.message({req_id:proposal.req_id,proposal:{id:'quote-error',ask_price:1,payout:1.95}});
  const buy=ws.sent.at(-1); assert.equal(buy.buy,'quote-error');
  ws.message({req_id:buy.req_id,error:{code:'InternalServerError',message:'unknown'}});
  assert.ok(h.run('S.uncertainOrder'),mode+' error must preserve uncertain marker');
  assert.ok(JSON.parse(h.store.get('dbx_uncertain_order')));
  assert.equal(h.run('S.manualOrder'),null);
  if(mode==='auto') assert.equal(h.run('S.auto.running'),false);
  ws.message({req_id:buy.req_id,buy:{contract_id:99}});
  assert.ok(h.run('S.uncertainOrder'),'late buy response cannot silently resolve uncertainty');
  const reloaded=harness(h.store); assert.ok(reloaded.run('S.uncertainOrder'),'marker survives reload');
  const before=ws.sent.length; h.run('buyContract()'); assert.equal(ws.sent.length,before,'uncertain buy blocks another order');
}
{
  const h=harness(), ws=authenticateLegacy(h,0);feed(ws);
  h.run('startAutoTrader()');
  assert.equal(h.run('S.auto.running'),true,'verified real session starts only after confirmation');
  assert.equal(h.run('S.auto.confirmedReal'),true);
  h.run('autoTick()'); const quote=ws.sent.at(-1); assert.equal(quote.proposal,1);
  ws.message({req_id:quote.req_id,proposal:{id:'real-mock',ask_price:1,payout:1.95}});
  assert.equal(ws.sent.at(-1).buy,'real-mock','mock buy uses the verified account socket');
  h.run('switchAccountMode("demo")'); assert.equal(h.run('S.auto.running'),false);
  assert.ok(h.run('S.uncertainOrder'),'switch after submitted buy preserves uncertain order');
  assert.equal(h.run("isTrustedDerivSocketURL('wss://api.derivws.com/path?otp=x')"),true);
  assert.equal(h.run("isTrustedDerivSocketURL('wss://derivws.com.evil.example/path')"),false);
  assert.equal(h.run("isTrustedDerivSocketURL('ws://api.derivws.com/path')"),false);
  assert.equal(h.run("isTrustedDerivSocketURL('wss://user:pass@api.derivws.com/path')"),false);
  assert.throws(()=>h.run("openNewDerivWS('wss://evil.example/path',{account_type:'demo'})"),/Untrusted/);
  assert.equal(ws.readyState,3,'switch closed the original real account socket');
}
// Declined consent and changed account identity cannot produce a buy.
{
 const h=harness(), ws=authenticateLegacy(h,0); feed(ws);
 h.ctx.window.confirm=()=>false; h.run('startAutoTrader(); autoTick()');
 assert.equal(h.run('S.auto.running'),false); assert.equal(ws.sent.some(x=>x.buy||x.proposal),false);
 h.ctx.window.confirm=()=>true; h.run('startAutoTrader(); autoTick()'); const quote=ws.sent.at(-1);
 h.run("S.accountId='CR_CHANGED'"); ws.message({req_id:quote.req_id,proposal:{id:'stale',ask_price:1,payout:2}});
 assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const h=harness(), ws=authenticateLegacy(h,0);feed(ws);
 h.run('startAutoTrader(); autoTick()');const quote=ws.sent.at(-1);
 h.run('verifiedRealConnection=null');ws.message({req_id:quote.req_id,proposal:{id:'stale',ask_price:1,payout:2}});
 assert.equal(ws.sent.some(x=>x.buy),false);
 assert.equal(h.run("isVerifiedRealAccount({account_type:'demo',is_virtual:0})"),false);
 assert.equal(h.run("isVerifiedRealAccount({})"),false);
 assert.equal(h.run("isVerifiedRealAccount({account_type:'real',is_virtual:1})"),false);
}
// A simulated purchase is recorded with the same contract terms and a labelled
// amount, so the line describes the contract the tracker is holding.
{
 const h=harness();
 h.run("S.balance=1000; S.feed='mock'; S.activeMarkets=['R_75']; S.selected='R_75'; S.ticks.R_75=Array.from({length:60},(_,i)=>100+((i%10)/100)); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader()");
 assert.equal(h.run('S.auto.mode'),'simulation');
 h.run('autoTick()');
 const log=h.el('autoLog').innerHTML, contract=h.run('S.openContracts[0]');
 assert.equal(h.run('S.openContracts.length'),1);
 assert.match(log,new RegExp(`▶ BUY R_75 ${contract.type} · ${contract.dur} ticks · USD 1\\.00`),'the simulated purchase line names the contract and its currency');
 assert.doesNotMatch(log,/▶ BUY[^<]*\$\d/,'no bare dollar amount in the purchase line');
 h.run('S.tickCounts.R_75=60; S.ticks.R_75.push(100.05); settleMock()');
 const settled=h.el('autoLog').innerHTML;
 assert.match(settled,new RegExp(`✅ WIN R_75 ${contract.type} · ${contract.dur} ticks — `),'the simulated settlement names the contract it settled');
 assert.doesNotMatch(settled,/WIN[^<]*contract AUTO-/,'a simulated contract has no broker ID to name');
}
console.log('Mock WebSocket integration checks passed');
// REST responses can arrive after disconnect. They must not initiate an OTP or socket.
(async()=>{
  const h=harness(); h.el('appIdInput').value='1089'; h.el('tokenInput').value='demo-token';
  let resolveAccountJSON, fetchCalls=0, jsonStarted;
  const jsonStartedPromise=new Promise(resolve=>{jsonStarted=resolve});
  h.ctx.fetch=async()=>{fetchCalls++;return {ok:true,json:()=>{jsonStarted();return new Promise(resolve=>{resolveAccountJSON=resolve})}}};
  const connecting=h.run('connectDeriv()');
  await jsonStartedPromise;
  h.run('disconnectDeriv()');
  resolveAccountJSON({data:[{account_id:'VRTC111',account_type:'demo',is_virtual:1}]});
  await connecting;
  assert.equal(fetchCalls,1,'a cancelled account lookup must not request an OTP');
  assert.equal(h.sockets.length,0);
  const h2=harness();h2.el('appIdInput').value='1089';h2.el('tokenInput').value='demo-token';
  let otpCalls=0;
  h2.ctx.fetch=async url=>{if(url.includes('/otp')) otpCalls++;return {ok:true,json:async()=>({data:[{account_id:'CR1',account_type:'demo',is_virtual:0}]})}};
  await h2.run('connectDeriv()');
  assert.equal(otpCalls,0,'conflicting account metadata must not select an account');
  assert.equal(h2.sockets.length,0);
  const h3=harness();h3.el('appIdInput').value='1089';h3.el('tokenInput').value='demo-token';
  let resolveOtp, otpJSONStarted;
  const otpStarted=new Promise(resolve=>{otpJSONStarted=resolve});
  h3.ctx.fetch=async url=>url.includes('/otp')
    ? {ok:true,json:()=>{otpJSONStarted();return new Promise(resolve=>{resolveOtp=resolve})}}
    : {ok:true,json:async()=>({data:[{account_id:'VRTC222',account_type:'demo',is_virtual:1}]})};
  const pending=h3.run('connectDeriv()');
  await otpStarted;
  h3.run('disconnectDeriv()');
  resolveOtp({url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=test'});
  await pending;
  assert.equal(h3.sockets.length,0,'cancelled OTP responses must not open a socket');
  const h4=harness();h4.el('appIdInput').value='1089';h4.el('tokenInput').value='demo-token';
  let release, calls=0;
  h4.ctx.fetch=()=>{calls++;return new Promise(resolve=>{release=resolve})};
  const first=h4.run('connectDeriv()');
  await h4.run('connectDeriv()');
  assert.equal(calls,1,'overlapping attempts must be rejected');
  assert.equal(h4.el('connectBtn').disabled,true);
  h4.run('disconnectDeriv()');
  assert.equal(h4.el('connectBtn').disabled,false);
  release({ok:false,status:503});await first;
  assert.equal(h4.sockets.length,0,'cancelled connection must not open fallback');
  // A reload in the same tab restores the opt-in token and makes a fresh connection.
  const sharedTab=new Map(), sharedLocal=new Map();
  const original=harness(sharedLocal,sharedTab);
  original.el('rememberTab').checked=true;
  original.run("S.token='refresh-secret'; openNewDerivWS('wss://api.derivws.com/ws?otp=test',{account_id:'VRTC1',account_type:'demo',balance:1000,currency:'USD'})");
  original.sockets[0].open();
  assert.ok(sharedTab.has('dbx_tab_connection'));
  const refreshed=harness(sharedLocal,sharedTab);
  refreshed.el('appIdInput').value='1089';
  refreshed.ctx.fetch=async url=>url.includes('/otp')?{ok:true,json:async()=>({url:'wss://api.derivws.com/ws?otp=fresh'})}:{ok:true,json:async()=>({data:[{account_id:'VRTC1',account_type:'demo',is_virtual:1,balance:1000,currency:'USD'}]})};
  refreshed.run('restoreTabConnection()');
  assert.equal(refreshed.el('rememberTab').checked,true);
  await refreshed.run('connectDeriv()');
  assert.equal(refreshed.sockets.length,1);
  refreshed.sockets[0].open();
  assert.equal(refreshed.run('S.connected'),true);
  assert.equal(sharedLocal.has('dbx_token'),false);
  refreshed.run('disconnectDeriv()');
  assert.equal(sharedTab.has('dbx_tab_connection'),false);
  console.log('Async connection cancellation checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
// Malformed App IDs cannot trigger a credentialed manual connection, and browser-token OAuth is removed.
(async()=>{
 for(const bad of ['123&redirect_uri=https://evil.invalid','1\nX-Foo: a','-1','bad id','a&b']){
  const h=harness(),ws=authenticateLegacy(h);let calls=0;h.ctx.fetch=async()=>{calls++;return {ok:false}};h.el('appIdInput').value=bad;h.el('tokenInput').value='input-secret';const sent=ws.sent.length;
  await h.run('connectDeriv()');assert.equal(calls,0,bad);assert.equal(ws.readyState,1,'invalid input must not disconnect an existing account');assert.equal(h.run('S.connected'),true);assert.equal(ws.sent.length,sent);assert.equal(h.el('tokenInput').value,'input-secret');assert.match(h.el('toast').textContent,/valid Deriv App ID/);
 }
 for(const legacyOnly of ['0','000','1'.repeat(21)]){
  const x=harness();assert.equal(x.run(`validDerivAppId('${legacyOnly}')`),false);
 }
 const h=harness();assert.equal(h.run("validDerivAppId('123456')"),true);
 assert.equal(h.run('derivOAuthRedirectURI()'),'https://oauth.derivbot.geekyacedigitalhub.com/auth/callback');
 assert.doesNotMatch(appSource,/function derivOAuthURL|response_type:'token'/,'main-site OAuth must not launch an implicit browser-token flow');
})().catch(err=>{console.error(err);process.exitCode=1});
// Alphanumeric configured App IDs remain separate for the legacy manual-token connection.
(async()=>{
 const h=harness(); h.el('appIdInput').value='exampleApp123';h.el('tokenInput').value='mock-token';const requests=[];
 h.ctx.fetch=async (url,options)=>{requests.push({url,headers:options.headers});return url.includes('/otp')?{ok:true,json:async()=>({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock'}})}:{ok:true,json:async()=>({data:[{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000}]})}};
 await h.run('connectDeriv()');assert.equal(requests.length,2);assert.equal(requests[0].headers['Deriv-App-ID'],'exampleApp123');assert.equal(requests[1].headers['Deriv-App-ID'],'exampleApp123');assert.equal(h.sockets.length,1);assert.equal(h.run('S.appId'),'exampleApp123');assert.equal(h.el('tokenInput').value,'');assert.equal(h.run('derivOAuthRedirectURI()'),'https://oauth.derivbot.geekyacedigitalhub.com/auth/callback');
 for(const fail of ['http','empty','network','otp']){
  const x=harness();x.el('appIdInput').value='exampleApp123';x.el('tokenInput').value='mock-token';x.ctx.fetch=async url=>{if(fail==='network')throw Error('network');if(fail==='http')return {ok:false,status:401};if(fail==='empty')return {ok:true,json:async()=>({data:[]})};return url.includes('/otp')?{ok:false,status:403}:{ok:true,json:async()=>({data:[{account_id:'VRTC1',account_type:'demo',currency:'USD'}]})}};
  await x.run('connectDeriv()');assert.equal(x.sockets.length,0,fail);assert.equal(x.el('connectBtn').disabled,false,fail);assert.equal(x.run('S.connected'),false,fail);
 }
 for(const bad of ['bad\nInjected','bad&query','-bad','bad space','a'.repeat(65)]){const x=harness();let calls=0;x.el('appIdInput').value=bad;x.el('tokenInput').value='mock-token';x.ctx.fetch=async()=>{calls++};await x.run('connectDeriv()');assert.equal(calls,0,bad);assert.equal(x.sockets.length,0);}
})().catch(err=>{console.error(err);process.exitCode=1});
