const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const elements = new Map();
const canvasContext={setTransform(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},closePath(){},fill(){},arc(){},fillText(){}};
function element(id) {
  if (!elements.has(id)) elements.set(id, { value: '', textContent: '', innerHTML: '', style: {}, width:600, height:200, appendChild(){}, getAttribute(name){return name==='height'?'200':null;}, getBoundingClientRect(){return {width:600,height:200};}, getContext(){return canvasContext;}, classList: { add(){}, remove(){} } });
  return elements.get(id);
}
const store = new Map();
const localStorage = { getItem(key){ return store.has(key)?store.get(key):null; }, setItem(key,value){ store.set(key,String(value)); }, removeItem(key){ store.delete(key); } };
const ctx = vm.createContext({ console, localStorage, document: { getElementById: element, createElement(){ return element('created'); }, addEventListener(){} }, window:{confirm(){return true;}}, setTimeout(){}, clearTimeout(){} });
vm.runInContext(fs.readFileSync('app.js', 'utf8').replace('const REAL_DATA_ONLY=true;', 'const REAL_DATA_ONLY=false;'), ctx);
const run = code => vm.runInContext(code, ctx);

// The quote readout is a card; this reads what the card displays as text.
const renderedText = node => String(node.innerHTML).replace(/<[^>]*>/g, '');
assert.equal(run("lastDigit(320.123, 'R_50')"), 3);
assert.equal(run("lastDigit(1450.29, 'R_75')"), 9);
// The digit is the last place the broker quotes, not the place the table assumed:
// a 4-decimal market read at 2 places made every tick end in the same digit.
run("S.precisionKnown.R_75=4");
assert.equal(run("lastDigit(1450.1234, 'R_75')"), 4, 'the verified precision decides the digit');
run("delete S.precisionKnown.R_75");
assert.equal(run("lastDigit(1450.1234, 'R_75')"), 2, 'an unverified market falls back to the table');
run("S.precisionKnown.R_75=9");
assert.equal(run("lastDigit(1450.1234, 'R_75')"), 2, 'an impossible precision falls back to the table');
run("S.precisionKnown.R_75=NaN");
assert.equal(run("lastDigit(1450.1234, 'R_75')"), 2, 'a missing precision falls back to the table');
run("S.precisionKnown.R_75=4");
assert.equal(run("lastDigit(1450.1201, 'R_75')"), 1);
assert.equal(Number.isNaN(run("lastDigit(NaN, 'R_75')")), true, 'an unusable price is not a digit');
// Leave the shared state as the rest of this file expects it.
run("delete S.precisionKnown.R_75");
run("S.ticks.R_75=[100.00,100.01,100.02,100.02]");
assert.equal(run("digitStats('R_75').under[2]"), 50);
assert.equal(run("digitStats('R_75').over[2]"), 0);
const sent = [];
ctx.socket = { send(msg){ sent.push(JSON.parse(msg)); }, readyState: 1 };
element('contractType').value='DIGITEVEN'; element('barrier').value='5'; element('stake').value='1'; element('duration').value='5';
run("S.connected=true; S.ws=socket; S.accountId='VRTC123'; buyContract(); startAutoTrader();");
assert.equal(run('S.auto.running'), false);
assert.equal(sent.length, 1);
assert.equal(sent[0].proposal, 1);
assert.match(element('proposalBox').textContent,/Request a quote/);
assert.doesNotMatch(element('proposalBox').textContent,/Illustrative|Est\. profit/);
run("handleManualOrderMessage({req_id:999,proposal:{id:'unexpected',ask_price:1,payout:1.9}},socket)");
assert.equal(sent.length, 1, 'unrelated quotes must not trigger a purchase');
ctx.quoteRequest=sent[0].req_id;
run("handleManualOrderMessage({req_id:quoteRequest,proposal:{id:'quoted',ask_price:1,payout:1.9}},socket)");
assert.equal(sent.length, 2);
assert.equal(sent[1].buy, 'quoted');
assert.match(renderedText(element('proposalBox')),/Deriv quote.*Payout: USD 1\.90/);
assert.match(renderedText(element('proposalBox')),/Duration: 5 ticks/);
run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:123456}},socket)");
assert.equal(sent[2].proposal_open_contract,1);
assert.equal(run('S.uncertainOrder'),null);
assert.equal(run('S.accountContracts[0].status'),'OPEN');
run("handleAccountContractMessage({proposal_open_contract:{contract_id:123456,is_sold:1,profit:0.9},subscription:{id:'sub'}},socket)");
assert.equal(run('S.accountContracts[0].status'),'SETTLED');
assert.equal(run('S.accountContracts[0].profit'),0.9);
assert.equal(sent[3].forget,'sub');
ctx.window.confirm=()=>false;
run("buyContract()"); ctx.quoteRequest=sent[4].req_id;
run("handleManualOrderMessage({req_id:quoteRequest,proposal:{id:'cancelled',ask_price:1,payout:1.9}},socket)");
assert.equal(sent.length, 5, 'declining a quote must not send a buy');
run("S.connected=false; S.tickCounts.R_75=3; S.tickCount=100; S.openContracts=[{id:'x',symbol:'R_75',entryTick:3,dur:2}]; settleMock();");
assert.equal(run('S.openContracts.length'), 1);
console.log('Safety checks passed');
// Replay and live simulation share decision and settlement functions.
assert.equal(run("simulateSettlement({type:'DIGITUNDER',barrier:2,symbol:'R_75',stake:2,entryPrice:100},100.02).profit"), -2);
assert.equal(run("simulateSettlement({type:'DIGITDIFF',barrier:2,symbol:'R_75',stake:2,entryPrice:100},100.03).profit"), 0.24);
assert.equal(run("simulateSettlement({type:'MULTUP',symbol:'R_75',stake:2},100)"), null);
assert.equal(run("nextSimStake(2,1,'martingale',false)"),4);
assert.equal(run("nextSimStake(2,1,'martingale',true)"),1);
assert.equal(run("atr(Array.from({length:14},()=>({h:2,l:1,c:1})),14)"), null);
run("var fixture=Array.from({length:160},(_,i)=>100+(i%10)/100); var before=JSON.stringify(S.auto); var replay=simulateBacktest({ticks:fixture,sym:'R_75',strategy:'even_odd',stake:1,confidence:0,recovery:'martingale',maxTrades:5,tp:100,sl:100})");
assert.equal(run('JSON.stringify(S.auto)'),run('before'),'replay must not mutate live bot state');
assert.equal(run('replay.trades.length'),5);
assert.equal(run('replay.trades.every((t,i,a)=>t.exitIndex===t.entryIndex+5 && (!i || t.entryIndex>=a[i-1].exitIndex))'),true);
assert.equal(run("autoDecision('R_75','even_odd',fixture.slice(0,replay.trades[0].entryIndex+1)).type"),run('replay.trades[0].type'));
assert.equal(run("simulateSettlement(replay.trades[0],fixture[replay.trades[0].exitIndex]).profit"),run('replay.trades[0].profit'));
assert.equal(run("autoDecision('R_75','custom',fixture,[])"),null);
console.log('Replay checks passed');
// A connection must never reuse simulated ticks or let stale sockets contaminate live data.
run("S.connected=false; S.feed='simulation'; S.ticks={}; S.candles={}; S.tickCounts={}; S.tickCount=0; S.balance=10000; S.currency='USD'; S.equity=[10000]; initMock(); var originalMock=S.ticks.R_75[0]; var mockCount=S.ticks.R_75.length; S.ws=socket; onTick=()=>{};");
sent.length=0;
run('activateLiveFeed(socket)');
assert.equal(run('S.feed'),'deriv');
assert.equal(run('S.ticks.R_75.length'),0);
assert.equal(sent.length,run('SYMBOLS.length'));
assert.equal(sent.every(x=>x.subscribe===1 && x.ticks && x.ticks!=='ALL'),true);
ctx.staleSocket={};
run("receiveDerivTick({symbol:'R_75',quote:123.45,pip_size:2},staleSocket)");
run("receiveDerivTick({symbol:'R_75',quote:'bad'},socket)");
assert.equal(run('S.ticks.R_75.length'),0);
run("receiveDerivTick({symbol:'R_75',quote:123.45,pip_size:3},socket)");
assert.equal(run('S.ticks.R_75.length'),1);
assert.equal(run("symByCode('R_75').pip"),3);
run('S.balance=10; restoreSimulationFeed()');
assert.equal(run('S.feed'),'simulation');
assert.equal(run('S.ticks.R_75.length'),run('mockCount'));
assert.equal(run('S.ticks.R_75[0]'),run('originalMock'));
assert.equal(run('S.balance'),10000);
assert.equal(run("symByCode('R_75').pip"),2);
console.log('Market data isolation checks passed');
// Unknown buy status survives failures/reloads and blocks further account orders.
run("S.connected=true; S.accountId='VRTC123'; S.ws=socket; S.balance=10000; S.manualOrder=null; S.uncertainOrder=null; S.openContracts=[];");
ctx.window.confirm=()=>true;
const beforeUnknown=sent.length;
run('buyContract()');
ctx.quoteRequest=sent.at(-1).req_id;
run("handleManualOrderMessage({req_id:quoteRequest,proposal:{id:'quote2',ask_price:1,payout:1.9}},socket)");
assert.equal(sent.at(-1).buy,'quote2');
assert.equal(JSON.parse(store.get('dbx_uncertain_order')).accountId,'VRTC123');
run("failManualOrder('Connection lost')");
assert.ok(run('S.uncertainOrder'));
const afterUnknown=sent.length;
run('buyContract()');
assert.equal(sent.length,afterUnknown,'unknown buys must block new account orders');
assert.ok(JSON.parse(store.get('dbx_uncertain_order')));
ctx.window.confirm=()=>false;
run('acknowledgeUncertainOrder()');
assert.ok(run('S.uncertainOrder'));
ctx.window.confirm=()=>true;
run('acknowledgeUncertainOrder()');
assert.equal(run('S.uncertainOrder'),null);
assert.equal(JSON.parse(store.get('dbx_uncertain_order')),null);
// A failed safety-marker write must prevent the buy from being sent.
run('buyContract()'); ctx.quoteRequest=sent.at(-1).req_id;
const oldSet=localStorage.setItem;
localStorage.setItem=(key,value)=>{ if(key==='dbx_uncertain_order') throw new Error('storage full'); oldSet(key,value); };
const beforeQuote=sent.length;
run("handleManualOrderMessage({req_id:quoteRequest,proposal:{id:'quote3',ask_price:1,payout:1.9}},socket)");
assert.equal(sent.length,beforeQuote);
assert.equal(run('S.manualOrder'),null);
localStorage.setItem=oldSet;
assert.ok(sent.length>beforeUnknown);
console.log('Account order lifecycle checks passed');
// Reconnect subscribes only to open contracts on the authenticated account.
run("S.accountContracts=[{id:'111',accountId:'VRTC123',status:'OPEN'},{id:'222',accountId:'OTHER',status:'OPEN'},{id:'333',accountId:'VRTC123',status:'SETTLED'}]; S.accountId='VRTC123'; S.ws=socket;");
const beforeResume=sent.length;
run('resumeAccountTracking(socket)');
assert.equal(sent.length,beforeResume+2);
assert.equal(sent.at(-1).contract_id,111);
assert.ok(sent.at(-1).req_id,'reconnect also requests a correlated status snapshot');
run("handleAccountContractMessage({proposal_open_contract:{contract_id:222,is_sold:1,profit:1}},socket)");
assert.equal(run('S.accountContracts[1].status'),'OPEN');
run("handleAccountContractMessage({proposal_open_contract:{contract_id:111,is_sold:1,profit:-1},subscription:{id:'reconnect-sub'}},socket)");
const afterSettlement=sent.length;
run("handleAccountContractMessage({proposal_open_contract:{contract_id:111,is_sold:1,profit:-1},subscription:{id:'reconnect-sub'}},socket)");
assert.equal(sent.length,afterSettlement,'duplicate settlement must not be processed twice');
assert.equal(run('S.accountContracts[0].profit'),-1);
console.log('Account reconciliation checks passed');
// Simulator guards reserve open stake and do not rely on a clearable journal.
run("S.connected=false; S.balance=100; S.openContracts=[]; S.risk={dailyLoss:10,maxStakePct:5,maxLossStreak:2,timer:0}; S.simDaily=null;");
assert.equal(run('checkSimulationRisk(5)'),null);
assert.match(run('checkSimulationRisk(5.01)'),/stake percentage/);
run("recordSimulationResult(-6); S.journal=[];");
assert.match(run('checkSimulationRisk(4.01)'),/daily loss budget/);
assert.equal(run('checkSimulationRisk(4)'),null);
run("S.openContracts=[{stake:3}]");
assert.match(run('checkSimulationRisk(2)'),/daily loss budget/);
assert.equal(run('checkSimulationRisk(1)'),null);
run("S.balance=3; S.openContracts=[{stake:2}]; S.risk.dailyLoss=100;");
assert.match(run('checkSimulationRisk(2)'),/balance/);
assert.equal(run("validRiskSettings({dailyLoss:10,maxStakePct:0,maxLossStreak:2,timer:0})"),false);
assert.equal(run("validRiskSettings({dailyLoss:10,maxStakePct:5,maxLossStreak:1.5,timer:0})"),false);
run("S.auto={...S.auto,running:true,startedAt:Date.now()-61000,log:[]}; S.risk.timer=1; localStorage.setItem('dbx_risk',JSON.stringify(S.risk));");
run('checkAutoTimer()');
assert.equal(run('S.auto.running'),false);
run("var capped=simulateBacktest({ticks:fixture,sym:'R_75',strategy:'even_odd',stake:2,confidence:0,maxTrades:5,tp:100,sl:1})");
assert.equal(run('capped.trades.length'),0,'a stake larger than the remaining stop loss must not be placed');
run("var streakTest=simulateBacktest({ticks:fixture,sym:'R_75',strategy:'even_odd',stake:1,confidence:0,maxTrades:10,tp:100,sl:100,maxLossStreak:1})");
assert.ok(run('streakTest.losses')<=1);
console.log('Simulator risk guard checks passed');
// Strategies are deterministic and shared by simulator and replay.
assert.equal(run('rsi(Array(20).fill(100))'),50,'flat RSI should be neutral');
assert.equal(run('macd(Array(40).fill(100)).hist'),0);
run("var parityTicks=Array.from({length:60},(_,i)=>100+((i<56?i%10:2)/100));");
assert.equal(run("autoDecision('R_75','parity_reversal',parityTicks).type"),'DIGITODD');
assert.equal(run("autoDecision('R_75','over1_under8',parityTicks).barrier"),8);
assert.equal(run("autoDecision('R_75','unknown',parityTicks)"),null);
assert.equal(run("autoDecision('R_75','custom',Array(60).fill(100),['rsi','buy_even'])"),null,'RSI block must be evaluated');
assert.equal(run("autoDecision('R_75','custom',Array.from({length:60},(_,i)=>100+i/100),['rsi','buy_even']).type"),'DIGITEVEN');
run("var squeezeTicks=[...Array.from({length:30},(_,i)=>100+(i%2?2:-2)),...Array.from({length:20},(_,i)=>100+(i%2?.02:-.02)),101]");
assert.equal(run("autoDecision('R_75','bb_squeeze',squeezeTicks).type"),'CALL');
assert.equal(run("autoDecision('R_75','diff_cold',parityTicks).type"),'DIGITDIFF');
run("var refreshed=normalizeBots([{id:'macd',strategy:'rise_fall',installed:true},{id:'kelly',installed:true},{id:'custom-123',strategy:'custom',name:'<img src=x onerror=alert(1)>',blocks:['buy_even','invalid']}])");
assert.equal(run("refreshed.find(b=>b.id==='macd').strategy"),'macd_cross');
assert.equal(run("refreshed.find(b=>b.id==='macd').installed"),true);
assert.equal(run("refreshed.find(b=>b.id==='kelly').recovery"),'kelly');
assert.equal(run("refreshed[0].blocks"),null);
assert.equal(run("validHandoffBlocks(refreshed[0].blocks)"),false,'unsupported saved blocks must not be silently removed');
assert.match(run("htmlEscape(refreshed[0].name)"),/&lt;img/);
console.log('Bot strategy checks passed');
run("var crossTicks=[...Array.from({length:80},(_,i)=>200-i),...Array.from({length:50},(_,i)=>121+i*2)]; var crosses=crossTicks.map((_,i)=>autoDecision('R_75','macd_cross',crossTicks.slice(0,i+1))).filter(Boolean)");
assert.equal(run("crosses.some(c=>c.type==='CALL')"),true,'upward reversal should yield a bullish crossover');
run("var savedAutoBlocks=['even','buy_even','stop']; S.auto={...S.auto,strategy:'custom',blocks:[...savedAutoBlocks]}; S.builderBlocks=['odd','buy_odd'];");
assert.equal(run("autoDecision('R_75',S.auto.strategy,Array(60).fill(100.02),S.auto.blocks).type"),'DIGITEVEN','running builder strategy must use its captured blocks');
console.log('Crossover and builder snapshot checks passed');
// Stateful sizing rules run identically in replay and in the simulator.
run("var fs={}; var f1=nextSimStake(1,1,'fibonacci',false,fs,-1); var f2=nextSimStake(f1,1,'fibonacci',false,fs,-1); var f3=nextSimStake(f2,1,'fibonacci',false,fs,-2); var f4=nextSimStake(f3,1,'fibonacci',true,fs,2.76);");
assert.deepEqual([run('f1'),run('f2'),run('f3'),run('f4')],[1,2,3,1]);
run("var ps={}; var p1=nextSimStake(1,1,'paroli',true,ps,.92); var p2=nextSimStake(p1,1,'paroli',true,ps,1.84); var p3=nextSimStake(p2,1,'paroli',true,ps,3.68); var p4=nextSimStake(2,1,'paroli',false,ps,-2);");
assert.deepEqual([run('p1'),run('p2'),run('p3'),run('p4')],[2,4,1,1]);
run("var os={}; var o1=nextSimStake(1,1,'oscar',false,os,-1); var o2=nextSimStake(o1,1,'oscar',true,os,.92); var o3=nextSimStake(o2,1,'oscar',true,os,2);");
assert.equal(run('o1'),1);
assert.ok(Math.abs(run('o2')-1.08)<1e-9);
assert.equal(run('o3'),1);
assert.equal(run('os.cyclePnl'),0);
for(const recovery of ['fibonacci','oscar','paroli']){
  ctx.recovery=recovery;
  run("var sizingReplay=simulateBacktest({ticks:fixture,sym:'R_75',strategy:'even_odd',stake:1,confidence:0,recovery,maxTrades:8,tp:1000,sl:1000})");
  run("var independentState={}; var consistent=sizingReplay.trades.every((t,i,arr)=>{ const next=nextSimStake(t.stake,1,recovery,t.win,independentState,t.profit); return i===arr.length-1 || Math.abs(next-arr[i+1].stake)<1e-9; })");
  assert.equal(run('consistent'),true,recovery+' replay sizing must match the shared sizing function');
}
assert.equal(run("defaultBots().find(b=>b.id==='fib').recovery"),'fibonacci');
assert.equal(run("defaultBots().find(b=>b.id==='oscar').recovery"),'oscar');
assert.equal(run("defaultBots().find(b=>b.id==='antimart').recovery"),'paroli');
console.log('Recovery sizing checks passed');
assert.equal(run('capped.stopReason'),'Next stake exceeds a sizing or stop-loss limit');
assert.equal(run("simulateBacktest({ticks:fixture,sym:'R_75',strategy:'even_odd',stake:1,confidence:0,maxTrades:1,tp:100,sl:100}).stopReason"),'Trade limit');
console.log('Replay diagnostics checks passed');
// One-tick strategies must use the same duration in replay and simulation.
run("var momentumTicks=Array.from({length:115},(_,i)=>100+i*.01); var oneTick=autoDecision('1HZ100V','one_tick_momentum',momentumTicks)");
assert.equal(run('oneTick.type'),'CALL');
assert.equal(run('oneTick.duration'),1);
run("var oneReplay=simulateBacktest({ticks:momentumTicks,sym:'1HZ100V',strategy:'one_tick_momentum',stake:1,confidence:0,maxTrades:20,tp:100,sl:100})");
assert.ok(run('oneReplay.trades.length')>0);
assert.equal(run('oneReplay.trades.every((t,i,a)=>t.exitIndex===t.entryIndex+1 && (!i || t.entryIndex>=a[i-1].exitIndex))'),true);
assert.equal(run("simulateBacktest({ticks:momentumTicks.slice(0,104),sym:'R_75',strategy:'even_odd',stake:1,confidence:0,tp:100,sl:100}).stopReason"),'Not enough ticks to settle the next contract');
run("S.connected=false; S.balance=10000; S.openContracts=[]; S.simDaily=null; S.risk={dailyLoss:100,maxStakePct:5,maxLossStreak:5,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.ticks['1HZ100V']=[...momentumTicks]; S.tickCounts['1HZ100V']=20; S.auto={running:true,startedAt:Date.now(),startBalance:10000,strategy:'one_tick_momentum',symbol:'1HZ100V',stake:1,curStake:1,blocks:[],maxTrades:10,tp:100,sl:100,conf:0,trades:0,wins:0,losses:0,pnl:0,lossStreak:0,totalStake:0,totalPayout:0,recovery:'none',recoveryState:{},log:[]};");
run('autoTick()');
assert.equal(run('S.openContracts[0].dur'),1);
run("S.tickCounts['1HZ100V']++; S.ticks['1HZ100V'].push(101.20); settleMock()");
assert.equal(run('S.openContracts.length'),0);
assert.equal(run('S.auto.trades'),1);
assert.equal(run('S.auto.wins'),1);
// Ensemble requires enough transitions and a non-extreme RSI.
run("var ensembleTicks=Array.from({length:100},(_,i)=>100+([0,1,0,2,0,4,0,6,0,8][i%10]/100))");
assert.equal(run("autoDecision('R_75','digit_ensemble',ensembleTicks).type"),'DIGITEVEN');
assert.equal(run("autoDecision('R_75','digit_ensemble',[...Array(59).fill(100),100.09])"),null);
assert.equal(run("defaultBots().find(b=>b.id==='v100_turbo').symbol"),'1HZ100V');
console.log('One-tick and ensemble checks passed');
// Evaluation resolves against the immediately following tick of the same symbol.
run("S.precisionKnown.R_75=2; S.aiLog=[]; S.feed='simulation'; S.feedGeneration=80; S.selected='R_75'; S.ticks.R_75=[...Array(19).fill(100),100.09]; S.tickCounts.R_75=10;");
run('aiPredict(false); aiPredict(true)');
assert.equal(run('S.aiLog.length'),1,'one prediction per symbol tick');
assert.ok(Math.abs(run('S.aiLog[0].dist.reduce((a,b)=>a+b,0)')-100)<1e-9,'scores must sum to 100');
run("S.tickCounts.R_50=11; resolveAI('R_50',100.123)");
assert.equal(run('S.aiLog[0].resolved'),null,'other symbols must not resolve this prediction');
run("S.tickCounts.R_75=11; resolveAI('R_75',100.02)");
assert.equal(run('S.aiLog[0].actual'),2);
assert.equal(run('S.aiLog[0].resolved'),false);
run("aiPredict(false); S.tickCounts.R_75=13; resolveAI('R_75',100.03)");
assert.equal(run('S.aiLog[0].expired'),'Next tick missed');
assert.equal(run('S.aiLog[0].actual'),null);
run("aiPredict(false); expirePendingPredictions('Feed changed')");
assert.equal(run('S.aiLog[0].expired'),'Feed changed');
// Uniform ten-class probabilities have a multiclass Brier score of 0.9.
run("var uniform={modelVersion:3,sym:'R_75',source:'simulation',resolved:true,digit:3,actual:3,dist:Array(10).fill(10)}; var other={...uniform,source:'deriv'}; var stats=aiCalibration([uniform,other], 'R_75','simulation')");
assert.equal(run('stats.count'),1);
assert.equal(run('stats.hitRate'),100);
assert.ok(Math.abs(run('stats.brier')-.9)<1e-12);
assert.equal(run("aiCalibration([{...uniform,actual:4}], 'R_75','simulation').count"),0,'inconsistent outcomes must be excluded');
assert.equal(run("aiCalibration([{...uniform,dist:[20,10,10,10,10,10,10,10,5,5]}], 'R_75','simulation').count"),0,'hit rate excludes a stored selected digit inconsistent with the top score');
run("S.aiLog=[{...uniform,modelVersion:AI_MODEL_VERSION,feedGeneration:S.feedGeneration,source:'deriv',sym:'R_75',createdTick:13,resolved:null,actual:null}]; S.tickCounts.R_75=14; resolveAI('R_75',100.03)");
assert.equal(run('S.aiLog[0].resolved'),null,'a different feed must not resolve an old prediction');

console.log('Prediction timing and calibration checks passed');
// Multi-market scanner selects using only data available at entry.
run("var marketFixtures=Object.fromEntries(SYMBOLS.map((m,k)=>[m.sym,Array.from({length:120},(_,i)=>i<100?100+((i+k)%10)/100:100+(k===1?.09:.00))])); var counts=Object.fromEntries(SYMBOLS.map(m=>[m.sym,20])); var noFuture=scanMarkets(marketFixtures,99); var originalChoice=JSON.stringify(noFuture)");
assert.equal(run('alignedSimulationMarkets(marketFixtures,counts)'),true);
run("marketFixtures[SYMBOLS[1].sym][110]=100.02");
assert.equal(run('JSON.stringify(scanMarkets(marketFixtures,99))'),run('originalChoice'),'future prices must not affect scanner decisions');
run("var scanReplay=simulateBacktest({ticks:marketFixtures.R_75,sym:'R_75',strategy:'multi_market',markets:marketFixtures,stake:1,confidence:0,maxTrades:2,tp:100,sl:100})");
assert.ok(run('scanReplay.trades.length')>0);
assert.equal(run('scanReplay.trades[0].symbol'),run('noFuture.symbol'));
assert.equal(run('scanReplay.trades[0].entryPrice'),run('marketFixtures[scanReplay.trades[0].symbol][scanReplay.trades[0].entryIndex]'));
assert.equal(run('scanReplay.trades[0].profit'),run('simulateSettlement(scanReplay.trades[0],marketFixtures[scanReplay.trades[0].symbol][scanReplay.trades[0].exitIndex]).profit'));
run("counts[SYMBOLS[1].sym]++");
assert.equal(run('alignedSimulationMarkets(marketFixtures,counts)'),false);
assert.equal(run("simulateBacktest({ticks:marketFixtures.R_75,sym:'R_75',strategy:'multi_market',stake:1}).stopReason"),'Aligned simulation markets required');
run("S.feed='simulation'; S.connected=false; S.balance=10000; S.risk={dailyLoss:100,maxStakePct:5,maxLossStreak:5,timer:0}; S.simDaily=null; S.openContracts=[]; S.ticks=marketFixtures; S.tickCounts=Object.fromEntries(SYMBOLS.map(m=>[m.sym,20])); S.auto={running:true,startedAt:Date.now(),startBalance:10000,strategy:'multi_market',symbol:'R_100',stake:1,curStake:1,blocks:[],maxTrades:10,tp:100,sl:100,conf:0,trades:0,wins:0,losses:0,pnl:0,lossStreak:0,totalStake:0,totalPayout:0,recovery:'none',recoveryState:{},log:[]}; var liveChoice=scanMarkets(S.ticks);");
run('autoTick()');
assert.equal(run('S.openContracts[0].symbol'),run('liveChoice.symbol'));
assert.equal(run("defaultBots().find(b=>b.id==='scanner_bot').strategy"),'multi_market');
console.log('Multi-market scanner checks passed');
// Half-Kelly uses the decision score and illustrative profit rate, capped at base stake.
assert.ok(Math.abs(run("simulatedKellyStake(100,100,60,'DIGITEVEN')")-(100*((.6*.95-.4)/.95)/2))<1e-9);
assert.equal(run("simulatedKellyStake(100,2,90,'DIGITEVEN')"),2);
assert.equal(run("simulatedKellyStake(100,100,20,'DIGITEVEN')"),0);
assert.equal(run("simulatedKellyStake(100,100,101,'DIGITEVEN')"),null);
assert.equal(run("simulatedKellyStake(100,100,60,'UNKNOWN')"),null);
run("var kTicks=Array.from({length:130},(_,i)=>100+(i%25<13?.02:.01)); var kReplay=simulateBacktest({ticks:kTicks,sym:'R_75',strategy:'even_odd',stake:100,confidence:0,recovery:'kelly',maxTrades:4,tp:1000,sl:1000,maxStakePct:100}); var kDec=autoDecision('R_75','even_odd',kTicks.slice(0,100)); var kExpected=simulatedKellyStake(10000,100,kDec.win,kDec.type)");
assert.ok(run('kReplay.trades.length')>0);
assert.ok(Math.abs(run('kReplay.trades[0].stake')-run('kExpected'))<1e-9);
assert.ok(run('kReplay.trades.every(t=>t.stake<=100)'));
run("var noKelly=simulateBacktest({ticks:fixture,sym:'R_75',strategy:'even_odd',stake:100,confidence:0,recovery:'kelly',maxTrades:4,tp:1000,sl:1000})");
assert.equal(run('noKelly.trades.length'),0,'non-positive Kelly sizes should be skipped');
run("S.feed='simulation'; S.connected=false; S.balance=10000; S.risk={dailyLoss:1000,maxStakePct:5,maxLossStreak:5,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.simDaily=null; S.openContracts=[]; S.ticks.R_75=kTicks.slice(0,100); S.tickCounts.R_75=100; S.auto={running:true,startedAt:Date.now(),startBalance:10000,strategy:'even_odd',symbol:'R_75',stake:100,curStake:100,blocks:[],maxTrades:10,tp:1000,sl:1000,conf:0,trades:0,wins:0,losses:0,pnl:0,lossStreak:0,totalStake:0,totalPayout:0,recovery:'kelly',recoveryState:{},log:[]}; autoTick()");
assert.ok(Math.abs(run('S.openContracts[0].stake')-run('kExpected'))<1e-9,'auto-trader and replay must size identically');
assert.equal(run("defaultBots().find(b=>b.id==='kelly').recovery"),'kelly');
console.log('Half-Kelly simulator checks passed');
// Demo-only broker automation must fail closed on ambiguous or real accounts.
assert.equal(run("isVerifiedDemoAccount({is_virtual:1})"),true);
assert.equal(run("isVerifiedDemoAccount({account_type:'demo'})"),true);
assert.equal(run("isVerifiedDemoAccount({account_type:'real',is_virtual:'0'})"),false);
assert.equal(run("isVerifiedDemoAccount({account_type:'demo',is_virtual:'0'})"),false);
assert.equal(run("isVerifiedDemoAccount({})"),false);
const botControls={autoStake:'1',autoMaxTrades:'3',autoTP:'10',autoSL:'10',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'};
for(const [id,value] of Object.entries(botControls)) element(id).value=value;
element('autoGuard').checked=false;
ctx.window.confirm=()=>true;
run("S.connected=true; S.feed='deriv'; S.ws=socket; S.isDemo=true; S.accountId='VRTC456'; S.currency='USD'; S.balance=10000; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.manualOrder=null; S.uncertainOrder=null; S.accountContracts=[]; S.openContracts=[]; S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%10<9?0.09:0.02)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.auto.running=false;");
// Prior recovery fixtures intentionally used incomplete records; isolate the next live-order fixture.
store.set('dbx_account_contracts','[]'); store.set('dbx_uncertain_order','null');
const botBefore=sent.length;
run('startAutoTrader(); autoTick()');
assert.equal(run('S.auto.running'),true);
assert.equal(run('S.auto.mode'),'account');
assert.equal(sent.length,botBefore+1);
assert.equal(sent.at(-1).proposal,1);
assert.equal(run('S.auto.trades'),0,'proposal requests are not purchases');
ctx.botReq=sent.at(-1).req_id;
run("handleManualOrderMessage({req_id:botReq,proposal:{id:'demoquote',ask_price:1,payout:1.95}},socket)");
assert.equal(sent.at(-1).buy,'demoquote');
assert.ok(run('S.uncertainOrder'),'write-ahead marker must exist before buy');
ctx.botBuyReq=sent.at(-1).req_id;
run("handleManualOrderMessage({req_id:botBuyReq,buy:{contract_id:999}},socket)");
assert.equal(run('S.auto.trades'),1);
assert.equal(run('S.accountContracts[0].status'),'OPEN');
assert.equal(sent.at(-1).proposal_open_contract,1);
const beforeOpenTick=sent.length;
run("S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); autoTick()");
assert.equal(sent.length,beforeOpenTick,'must wait for account contract settlement');
run("handleAccountContractMessage({proposal_open_contract:{contract_id:999,is_sold:1,profit:.95},subscription:{id:'bot-sub'}},socket)");
assert.equal(run('S.auto.wins'),1);
assert.ok(Math.abs(run('S.auto.pnl')-.95)<1e-9);
const afterBotSettlement=sent.length;
run("S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); autoTick()");
assert.equal(sent.length,afterBotSettlement+1);
assert.equal(sent.at(-1).proposal,1);
ctx.botReq=sent.at(-1).req_id;
run('stopAutoTrader()');
run("handleManualOrderMessage({req_id:botReq,proposal:{id:'latequote',ask_price:1,payout:1.95}},socket)");
assert.equal(sent.at(-1).proposal,1,'stopped bots must not buy late quotes');
run("S.isDemo=false; S.auto.running=false; S.manualOrder=null; S.uncertainOrder=null; S.accountContracts=[]; startAutoTrader()");
assert.equal(run('S.auto.running'),false,'real-account automation remains unavailable');
console.log('Deriv demo bot lifecycle checks passed');
// A lost buy response must stop the demo bot and preserve its uncertain marker.
run("S.isDemo=true; S.connected=true; S.feed='deriv'; S.ws=socket; S.accountId='VRTC456'; S.balance=10000; S.accountContracts=[]; S.manualOrder=null; S.uncertainOrder=null; S.auto.running=false; S.tickTimes.R_75=Date.now(); S.tickCounts.R_75++;");
run('startAutoTrader(); autoTick()'); ctx.botReq=sent.at(-1).req_id;
run("handleManualOrderMessage({req_id:botReq,proposal:{id:'uncertain-demo',ask_price:1,payout:1.95}},socket)");
assert.equal(sent.at(-1).buy,'uncertain-demo');
run("failManualOrder('Connection lost')");
assert.equal(run('S.auto.running'),false);
assert.ok(run('S.uncertainOrder'));
const afterBotUncertain=sent.length;
run('startAutoTrader(); autoTick()');
assert.equal(sent.length,afterBotUncertain,'unresolved buys must block a restarted bot');
assert.equal(run('S.auto.running'),false);
// Simulate verified acknowledgement before independent start-race fixtures.
run('acknowledgeUncertainOrder()');
// Confirming a start must not proceed if the socket has changed while the dialog is open.
run("S.uncertainOrder=null; S.manualOrder=null; S.accountContracts=[]; S.isDemo=true; S.connected=true; S.ws=socket;");
ctx.window.confirm=()=>{ctx.socket.readyState=3; return true;};
run('startAutoTrader()');
assert.equal(run('S.auto.running'),false);
ctx.socket.readyState=1; ctx.window.confirm=()=>true;
console.log('Deriv demo bot failure and start-race checks passed');
// Loss limits must be rechecked when the quote arrives, not only when requested.
run("S.connected=true; S.feed='deriv'; S.isDemo=true; S.accountId='VRTC456'; S.ws=socket; S.balance=10000; S.accountContracts=[]; S.manualOrder=null; S.uncertainOrder=null; S.auto.running=false; S.tickCounts.R_75++; S.tickTimes.R_75=Date.now();");
run('startAutoTrader(); autoTick()');
ctx.botReq=sent.at(-1).req_id;
run('S.auto.pnl=-9.5');
const beforeLimitQuote=sent.length;
run("handleManualOrderMessage({req_id:botReq,proposal:{id:'over-budget',ask_price:1,payout:1.95}},socket)");
assert.equal(sent.length,beforeLimitQuote,'a stale risk budget must not result in a purchase');
assert.equal(run('S.auto.running'),false);
// Actual quoted profit, not the historical strategy score, gates a demo purchase.
element('autoMinProfit').value='1';
run("S.accountContracts=[]; S.manualOrder=null; S.uncertainOrder=null; S.auto.running=false; S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); startAutoTrader(); autoTick()");
ctx.botReq=sent.at(-1).req_id;
const beforeLowProfit=sent.length;
run("handleManualOrderMessage({req_id:botReq,proposal:{id:'low-profit',ask_price:1,payout:1.95}},socket)");
assert.equal(sent.length,beforeLowProfit,'below-minimum quote must not buy');
assert.equal(run('S.auto.running'),true,'low-profit quote is skipped without stopping');
assert.equal(run('S.uncertainOrder'),null);
run('stopAutoTrader()');
element('autoMinProfit').value='0.95';
run("S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); startAutoTrader(); autoTick()");
ctx.botReq=sent.at(-1).req_id;
run("handleManualOrderMessage({req_id:botReq,proposal:{id:'at-minimum',ask_price:1,payout:1.95}},socket)");
assert.equal(sent.at(-1).buy,'at-minimum');
run("failManualOrder('test cleanup',true); S.uncertainOrder=null; stopAutoTrader()");
element('autoMinProfit').value='0.50';
// A stale market price must not trigger an account proposal.
run("S.accountContracts=[]; S.manualOrder=null; S.uncertainOrder=null; S.auto.running=false; S.tickTimes.R_75=Date.now()-11000; startAutoTrader()");
const beforeStale=sent.length;
run('autoTick()');
assert.equal(sent.length,beforeStale);
run('stopAutoTrader()');
console.log('Deriv demo bot pre-buy and stale-data checks passed');
assert.equal(run("safeContractId('123456')"),true);
assert.equal(run("safeContractId('9007199254740993')"),false);
assert.equal(run("safeContractId('0')"),false);
console.log('Contract identifier validation checks passed');
// Chronological comparison runs independent halves with fresh warm-up and state.
run(`var splitFixture=Array.from({length:420},(_,i)=>100+(i%10)/100);
var splitOptions={ticks:splitFixture,sym:'R_75',strategy:'even_odd',stake:1,confidence:0,recovery:'none',maxTrades:50,tp:1000,sl:1000};
var splitResult=replayHoldout(splitOptions);
var firstExpected=simulateBacktest({...splitOptions,ticks:splitFixture.slice(0,210)});
var secondExpected=simulateBacktest({...splitOptions,ticks:splitFixture.slice(210)});`);
assert.equal(run('splitResult.split'),210);
assert.equal(run('JSON.stringify(splitResult.first)'),run('JSON.stringify(firstExpected)'));
assert.equal(run('JSON.stringify(splitResult.second)'),run('JSON.stringify(secondExpected)'));
assert.equal(run('splitResult.second.equity[0]'),10000);
assert.equal(run('replayHoldout({...splitOptions,ticks:splitFixture.slice(0,201)})'),null);
run(`var changedFuture=splitFixture.slice(); changedFuture.fill(123,210); var changedSplit=replayHoldout({...splitOptions,ticks:changedFuture})`);
assert.equal(run('JSON.stringify(changedSplit.first)'),run('JSON.stringify(splitResult.first)'),'future half must not affect earlier result');
run(`var aligned=Object.fromEntries(SYMBOLS.map(s=>[s.sym,splitFixture.slice()])); var multiSplit=replayHoldout({...splitOptions,strategy:'multi_market',markets:aligned});`);
assert.notEqual(run('multiSplit.first.stopReason'),'Aligned simulation markets required');
assert.notEqual(run('multiSplit.second.stopReason'),'Aligned simulation markets required');
console.log('Chronological split replay checks passed');
// Sparse transitions use an explicit frequency prior, not a fixed 70% transition weight.
run(`S.feed='simulation'; var sparse=Array.from({length:20},(_,i)=>i===0||i===19?100.09:100.00); var model=predictDistribution('R_75',sparse);`);
assert.equal(run('model.transitions'),1);
assert.ok(run('model.conf')<80,'one transition must not be presented as near-certain');
assert.ok(Math.abs(run('model.dist.reduce((a,b)=>a+b,0)')-100)<1e-9);
assert.equal(run('model.dist.every(v=>Number.isFinite(v)&&v>0)'),true);
run(`var future=sparse.concat([100.05,100.06]); var observedOnly=predictDistribution('R_75',future.slice(0,20))`);
assert.equal(run('JSON.stringify(observedOnly)'),run('JSON.stringify(model)'),'future observations cannot affect earlier prediction');
assert.equal(run("predictDistribution('R_75',Array(19).fill(100))"),null);
assert.ok(Math.abs(run("aiCalibration([uniform], 'R_75','simulation').brierSkill"))<1e-12);
assert.equal(run("aiCalibration([{...uniform,modelVersion:2}], 'R_75','simulation').count"),0,'older model versions must not contaminate evaluation');
// The scanner must use the least frequent digit for its strongest Differs frequency.
run(`S.ticks={R_75:Array.from({length:90},(_,i)=>100+([0,1,2,3,4,6,7,8,9][i%9])/100)}; var scannerResult=computeSignals().find(x=>x.sym==='R_75')`);
assert.equal(run('scannerResult.signal'),'DIFFERS 5');
assert.equal(run('scannerResult.win'),100);
console.log('Smoothed prediction, version isolation and frequency checks passed');
// Every built-in preset refers to an implemented strategy and recognized sizing mode.
assert.equal(run("defaultBots().length"),24);
assert.equal(run("defaultBots().every(b=>Object.hasOwn(STRATEGIES,b.strategy) && (!b.recovery || ['none','dalembert','ai','martingale','fibonacci','oscar','paroli','kelly'].includes(b.recovery)))"),true);
assert.equal(run("autoDecision('R_75','dcircles',[...Array(50).fill(100),...Array(10).fill(100.01)]).barrier"),2,'Differs should select a least-frequent digit');
// Actual settled gains and losses, not strategy scores, form the session statistics.
run("S.auto={mode:'account',strategy:'even_odd',running:false,stake:1,curStake:1,recovery:'none',pnl:0,wins:0,losses:0,lossStreak:0,totalPayout:0,log:[],recoveryState:{},trades:2}; onAutoSettle({type:'DIGITEVEN',stake:1,profit:.5,win:true}); onAutoSettle({type:'DIGITEVEN',stake:1,profit:-.8,win:false})");
assert.ok(Math.abs(run('S.auto.totalPayout')-1.7)<1e-9,'partial payouts are included');
assert.match(element('autoStats').innerHTML,/50\.0%/);
assert.match(element('autoStats').innerHTML,/0\.63/);
assert.match(element('autoStats').innerHTML,/USD 0\.50/);
assert.match(element('autoStats').innerHTML,/USD 0\.80/);
assert.match(element('autoStats').innerHTML,/USD -0\.15/);
// Zero-P/L settlements appear separately and remain in the win-rate denominator.
run("S.auto.breakEven=1; S.auto.totalPayout+=1; renderAutoStats()");
assert.match(element('autoStats').innerHTML,/33\.3%/);
assert.match(element('autoStats').innerHTML,/>1<\/b><span>Zero P\/L/);
assert.match(element('autoStats').innerHTML,/Implied return \(approx\.\)/);
assert.match(element('autoStats').innerHTML,/Win rate \(all settled\)/);
console.log('Preset mapping and settled performance checks passed');
// The session card is money, not arithmetic. A 44-settlement session paying
// USD 13.00 across 33 wins printed "USD 0.393939393939" for the average win and
// "USD +0.0454545454545" for the average result, two lines under "USD 1.00".
{
  run("S.auto={mode:'account',currency:'USD',strategy:'even_odd',running:false,stake:1,curStake:1,recovery:'none',pnl:2,wins:33,losses:11,breakEven:0,lossStreak:0,totalStake:44,totalPayout:46,grossWins:13,grossLosses:11,log:[],recoveryState:{},trades:44}; renderAutoStats()");
  const card=element('autoStats').innerHTML;
  assert.equal(run('fmtCents(0.393939393939)'),'0.39','a computed average is rounded to cents');
  assert.match(card,/USD 0\.39<\/b><span>Average win/,'the average win reads as money');
  assert.match(card,/USD 1\.00<\/b><span>Average loss/,'an exact average keeps its cents');
  assert.match(card,/USD \+0\.05<\/b><span>Average result/,'the average result is rounded and signed');
  assert.doesNotMatch(card,/USD [-+]?\d+\.\d{3,}/,'no money cell prints a raw quotient');
  // A sub-cent average still rounds rather than reverting to a long float.
  run("S.auto.grossWins=0.11; S.auto.wins=33; renderAutoStats()");
  assert.match(element('autoStats').innerHTML,/USD 0\.00<\/b><span>Average win/,'a fraction of a cent rounds to cents');
  run("S.auto.pnl=0; S.auto.trades=0; S.auto.wins=0; S.auto.losses=0; S.auto.breakEven=0; S.auto.totalStake=0; S.auto.totalPayout=0; S.auto.grossWins=0; S.auto.grossLosses=0; renderAutoStats()");
}
console.log('Session statistics read as money, not raw quotients');
// Exercise every built-in preset's actual strategy on deterministic data. These are
// implementation fixtures, not evidence of future performance or broker support.
run(`
 var presetTicks=Array.from({length:100},(_,i)=>100+[2,2,2,2,3][i%5]/100);
 var flatMoveTicks=Array.from({length:100},(_,i)=>100+Math.floor(i/10)/100);
 var boomTicks=[...Array(91).fill(100),...Array.from({length:9},(_,i)=>100+(i+1)*.1)];
 var reversalTicks=[...Array.from({length:56},(_,i)=>100+(i%10)/100),100.02,100.04,100.06,100.08];
 var crossEnd=crossTicks.findIndex((_,i)=>autoDecision('R_75','macd_cross',crossTicks.slice(0,i+1))?.type==='CALL');
 var crossFixture=crossTicks.slice(0,crossEnd+1);
 var presetFixtures={apex:presetTicks,speed:presetTicks,over:presetTicks,evenodd:presetTicks,match:presetTicks,mart:presetTicks,dal:presetTicks,boom:boomTicks,step:momentumTicks,rsi:momentumTicks,dcircles:presetTicks,risefall:momentumTicks,fib:presetTicks,oscar:presetTicks,antimart:presetTicks,kelly:presetTicks,macd:crossFixture,bb_squeeze:squeezeTicks,diff90:presetTicks,over1:presetTicks,ai_ens:ensembleTicks,v100_turbo:momentumTicks,streak_rev:reversalTicks};
`);
const expectedTypes={apex:'DIGITOVER',speed:'DIGITOVER',over:'DIGITOVER',evenodd:'DIGITEVEN',match:'DIGITDIFF',mart:'DIGITOVER',dal:'DIGITOVER',boom:'PUT',step:'CALL',rsi:'PUT',dcircles:'DIGITDIFF',risefall:'CALL',fib:'DIGITOVER',oscar:'DIGITOVER',antimart:'DIGITOVER',kelly:'DIGITOVER',macd:'CALL',bb_squeeze:'CALL',diff90:'DIGITDIFF',over1:'DIGITOVER',ai_ens:'DIGITEVEN',v100_turbo:'CALL',streak_rev:'DIGITODD'};
for(const [id,type] of Object.entries(expectedTypes)){
 ctx.presetId=id;
 const decision=run("autoDecision('R_75',defaultBots().find(b=>b.id===presetId).strategy,presetFixtures[presetId])");
 assert.ok(decision,`${id} should produce a signal for its fixture`);
 assert.equal(decision.type,type,`${id} contract direction`);
 assert.ok(Number.isFinite(decision.win) && decision.win>=0 && decision.win<=100,`${id} score range`);
 assert.equal(decision.duration||5,id==='v100_turbo'?1:5,`${id} contract duration`);
 if(decision.type.startsWith('DIGIT')) assert.ok(Number.isInteger(decision.barrier) && decision.barrier>=0 && decision.barrier<=9);
}
// Scanner uses separate per-market buffers, not the selected-symbol fixture.
run("var scannerFixture={}; SYMBOLS.forEach(m=>scannerFixture[m.sym]=presetTicks)");
assert.equal(run('scanMarkets(scannerFixture).type'),'DIGITOVER');
assert.equal(run("defaultBots().find(b=>b.id==='scanner_bot').strategy"),'multi_market');
assert.equal(Object.keys(expectedTypes).length+1,run('defaultBots().length'));
// Flat moves are not discarded from bot direction scores, and ties do not signal.
assert.ok(Math.abs(run("autoDecision('R_75','rise_fall',flatMoveTicks).win")-100*9/99)<1e-9);
assert.equal(run("autoDecision('R_75','rise_fall',Array(100).fill(100))"),null);
assert.equal(run("autoDecision('R_75','one_tick_momentum',[...Array(99).fill(100),100.01]).win"),10);
assert.equal(run("autoDecision('R_75','boom_crash',boomTicks).win"),0,'spike score is observed opposite direction, not a fabricated fixed 60%');
assert.equal(run("autoDecision('R_75','custom',presetTicks,['buy_even','buy_odd'])"),null,'ambiguous builder actions must not silently choose one');
assert.equal(run("autoDecision('R_75','custom',presetTicks,['even'])"),null,'builder requires an action');
console.log('All built-in preset signal fixture checks passed');
// The readout must show the price at the precision the broker quoted, or the last
// digit on screen is not the digit the contract settles on.
run("S.precisionKnown.R_75=4");
assert.equal(run("displayMarketPrice(1108.1234,'R_75')"), '1,108.1234', 'the verified precision formats the price');
run("S.ticks.R_75=Array(60).fill(1108.1234); S.tickCounts.R_75=60; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;");
assert.equal(run("computeIndicators('R_75').find(r=>r[0]==='Price')[1]"), '1,108.1234', 'the indicator table formats at the verified precision too');
run("delete S.precisionKnown.R_75");
assert.equal(run("displayMarketPrice(1108.1234,'R_75')"), '1,108.12', 'an unverified market falls back to the table');
run("S.ticks.R_75=[]; S.tickCounts.R_75=0; S.tickTimes.R_75=null;");
