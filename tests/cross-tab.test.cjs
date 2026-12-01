'use strict';
// Web Locks and broker transports are mocked. This does not test other devices.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8');
function locks(){let busy=false;return {request(name,options,callback){assert.equal(name,'dbx-account-buy-v1');assert.equal(options.ifAvailable,true);if(busy)return Promise.resolve(callback(null));busy=true;let result;try{result=callback({name})}catch(e){busy=false;return Promise.reject(e)}return Promise.resolve(result).finally(()=>{busy=false})}}}
function harness(shared,lockManager){
 const elements=new Map(),sent=[];const el=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(n){this.children.push(n)}});return elements.get(id)};
 const store={getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,String(v)),removeItem:k=>shared.delete(k)};
 const socket={readyState:1,send(msg){sent.push(JSON.parse(msg))}};
 const ctx=vm.createContext({console,URL,navigator:{locks:lockManager},localStorage:store,sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},socket,document:{getElementById:el,createElement:()=>({}),addEventListener(){}},window:{confirm:()=>true},setTimeout(){},clearTimeout(){}});
 vm.runInContext(source,ctx);const run=s=>vm.runInContext(s,ctx);
 for(const [id,v] of Object.entries({contractType:'DIGITEVEN',stake:'1',barrier:'5',duration:'5'}))el(id).value=v;
 run("S.connected=true; S.isDemo=true; S.feed='deriv'; S.ws=socket; S.accountId='VRTC1'; S.currency='USD'; S.balance=1000; S.activeMarkets=['R_75']; S.accountContracts=[]; S.uncertainOrder=null; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0}");
 function quote(id){run('buyContract()');const q=sent.filter(x=>x.proposal).at(-1);assert.ok(q);ctx.req=q.req_id;ctx.quoteId=id;run("handleManualOrderMessage({req_id:req,proposal:{id:quoteId,ask_price:1,payout:1.9}},socket)");}
 return {run,ctx,el,sent,quote};
}
(async()=>{
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');assert.equal(a.sent.filter(x=>x.buy).length,1);
  b.quote('second');assert.equal(b.sent.filter(x=>x.buy).length,0,'second tab cannot buy while first is pending');
  assert.match(b.el('toast').textContent,/Another tab/);
  const marker=JSON.parse(shared.get('dbx_uncertain_order'));b.ctx.marker=marker;b.run('S.uncertainOrder=marker; acknowledgeUncertainOrder()');
  assert.ok(JSON.parse(shared.get('dbx_uncertain_order')),'a second tab cannot clear an in-flight buy marker');
  a.run('acknowledgeUncertainOrder()');assert.ok(a.run('S.uncertainOrder'),'own in-flight order cannot be acknowledged');
  a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  assert.equal(JSON.parse(shared.get('dbx_uncertain_order')),null);assert.equal(JSON.parse(shared.get('dbx_account_contracts'))[0].id,'123');
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,error:{message:'unknown'}},socket)");await new Promise(setImmediate);
  b.quote('second');assert.equal(b.sent.filter(x=>x.buy).length,0,'later tab must reload and respect unknown purchase');
  assert.ok(b.run('S.uncertainOrder'));assert.ok(JSON.parse(shared.get('dbx_uncertain_order')));
 }
 {
  const shared=new Map(),manager={request(){return Promise.reject(Error('unavailable'))}},a=harness(shared,manager);
  a.quote('first');await new Promise(setImmediate);assert.equal(a.sent.filter(x=>x.buy).length,0,'lock failures never send a buy');assert.equal(a.run('S.manualOrder'),null);
 }
 {
  const shared=new Map(),manager={request(name,options,callback){return new Promise(resolve=>{this.grant=()=>resolve(callback({name}))})}},a=harness(shared,manager);
  a.quote('first');assert.equal(a.run("S.manualOrder.phase"),'locking');a.run("S.connected=false; failManualOrder('disconnected')");manager.grant();await new Promise(setImmediate);
  assert.equal(a.sent.filter(x=>x.buy).length,0,'late lock grant after disconnect must not buy');
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  b.run("S.auto={running:true,mode:'account',accountId:'VRTC1',sessionId:'session',trades:0,maxTrades:3,pnl:0,tp:10,sl:10,lossStreak:0,startBalance:1000,log:[]}; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.manualOrder={kind:'auto',phase:'proposal',symbol:'R_75',accountId:'VRTC1',currency:'USD',type:'DIGITEVEN',stake:1,barrier:0,dur:5,botSessionId:'session',createdAt:Date.now()}; coordinateAccountBuy(S.manualOrder,socket,{id:'bot'},1,Date.now())");
  assert.equal(b.sent.some(x=>x.buy),false,'bot must observe a contract bought in another participating tab');
  assert.equal(b.run('S.auto.running'),false);
 }
 {
  const shared=new Map(),a=harness(shared,undefined);a.quote('fallback');
  assert.equal(a.sent.filter(x=>x.buy).length,1,'account trading remains available when Web Locks is unsupported');
  a.run('renderAccountTracking()');assert.match(a.el('orderCoordination').textContent,/unavailable/);
 }
 console.log('Same-origin cross-tab order coordination checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
