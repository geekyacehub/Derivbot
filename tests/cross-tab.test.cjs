'use strict';
// Web Locks and broker transports are mocked. This does not test other devices.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8');
function locks(){
 let busy=false; const queue=[];
 function start(callback,resolve,reject){
  busy=true;let result;try{result=callback({name:'dbx-account-buy-v1'})}catch(e){busy=false;reject(e);drain();return}
  Promise.resolve(result).then(resolve,reject).finally(()=>{busy=false;drain()});
 }
 function drain(){if(!busy && queue.length){const {callback,resolve,reject}=queue.shift();start(callback,resolve,reject)}}
 return {request(name,options,callback){assert.equal(name,'dbx-account-buy-v1');if(busy && options.ifAvailable)return Promise.resolve(callback(null));return new Promise((resolve,reject)=>{if(busy)queue.push({callback,resolve,reject});else start(callback,resolve,reject)})}};
}
function harness(shared,lockManager){
 const elements=new Map(),sent=[],windowListeners=new Map();const el=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(n){this.children.push(n)}});return elements.get(id)};
 const store={getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,String(v)),removeItem:k=>shared.delete(k)};
 const socket={readyState:1,send(msg){sent.push(JSON.parse(msg))}};
 const window={confirm:()=>true,addEventListener(type,fn){if(!windowListeners.has(type))windowListeners.set(type,[]);windowListeners.get(type).push(fn)}};
 const ctx=vm.createContext({console,URL,navigator:{locks:lockManager},localStorage:store,sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},socket,document:{getElementById:el,createElement:()=>({}),addEventListener(){}},window,setTimeout(){},clearTimeout(){}});
 vm.runInContext(source,ctx);const run=s=>vm.runInContext(s,ctx);
 for(const [id,v] of Object.entries({contractType:'DIGITEVEN',stake:'1',barrier:'5',duration:'5'}))el(id).value=v;
 run("S.connected=true; S.isDemo=true; S.feed='deriv'; S.ws=socket; S.accountId='VRTC1'; S.currency='USD'; S.balance=1000; S.balanceReceivedAt=Date.now(); S.activeMarkets=['R_75']; S.accountContracts=[]; S.uncertainOrder=null; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk))");
 function quote(id){run('buyContract()');const q=sent.filter(x=>x.proposal).at(-1);assert.ok(q);ctx.req=q.req_id;ctx.quoteId=id;run("handleManualOrderMessage({req_id:req,proposal:{id:quoteId,ask_price:1,payout:1.9}},socket)");}
 const fireStorage=event=>{for(const fn of windowListeners.get('storage')||[])fn(event)};
 return {run,ctx,el,sent,quote,store,windowListeners,fireStorage};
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
  b.run("S.auto={running:true,mode:'account',accountId:'VRTC1',sessionId:'session',startedAt:Date.now(),trades:0,maxTrades:3,pnl:0,tp:10,sl:10,lossStreak:0,startBalance:1000,log:[]}; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.manualOrder={kind:'auto',phase:'proposal',symbol:'R_75',accountId:'VRTC1',currency:'USD',type:'DIGITEVEN',stake:1,barrier:0,dur:5,botSessionId:'session',createdAt:Date.now()}; coordinateAccountBuy(S.manualOrder,socket,{id:'bot'},1,Date.now())");
  assert.equal(b.sent.some(x=>x.buy),false,'bot must observe a contract bought in another participating tab');
  assert.equal(b.run('S.auto.running'),false);
 }
 {
  const shared=new Map(),a=harness(shared,undefined);a.quote('fallback');
  assert.equal(a.sent.filter(x=>x.buy).length,1,'account trading remains available when Web Locks is unsupported');
  a.run('renderAccountTracking()');assert.match(a.el('orderCoordination').textContent,/unavailable/);
 }
 {
  // Settlement in one tab waits for another tab's in-flight buy and merges its new record.
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  b.ctx.records=JSON.parse(shared.get('dbx_account_contracts'));b.run('S.accountContracts=records');
  a.quote('second');assert.ok(JSON.parse(shared.get('dbx_uncertain_order')));
  b.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket,true)");
  assert.match(b.run('S.recoveryStatus'),/Waiting/);assert.equal(b.run('S.accountContracts[0].status'),'OPEN');
  a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:456}},socket)");await new Promise(setImmediate);
  const all=JSON.parse(shared.get('dbx_account_contracts'));
  assert.equal(all.length,2,'settlement must not discard a newly purchased contract');
  assert.equal(all.find(c=>c.id==='123').status,'SETTLED');assert.equal(all.find(c=>c.id==='456').status,'OPEN');
  assert.match(b.run('S.recoveryStatus'),/updated/);
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  b.ctx.records=JSON.parse(shared.get('dbx_account_contracts'));b.run('S.accountContracts=records');
  a.quote('second');b.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket,true); S.accountId='VRTC2'");
  a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:456}},socket)");await new Promise(setImmediate);
  assert.equal(JSON.parse(shared.get('dbx_account_contracts')).find(c=>c.id==='123').status,'OPEN','account switch cancels a queued settlement write');
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  b.ctx.records=JSON.parse(shared.get('dbx_account_contracts'));b.run('S.accountContracts=records');
  a.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket)");await new Promise(setImmediate);
  b.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:-1}},socket,true)");await new Promise(setImmediate);
  assert.equal(JSON.parse(shared.get('dbx_account_contracts'))[0].profit,0.9,'conflicting settlement must not overwrite');
  assert.equal(b.run('S.accountContracts[0].status'),'OPEN');assert.match(b.run('S.recoveryStatus'),/Conflicting/);
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  const records=JSON.parse(shared.get('dbx_account_contracts'));records[0].botSessionId='session';shared.set('dbx_account_contracts',JSON.stringify(records));a.ctx.records=records;b.ctx.records=JSON.parse(JSON.stringify(records));
  a.run('S.accountContracts=records');b.run("S.accountContracts=records; S.auto.sessionId='session'; S.auto.accountId='VRTC1'; S.auto.recovery='none'; S.auto.recoveryState={}; S.auto.stake=1; S.auto.pnl=0; S.auto.wins=0; S.auto.losses=0; S.auto.log=[]");
  a.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket)");await new Promise(setImmediate);
  b.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket); handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket)");await new Promise(setImmediate);
  assert.equal(b.run('S.auto.wins'),1,'a settlement recorded in another tab counts only once in its owning session');
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager),b=harness(shared,manager);
  a.quote('first');a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123}},socket)");await new Promise(setImmediate);
  b.ctx.records=JSON.parse(shared.get('dbx_account_contracts'));b.run('S.accountContracts=records');a.quote('second');
  let timeout;b.ctx.setTimeout=(fn,ms)=>{if(ms===15000)timeout=fn};
  b.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.9}},socket,true)");timeout();
  assert.match(b.run('S.recoveryStatus'),/timed out/);
  a.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:456}},socket)");await new Promise(setImmediate);
  assert.equal(JSON.parse(shared.get('dbx_account_contracts')).find(c=>c.id==='123').status,'OPEN','timed-out queued response cannot apply later');
 }
 {
  const shared=new Map(),manager={request(name,options,callback){return new Promise(resolve=>{this.grant=()=>resolve(callback({name}))})}},a=harness(shared,manager);
  a.run('Date.now=()=>100000; S.balanceReceivedAt=100000');a.quote('delayed-lock');
  a.run('Date.now=()=>131000');manager.grant();await new Promise(setImmediate);
  assert.equal(a.sent.some(x=>x.buy),false,'balance that becomes stale while waiting for a lock cannot authorize a buy');
 }
 {
  // Without Web Locks, a marker written after this tab loaded must still block a later buy.
  const shared=new Map(),a=harness(shared,undefined);
  const marker={accountId:'VRTC1',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1234};
  a.ctx.window.confirm=()=>{shared.set('dbx_uncertain_order',JSON.stringify(marker));return true};a.quote('fallback-stale');
  assert.equal(a.sent.some(x=>x.buy),false);assert.equal(a.run('S.uncertainOrder.accountId'),'VRTC1');assert.deepEqual(JSON.parse(shared.get('dbx_uncertain_order')),marker);
 }
 {
  const shared=new Map(),a=harness(shared,undefined);a.ctx.window.confirm=()=>{shared.set('dbx_account_contracts','{bad');return true};a.quote('fallback-damaged');
  assert.equal(a.sent.some(x=>x.buy),false);assert.equal(a.run('S.uncertainOrder.trackingDamaged'),true);
 }
 {
  const shared=new Map(),a=harness(shared,undefined);
  shared.set('dbx_account_contracts',JSON.stringify([{id:'555',accountId:'VRTC1',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,status:'OPEN',createdAt:1234}]));
  a.run("S.auto={running:true,mode:'account',accountId:'VRTC1',sessionId:'session',startedAt:Date.now(),trades:0,maxTrades:3,pnl:0,tp:10,sl:10,lossStreak:0,startBalance:1000,log:[]}; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.manualOrder={kind:'auto',phase:'proposal',symbol:'R_75',accountId:'VRTC1',currency:'USD',type:'DIGITEVEN',stake:1,barrier:0,dur:5,botSessionId:'session',createdAt:Date.now()}; coordinateAccountBuy(S.manualOrder,socket,{id:'bot'},1,Date.now())");
  assert.equal(a.sent.some(x=>x.buy),false,'open local contract blocks demo bot even without locks');assert.equal(a.run('S.auto.running'),false);
 }
 {
  const shared=new Map(),a=harness(shared,undefined),first={accountId:'VRTC1',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1},second={...first,createdAt:2};
  shared.set('dbx_uncertain_order',JSON.stringify(first));a.ctx.first=first;a.ctx.second=second;a.run('S.uncertainOrder=first');
  a.ctx.window.confirm=()=>{shared.set('dbx_uncertain_order',JSON.stringify(second));return true};a.run('acknowledgeUncertainOrder()');
  assert.deepEqual(JSON.parse(shared.get('dbx_uncertain_order')),second);assert.ok(a.run('S.uncertainOrder'));
  a.ctx.window.confirm=()=>{a.run('S.uncertainOrder=second');return true};a.run('acknowledgeUncertainOrder()');assert.deepEqual(JSON.parse(shared.get('dbx_uncertain_order')),second);
  a.run('S.uncertainOrder=second');a.ctx.window.confirm=()=>{a.run('S.uncertainOrder.createdAt=3');shared.set('dbx_uncertain_order',JSON.stringify(second));return true};a.run('acknowledgeUncertainOrder()');assert.equal(JSON.parse(shared.get('dbx_uncertain_order')).createdAt,3,'mutating a warning during confirmation must not acknowledge it');
 }
 {
  const shared=new Map(),manager=locks(),a=harness(shared,manager);
  const record={id:'00123',accountId:'VRTC1',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,status:'OPEN',createdAt:1234};
  shared.set('dbx_account_contracts',JSON.stringify([record]));a.ctx.record=record;a.run('S.accountContracts=[record]');
  a.run("handleAccountContractMessage({proposal_open_contract:{contract_id:123,is_sold:1,profit:0.5}},socket,true)");await new Promise(setImmediate);
  assert.equal(JSON.parse(shared.get('dbx_account_contracts'))[0].status,'SETTLED');assert.match(a.run('S.recoveryStatus'),/updated/);
 }
 // A saved Risk Manager update in another same-origin tab is adopted and stops this tab before another buy.
 {
  const shared=new Map(),manager=locks(),running=harness(shared,manager),editor=harness(shared,manager);
  const previous=shared.get('dbx_risk'),next=JSON.stringify({dailyLoss:5,maxStakePct:1,maxLossStreak:2,timer:0});
  running.run("S.auto={...S.auto,running:true,mode:'account',sessionId:'risk-session'}; S.manualOrder={kind:'auto',phase:'proposal',botSessionId:'risk-session'}");
  editor.run("localStorage.setItem('dbx_risk',JSON.stringify({dailyLoss:5,maxStakePct:1,maxLossStreak:2,timer:0}))");
  running.fireStorage({key:'dbx_risk',oldValue:previous,newValue:next,storageArea:running.store});
  assert.equal(running.run('S.risk.maxStakePct'),1);assert.equal(running.el('riskMaxStakePct').value,'1');
  assert.equal(running.run('S.auto.running'),false);assert.equal(running.run('S.manualOrder'),null);
  assert.match(running.el('autoRunStatus').textContent,/Risk settings changed in another tab/);
  assert.equal(running.sent.some(x=>x.buy),false);
 }
 {
  // The pre-buy read catches a stored risk update even if its asynchronous storage event has not run yet.
  const shared=new Map(),h=harness(shared,locks());
  h.run("S.manualOrder={kind:'manual',phase:'locking',accountId:'VRTC1',currency:'USD',symbol:'R_75',type:'DIGITEVEN',stake:1,confirmedDemoMode:true}; globalThis.pendingOrder=S.manualOrder");
  shared.set('dbx_risk',JSON.stringify({dailyLoss:5,maxStakePct:0.05,maxLossStreak:2,timer:0}));
  h.run("submitCoordinatedBuy(pendingOrder,socket,{id:'stale-risk-quote'},1,Date.now())");
  assert.equal(h.sent.some(x=>x.buy),false);assert.equal(h.run('S.manualOrder'),null);assert.equal(h.run('S.risk.maxStakePct'),0.05);
 }
 {
  const shared=new Map(),h=harness(shared,locks());
  h.run("S.manualOrder={kind:'manual',phase:'confirm',accountId:'VRTC1',currency:'USD'}; globalThis.liveTradeConfirmation={order:S.manualOrder}");
  shared.set('dbx_risk','{invalid');
  h.fireStorage({key:'dbx_risk',oldValue:shared.get('dbx_risk'),newValue:'{invalid',storageArea:h.store});
  assert.equal(h.run('S.manualOrder'),null);assert.equal(h.run('liveTradeConfirmation'),null);
  assert.equal(h.run('validRiskSettings(S.risk)'),false);assert.equal(h.el('riskMaxStakePct').value,'');
  assert.match(h.el('riskStatus').textContent,/invalid or unavailable/);
 }
 {
  // A denied localStorage getter must not escape the storage handler and leave automation armed.
  const h=harness(new Map(),locks());
  h.run("S.auto={...S.auto,running:true,mode:'account'}; S.manualOrder={kind:'manual',phase:'confirm',accountId:'VRTC1',currency:'USD'}; globalThis.liveTradeConfirmation={order:S.manualOrder}");
  Object.defineProperty(h.ctx,'localStorage',{configurable:true,get(){throw new Error('blocked')}});
  assert.doesNotThrow(()=>h.fireStorage({key:'dbx_risk',storageArea:{}}));
  assert.equal(h.run('S.auto.running'),false);assert.equal(h.run('S.manualOrder'),null);
  assert.equal(h.run('validRiskSettings(S.risk)'),false);
  assert.match(h.el('riskStatus').textContent,/invalid or unavailable/);
 }
 console.log('Same-origin cross-tab order and risk coordination checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
