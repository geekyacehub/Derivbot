'use strict';
// Deterministic mocked tests only; no live Deriv connection or purchase.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function harness(){
 const elements=new Map(),local=new Map(),tab=new Map(),timers=new Map(),sockets=[];let seq=0;
 const el=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(n){this.children.push(n)}});return elements.get(id)};
 const storage=m=>({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)});
 class WS{constructor(url){this.url=url;this.readyState=0;this.sent=[];sockets.push(this)}send(x){this.sent.push(JSON.parse(x))}open(){this.readyState=1;this.onopen?.()}close(){this.readyState=3;this.onclose?.({code:1006,reason:''})}message(d){this.onmessage?.({data:JSON.stringify(d)})}}
 const ctx=vm.createContext({console,URL,WebSocket:WS,localStorage:storage(local),sessionStorage:storage(tab),document:{getElementById:el,createElement:()=>({}),addEventListener(){}},window:{confirm:()=>true},setTimeout(fn,ms){const id=++seq;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)}});
 vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);const run=s=>vm.runInContext(s,ctx);
 const values={appIdInput:'1089',autoStake:'1',autoMaxTrades:'1',autoTP:'1',autoSL:'1',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'};
 for(const [id,v] of Object.entries(values))el(id).value=v;
 el('rememberTab').checked=true;
 let calls=0,account={account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000};
 ctx.fetch=async url=>{calls++;return url.includes('/otp')?{ok:true,json:async()=>({url:'wss://api.derivws.com/ws?otp=test'})}:{ok:true,json:async()=>({data:[account]})}};
 run("S.token='secret'; openNewDerivWS('wss://api.derivws.com/ws?otp=initial',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");sockets[0].open();
 const fire=ms=>{const item=[...timers].find(([,t])=>t.ms===ms);assert.ok(item,'timer '+ms+' missing');timers.delete(item[0]);item[1].fn()};
 return {run,el,ctx,sockets,timers,local,tab,fire,get calls(){return calls},setAccount(a){account=a}};
}
(async()=>{
 {
  const h=harness();h.run("S.activeMarkets=['R_75']; armDemoAutoStart(); S.manualOrder={phase:'buy',kind:'manual'}; S.uncertainOrder={accountId:'VRTC1',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1}; saveAccountData('dbx_uncertain_order',S.uncertainOrder)");
  assert.ok(h.tab.has('dbx_demo_auto_once_v1'));h.sockets[0].close();
  assert.equal(h.run('S.connected'),false);assert.ok(h.run('S.uncertainOrder'));assert.equal(h.tab.has('dbx_demo_auto_once_v1'),false,'disconnect disarms pending auto-start');
  h.fire(1000);await new Promise(setImmediate);assert.equal(h.sockets.length,2);h.sockets[1].open();
  assert.equal(h.run('S.connected'),true);assert.equal(h.run('S.accountId'),'VRTC1');assert.ok(h.run('S.uncertainOrder'));assert.equal(h.run('S.auto.running'),false);
  assert.equal(h.sockets[1].sent.some(x=>x.buy),false,'reconnect never replays a buy');
 }
 {
  const h=harness();h.sockets[0].close();h.run('disconnectDeriv()');
  assert.equal([...h.timers.values()].some(t=>t.ms===1000),false);assert.equal(h.calls,0);assert.equal(h.run('S.token'),'');
 }
 {
  const h=harness();h.el('rememberTab').checked=false;h.sockets[0].close();assert.equal([...h.timers.values()].some(t=>t.ms===1000),false,'retry is opt-in');
 }
 {
  const h=harness();h.setAccount({account_id:'VRTC2',account_type:'demo',currency:'USD',balance:1000});h.sockets[0].close();h.fire(1000);await new Promise(setImmediate);
  assert.equal(h.sockets.length,1,'never switch to a different account');assert.equal(h.run('S.connected'),false);assert.equal(h.run('_reconnectExpected'),null);
 }
 {
  const h=harness();h.sockets[0].close();
  for(const delay of [1000,2000,4000]){h.fire(delay);await new Promise(setImmediate);h.sockets.at(-1).close()}
  assert.equal(h.run('_reconnectExpected'),null,'retry budget exhausted');assert.equal(h.calls,6);assert.equal(h.run('S.auto.running'),false);
 }
 {
  const h=harness();h.run("S.activeMarkets=['R_75']; armDemoAutoStart()");
  h.ctx.sessionStorage.removeItem=()=>{throw Error('blocked')};h.sockets[0].close();assert.equal(h.run('_autoStartBlocked'),true);
  h.fire(1000);await new Promise(setImmediate);h.sockets[1].open();h.run("S.activeMarkets=['R_75']; S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); maybeStartArmedDemo('R_75')");
  assert.equal(h.run('S.auto.running'),false,'failed cancellation blocks automatic start in this page');
 }
 {
  const h=harness();let release; h.ctx.fetch=()=>new Promise(resolve=>{release=resolve});
  h.sockets[0].close();h.fire(1000);h.run('disconnectDeriv()');
  release({ok:true,json:async()=>({data:[{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000}]})});
  await new Promise(setImmediate);assert.equal(h.sockets.length,1,'late REST response after disconnect must not open a socket');assert.equal(h.run('S.token'),'');
 }
 {
  const h=harness();h.ctx.fetch=async()=>({ok:false,status:503});h.sockets[0].close();h.fire(1000);await new Promise(setImmediate);
  const legacy=h.sockets.at(-1);legacy.open();
  legacy.message({req_id:3,authorize:{loginid:'VRTC2',is_virtual:1,balance:1000,currency:'USD'}});
  assert.equal(h.run('S.connected'),false,'legacy authorization cannot switch account');assert.equal(h.run('_reconnectExpected'),null);
 }
 {
  const h=harness();h.ctx.fetch=async()=>({ok:false,status:503});h.sockets[0].close();h.fire(1000);await new Promise(setImmediate);
  const legacy=h.sockets.at(-1);legacy.open();h.fire(10000);assert.equal(legacy.readyState,3,'silent legacy authorization times out');
  h.fire(800);assert.equal(h.sockets.length,3,'authorization timeout tries fallback');
 }
 console.log('Opt-in bounded reconnection checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
