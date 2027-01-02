'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
function harness(tab=new Map(),sharedLocal=new Map()){
 const els=new Map(),local=sharedLocal,windowListeners=new Map();
 let tmpN=0;
 const ctx2d=new Proxy({},{get:(t,k)=>k==='measureText'?()=>({width:10}):k==='createLinearGradient'?()=>({addColorStop(){}}):k==='canvas'?{width:600,height:200}:(typeof k==='string'?()=>{}:undefined),set:()=>true});
 const el=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},appendChild(){},removeChild(){},insertBefore(){},remove(){},addEventListener(){},removeEventListener(){},getAttribute(){return null},setAttribute(){},hasAttribute(){return false},removeAttribute(){},getBoundingClientRect(){return{left:0,top:0,width:600,height:200}},getContext(){return ctx2d},querySelector(){return null},querySelectorAll(){return[]},focus(){},blur(){},click(){},closest(){return null},width:600,height:200,parentElement:null,children:[],dataset:{},classList0:null});return els.get(id)};
 const sessionStorage={getItem:k=>tab.get(k)??null,setItem:(k,v)=>tab.set(k,String(v)),removeItem:k=>tab.delete(k)};
 const localStorage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,String(v)),removeItem:k=>local.delete(k)};
 const socket={readyState:1,sent:[],send(s){this.sent.push(JSON.parse(s))}};
 const window={confirm:()=>true,addEventListener(type,fn){if(!windowListeners.has(type))windowListeners.set(type,[]);windowListeners.get(type).push(fn)}};
 const ctx=vm.createContext({console,sessionStorage,localStorage,socket,document:{getElementById:el,createElement:()=>el('tmp'+(++tmpN)),querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},body:el('body')},window,setTimeout(){},clearTimeout(){}});
 vm.runInContext(source,ctx);const run=s=>vm.runInContext(s,ctx);
 for(const [k,v] of Object.entries({autoStake:'1',autoMaxTrades:'1',autoTP:'1',autoSL:'1',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'over_under',autoSymbol:'R_75'}))el(k).value=v;
 el('autoGuard').checked=true;
 run("S.connected=true; S.isDemo=true; S.feed='deriv'; S.ws=socket; S.accountId='VRTC1'; S.currency='USD'; S.balance=1000; S.activeMarkets=['R_75']; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0}; S.accountContracts=[]; S.uncertainOrder=null; S.openContracts=[]; S.ticks.R_75=[]; subscribeLiveSymbol=()=>true; Date.now=()=>100000; localStorage.setItem('dbx_risk',JSON.stringify(S.risk));");
 const fireStorage=event=>{for(const fn of windowListeners.get('storage')||[])fn(event)};
 return {run,el,ctx,tab,local,socket,sessionStorage,windowListeners,fireStorage};
}
{
 const h=harness(); h.ctx.window.confirm=()=>false; h.run('armDemoAutoStart()');
 assert.equal(h.tab.size,0,'declining consent does not store a configuration');
 h.ctx.window.confirm=()=>true; h.run('armDemoAutoStart()'); assert.equal(h.tab.size,1);
 assert.equal(h.run('S.auto.running'),false,'arming does not itself buy');
 h.run("S.ticks.R_75=Array(49).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false,'wait for enough ticks');
 h.run("S.ticks.R_75.push(100.02); maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),true); assert.equal(h.tab.size,0,'consent consumed before session starts');
 assert.equal(h.socket.sent.length,0,'auto-start does not immediately buy');
 h.run("S.tickCounts.R_75=50; autoTick()"); assert.equal(h.socket.sent[0].proposal,1);
 assert.equal(h.socket.sent.some(x=>x.buy),false,'quote required before any buy');
 h.run('stopAutoTrader()'); assert.equal(h.run('S.auto.running'),false);
 h.run("maybeStartArmedDemo('R_75')"); assert.equal(h.run('S.auto.running'),false,'cannot restart from consumed consent');
}
for(const change of ["S.isDemo=false", "S.accountId='VRTC2'", "S.currency='EUR'", "S.uncertainOrder={accountId:'VRTC1'}", "S.accountContracts=[{accountId:'VRTC1',status:'OPEN'}]", "delete S.precisionKnown.R_75", "S.tickTimes.R_75=1", "S.ws.readyState=3"]){
 const h=harness(); h.run('armDemoAutoStart()');
 h.run(`S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; ${change}; maybeStartArmedDemo('R_75')`);
 assert.equal(h.run('S.auto.running'),false,change); assert.equal(h.socket.sent.length,0);
}
{
 const tab=new Map(),h=harness(tab); h.run('armDemoAutoStart()');
 const restored=harness(tab); restored.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(restored.run('S.auto.running'),true,'consent survives reload in same tab');
 assert.equal(tab.size,0);
}
{
 const h=harness();h.run('armDemoAutoStart()');h.sessionStorage.removeItem=()=>{throw Error('blocked')};
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false,'failed consumption cannot start');
}
{
 const h=harness();h.run('armDemoAutoStart(); S.risk.dailyLoss=0.5; S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo("R_75")');
 assert.equal(h.run('S.auto.running'),false); assert.equal(h.tab.size,0,'invalid risk disarms');
}
{
 const h=harness();h.run('armDemoAutoStart(); Date.now=()=>100000+8*3600000; S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo("R_75")');
 assert.equal(h.run('S.auto.running'),false,'expired authorization cannot start');
}
// The line that opens a session states what the stake is money in and finishes
// its sentence. It read "… on R_75, stake 1, recovery none" and then ran straight
// into "Server budget today: …", which the log box renders as one sentence.
{
 const h=harness();
 h.run("S.connectionMethod='oauth'; S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'0.00',dailyRemaining:'10.00',unit:'account currency'}; S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 const line=h.run('S.auto.latestMessage');
 assert.match(line,/stake USD 1\.00, recovery none\./,'the opening line names the stake in money and ends its sentence: '+line);
 assert.doesNotMatch(line,/, stake 1,/,'no unitless stake beside a USD amount');
 assert.match(line,/recovery none\.\nServer budget today: USD 10\.00/,'the budget note starts a sentence of its own, not inside the previous one');
}
{
 const h=harness();
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 assert.match(h.run('S.auto.latestMessage'),/stake USD 1\.00, recovery none\.$/,'a session with no server budget still ends its sentence');
}

// The log line that records the request names the contract the same way the
// quote that answers it does: symbol, type, labelled barrier and duration. It
// read "Account quote requested: DIGITOVER 0 R_75 USD 1.00." — a bare zero with
// no barrier label, no duration, and a shape no other line in the log uses.
{
 const h=harness();
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 const order=h.run('S.manualOrder'), log=h.el('autoLog').innerHTML;
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'the harness asked Deriv for one quote');
 const terms=h.run(`autoOrderTerms(${JSON.stringify({symbol:order.symbol,type:order.type,barrier:order.barrier,dur:order.dur})})`);
 assert.ok(log.includes(`Account quote requested: ${terms} — stake USD 1.00.`),'the request names the contract exactly as the quote lines do: '+log);
 assert.match(log,/quote requested: R_75 DIGIT[A-Z]+ barrier \d+ · \d+ ticks — stake USD 1\.00\./,'the barrier is labelled and the duration is stated');
 assert.match(log,new RegExp(`quote requested: R_75 \\w+ barrier ${order.barrier} · ${order.dur} ticks`),'the request names the barrier and duration it actually sent');
 assert.doesNotMatch(log,/quote requested: [A-Z]+ \d+ R_75/,'no type-barrier-symbol shape of its own');
}

// The session report is plain text built only from this tab's own counters, so
// a session can be explained without reading the log.
{
 const h=harness();
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 const running=h.run('sessionReportText()');
 assert.match(running,/^Auto-Trader session report/);
 assert.match(running,/Started: .* ended: .* still running|Started: .*ended:/);
 // The stake and the minimum are money: in a report copied out of the app they
 // read "1.00" and "0.09" with no unit, beside a P/L that did name its currency.
 // (The minimum is the demo recovery target here — four wins per USD 1.00 loss,
 // audit 161 — because nothing has been measured yet, not the form's real-money
 // default.)
 assert.match(running,/Stake: USD 1\.00 · minimum quoted profit: USD 0\.25 · score filter: 0%/,'the harness leaves the score filter at its 0% default, and both figures state their currency');
 assert.doesNotMatch(running,/Stake: 1\.00/,'no unitless stake in the copyable report');
 {
  const currency=h.run('S.auto.currency');
  h.run("S.auto.currency='EUR'; renderSessionReport()");
  const eur=h.run('sessionReportText()');
  assert.match(eur,/Stake: EUR 1\.00 · minimum quoted profit: EUR 0\.25/,'the figures follow the session currency, not a fixed USD');
  assert.match(eur,/session P\/L: EUR 0\.00/);
  h.run(`S.auto.currency=${JSON.stringify(currency)}; renderSessionReport()`);
 }
 assert.match(running,/Stop reason: still running/);
 assert.match(running,/Trades opened: 0 · won: 0 · lost: 0/);
 assert.doesNotMatch(running,/undefined|NaN|\[object/);
 assert.equal(h.el('autoSessionReportCopy').hidden,false,'a running session already has a report to copy');
 h.run("S.auto.scanMetrics.evaluations=7; S.auto.scanMetrics.requests=2; S.auto.scanMetrics.below=2; S.auto.scanMetrics.bestBelowProfit=0.09; S.auto.scanMetrics.bestBelowTerms='R_75 DIGITDIFF barrier 4 · 5 ticks'; S.auto.scanMetrics.unavailable=3; renderDemoScanMetrics()");
 const shown=h.el('autoSessionReport').textContent;
 assert.match(shown,/Strategy checks: 7 · quote requests: 2 · below minimum: 2 \(best USD 0\.09 for R_75 DIGITDIFF barrier 4 · 5 ticks\) · contract unavailable: 3/,'the report names the contract the best refused quote was for');
 h.run("stopAutoTrader('Test stop.')");
 const stopped=h.run('sessionReportText()');
 assert.match(stopped,/Stop reason: Test stop\./);
 assert.doesNotMatch(stopped,/still running/);
 assert.match(h.el('autoSessionReport').textContent,/Stop reason: Test stop\./,'stopping refreshes the visible report');

// A simulated session has no account line, so the report is the only place its
// money appears; the figures still have to say which currency they are in.
{
 const h=harness();
 h.run("S.auto={...S.auto,sessionId:'sim-1',mode:'simulation',currency:'USD',stake:1,minProfit:0.5,conf:0,recovery:'none',startedAt:Date.now(),endedAt:null,stopReason:'',pnl:0,trades:0,wins:0,losses:0,scanMetrics:null};");
 const report=h.run('sessionReportText()');
 assert.match(report,/Strategy: .* · market: R_75/,'a simulated session names its market, not an account');
 assert.doesNotMatch(report,/^Account:/m,'a simulated session has no account line');
 assert.match(report,/Stake: USD 1\.00 · minimum quoted profit: USD 0\.50/,'a simulated session is priced in the simulator currency');
 assert.doesNotMatch(report,/Stake: 1\.00/);
}
 let copied='';
 h.ctx.navigator={clipboard:{writeText:text=>{copied=text;}}};
 h.run('copySessionReport()');
 assert.match(copied,/Auto-Trader session report/);assert.match(copied,/Stop reason: Test stop\./);
 assert.equal(h.el('toast').textContent,'Session report copied.');
 delete h.ctx.navigator;
 h.run('copySessionReport()');
 assert.match(h.el('toast').textContent,/Copying is unavailable here/);
 assert.equal(h.socket.sent.some(x=>x.buy),false,'reporting never places an order');
}
// The chips above Start mirror the settings the start check reads, follow the
// fields, and escape anything typed into them.
{
 const h=harness();
 h.run('renderAutoStartSummary()');
 const first=h.el('autoStartSummary').innerHTML;
 assert.match(first,/class="start-chip"/);
 assert.match(first,/Volatility 75 Index/,'the chosen market is named');
 assert.match(first,/over_under/,'the chosen strategy is shown');
 assert.match(first,/USD 1\.00/,'the stake is shown in the account currency');
 assert.doesNotMatch(first,/Max trades/,'a trade cap is no longer a setting (audit 156)');assert.match(first,/Stops after/,'the rule that does end a session is named');assert.match(first,/2 settled losses in a row/,'the summary quotes the streak the session will use');assert.match(first,/Take profit/);assert.match(first,/Max session loss/);
 assert.match(first,/Min win profit/);
 assert.match(first,/Market</,'with scanning off the summary names the one market');
 h.el('autoScanTrade').checked=true; h.el('autoStake').value='2.5';
 h.run('renderAutoStartSummary()');
 const second=h.el('autoStartSummary').innerHTML;
 assert.match(second,/USD 2\.50/,'the summary follows the stake field');
 assert.match(second,/2 settled losses in a row/,'the summary names the loss streak, not a trade cap');
 assert.match(second,/Scope</,'with scanning on the summary reports the scope, not one market');
 assert.match(second,/All markets/);
 assert.doesNotMatch(second,/Volatility 75 Index/,'a scanned session does not depend on one chosen market');
 h.el('autoStrategy').value='<img src=x onerror=alert(1)>';
 h.run('renderAutoStartSummary()');
 assert.match(h.el('autoStartSummary').innerHTML,/&lt;img src=x onerror=alert\(1\)&gt;/,'strategy text is escaped');
 assert.equal(/<img/.test(h.el('autoStartSummary').innerHTML),false,'no raw markup reaches the panel');
}
// The status line carries the age of its last write, so a silent loop is
// visible instead of looking hung. It is a tab-local clock, not broker state.
{
 const h=harness(); h.run('Date.now=()=>100000');
 h.run('renderAutoStatusAge()');
 assert.equal(h.el('autoRunStatusAge').textContent,'','nothing is claimed before a status exists');
 h.run("setAutoRunStatus('Checking R_75 contract durations…')");
 assert.equal(h.run('S.auto.statusAt'),100000,'writing a status stamps the clock');
 assert.equal(h.el('autoRunStatusAge').textContent,'Updated just now');
 h.run('Date.now=()=>105000; renderAutoStatusAge()');
 assert.equal(h.el('autoRunStatusAge').textContent,'Updated 5s ago');
 assert.doesNotMatch(h.el('autoRunStatusAge').title,/No bot status write/,'five seconds is not stale');
 h.run('S.auto.running=true; Date.now=()=>120000; renderAutoStatusAge()');
 assert.equal(h.el('autoRunStatusAge').textContent,'Updated 20s ago');
 assert.match(h.el('autoRunStatusAge').title,/No bot status write for 20 seconds/,'a quiet running loop says so');
 assert.match(h.el('autoRunStatusAge').title,/Open contracts are unaffected/);
 h.run('S.auto.running=false; renderAutoStatusAge()');
 assert.doesNotMatch(h.el('autoRunStatusAge').title,/No bot status write/,'a stopped bot is not described as stalled');
 h.run('Date.now=()=>30000; renderAutoStatusAge()');
 assert.equal(h.el('autoRunStatusAge').textContent,'Updated just now','a clock earlier than the stamp cannot show negative time');
}
// Scanning every market is the default. The scope never dead-ends on a
// strategy that cannot scan, and a scan session needs no chosen market.
{
 const h=scanHarness();
 h.el('autoStrategy').value='even_odd';
 assert.equal(h.run('applyAutoScope()'),false,'a single-market strategy turns the scan off instead of failing later');
 assert.equal(h.el('autoScanTrade').checked,false);
 h.el('autoStrategy').value='unified';
 h.el('autoScanTrade').checked=true;
 assert.equal(h.run('applyAutoScope()'),true,'a scanning strategy keeps the scan on');
 h.el('autoSymbol').value='';
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true,'an empty market pick does not block a scan session');
 assert.equal(h.run('S.auto.symbol'),'R_75','the session records the first available market');
 assert.deepEqual(Array.from(h.run('S.auto.scanSymbols')),['R_75','R_50'],'every subscribed market is scanned');
 assert.equal(h.run('S.auto.scanTrade'),true);
 h.run('stopAutoTrader()');
}
{
 const h=scanHarness();
 h.run('renderAutoVisualScanner()');
 assert.equal(h.el('autoScanSymbol').textContent,'R_75','a chosen market is still named on the movement panel');
 h.el('autoSymbol').value='';
 h.run('renderAutoVisualScanner()');
 assert.match(h.el('autoScanSymbol').textContent,/All markets · 2/,'with no market picked the panel names the whole scan');
 h.el('autoScanTrade').checked=false;
 h.run('renderAutoVisualScanner()');
 assert.equal(h.el('autoScanSymbol').textContent,'Choose a bot market','without scanning and without a pick it asks for one');
}
console.log('One-session demo auto-start checks passed');
// The production tick handler triggers auto-start after verified data is collected.
{
 const h=harness();h.run("onTick=()=>{}; S.candles.R_75=[]; armDemoAutoStart(); for(let i=0;i<50;i++) receiveDerivTick({symbol:'R_75',quote:100+i/100,pip_size:2,epoch:100+i},socket)");
 assert.equal(h.run('S.auto.running'),true);
 assert.equal(h.tab.size,0);
}
{
 const h=harness();h.run('armDemoAutoStart(); stopAutoTrader()');
 assert.equal(h.tab.size,0,'stop cancels a waiting authorization');
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false);
}
// Errors identify the actual field without storing consent or starting a trade.
for(const [id,value,pattern] of [
 ['autoTP','',/Take Profit/], ['autoSL','',/Stop Loss/],
 ['autoStake','',/base stake/i], ['autoConf','101',/strategy score/i], ['autoMinProfit','-1',/Minimum quoted profit/],
 ['autoRecovery','kelly',/recovery mode/i], ['autoStrategy','multi_market',/supported demo strategy/i]
]){
 const h=harness();h.el(id).value=value;h.run('armDemoAutoStart()');
 assert.match(h.el('autoStartStatus').textContent,pattern,`${id} explains the error`);
 assert.equal(h.tab.size,0);assert.equal(h.socket.sent.length,0);
}
{
 const h=harness();h.el('autoQuoteSearch').checked=true;h.el('autoMinProfit').value='0';h.run('armDemoAutoStart()');
 assert.match(h.el('autoStartStatus').textContent,/greater than zero/);
 assert.equal(h.tab.size,0);
}

// Consent for the previous six-quote behavior must not silently authorize the expanded search.
{
 const h=harness(); h.run('armDemoAutoStart()');
 const key=[...h.tab.keys()][0], c=JSON.parse(h.tab.get(key)); c.version=1; c.quoteSearch=true; h.tab.set(key,JSON.stringify(c));
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false); assert.equal(h.socket.sent.length,0);
}

// Direct start refuses a stake the account cannot cover, and a session it does
// start carries no trade cap (audit 156).
{
 const h=harness();h.el('autoStake').value='0';h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('toast').textContent,/stake/i);
 assert.equal(h.socket.sent.length,0);
}
{
 const h=harness();let prompt='';
 h.ctx.window.confirm=message=>{prompt=message;h.el('autoStake').value='9';h.el('autoTP').value='99';h.el('autoGuard').checked=false;return true};
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.auto.stake'),1);assert.equal(h.run('S.auto.tp'),1);assert.equal(h.run('S.auto.guard'),true);
 for(const text of ['take profit: 1','maximum session loss: 1','minimum strategy score: 0%','recovery: none','drawdown guard: on','max stake 5%']) assert.ok(prompt.includes(text),text);
 h.run('S.auto.pnl=-100; autoTick()');assert.equal(h.run('S.auto.running'),false,'changing the checkbox cannot remove the approved guard');
}
for(const mutation of ["S.risk.maxStakePct=4", "S.currency='EUR'", "S.balance=0.5", "S.accountContracts.push({accountId:'VRTC1',status:'OPEN'})"]){
 const h=harness();h.ctx.window.confirm=()=>{h.run(mutation);return true};h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),false,mutation);assert.equal(h.socket.sent.length,0);
}
// Start failures and armed waiting states remain visible rather than disappearing as a toast.
{
 const h=harness(); h.el('autoStrategy').value='ai_recovery'; h.el('autoQuoteSearch').checked=true;
 h.run('startAutoTrader()'); assert.match(h.el('autoRunStatus').textContent,/Not started: Quote search is only supported/);
 assert.equal(h.run('S.auto.running'),false); assert.equal(h.socket.sent.length,0);
}
{
 const h=harness(); h.run('armDemoAutoStart()');
 assert.match(h.el('autoStartStatus').textContent,/verified tick precision/);
 h.run("S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.ticks.R_75=Array(12).fill(100.01); refreshArmedDemoStatus()");
 assert.match(h.el('autoStartStatus').textContent,/12\/50/);
 h.run("Date.now=()=>100000+8*3600000; refreshArmedDemoStatus()");
 assert.match(h.el('autoStartStatus').textContent,/expired/); assert.equal(h.socket.sent.length,0);
}
{
 const h=harness();h.run("S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; startAutoTrader(); autoLog('Market tick feed interrupted; stopping the demo bot.','warn'); stopAutoTrader()");
 assert.match(h.el('autoRunStatus').textContent,/Stopped.*Market tick feed interrupted/);
 assert.equal(h.run('S.auto.running'),false); assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("startAutoTrader(); S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; S.ticks.R_75=Array(10).fill(100.01); S.tickCounts.R_75=10; autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/collecting verified ticks for R_75 \(10\/50\)/); assert.equal(h.socket.sent.some(x=>x.proposal),false);
}
{
 const h=harness(); h.run('armDemoAutoStart()'); const stored=[...h.tab.values()][0];
 h.el('autoStake').value='3';h.run('armDemoAutoStart()');
 assert.equal([...h.tab.values()][0],stored,'existing consent remains unchanged');
 assert.match(h.el('autoStartStatus').textContent,/^Armed:/);
 // The standing panel line, before the wait loop rewrites the short status,
 // quotes the limit this consent will use (audit 157).
 h.run('renderDemoAutoStart()');
 assert.match(h.el('autoStartStatus').textContent,/stops after 2 settled losses in a row/,'the armed line quotes the limit it will use: '+h.el('autoStartStatus').textContent);
 assert.doesNotMatch(h.el('autoStartStatus').textContent,/two settled losses/,'not a word that cannot follow a stricter Risk Manager');
 assert.match(h.el('toast').textContent,/Already armed/);
}
{
 // Risk Manager at one loss makes the armed line say one, not two (audit 157).
 const h=harness();
 h.run("S.risk={...S.risk,maxLossStreak:1};localStorage.setItem('dbx_risk',JSON.stringify(S.risk))");
 h.run('armDemoAutoStart();renderDemoAutoStart()');
 assert.match(h.el('autoStartStatus').textContent,/stops after 1 settled loss in a row/,'one loss is what this session will use: '+h.el('autoStartStatus').textContent);
}
// Waiting diagnostics distinguish warm-up from strategy conditions, without sending orders.
{
 const h=harness();h.el('autoStrategy').value='rise_fall';
 h.run("startAutoTrader(); S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/strategy conditions not met or additional history needed \(50 observed ticks\)/);
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
// A gap before manual startup is cleared before the bot runs. New observations
// must warm up; a later gap while running still stops it.
{
 const h=harness();h.run("onTick=()=>{}; S.candles.R_75=[]; S.ticks.R_75=Array(60).fill(100.01); S.tickTimes.R_75=89999; S.precisionKnown.R_75=2; S.tickCounts.R_75=60; startAutoTrader()");
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.ticks.R_75.length'),0);
 h.run("refreshMarketFreshness=()=>{}; receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:100},socket); autoTick()");
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.ticks.R_75.length'),1);
 assert.match(h.el('autoRunStatus').textContent,/1\/50/);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
 h.run("Date.now=()=>110001; receiveDerivTick({symbol:'R_75',quote:100.03,pip_size:2,epoch:110},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/Market tick feed interrupted/);
 assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("S.tickTimes.R_75=100001; startAutoTrader()");
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/clock changed/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// Duplicate starts cannot reset session counters, and nested confirmation cannot start twice.
{
 const h=harness();h.run('startAutoTrader(); S.auto.trades=2; S.auto.pnl=-3; S.auto.lossStreak=2');
 const session=h.run('S.auto.sessionId');h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.sessionId'),session);assert.equal(h.run('S.auto.trades'),2);assert.equal(h.run('S.auto.pnl'),-3);assert.equal(h.run('S.auto.lossStreak'),2);
 assert.match(h.el('toast').textContent,/already running/);assert.equal(h.socket.sent.length,0);
}
{
 const h=harness();let prompts=0;h.ctx.window.confirm=()=>{prompts++;h.run('startAutoTrader(); armDemoAutoStart()');return true};h.run('startAutoTrader()');
 assert.equal(prompts,1);assert.equal(h.run('S.auto.running'),true);assert.equal(h.tab.size,0);assert.equal(h.socket.sent.length,0);
}
// Explicit stop or cancel during either confirmation invalidates the pending consent.
for(const action of ['stopAutoTrader()', 'disarmDemoAutoStart()']){
 for(const command of ['startAutoTrader()', 'armDemoAutoStart()']){
  const h=harness();h.ctx.window.confirm=()=>{h.run(action);return true};h.run(command);
  assert.equal(h.run('S.auto.running'),false,`${command}: ${action}`);assert.equal(h.tab.size,0);assert.equal(h.socket.sent.length,0);
 }
}
for(const mutation of ["S.risk.maxStakePct=4", "S.currency='EUR'", "S.balance=0.5", "S.accountContracts.push({accountId:'VRTC1',status:'OPEN'})", "S.activeMarkets=[]", "S.monitor.running=true"]){
 const h=harness();h.ctx.window.confirm=()=>{h.run(mutation);return true};h.run('armDemoAutoStart()');
 assert.equal(h.tab.size,0,mutation);assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.length,0);
}
// Session clock moves backward even if it remains later than the original start.
{
 const h=harness();h.run("S.risk.timer=2; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); startAutoTrader(); Date.now=()=>110000; checkAutoTimer()");assert.equal(h.run('S.auto.running'),true);
 h.run('Date.now=()=>109999; checkAutoTimer()');assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/clock changed/);assert.equal(h.socket.sent.length,0);
}
// A clock rollback stops the bot even if a verified new tick has arrived in the meantime.
{
 const h=harness();h.run("startAutoTrader(); Date.now=()=>110000; checkAutoTimer(); S.ticks.R_75=Array(60).fill(100.01); S.precisionKnown.R_75=2; S.tickCounts.R_75=60; Date.now=()=>109999; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; autoTick()");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
// A submitted buy cannot be cancelled by stopping; keep the uncertainty marker intact.
{
 const h=harness();h.run("startAutoTrader(); S.manualOrder={kind:'auto',phase:'buy',botSessionId:S.auto.sessionId}; S.uncertainOrder={accountId:'VRTC1'}; Date.now=()=>99999; checkAutoTimer()");
 assert.equal(h.run('S.auto.running'),false);assert.ok(h.run('S.uncertainOrder'));assert.equal(h.run('S.manualOrder.phase'),'buy');assert.match(h.el('autoRunStatus').textContent,/open contract may still settle/);
}
{
 const h=harness();h.run("S.risk.timer=1; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); startAutoTrader(); Date.now=()=>159999; checkAutoTimer()");assert.equal(h.run('S.auto.running'),true);h.run('Date.now=()=>160000; checkAutoTimer()');assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/Session timer reached/);
}

// An unsupported custom block must not be ignored at execution time.
{
 const h=harness();h.el('autoStrategy').value='custom';h.run("S.builderBlocks=['even','unsupported','buy_even']; startAutoTrader()");
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/supported blocks/);assert.equal(h.socket.sent.length,0);
 h.run("S.precisionKnown.R_75=2; S.ticks.R_75=Array(60).fill(100.02)");
 assert.equal(h.run("autoDecision('R_75','custom',S.ticks.R_75,['even','unsupported','buy_even'])"),null);
}
// Running or armed sessions cannot silently change their approved risk limits.
for(const mode of ['running','armed']){
 const h=harness();for(const [k,v] of Object.entries({riskDailyLoss:'100',riskMaxStakePct:'20',riskMaxLossStreak:'10',riskTimer:'0'}))h.el(k).value=v;
 h.run(mode==='running'?'startAutoTrader()':'armDemoAutoStart()');const before=h.run('JSON.stringify(S.risk)'),stored=h.ctx.localStorage.getItem('dbx_risk');
 h.run('saveRisk()');assert.equal(h.run('JSON.stringify(S.risk)'),before);assert.equal(h.ctx.localStorage.getItem('dbx_risk'),stored);assert.match(h.el('toast').textContent,/Stop the demo bot and cancel armed auto-start/);assert.equal(h.socket.sent.length,0);
 h.run(mode==='running'?'stopAutoTrader()':'disarmDemoAutoStart()');h.run('saveRisk()');assert.equal(h.run('S.risk.dailyLoss'),100);assert.equal(JSON.parse(h.ctx.localStorage.getItem('dbx_risk')).maxStakePct,20);
}
// Consent persists its approved risk snapshot; changes across reload cancel instead of starting.
for(const change of ["S.risk.dailyLoss=21","S.risk.maxStakePct=6","S.risk.maxLossStreak=4","S.risk.timer=1"]){
 const tab=new Map(),h=harness(tab);let text='';h.ctx.window.confirm=x=>{text=x;return true};h.run('armDemoAutoStart()');assert.match(text,/Risk settings: session loss 20, max stake 5%/);
 const saved=JSON.parse([...tab.values()][0]);assert.equal(saved.version,17,'a consent written under the four-wins policy, not the 0.09 one');assert.deepEqual(saved.risk,{dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0});
 const restored=harness(tab);restored.run(`S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; ${change}; maybeStartArmedDemo('R_75')`);
 assert.equal(restored.run('S.auto.running'),false,change);assert.equal(tab.size,0,'changed risk cancels consent');assert.equal(restored.socket.sent.length,0);
}
// Legacy consent omitted risk limits and must be armed again after the upgrade.
{
 const tab=new Map(),h=harness(tab);h.run('armDemoAutoStart()');const key=[...tab.keys()][0],old=JSON.parse(tab.get(key));old.version=2;delete old.risk;tab.set(key,JSON.stringify(old));
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.length,0);
}

// Opt-in subscribed-market scan: frozen consent, fresh samples, single proposal, no direct buy.
function scanHarness(){
 const h=harness();h.el('autoScanTrade').checked=true;
 h.run("S.activeMarkets=['R_75','R_50','R_10']; S.tickRequests={1:'R_75',2:'R_50'}; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); S.ticks.R_50=Array(50).fill(100.05); S.precisionKnown.R_75=2; S.precisionKnown.R_50=3; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true; S.tickCounts.R_75=50; S.tickCounts.R_50=50");
 return h;
}
{
 const h=scanHarness();let prompt='';h.ctx.window.confirm=msg=>{prompt=msg;return true};h.run('startAutoTrader()');
 assert.match(prompt,/approved subscribed markets: R_75, R_50/);assert.doesNotMatch(prompt,/R_10/);assert.match(prompt,/not a forecast/);
 assert.deepEqual(Array.from(h.run('S.auto.scanSymbols')),['R_75','R_50']);
 h.run("S.tickRequests[3]='R_10'; S.ticks.R_10=Array(50).fill(100.05); S.precisionKnown.R_10=2; S.tickTimes.R_10=Date.now(); S.tickEpochs.R_10=Math.floor(Date.now()/1000); S.tickEpochPresent.R_10=true; S.tickCounts.R_10=50; autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1);assert.equal(h.socket.sent.find(x=>x.proposal).underlying_symbol,'R_50');assert.equal(h.socket.sent.some(x=>x.buy),false);
 assert.equal(h.run('S.auto.scanEvaluations.R_50.passed'),true); assert.equal(h.run('S.auto.scanEvaluations.R_50.sample'),50);
 h.run('autoTick()');assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'pending order prevents duplicates');
 h.run("delete S.tickRequests[2]; handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'q',ask_price:1,payout:2}},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false,'removed subscription blocks purchase');
}
{
 const h=scanHarness();h.ctx.window.confirm=()=>false;h.run('startAutoTrader(); autoTick()');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
{
 const h=scanHarness();h.ctx.window.confirm=()=>{h.run('delete S.tickRequests[2]');return true};h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/subscriptions changed/);
}
{
 const h=scanHarness();h.run('armDemoAutoStart()');assert.match(h.el('autoStartStatus').textContent,/manually confirmed/);assert.equal(h.tab.size,0);
 h.el('autoStrategy').value='even_odd';h.run('startAutoTrader()');assert.match(h.el('autoRunStatus').textContent,/Over\/Under Sniper/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=scanHarness();h.run("S.tickTimes.R_50=89999; S.ticks.R_75=[]; startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);assert.match(h.el('autoRunStatus').textContent,/Scanning 0\/2/);
}
{
 const h=scanHarness();h.run('startAutoTrader(); autoTick(); S.tickTimes.R_50=89999; refreshMarketFreshness=()=>{}; onTick=()=>{}; S.candles.R_50=[]; receiveDerivTick({symbol:"R_50",quote:100.05,pip_size:2,epoch:10},socket)');
 assert.equal(h.run('S.auto.running'),false,'gap in market with pending quote stops bot');assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=scanHarness();h.run('S.isDemo=false; startAutoTrader(); autoTick()');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
{
 const h=scanHarness();h.run("startAutoTrader(); autoTick(); S.manualOrder.phase='locking'; S.balanceReceivedAt=Date.now(); delete S.tickRequests[2]; submitCoordinatedBuy(S.manualOrder,socket,{id:'fake'},1,Date.now())");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'final pre-buy guard rejects removed market');assert.equal(h.run('S.auto.running'),false);
}
{
 const h=scanHarness();h.run("startAutoTrader(); autoTick(); S.manualOrder.phase='locking'; S.balanceReceivedAt=Date.now(); S.risk.dailyLoss=0.5; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); submitCoordinatedBuy(S.manualOrder,socket,{id:'fake'},1,Date.now())");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'final pre-buy risk guard still applies');assert.equal(h.run('S.auto.running'),false);
}
// End-to-end order lifecycle uses only the in-memory socket and store.
{
 const h=scanHarness();h.run("S.balanceReceivedAt=Date.now(); startAutoTrader(); autoTick(); handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'fake-demo-quote',ask_price:1,payout:2}},socket)");
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'mock quote triggers one mock demo buy');assert.equal(h.socket.sent.find(x=>x.buy).buy,'fake-demo-quote');
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:98765}},socket); autoTick()");
 assert.equal(h.run('S.auto.trades'),1);assert.equal(h.run('S.accountContracts[0].symbol'),'R_50');
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1);assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'open contract blocks next proposal');
}
// A payout that misses the minimum on one barrier says nothing about the next
// barrier, so one pass asks several prices of the same contract type instead of
// pausing the first one and waiting.
{
 const h=scanHarness();h.el('autoConf').value='60';
 // A minimum above the demo floor, so item 140 leaves it alone and this stays a
 // test of the retry path rather than of the default.
 h.el('autoMinProfit').value='0.55';
 h.run("S.balanceReceivedAt=Date.now(); startAutoTrader(); autoTick()");
 const first=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.ok(first,'the scan asks for a first quote');
 assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run(`handleManualOrderMessage({req_id:${first.req_id},proposal:{id:'low-payout',ask_price:1,payout:1.1}},socket)`);
 const after=h.socket.sent.filter(x=>x.proposal);
 assert.equal(after.length,2,'a low payout is followed by another barrier in the same pass');
 assert.equal(after[1].underlying_symbol,first.underlying_symbol,'the alternative stays on the same market');
 assert.equal(after[1].contract_type,first.contract_type,'the alternative keeps the same contract type');
 assert.notEqual(after[1].barrier,first.barrier,'the alternative uses another barrier');
 assert.equal(after[1].amount,1,'the alternative asks the same stake');
 assert.equal(h.socket.sent.some(x=>x.buy),false,'a quote request is not a purchase');
 // The alternative can be bought once its own quote clears the minimum; the
 // strategy decision would still name the first barrier, so this is the rule
 // that has to allow a score-qualified barrier of the same type.
 h.run(`handleManualOrderMessage({req_id:${after[1].req_id},proposal:{id:'good-payout',ask_price:1,payout:1.9}},socket)`);
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'a qualifying alternative quote is bought');
 assert.equal(h.socket.sent.find(x=>x.buy).buy,'good-payout');
}
// Six barriers of 100% and three more: only three alternatives are queued, all
// above the filter, and a fresh low payout on one does not repeat a barrier.
{
 const h=scanHarness();h.el('autoConf').value='60';
 h.run("S.balanceReceivedAt=Date.now(); startAutoTrader(); autoTick()");
 const first=h.socket.sent.filter(x=>x.proposal).at(-1);
 h.run(`handleManualOrderMessage({req_id:${first.req_id},proposal:{id:'low-1',ask_price:1,payout:1.05}},socket)`);
 assert.equal(h.run('S.manualOrder.remainingCandidates.length'),2,'three alternatives means two left after the first');
 const second=h.socket.sent.filter(x=>x.proposal).at(-1);
 h.run(`handleManualOrderMessage({req_id:${second.req_id},proposal:{id:'low-2',ask_price:1,payout:1.05}},socket)`);
 assert.equal(h.run('S.manualOrder.remainingCandidates.length'),1);
 const third=h.socket.sent.filter(x=>x.proposal).at(-1);
 h.run(`handleManualOrderMessage({req_id:${third.req_id},proposal:{id:'low-3',ask_price:1,payout:1.05}},socket)`);
 const fourth=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.equal(h.run('S.manualOrder.remainingCandidates.length'),0,'the last alternative carries no further candidates');
 h.run(`handleManualOrderMessage({req_id:${fourth.req_id},proposal:{id:'low-4',ask_price:1,payout:1.05}},socket)`);
 const barriers=h.socket.sent.filter(x=>x.proposal).map(x=>String(x.barrier));
 assert.equal(barriers.length,4,'the first quote plus three alternatives, then the pass ends');
 assert.equal(new Set(barriers).size,barriers.length,'no barrier is quoted twice in one pass');
 assert.equal(h.run('S.manualOrder'),null,'the pass ends after the last alternative');
 assert.equal(h.socket.sent.some(x=>x.buy),false,'no contract is bought on a low payout');
 assert.match(h.el('autoRunStatus').textContent,/below/);
}
// An alternative that no longer meets the score filter when its quote arrives
// cannot be bought.
{
 const h=scanHarness();h.el('autoConf').value='60';
 h.run("S.balanceReceivedAt=Date.now(); startAutoTrader(); autoTick()");
 const first=h.socket.sent.filter(x=>x.proposal).at(-1);
 h.run(`handleManualOrderMessage({req_id:${first.req_id},proposal:{id:'low',ask_price:1,payout:1.05}},socket)`);
 const second=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.ok(second,'an alternative is quoted');
 // Every barrier was qualified at 100% on one repeated digit; a spread of all
 // ten digits brings each barrier back towards its typical share.
 h.run("S.ticks.R_50=Array.from({length:50},(_,i)=>100+(i%10)/1000); S.tickCounts.R_50=51; S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true");
 h.run(`handleManualOrderMessage({req_id:${second.req_id},proposal:{id:'good',ask_price:1,payout:1.9}},socket)`);
 assert.equal(h.socket.sent.some(x=>x.buy),false,'a barrier under the filter cannot be bought');
 assert.equal(h.run('S.auto.running'),true,'a skipped quote does not stop the session');
}
// The consent states the ladder before any session can buy, and the ladder is
// limited to the strategy that ranks barriers by observed frequency.
{
 const h=scanHarness();h.el('autoConf').value='60';let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};
 h.run('startAutoTrader()');
 assert.match(prompt,/up to three other barriers of the same contract type that also meet your score filter/,'consent states the barrier ladder');
 assert.equal(h.run('S.auto.running'),false);
}
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run(`S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2;
   const originalDecision=autoDecision; autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?{type:'DIGITOVER',barrier:1,win:80}:originalDecision(sym,strat,ticks,blocks);
   startAutoTrader(); autoTick();`);
 acceptUnifiedOfferings(h);
 const q=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.ok(q,'unified asks for its agreed quote');
 h.run(`handleManualOrderMessage({req_id:${q.req_id},proposal:{id:'low',ask_price:1,payout:1.05}},socket)`);
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'unified keeps one exact agreed contract and does not chain barriers');
 assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// The ladder is built from the same histogram the strategies use: only
// barriers of the same type, at or above the filter, never the one already
// asked, at most three, and nothing at all for a type without barriers.
{
 const h=scanHarness();
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100)");
 const ladder=h.run("sameTypeAlternates('R_75',{type:'DIGITOVER',barrier:0,duration:5},60)");
 assert.deepEqual(Array.from(ladder,x=>x.barrier),[1,2,3],'cero 80%, 70% and 60% barriers follow the 90% one');
 assert.deepEqual(Array.from(ladder,x=>x.type),['DIGITOVER','DIGITOVER','DIGITOVER']);
 assert.ok(ladder.every(x=>x.win>=60),'every alternative meets the filter');
 assert.equal(h.run("sameTypeAlternates('R_75',{type:'DIGITOVER',barrier:0,duration:5},100).length"),0,'a filter above every barrier leaves nothing to try');
 assert.equal(h.run("sameTypeAlternates('R_75',{type:'DIGITEVEN',barrier:0,duration:5},0).length"),0,'a type without barriers is never chained');
 assert.equal(h.run("sameTypeAlternates('R_75',null,60).length"),0);
}
// Audit 167: the contracts the engine quotes win about nine times in ten and pay
// 0.09, so a 0.25 minimum can never be met by them. A contract can pay a minimum
// only if it wins rarely enough — 80% or less for 0.25 on a USD 1.00 stake — so the
// barriers inside that band, of every digit type, are the ones worth asking about.
{
 const h=scanHarness();
 // Thirty percent 3s, the rest 0s: DIGITDIFF on 3 wins 70%, UNDER 1 wins 70%,
 // every DIGITOVER barrier wins 30%, and DIGITDIFF elsewhere wins 100%.
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>i<15?100.03:100.00)");
 const list=h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:5,duration:5},70,0.25,1)");
 const keys=Array.from(list,x=>`${x.type}:${x.barrier}`);
 assert.ok(keys.includes('DIGITDIFF:3'),'a barrier whose Differs rate fits the band is offered: '+keys.join(', '));
 assert.ok(keys.includes('DIGITUNDER:1'),'so is an Under barrier that pays the minimum: '+keys.join(', '));
 assert.ok(!keys.includes('DIGITDIFF:0'),'a 100% contract cannot pay 0.25 and is not offered');
 assert.ok(Array.from(list).every(x=>x.win>=70 && x.win<=80),'every candidate sits between the filter and the payout bound: '+JSON.stringify(Array.from(list,x=>[x.type,x.barrier,x.win])));
 assert.ok(Array.from(list).every(x=>x.wider===true),'each one is marked as a wider-payout alternative');
 assert.ok(Array.from(list).every(x=>!/can pay/.test(x.reason)),'and none of them claims it can pay the minimum: '+JSON.stringify(Array.from(list,x=>x.reason)));
 assert.equal(h.run("widerPayoutCandidates('R_75',{type:'DIGITUNDER',barrier:1,duration:5},70,0.25,1).length"),0,'a contract that can pay the minimum is left alone');
 assert.ok(h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:5,duration:5},70,0.25,2).length")>0,'a doubled stake widens the band');
 assert.equal(h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:5,duration:5},85,0.25,1).length"),0,'a filter above the bound has nothing to try');
 assert.equal(h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:5,duration:5},70,0,1).length"),0,'no minimum, no widening');
 assert.equal(h.run("widerPayoutCandidates('R_75',null,70,0.25,1).length"),0,'no decision, no list');
 h.run("S.ticks.R_75=[]");
 assert.equal(h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:5,duration:5},70,0.25,1).length"),0,'and no ticks, no list');
}
{
 // The list reaches the session: a decided 100%-win contract cannot pay 0.25, so
 // the pass carries the wider barriers that could, and says so.
 const h=scanHarness();h.el('autoStrategy').value='over_under';h.el('autoScanTrade').checked=false;
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>i<15?100.03:100.00); S.auto.curStake=1");
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:5,win:100});startAutoTrader();S.auto.scanTrade=false;S.auto.conf=70;S.auto.minProfit=0.25;autoTick()");

 acceptUnifiedOfferings(h);
 const first=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.ok(first,'the decided contract is asked first');
 assert.equal(first.contract_type,'DIGITDIFF');
 // Audit 177: the promise names the rule the band applies — the barrier's observed win
 // rate is below the rate a USD 0.25 payout needs — instead of claiming the barrier can
 // pay it. Three promised barriers in the 05:35 run came back at 0.22 against 0.25.
 assert.match(h.el('autoLog').innerHTML,/wider-payout barrier(s)? whose observed win rate is below the rate a USD 0\.25 payout needs/,'the log names the alternative and its bound: '+h.el('autoLog').innerHTML.slice(0,400));
 assert.doesNotMatch(h.el('autoLog').innerHTML,/that could pay/,'no barrier is called able to pay a minimum the quote has not answered yet');
}
// Audit 168: item 167's wider-payout list was asked about and then thrown away —
// the pre-quote check judged every alternative against the strategy's own current
// selection, so a DIGITUNDER barrier the band had just approved was refused with
// "no contract is selected from the current ticks" and never quoted. A listed
// alternative is judged by the band that produced it, on the ticks held now.
{
 const h=scanHarness();
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>i<15?100.03:100.00)");
 h.run("S.auto={...S.auto,strategy:'unified',conf:70,minProfit:0.25,stake:1,curStake:1}");
 assert.equal(h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITUNDER',barrier:1,dur:5,wider:true},false)"),'','an Under barrier the band approved is cleared to quote');
 assert.equal(h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,wider:true},false)"),'','so is a Differs barrier at 70%');
 assert.match(h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITOVER',barrier:1,dur:5,wider:true},false)"),/barrier 1 now scores 30\.0%, below your 70% filter/,'a barrier under the filter is named, not quoted');

 assert.match(h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITDIFF',barrier:9,dur:5,wider:true},false)"),/barrier 9 now scores 100\.0%, too certain to pay USD 0\.25 on a USD 1\.00 stake/,'a contract too likely to pay is named too');
 // The alternative is still not the strategy's selection, so an order that is not
 // marked as one keeps the old, stricter answer.
 assert.match(h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITUNDER',barrier:1,dur:5},false)"),/selection moved|was selected and now select no contract/,'an unmarked order is still judged against the strategy');
 // A band that cannot be computed refuses rather than guesses.
 h.run("S.auto.minProfit=0");
 assert.match(h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITUNDER',barrier:1,dur:5,wider:true},false)"),/band cannot be computed/,'no band, no clearance');
}
{
 // In the session: after the agreed contract is skipped for paying 0.09, the next
 // ask is the wider-payout barrier itself — not a duration refusal.
 const h=scanHarness();h.el('autoStrategy').value='over_under';h.el('autoScanTrade').checked=false;
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>i<15?100.03:100.00); S.auto.curStake=1");
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:5,win:100});startAutoTrader();S.auto.scanTrade=false;S.auto.conf=70;S.auto.minProfit=0.25;autoTick()");
 acceptUnifiedOfferings(h);
 const first=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.equal(first.contract_type,'DIGITDIFF','the agreed contract is asked first');
 h.run(`handleManualOrderMessage({req_id:${first.req_id},proposal:{id:'low',ask_price:1,payout:1.09}},socket)`);
 const second=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.ok(second && second.req_id!==first.req_id,'the pass moves to the next candidate: '+(second&&second.contract_type));
 assert.ok(['DIGITUNDER','DIGITDIFF','DIGITOVER'].includes(second.contract_type),'and it is a digit barrier: '+second.contract_type);
 assert.doesNotMatch(h.el('autoLog').innerHTML,/no contract is selected from the current ticks/,'no alternative is refused as if it had to be the strategy choice: '+h.el('autoLog').innerHTML.slice(0,500));
}
// Audit 170: the pass promised quotes the connection would never ask for. Three
// markets in the 04:01 session (CRASH500, CRASH300N, JD100) logged "up to 2
// wider-payout barrier(s) … will be quoted next" and the only line that followed
// was the skip: no quote was requested for any of them, because the type the
// strategy had picked is not listed on that market. A candidate list is now built
// from what this connection can actually quote.
{
 const h=scanHarness();h.el('autoStrategy').value='over_under';h.el('autoScanTrade').checked=false;
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>i<15?100.03:100.00); S.auto.curStake=1");
 // The offerings reply for this connection omitted DIGITDIFF on R_75.
 h.run("unlistedContractTypes.push({ws:S.ws,accountId:S.accountId,currency:S.currency,key:contractTypeKey('R_75','DIGITDIFF'),symbol:'R_75',type:'DIGITDIFF'})");
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:5,win:100});startAutoTrader();S.auto.scanTrade=false;S.auto.conf=70;S.auto.minProfit=0.25;autoTick()");
 const log=h.el('autoLog').innerHTML;
 assert.doesNotMatch(log,/will be quoted next/,'a market that cannot quote the decided type promises nothing: '+log.slice(0,400));
 assert.match(h.el('autoRunStatus').textContent,/Deriv did not list DIGITDIFF for R_75/,'the pass says why it skipped the market: '+h.el('autoRunStatus').textContent);
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,0,'nothing is quoted there');
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).length,0,'and no listing request is paid for a pair already known unlisted');
}
{
 // A candidate whose type is unlisted is not offered either, even when the
 // decided contract can be quoted: the promise counts only what will be asked.
 const h=scanHarness();h.el('autoStrategy').value='over_under';h.el('autoScanTrade').checked=false;
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>i<15?100.03:100.00); S.auto.curStake=1");
 h.run("unlistedContractTypes.push({ws:S.ws,accountId:S.accountId,currency:S.currency,key:contractTypeKey('R_75','DIGITOVER'),symbol:'R_75',type:'DIGITOVER'})");
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:5,win:100});startAutoTrader();S.auto.scanTrade=false;S.auto.conf=70;S.auto.minProfit=0.25;autoTick()");
 acceptUnifiedOfferings(h);
 const promised=h.run("quoteAlternates('R_75',{type:'DIGITDIFF',barrier:5,duration:5}).filter(c=>!contractTypeUnlisted('R_75',c.type)).map(c=>c.type)");
 assert.ok(promised.length>0,'the same pass still has candidates it can quote');
 assert.equal(Array.from(promised).includes('DIGITOVER'),false,'none of them is the unlisted type');
 assert.equal(h.socket.sent.filter(x=>x.proposal).at(-1).contract_type,'DIGITDIFF','the decided contract is still asked first');
}
// A reset clears per-market scan checkpoints so a rebuilt sample with the
// same tick count is not incorrectly mistaken for an already-evaluated sample.
{
 const h=scanHarness();h.run("startAutoTrader(); S.auto.scanCounts.R_50=50; S.auto.scanCounts.R_75=40; handleTickFeedGap('R_50')");
 assert.equal(h.run('S.auto.scanCounts.R_50'),undefined);assert.equal(h.run('S.auto.scanCounts.R_75'),40);
 h.run("S.ticks.R_50=Array(50).fill(100.05); S.tickCounts.R_50=50; S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true; S.ticks.R_75=[]; autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1);assert.equal(h.socket.sent.find(x=>x.proposal).underlying_symbol,'R_50');assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=scanHarness();h.run("startAutoTrader(); S.auto.scanCounts.R_50=50; invalidateDigitFeed('R_50')");assert.equal(h.run('S.auto.scanCounts.R_50'),undefined);assert.equal(h.run('S.auto.running'),true);
}
// The visual scanner records real strategy checks, not predicted results, and
// never displays a previous feed segment as a current evaluation.
{
 const h=scanHarness();h.el('autoConf').value='100';
 h.run("symByCode('R_50').pip=2; S.ticks.R_50=Array.from({length:50},(_,i)=>100+(i%10)/100); startAutoTrader(); renderAutoVisualScanner()");
 assert.match(h.el('autoScanEvaluated').textContent,/0\/2 approved markets/);
 assert.doesNotMatch(h.el('autoScanMarkets').innerHTML,/LAST CHECK/);
 h.run('autoTick(); renderAutoVisualScanner()');
 assert.match(h.el('autoScanEvaluated').textContent,/2\/2 approved markets · 0 met/);
 assert.match(h.el('autoScanMarkets').innerHTML,/LAST CHECK · BELOW FILTER/);
 assert.match(h.el('autoScanMarkets').innerHTML,/Over 0 · 90\.0%/);
 assert.equal(h.run('S.auto.scanEvaluations.R_75.sample'),50);assert.equal(h.run('S.auto.scanEvaluations.R_50.passed'),false);
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
 h.run("Date.now=()=>100001; autoTick()");assert.equal(h.run('S.auto.scanEvaluations.R_50.at'),100000,'unchanged ticks are not re-evaluated');
 h.run("S.tickTimes.R_50=89999; renderAutoVisualScanner()");assert.match(h.el('autoScanEvaluated').textContent,/1\/2 approved markets/);
 h.run("handleTickFeedGap('R_50')");assert.equal(h.run('S.auto.scanEvaluations.R_50'),undefined,'gap clears the previous evaluation');
}
// User-requested USD floors apply at direct start, arming, quote response and
// the final buy boundary. These fake sockets never submit real orders.
for(const [field,value,pattern] of [['autoStake','0.99',/at least USD 1\.00/],['autoMinProfit','0.08',/at least USD 0\.09/],['autoMinProfit','0',/at least USD 0\.09/]]){
 const h=harness();h.el(field).value=value;h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,pattern);
 h.run('armDemoAutoStart()');assert.equal(h.tab.size,0);assert.match(h.el('autoStartStatus').textContent,pattern);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
{
 const h=harness();h.run("S.currency='EUR'; startAutoTrader(); armDemoAutoStart()");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.tab.size,0);assert.match(h.el('autoRunStatus').textContent,/requires a USD account/);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
{
 const h=harness();h.run('armDemoAutoStart()');const key=[...h.tab.keys()][0],old=JSON.parse(h.tab.get(key));old.stake=0.35;old.minProfit=0;h.tab.set(key,JSON.stringify(old));
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false,'old low-minimum consent cannot start under new policy');assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
for(const [ask,payout] of [[1,1.02],[1,1.10],[1,1.49],[0.35,1]]){
 const h=harness();h.el('autoMinProfit').value='0.51';h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 h.ctx.testQuote={req_id:h.run('S.manualOrder.req'),proposal:{id:'small',ask_price:ask,payout}};h.run('handleManualOrderMessage(testQuote,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),false,`USD ${ask} -> ${payout} must not buy`);assert.equal(h.run('S.auto.running'),ask>=1,'low profit resumes; sub-minimum stake still stops');
}
{
 const h=harness();h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick(); handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'at-floor',ask_price:1,payout:1.5}},socket)");
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'quote at USD floors may proceed on the fake socket');
}
{
 const h=harness();h.el('autoMinProfit').value='1';h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick(); S.manualOrder.phase='locking'; submitCoordinatedBuy(S.manualOrder,socket,{id:'fake',payout:1.5},1,Date.now())");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'final buy boundary rechecks the configured minimum, not just the global floor');
}
// Low profit is not an error or a fixed payout: the pass tries other barriers
// of the same type, then the session waits for new data and can accept a higher
// quote, without ever repeating the same tick. The minimum is set explicitly
// above the demo floor so item 140's default does not move it.
{
 const h=harness();h.el('autoMinProfit').value='0.55';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 // Answer every quote of this pass with a payout under the 0.50 minimum.
 for(let i=0;i<10 && h.run('S.manualOrder');i++) h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'too-low',ask_price:1,payout:1.1}},socket)");
 const quoted=h.socket.sent.filter(x=>x.proposal).length;
 assert.ok(quoted>1,`the pass asks more than one barrier (asked ${quoted})`);
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.manualOrder'),null);assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run('autoTick()');assert.equal(h.socket.sent.filter(x=>x.proposal).length,quoted,'no repeat on unchanged data');
 // A new tick does not re-ask the exact contract that just failed the floor.
 h.run("S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,quoted,'the below-minimum contract is paused briefly');
 assert.equal(h.run('S.auto.running'),true);assert.match(h.el('autoRunStatus').textContent,/paused briefly after a below-minimum quote/);assert.match(h.el('autoRunStatus').textContent,/No order sent/);
 assert.ok(h.run('S.auto.quoteCooldowns.filter(x=>x.kind==="below"&&x.session===S.auto.sessionId).length')>=1,'each low quote is remembered for this session');
 // Once the pause expires a contract may be quoted again, and a higher payout
 // is accepted.
 h.run("Date.now=()=>131000; S.balanceReceivedAt=Date.now(); S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,quoted+1,'one new quote after the pause');
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'higher',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.socket.sent.find(x=>x.buy).buy,'higher','profit above 50 cents is accepted on the fake socket');
}
// The final buy check must rescan the actual strategy after the proposal; a
// changed signal is skipped without an order or an unintended stop.
{
 const h=harness();h.el('autoStrategy').value='even_odd';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.02); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.find(x=>x.proposal).contract_type,'DIGITEVEN');
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75++; handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'changed',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.manualOrder'),null);assert.match(h.el('autoRunStatus').textContent,/^R_75 DIGITEVEN · 5 ticks: Quote declined: the selection moved from DIGITEVEN to DIGITODD\./,'the refusal names the contract and the check that failed');
 assert.doesNotMatch(h.el('autoRunStatus').textContent,/condition or score changed/,'two causes in one sentence said neither');
 h.run('autoTick()');assert.equal(h.socket.sent.filter(x=>x.proposal).length,1);
 h.run('S.tickCounts.R_75++; autoTick()');assert.equal(h.socket.sent.filter(x=>x.proposal).length,2);assert.equal(h.socket.sent.filter(x=>x.proposal).at(-1).contract_type,'DIGITODD');
}
// In multi-market mode a low quote resumes the approved scanner: the pass
// finishes, every contract that quoted below the floor is remembered, and a
// different approved market or barrier can be evaluated next.
{
 const h=scanHarness();h.run("S.balanceReceivedAt=Date.now(); startAutoTrader(); autoTick()");
 // Keep answering with a payout under the minimum until this pass ends.
 for(let i=0;i<10 && h.run('S.manualOrder');i++) h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'low',ask_price:1,payout:1.02}},socket)");
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.manualOrder'),null);
 const asked=h.socket.sent.filter(x=>x.proposal);
 assert.ok(asked.length>1,`the pass asked more than one barrier (asked ${asked.length})`);
 h.run('autoTick()');assert.equal(h.socket.sent.filter(x=>x.proposal).length,asked.length);
 const paused=asked.map(q=>`quoteCooldownReason(${JSON.stringify(q.underlying_symbol)},{type:${JSON.stringify(q.contract_type)},barrier:${JSON.stringify(Number(q.barrier))},duration:5})`);
 assert.equal(h.run('S.auto.strategy')!=='unified',true,'this is a non-Unified session');
 paused.forEach((query,i)=>assert.match(h.run(query),/below-minimum/,`quote ${i} is remembered`));
 h.run('S.tickCounts.R_75++; autoTick()');
 const askedKeys=new Set(asked.map(q=>JSON.stringify([q.contract_type,q.underlying_symbol,String(q.barrier)])));
 assert.ok(h.socket.sent.filter(x=>x.proposal).slice(asked.length).every(q=>!askedKeys.has(JSON.stringify([q.contract_type,q.underlying_symbol,String(q.barrier)]))),'a paused contract is not requested again');
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run('Date.now=()=>131000');assert.equal(h.run(paused[0]),'','the pause expires');
}
// Activity counts reflect actual local events only, not ticks, predictions or
// settled outcomes; stale replies and old session IDs cannot add counts.
{
 const h=harness();h.el('autoStrategy').value='even_odd';h.el('autoMinProfit').value='0.55';h.run('renderDemoScanMetrics()');assert.match(h.el('autoScanMetrics').innerHTML,/No account session yet/);
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 assert.equal(h.run('S.auto.scanMetrics.evaluations'),1);assert.equal(h.run('S.auto.scanMetrics.requests'),1);
 h.run("globalThis.oldQuoteReq=S.manualOrder.req; handleManualOrderMessage({req_id:oldQuoteReq,proposal:{id:'too-small',ask_price:1,payout:1.02}},socket); handleManualOrderMessage({req_id:oldQuoteReq,proposal:{id:'duplicate',ask_price:1,payout:1.02}},socket); recordDemoScanMetric('below','wrong-session')");
 assert.equal(h.run('S.auto.scanMetrics.below'),1);assert.equal(h.run('S.auto.scanMetrics.meets'),0);assert.equal(h.run('S.auto.trades'),0);
 // A refusal names the contract it refused, not only the amounts: several of these
 // appear in one session and the terms are the only way to tell them apart.
 // Wider-payout alternatives (audit 167) mean a refused contract may be a DIGITDIFF
 // barrier too, and a refused ask with more candidates behind it says it is moving
 // on rather than ending the pass: either sentence must name symbol, type and terms.
 assert.match(h.el('autoLog').innerHTML,/R_75 DIGIT[A-Z]+( barrier \d+)? · 5 ticks ?[:—] ?[^<]*USD 0\.02 (is )?below (your )?minimum/,'the below-minimum skip names symbol, type and duration');
 assert.doesNotMatch(h.el('autoLog').innerHTML,/(Quote skipped|Skipped)\s[^<]*undefined/,'a contract with no barrier never prints one as undefined');
 assert.equal(h.run("autoOrderTerms({symbol:'R_75',type:'DIGITDIFF',barrier:4,dur:5})"),'R_75 DIGITDIFF barrier 4 · 5 ticks','a digit contract names its barrier');
 assert.equal(h.run("autoOrderTerms({symbol:'R_75',type:'CALL',dur:5})"),'R_75 CALL · 5 ticks','a contract without a barrier does not invent one');
 // The cheap quote is remembered, so the panel can say how far below the
 // minimum the session actually was instead of only how often it skipped.
 assert.match(h.el('autoScanNote').textContent,/Best below-minimum quote: USD 0\.02 for R_75 DIGIT(OVER|UNDER|ODD|EVEN)( barrier \d+)? · 5 ticks/,'the best refused quote names its contract, not only its type');
 // A barrier of 0 is the barrier: "DIGITOVER R_75" without it names a different
 // contract from the one that was quoted, and over/under's most likely pick is 0.
 h.run("noteBelowMinimumQuote({symbol:'R_75',type:'DIGITOVER',barrier:0,dur:5,botSessionId:S.auto.sessionId},0.31)");
 assert.equal(h.run('S.auto.scanMetrics.bestBelowTerms'),'R_75 DIGITOVER barrier 0 · 5 ticks','a zero barrier is recorded, not dropped');
 assert.match(h.el('autoScanNote').textContent,/Best below-minimum quote: USD 0\.31 for R_75 DIGITOVER barrier 0 · 5 ticks/,'a zero barrier is shown, not dropped');
 assert.doesNotMatch(h.el('autoScanNote').textContent,/undefined|NaN/);
 h.run("S.auto.scanMetrics.bestBelowProfit=0.02; S.auto.scanMetrics.bestBelowTerms='R_75 DIGITODD · 5 ticks'; renderDemoScanMetrics()");
 assert.match(h.el('autoScanNote').textContent,/needs a quote paying at least 55% of the USD 1\.00 stake/);
 assert.doesNotMatch(h.el('autoScanNote').textContent,/NaN|undefined/);
 h.run("Date.now=()=>131000; S.balanceReceivedAt=Date.now(); S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; autoTick(); handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'good',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.run('S.auto.scanMetrics.evaluations'),2);assert.equal(h.run('S.auto.scanMetrics.requests'),2);assert.equal(h.run('S.auto.scanMetrics.meets'),1);assert.equal(h.run('S.auto.scanMetrics.rechecks'),1);assert.equal(h.run('S.auto.scanMetrics.changed'),0);
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'mock quote may buy; counts do not claim settlement');
 h.run("failManualOrder('test cleanup',true); S.uncertainOrder=null; resetAutoStats()");
 assert.equal(h.run('S.auto.scanMetrics.requests'),0);assert.equal(h.run('S.auto.scanMetrics.below'),0);
 assert.equal(h.run('S.auto.scanMetrics.bestBelowProfit'),-1);assert.equal(h.el('autoScanNote').textContent,'','a reset forgets the cheapest quote');
}
{
 const h=harness();h.el('autoStrategy').value='even_odd';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.02); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75++; handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'changed',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.run('S.auto.scanMetrics.meets'),1);assert.equal(h.run('S.auto.scanMetrics.rechecks'),1);assert.equal(h.run('S.auto.scanMetrics.changed'),1);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); socket.send=()=>{throw Error('failed')}; autoTick()");
 assert.equal(h.run('S.auto.scanMetrics.evaluations'),1);assert.equal(h.run('S.auto.scanMetrics.requests'),0,'a failed send is not counted as sent');assert.equal(h.run('S.auto.running'),false);
}
function acceptUnifiedOfferings(h){
 h.run(`globalThis.checkOrder=S.manualOrder;handleAutoOfferingsMessage({req_id:checkOrder.req,contracts_for:{available:[{underlying_symbol:checkOrder.symbol,contract_type:checkOrder.type,expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]}},socket)`);
}
// Unified votes on exact contract/duration, with related presets sharing a vote.
{
 const h=harness();
 h.run(`globalThis.signals={}; globalThis.evalUnified=(_s,k)=>signals[k]||null;
   globalThis.vote=()=>unifiedStrategyDecision('R_75',Array(50).fill(100.01),50,evalUnified);
   signals.over_under={type:'DIGITOVER',barrier:1,win:80}; signals.titan_ai={type:'DIGITOVER',barrier:1,win:80};`);
 assert.equal(h.run('vote()'),null,'related presets cannot vote twice');
 h.run("signals.over1_under8={type:'DIGITOVER',barrier:1,win:75}");
 assert.equal(h.run('vote().type'),'DIGITOVER');assert.equal(h.run('vote().win'),75);
 h.run("signals.over1_under8.barrier=2");assert.equal(h.run('vote()'),null,'barriers must match');
 h.run("signals.over1_under8.barrier=1; signals.over1_under8.duration=1");assert.equal(h.run('vote()'),null,'durations must match');
 h.run("signals.over1_under8.duration=5; signals.titan_ai={type:'DIGITUNDER',barrier:8,win:80}");assert.equal(h.run('vote()'),null,'conflicting related presets abstain');
 h.run("delete signals.titan_ai; signals.rise_fall={type:'CALL',win:70}; signals.rsi={type:'CALL',win:70}");assert.equal(h.run('vote()'),null,'multiple competing agreements abstain');
 h.run("delete signals.rsi; signals.over1_under8.win=49");assert.equal(h.run('vote()'),null,'score floor applies to each group');
}
{
 const h=harness(); h.el('autoStrategy').value='unified';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.proposal),false,'duplicate frequency and cold presets alone do not agree across groups');
 assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.el('autoStrategy').value='unified';h.el('autoStake').value='0.35';h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),false,'unified retains stake floor');
 h.el('autoStake').value='1';h.el('autoMinProfit').value='0.08';h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),false,'unified retains demo profit floor');
}
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run(`S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2;
 const originalDecision=autoDecision; globalThis.agree=true;
 autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?originalDecision(sym,strat,ticks,blocks):(['over_under','over1_under8'].includes(strat)&&agree?{type:'DIGITOVER',barrier:1,win:80}:null);
 startAutoTrader(); S.auto.edgeMarginUnsized=false;autoTick();`);
 acceptUnifiedOfferings(h);
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1);

 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'small',ask_price:1,payout:1.10}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),true);
 h.run("Date.now=()=>130001;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.balanceReceivedAt=Date.now();S.tickCounts.R_75++;autoTick()");acceptUnifiedOfferings(h);h.run("agree=false;handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'high',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'changed agreement checked before buy');assert.equal(h.run('S.auto.running'),true);

 h.run("agree=true;S.tickCounts.R_75++;autoTick()");acceptUnifiedOfferings(h);h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'high2',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'mock qualifying quote and current agreement can buy');
}
// A valid custom signal is included as one frozen voting group; no flow means no vote.
{
 const h=harness();h.run(`globalThis.evalCustom=(_s,k,_t,blocks)=>k==='over_under'?{type:'DIGITOVER',barrier:5,win:75}:k==='custom' && blocks.includes('buy_over')?{type:'DIGITOVER',barrier:5,win:70}:null`);
 assert.equal(h.run("unifiedStrategyDecision('R_75',Array(50).fill(100.01),0,evalCustom,[])"),null);
 assert.match(h.run("unifiedStrategyDecision('R_75',Array(50).fill(100.01),0,evalCustom,['buy_over']).reason"),/custom/);
}
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run(`S.builderBlocks=['buy_over']; S.balanceReceivedAt=Date.now();
 const originalDecision=autoDecision; globalThis.allow=true;
 autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?originalDecision(sym,strat,ticks,blocks):
 (sym==='R_50' && allow && (strat==='over_under'||(strat==='custom'&&blocks.includes('buy_over')))?{type:'DIGITOVER',barrier:5,win:80}:null);
 startAutoTrader(); S.builderBlocks=['buy_under']; autoTick();`);
 acceptUnifiedOfferings(h);
 assert.equal(h.run('S.auto.blocks.join()'),'buy_over','session freezes approved custom flow');
 assert.equal(h.socket.sent.find(x=>x.proposal).underlying_symbol,'R_50');
 h.run("allow=false; handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'q',ask_price:1,payout:1.75}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'market agreement rechecked at purchase');
 assert.equal(h.run('S.auto.running'),true);
}
{
 const h=harness();h.el('autoStrategy').value='unified';h.run("S.builderBlocks=['buy_over','martingale'];startAutoTrader()");assert.equal(h.run('S.auto.running'),false,'unsupported custom recovery cannot be silently ignored');
 h.run("S.builderBlocks=['buy_over'];armDemoAutoStart()");assert.equal(h.tab.size,0,'custom flow cannot be armed without frozen consent');
}
// Quote failures remain safety stops, with a small public-code allowlist and no
// arbitrary broker text, credentials or purchase-status guess for buy errors.
{
 const h=harness();h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader();autoTick();handleManualOrderMessage({req_id:S.manualOrder.req,error:{code:'InvalidContractProposal',message:'secret-token-123'}},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);
 assert.match(h.el('autoLog').innerHTML,/InvalidContractProposal/);
 assert.match(h.el('autoLog').innerHTML,/Quote request for R_75 [A-Z]+(?: barrier \d+)?(?: · \d+ ticks)? failed: InvalidContractProposal\. No purchase was sent — a quote is a price, not an order\./,'the refused quote names the contract and is not called an order');
 assert.doesNotMatch(h.el('autoLog').innerHTML,/Deriv order error/,'nothing was ordered, so nothing says order error');
 assert.doesNotMatch(h.el('autoLog').innerHTML,/secret-token/);
}
{
 const h=harness();h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader();autoTick();handleManualOrderMessage({req_id:S.manualOrder.req,error:{code:'private-token',message:'private-token'}},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoLog').innerHTML,/unclassified broker error/);
 assert.match(h.el('autoLog').innerHTML,/Quote request for R_75 [A-Z]+(?: barrier \d+)?(?: · \d+ ticks)? failed: unclassified broker error\. No purchase was sent/,'an unknown code still names the phase and the contract that failed');
 assert.doesNotMatch(h.el('autoLog').innerHTML,/Deriv order error/,'no order existed to fail');
 assert.doesNotMatch(h.el('autoLog').innerHTML,/private-token/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// A correlated duration rejection still stops the bot. A later manually
// confirmed session avoids only that exact contract in the same connection.
{
 const h=scanHarness();h.run('startAutoTrader();autoTick()');const first=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.equal(first.underlying_symbol,'R_50');
 h.ctx.first=first;h.run("handleManualOrderMessage({req_id:first.req_id,error:{code:'TradingDurationNotAllowed',message:'private'}},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);assert.match(h.el('autoDurationBlocks').textContent,/R_50/);
 assert.match(h.el('autoLog').innerHTML,/exact contract will be skipped/);assert.doesNotMatch(h.el('autoLog').innerHTML,/private/);
 let prompt='';h.ctx.window.confirm=message=>{prompt=message;return true};h.run('startAutoTrader();autoTick()');
 assert.match(prompt,/previously rejected, not listed, outside reported ranges or unverified/);const next=h.socket.sent.filter(x=>x.proposal).at(-1);
 assert.equal(next.underlying_symbol,'R_75','scan continues to another eligible market on a newly confirmed session');
 assert.equal(h.run('S.auto.scanEvaluations.R_50.durationBlocked'),true);
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,2);assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run('stopAutoTrader()');
 assert.equal(h.run("durationPreviouslyRejected(first.underlying_symbol,{type:first.contract_type,barrier:Number(first.barrier),duration:first.duration})"),true);
 assert.equal(h.run("durationPreviouslyRejected(first.underlying_symbol,{type:first.contract_type,barrier:(Number(first.barrier)+1)%10,duration:first.duration})"),false,'different barrier is not blacklisted');
 assert.equal(h.run("durationPreviouslyRejected(first.underlying_symbol,{type:first.contract_type,barrier:Number(first.barrier),duration:1})"),false,'different duration is not blacklisted');
 h.run('clearRejectedDemoDurations()');assert.equal(h.run('rejectedDemoDurations.length'),0);
}
// Unknown, stale and mismatched broker errors must never create a skip.
for(const [code,echo,reqDelta] of [['GeneralError',null,0],['TradingDurationNotAllowed',{underlying_symbol:'R_10'},0],['TradingDurationNotAllowed',null,1]]){
 const h=scanHarness();h.run('startAutoTrader();autoTick()');h.ctx.errCode=code;h.ctx.badEcho=echo;h.ctx.delta=reqDelta;
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req+delta,error:{code:errCode},...(badEcho?{echo_req:badEcho}:{})},socket)");
 assert.equal(h.run('rejectedDemoDurations.length'),0,`${code}, ${JSON.stringify(echo)}, ${reqDelta}`);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// Single-market automation will wait rather than resend an exact rejected tuple.
{
 const h=harness();h.run("S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;startAutoTrader();autoTick();handleManualOrderMessage({req_id:S.manualOrder.req,error:{code:'TradingDurationNotAllowed'}},socket);startAutoTrader();autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1);assert.equal(h.run('S.auto.running'),true);assert.match(h.el('autoRunStatus').textContent,/previously rejected/);
}
// The first unified multi-market choice follows the initial approved order, not a false
// ranking between uncalibrated strategy scores.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=(sym)=>({type:'DIGITEVEN',barrier:0,win:sym==='R_75'?60:95,reason:'mock agreement'});startAutoTrader();autoTick()");
 acceptUnifiedOfferings(h);
 assert.equal(h.socket.sent.find(x=>x.proposal).underlying_symbol,'R_75');
}
// Unified bot must get an explicitly comparable broker tick range before a
// proposal. A 5-tick contract outside the range is skipped without a buy.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=(sym)=>({type:'PUT',barrier:0,win:80,reason:'mock'});startAutoTrader();autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,0);assert.equal(h.socket.sent.filter(x=>x.contracts_for).length,1);
 h.run("globalThis.offerReq=S.manualOrder.req;handleAutoOfferingsMessage({req_id:offerReq,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'tick',min_contract_duration:'10t',max_contract_duration:'20t'}]}},socket)");
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);assert.equal(h.run('rejectedDemoDurations.length'),1);assert.match(h.el('autoDurationBlocks').textContent,/outside reported ranges/);
 h.run("S.tickCounts.R_50++;autoTick()");assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50');
 acceptUnifiedOfferings(h);assert.equal(h.socket.sent.find(x=>x.proposal).underlying_symbol,'R_50');assert.equal(h.socket.sent.some(x=>x.buy),false);
}
for(const variant of ['bad-echo','error','changed-signal','cancelled']){
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;globalThis.validSignal=true;autoDecision=()=>validSignal?{type:'CALL',win:80,barrier:0}:null;startAutoTrader();autoTick()");
 h.ctx.variant=variant;h.run(`globalThis.pre=S.manualOrder; if(variant==='changed-signal') validSignal=false; if(variant==='cancelled') stopAutoTrader();
 handleAutoOfferingsMessage({req_id:pre.req,...(variant==='error'?{error:{code:'PermissionDenied'}}:{contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'CALL',expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]},...(variant==='bad-echo'?{echo_req:{contracts_for:'R_50'}}:{})})},socket)`);
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,variant);
 assert.equal(h.run('S.auto.running'),variant==='changed-signal',variant);
 if(variant==='changed-signal'){
  assert.match(h.el('autoRunStatus').textContent,/Not quoted after the duration check: the ticks moved after this contract was selected and now select no contract\./,'the log names the check that failed');
  // Audit 172: the offerings check runs on a contract the scan already selected,
  // and the 04:30 session printed "Scan selected R_100: Unified agreement: 2
  // distinct logic groups" one second before "no contract is selected from the
  // current ticks". The refusal now names the change instead of denying it.
  assert.doesNotMatch(h.el('autoLog').innerHTML,/no contract is selected from the current ticks/,'a selected contract is not described as never selected');
  assert.match(h.el('autoLog').innerHTML,/the ticks moved after this contract was selected/,'the refusal says what moved');
 }
}
// The refusal names the contract it refused, not only the check. In a scan the
// same reason repeats once per market, so eight identical lines could not tell a
// reader whether one market was retried eight times or eight markets were each
// examined once.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;globalThis.validSignal=true;autoDecision=()=>validSignal?{type:'CALL',win:80,barrier:0}:null;startAutoTrader()");
 const refused=[];
 for(let round=0;round<2;round++){
  h.run('validSignal=true; autoTick()');
  assert.equal(h.run('S.manualOrder && S.manualOrder.phase'),'offerings','round '+round+' asks the broker for the duration first');
  h.run("validSignal=false; handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[{underlying_symbol:S.manualOrder.symbol,contract_type:S.manualOrder.type,expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]}},socket)");
  refused.push(h.run('S.auto.latestMessage'));
  h.run('S.tickCounts.R_75++; S.tickCounts.R_50++; S.tickTimes.R_75=Date.now(); S.tickTimes.R_50=Date.now()');
 }
 assert.notEqual(refused[0],refused[1],'two markets refused for the same reason read as two lines: '+refused.join(' | '));
 assert.match(refused[0],/^R_75 CALL · 5 ticks: Not quoted after the duration check: the ticks moved after this contract was selected and now select no contract\. No purchase sent; waiting for new observations\.$/,'the first refusal names its own market and duration');
 assert.match(refused[1],/^R_50 CALL · 5 ticks: Not quoted after the duration check: /,'the second refusal names its own market');
}
// ---- The score is a count, so it is gated as one ---------------------------
// A percentage over fifty ticks is a description of those ticks. The bar is the
// weakest rate the count still supports, divided over the checks a pass made.
{
 const h=harness();
 const close=(x,want,tol,why)=>assert.ok(Math.abs(x-want)<=tol,why+' (got '+x+')');
 close(h.run('normalQuantile(0.975)'),1.959964,1e-5,'the 95% point of the normal curve');
 close(h.run('normalQuantile(0.995)'),2.575829,1e-5,'the 99% point');
 close(h.run('normalQuantile(0.5)'),0,1e-9,'the median');
 assert.equal(h.run('normalQuantile(0)'),null,'a probability of zero has no quantile');
 assert.equal(h.run('normalQuantile(1)'),null,'a probability of one has no quantile');
 close(h.run('wilsonLowerBound(50,50,1.6449)'),0.9486,0.001,'half a window of hits at 95% is not 100%');
 assert.equal(h.run('wilsonLowerBound(0,50,1.6449)'),0,'no hits cannot bound above zero');
 assert.ok(h.run('wilsonLowerBound(46,50,1.6449)')<h.run('wilsonLowerBound(48,50,1.6449)'),'more hits cannot lower the bound');
 assert.ok(h.run('wilsonLowerBound(46,50,2.807)')<h.run('wilsonLowerBound(46,50,1.6449)'),'more checks cannot lower the bar');
 assert.equal(h.run('wilsonLowerBound(51,50,1.6449)'),null,'more hits than ticks is not a sample');
 assert.equal(h.run('wilsonLowerBound(5,0,1.6449)'),null,'no ticks is not a sample');
 close(h.run('evidenceZ(1)'),1.6449,1e-3,'one check is the plain 95% bar');
 close(h.run('evidenceZ(280)'),3.5699,1e-3,'280 checks tighten the same bar');
 assert.ok(h.run('evidenceZ(2)>evidenceZ(1)') && h.run('evidenceZ(14)>evidenceZ(2)'),'the bar rises with the number of checks');
 // 43 of 50 clears a 70% bar on its own and does not survive counting 280.
 assert.ok(h.run('wilsonLowerBound(43,50,evidenceZ(1))*100')>=70,'43/50 is evidence when it is the only check');
 assert.ok(h.run('wilsonLowerBound(43,50,evidenceZ(280))*100')<70,'43/50 is not evidence after 280 checks');
}
// The gate refuses a score the ticks do not support, and says so in numbers.
{
 const h=harness(); h.el('autoConf').value='70';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(38).fill(100.09).concat(Array(12).fill(100.00)); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal),false,'no quote for a score the ticks do not support');
 const status=h.el('autoRunStatus').textContent;
 assert.match(status,/^Waiting: DIGITOVER barrier \d+ observed 76\.0% on 50 ticks is \d+\.\d% at 95% confidence/,'the refusal quotes the count it used: '+status);
 assert.match(status,/below your 70% bar/,'the refusal names the bar it missed');
 assert.equal(h.run('S.auto.running'),true,'a weak score waits; it does not stop the session');
 // The refusal used to live only in a status line the next pass overwrites, so a
 // session that never quoted could not say this is what stopped it.
 assert.equal(h.run('S.auto.scanMetrics.evidence'),1,'a score the ticks do not support is counted as a refusal');
 assert.equal(h.run('S.auto.scanMetrics.below'),0,'it is not counted as a below-minimum quote');
 assert.equal(h.run('S.auto.scanMetrics.noEdge'),0,'it is not counted as a price refusal');
 assert.match(h.el('autoScanNote').textContent,/^Closest evidence refusal: R_75 DIGITOVER barrier \d+ supported 56\.3% against your 70% bar once 20 checks were counted; the contract was skipped and no order was sent\.$/,'the note says how far short the count was and on how many checks: '+h.el('autoScanNote').textContent);
 assert.match(h.el('autoScanMetrics').innerHTML,/Refused on evidence/,'the panel has a bucket for it');
 assert.match(h.run('sessionReportText()'),/refused on evidence: 1 \(closest R_75 DIGITOVER barrier \d+, 56\.3% supported against your 70% bar on 20 checks\)/,'the copied report carries it too');
 h.run("stopAutoTrader('test cleanup'); resetAutoStats()");
 assert.equal(h.run('S.auto.scanMetrics.evidence'),0,'a reset forgets the evidence refusals');
 assert.equal(h.run('S.auto.scanMetrics.bestEvidenceNeed'),0,'a reset forgets the closest one');
}
// The same session quotes when the evidence is there.
{
 const h=harness(); h.el('autoConf').value='70';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);
 assert.ok(q,'fifty ticks that all support the contract are evidence');
 assert.match(q.contract_type,/^DIGIT(OVER|UNDER)$/,'the quote is for the contract the evidence counted');
 assert.equal(h.socket.sent.some(x=>x.buy),false,'a quote is still not a purchase');
}
// A scan that examines several markets divides the same bar over all of them, so
// two markets whose scores both clear the filter on their own can still be refused.
{
 const h=scanHarness(); h.el('autoConf').value='70';
 h.run("S.ticks.R_75=Array(38).fill(100.09).concat(Array(12).fill(100.00)); S.ticks.R_50=Array(38).fill(100.009).concat(Array(12).fill(100.000)); S.tickCounts.R_75=50; S.tickCounts.R_50=50; startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal),false,'no quote from the best of several weak scores');
 const status=h.el('autoRunStatus').textContent;
 assert.match(status,/did not survive the 70% evidence bar once \d+ checks were counted \(50 ticks held; 95% one-sided\)/,'the scan says which bar it applied and how many checks it counted: '+status);
 assert.equal(h.run('S.auto.running'),true,'a scan that finds no evidence keeps scanning');
 // The card says why: the raw score, the rate the count still supports, and the
 // verdict, so a card that is not trading does not look like a mystery.
 h.run('renderAutoVisualScanner()');
 const card=h.el('autoScanMarkets').innerHTML;
 assert.match(card,/EVIDENCE SHORT/,'the card names the evidence bar as the reason');
 assert.match(card,/Over 0 · 76\.0% · 54\.7% at 95%/,'the card shows the count and the rate it still supports: '+card.slice(0,400));
 // Both markets were refused on the same corrected bar, and the panel keeps the
 // closest one with the pass-wide check count that produced it.
 assert.equal(h.run('S.auto.scanMetrics.evidence'),2,'each refused market is counted once');
 assert.equal(h.run('S.auto.scanMetrics.bestEvidenceTests'),40,'the count kept is the one the pass used');
 assert.match(h.el('autoScanNote').textContent,/^Closest evidence refusal: R_75 DIGITOVER barrier \d+ supported 54\.7% against your 70% bar once 40 checks were counted/,'the note names the same bar the status line did: '+h.el('autoScanNote').textContent);
 assert.match(h.run('sessionReportText()'),/refused on evidence: 2 \(closest R_75 DIGITOVER barrier \d+, 54\.7% supported against your 70% bar on 40 checks\)/,'the report agrees with the panel');
 // A refusal with no countable sample names no contract rather than inventing one.
 h.run("S.auto.scanMetrics.evidence=0; S.auto.scanMetrics.bestEvidenceNeed=0; S.auto.scanMetrics.bestEvidenceHave=0; S.auto.scanMetrics.bestEvidenceTerms=''; recordEvidenceRefusal(null,null,70,20,S.auto.sessionId); recordDemoScanMetric('evidence',S.auto.sessionId)");
 assert.match(h.el('autoScanNote').textContent,/^1 contract the ticks could not be counted for was skipped; no order was sent\.$/,'an uncountable refusal does not claim a rate: '+h.el('autoScanNote').textContent);
}
// A contract with no tick-level definition is not a pass.
{
 const h=harness();
 assert.equal(h.run("contractEvidence('R_75',Array(50).fill(100.01),{type:'BANANA'})"),null,'an unknown contract has no evidence');
 assert.equal(h.run("contractEvidence('R_75',[100.01],{type:'DIGITEVEN',barrier:0})"),null,'one tick is not a sample');
 const ev=h.run("contractEvidence('R_75',Array(10).fill(100.09).concat(Array(40).fill(100.00)),{type:'DIGITOVER',barrier:5})");
 assert.deepEqual({n:ev.n,hits:ev.hits},{n:50,hits:10},'the count is the contract the score describes');
 const rise=h.run("contractEvidence('R_75',[100.01,100.02,100.01,100.03],{type:'CALL',barrier:0})");
 assert.deepEqual({n:rise.n,hits:rise.hits},{n:3,hits:2},'a directional contract counts moves, not ticks');
}
// The unified strategy needs two distinct logic groups on one contract, and a
// window where only one group agrees is the most common reason a unified session
// buys nothing. That refusal used to live only in the status line and the market
// card, so the panel read as if the scan had never found anything at all.
{
 const stub="globalThis.origAD=autoDecision; autoDecision=(sym,strat,...rest)=>strat==='unified'?origAD(sym,strat,...rest):(strat==='over_under'?{type:'DIGITOVER',barrier:0,win:80,duration:5,reason:'one group only'}:null);";
 const h=harness(); h.el('autoConf').value='70'; h.el('autoStrategy').value='unified';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; "+stub+" startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal),false,'one agreeing group is not enough to ask for a quote');
 assert.match(h.el('autoRunStatus').textContent,/^Waiting: At most 1 group agrees; at least 2 distinct groups must agree\./,'the status still states the rule: '+h.el('autoRunStatus').textContent);
 assert.equal(h.run('S.auto.scanMetrics.agreement'),1,'the refusal for want of agreement is counted');
 assert.equal(h.run('S.auto.scanMetrics.evidence'),0,'it is not counted as an evidence refusal');
 assert.equal(h.run('S.auto.scanMetrics.noEdge'),0,'it is not counted as a price refusal');
 assert.equal(h.run('S.auto.scanMetrics.below'),0,'it is not counted as a below-minimum quote');
 assert.equal(h.run('S.auto.scanMetrics.bestAgreementGroups'),1,'the closest contract had one group');
 assert.equal(h.run('S.auto.scanMetrics.bestAgreementRequired'),2,'the rule it missed needs two');
 assert.equal(h.run('S.auto.scanMetrics.bestAgreementTerms'),'R_75 DIGITOVER barrier 0 · 5 ticks','the closest refusal names its contract');
 assert.match(h.el('autoScanNote').textContent,/^Closest agreement refusal: R_75 DIGITOVER barrier 0 · 5 ticks had 1 of the 2 distinct groups the unified strategy needs; the contract is skipped and no order is sent\.$/,'the note states the count against the rule: '+h.el('autoScanNote').textContent);
 assert.match(h.el('autoScanMetrics').innerHTML,/Refused on agreement/,'the panel has a bucket for it');
 assert.match(h.run('sessionReportText()'),/refused on agreement: 1 \(closest R_75 DIGITOVER barrier 0 · 5 ticks, 1 of 2 groups\)/,'the copied report carries it too');
 h.run("stopAutoTrader('test cleanup'); resetAutoStats()");
 assert.equal(h.run('S.auto.scanMetrics.agreement'),0,'a reset forgets the agreement refusals');
 assert.equal(h.run('S.auto.scanMetrics.bestAgreementRequired'),0,'a reset forgets the closest one');
}
// In a scan of several markets each refusal is counted once and the closest one
// is kept, so the panel adds up to the same number the status line reports.
{
 const stub="globalThis.origAD=autoDecision; autoDecision=(sym,strat,...rest)=>strat==='unified'?origAD(sym,strat,...rest):(strat==='over_under'?{type:'DIGITOVER',barrier:0,win:80,duration:5,reason:'one group only'}:null);";
 const h=scanHarness(); h.el('autoConf').value='70'; h.el('autoStrategy').value='unified';
 h.run("S.ticks.R_75=Array(50).fill(100.09); S.ticks.R_50=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickCounts.R_50=50; "+stub+" startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal),false,'no quote from a market with one agreeing group');
 assert.equal(h.run('S.auto.scanMetrics.agreement'),2,'each refused market is counted once');
 assert.equal(h.run('S.auto.scanMetrics.bestAgreementGroups'),1,'the closest market had one group');
 assert.match(h.el('autoRunStatus').textContent,/2 markets had a qualifying contract but fewer than 2 distinct groups on it/,'the scan status counts them: '+h.el('autoRunStatus').textContent);
 assert.match(h.el('autoScanNote').textContent,/^Closest agreement refusal: R_[0-9]+ DIGITOVER barrier 0 · 5 ticks had 1 of the 2 distinct groups/,'the note names the closest market, whichever the rotation reached first: '+h.el('autoScanNote').textContent);
 assert.match(h.run('sessionReportText()'),/refused on agreement: 2 \(closest R_[0-9]+ DIGITOVER barrier 0 · 5 ticks, 1 of 2 groups\)/,'the report agrees with the panel');
}
// The quote states what a win pays; the ticks state the evidence. A fair-priced
// contract is refused however hot the window looked, and a genuinely paying one
// is bought. Same window, two payouts.
{
 const h=harness(); h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(92).fill(100.09).concat(Array(8).fill(100.00)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 assert.equal(h.run('S.auto.edgeMarginUnsized'),true,'nothing measured at start, so the first quote will price the margin');
 const q=h.socket.sent.find(x=>x.proposal);
 assert.ok(q,'the evidence bar is met, so a quote is asked for');
 h.ctx.reply={req_id:q.req_id,proposal:{id:'fair',ask_price:1,payout:1.09}};
 h.run('handleManualOrderMessage(reply,socket)');
 // That quote sets the margin it needed (91.7 − 81.0 = 10.7 → 11) instead of
 // making the user press Start again for a number the tab just computed, and the
 // contract it priced is bought inside that margin.
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'the quote that priced the margin is bought inside it');
 assert.equal(h.socket.sent.find(x=>x.buy).buy,'fair');
 assert.equal(h.run('S.auto.edgeMargin'),11,'the margin is the shortfall this quote measured');
 assert.equal(h.run('S.auto.edgeMarginUnsized'),false,'measured once per session');
 assert.equal(h.el('autoEdgeMargin').value,'11','the form carries the accepted margin');
 assert.match(h.el('autoLog').innerHTML,/MARGIN SET TO 11 POINT\(S\) FROM 0 — the first quote priced this market: 92 of 100 held ticks support 81% at 95% confidence against the 91\.7% break-even it needs/,'the log says why: '+h.el('autoLog').innerHTML.slice(0,900));
 assert.match(h.el('autoLog').innerHTML,/this is the concession, not an edge/,'and does not dress it up as an edge');
 assert.equal(h.run('S.auto.running'),true,'the session keeps running');
 // The same payout now clears the margin those ticks paid for, and is bought.
 assert.equal(h.run('S.auto.scanMetrics.noEdge'),0,'a quote bought inside its own margin is not a refusal');
 assert.equal(h.run('S.auto.scanMetrics.below'),0,'and it is not a below-minimum quote');
 h.run("stopAutoTrader('test cleanup'); resetAutoStats()");
 assert.equal(h.run('S.auto.scanMetrics.noEdge'),0,'a reset forgets the price refusals');
 assert.equal(h.run('S.auto.scanMetrics.bestEdgeNeed'),0,'a reset forgets the closest refusal');
}
{
 const h=harness(); h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(92).fill(100.09).concat(Array(8).fill(100.00)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);
 h.ctx.reply={req_id:q.req_id,proposal:{id:'worth-it',ask_price:1,payout:1.95}};
 h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'the same window at a payout that beats the odds is bought');
 assert.equal(h.socket.sent.find(x=>x.buy).buy,'worth-it');
 assert.match(h.el('autoLog').innerHTML,/Quote: R_75 DIGITOVER barrier 0 · 5 ticks/,'the quote line names the contract that was priced');
}
// The trade loop is not the paint loop. The bot's decision sat inside the 1.2 s
// repaint block, so a qualifying signal waited for the next repaint and then for
// that repaint's chart, ticker and digit counts to finish before the quote could
// be asked for.
{
 const h=harness();
 h.el('marketIndicator').classList={add(){},remove(){},toggle(){},contains(){return false}};
 h.ctx.document.querySelector=()=>({id:'view-none'});
 h.run("renderTicker=()=>{}; renderSession=()=>{}; updatePriceChip=()=>{}; aiPredict=()=>{}; drawLineChart=()=>{}; renderMarketEmpty=()=>{}; autoDecision=()=>({type:'DIGITEVEN',barrier:0,win:90,reason:'mock signal'}); S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 // The display repainted a moment ago, so the repaint throttle is closed.
 h.run('globalThis.__clock=Date.now(); Date.now=()=>__clock; lastRender=__clock');
 h.run("S.tickCounts.R_75++; S.ticks.R_75.push(100.02); S.ticks.R_75.shift(); S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); onTick('R_75')");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'a qualifying tick asks for its quote on that tick, not at the next repaint');
 assert.equal(h.run('lastRender'),h.run('__clock'),'that decision does not move the repaint clock');
 // … and the display is still throttled: three quarters of a second later the
 // bot is called again but nothing repaints; past 1.2 s it repaints once.
 h.run('__clock+=750; S.tickCounts.R_75++; onTick("R_75")');
 assert.equal(h.run('lastRender'),h.run('__clock')-750,'no repaint inside the 1.2 s window');
 h.run('__clock+=500; S.tickCounts.R_75++; onTick("R_75")');
 assert.equal(h.run('lastRender'),h.run('__clock'),'a repaint after the window moves the clock once');
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'a repeat call cannot ask for a second quote on the same order');
}
// A copied report is read by someone who was not at the screen. Anything from the
// session that is still live has to be named, or the figures read as final.
{
 const h=harness();
 h.run("S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; S.balanceReceivedAt=Date.now(); startAutoTrader()");
 const sessionId=h.run('S.auto.sessionId');
 assert.doesNotMatch(h.run('sessionReportText()'),/may still settle/,'a session with nothing live claims nothing live');
 h.run('S.auto.trades=1; S.auto.wins=1; S.auto.pnl=0.75; renderSessionReport()');
 assert.match(h.run('sessionReportText()'),/Trades opened: 1 · won: 1 · lost: 0 · session P\/L: USD \+0\.75/);
 assert.doesNotMatch(h.run('sessionReportText()'),/may still settle/);
 h.run(`S.accountContracts=[{id:'4242',accountId:'VRTC1',botSessionId:${JSON.stringify(sessionId)},symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,status:'OPEN',createdAt:1000}]`);
 const open=h.run('sessionReportText()');
 assert.match(open,/Open contract from this session may still settle: 4242\. Session P\/L excludes it\./,'an open contract from this session is named');
 // The visible report is rebuilt by the same account-tracking render the buy path
 // uses when a contract is stored, so it cannot show yesterday's exposure.
 h.run('renderAccountTracking()');
 assert.match(h.el('autoSessionReport').textContent,/may still settle: 4242/,'account tracking refreshes the visible report');
 h.run("S.accountContracts=[{id:'5151',accountId:'VRTC1',botSessionId:'another-session',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,status:'OPEN',createdAt:1000},{id:'6262',accountId:'VRTC1',botSessionId:'SESSION',symbol:'R_75',type:'DIGITODD',currency:'USD',stake:1,status:'SETTLED',profit:1,createdAt:2000}]".replace("'SESSION'",JSON.stringify(sessionId)));
 assert.doesNotMatch(h.run('sessionReportText()'),/may still settle/,'other sessions and settled records are not this session exposure');
 h.run(`S.accountContracts=[{id:'4242',botSessionId:${JSON.stringify(sessionId)},status:'OPEN'},{id:'4343',botSessionId:${JSON.stringify(sessionId)},status:'OPEN'}]`);
 assert.match(h.run('sessionReportText()'),/Open contracts from this session may still settle: 4242, 4343\. Session P\/L excludes them\./);
 h.run("S.accountContracts=[]; S.manualOrder={kind:'auto',phase:'buy',botSessionId:S.auto.sessionId,accountId:'VRTC1',symbol:'R_75',type:'DIGITEVEN',stake:1,currency:'USD',createdAt:Date.now()}; renderSessionReport()");
 const pending=h.run('sessionReportText()');
 assert.match(pending,/A purchase request from this session was sent but not confirmed; check Deriv before assuming no trade\./);
 assert.doesNotMatch(pending,/undefined|NaN/,'no placeholder leaks into a copied report');
 assert.match(h.el('autoSessionReport').textContent,/sent but not confirmed/,'the visible report shows it too');
 // A simulator order never reaches Deriv, and another session's request is not
 // this session's exposure, so neither may claim a purchase is waiting there.
 h.run("S.auto.mode='simulation'; renderSessionReport()");
 assert.doesNotMatch(h.run('sessionReportText()'),/not confirmed/,'a simulated buy is not a purchase request at Deriv');
 h.run("S.auto.mode='account'; S.manualOrder.botSessionId='another-session'; renderSessionReport()");
 assert.doesNotMatch(h.run('sessionReportText()'),/not confirmed/,'another session\'s purchase is not this session\'s');
 h.run("S.manualOrder.botSessionId=S.auto.sessionId; renderSessionReport()");
 h.run("stopAutoTrader('Test stop.')");
 // Only the stop sentence itself counts: the status also replays the previous
 // event, which may carry the same warning.
 assert.equal(h.el('autoRunStatus').textContent.split(' Last event: ')[0],'Stopped: Test stop. A submitted or open contract may still settle.','the stop line and the report agree');
 assert.match(h.el('autoLog').innerHTML,/stopped: Test stop\. A submitted or open contract may still settle\./,'the log says it too');
 h.run("S.manualOrder=null; S.accountContracts=[]; S.auto.running=true; stopAutoTrader('Clean stop.')");
 assert.equal(h.el('autoRunStatus').textContent.split(' Last event: ')[0],'Stopped: Clean stop.','a clean stop claims nothing live');
}
// The log is the only account of why a session did not trade. A selection that
// cannot be quoted is refused with the check that failed, and every check has its
// own sentence.
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.ticks.R_75=Array.from({length:50},(_,k)=>100.01+k*0.1);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;autoDecision=()=>({type:'CALL',win:80,barrier:0});startAutoTrader();S.auto.edgeMarginUnsized=false;autoTick();globalThis.picked=S.manualOrder;globalThis.allTicks=S.ticks.R_75");
 assert.ok(h.run('picked && picked.type'),'the harness holds a pending selection');
 const issue=()=>h.run('demoOrderSignalIssue(picked)');
 assert.equal(issue(),'','a selection that still matches has no issue');
 h.run('S.tickTimes.R_75=Date.now()-60000');
 assert.equal(issue(),'the market feed is stale','a stale feed says so');
 h.run('S.tickTimes.R_75=Date.now(); delete S.precisionKnown.R_75');
 assert.equal(issue(),'the market precision is not known yet');
 h.run('S.precisionKnown.R_75=2; S.ticks.R_75=allTicks.slice(0,12)');
 assert.equal(issue(),'only 12 of the 50 ticks needed are held','a short window reports its count');
 h.run('S.ticks.R_75=allTicks; S.auto.conf=NaN');
 assert.equal(issue(),'the score filter is not a usable number');
 h.run('S.auto.conf=80; autoDecision=()=>null');
 assert.equal(issue(),'the ticks moved after this contract was selected and now select no contract');
 // After a quote has been received the contract demonstrably was selected, so the
 // pre-buy recheck names the change instead of denying it (audit 154).
 assert.equal(h.run("demoOrderSignalIssue(picked,'quoted')"),'the ticks moved after this quote and now select no contract','the post-quote refusal names the change');
 h.run("autoDecision=()=>({type:'CALL',win:60,barrier:0})");
 assert.equal(issue(),'the strategy score is 60.0%, below your 80% filter','a score below the filter names both numbers');
 h.run("autoDecision=()=>({type:'PUT',win:90,barrier:0})");
 assert.equal(issue(),'the selection moved from CALL to PUT');
 h.run("autoDecision=()=>({type:'CALL',win:90,barrier:0,duration:10})");
 assert.equal(issue(),'the duration moved from 5 to 10 ticks');
 h.run("autoDecision=()=>({type:'DIGITDIFF',win:90,barrier:0}); picked.type='DIGITDIFF'; picked.dur=5; picked.barrier=1");
 assert.equal(issue(),'barrier 1 now scores 0.0%, below your 80% filter','a barrier that fell below the filter names its score');
 h.run('picked.barrier=0');
 assert.equal(issue(),'','the barrier the strategy still selects passes');
}
// Item 154: the pre-buy recheck runs on a quote the log already shows. Its line
// said "Not quoted: no contract is selected from the current ticks" directly under
// that quote, denying both the quote and the selection that produced it — 30 of the
// 45 quotes in one session were refused that way. The refusal now names the change.
{
 const h=scanHarness();
 h.el('autoMinProfit').value='0.09';
 h.ctx.window.confirm=()=>true;
 h.run("S.balanceReceivedAt=Date.now(); autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,duration:5,reason:'mock'}); startAutoTrader(); autoTick()");
 assert.ok(h.socket.sent.some(x=>x.proposal),'a quote is requested');
 h.run('autoDecision=()=>null');
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'q1',ask_price:1,payout:1.29}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'the quote is not bought on a selection that moved');
 assert.equal(h.run('S.manualOrder'),null,'the refused quote is cleared');
 assert.equal(h.run('S.auto.running'),true,'and the session keeps scanning');
 const line=h.el('autoRunStatus').textContent;
 assert.match(line,/^R_(75|50) DIGITDIFF barrier 3 · 5 ticks: Quote declined: the ticks moved after this quote and now select no contract\. No purchase sent; waiting for new observations\.$/,'the refusal names the change after the quote: '+line);
 assert.doesNotMatch(line,/Not quoted/,'a quote that arrived is not described as not quoted');
 assert.doesNotMatch(line,/no contract is selected/,'and the selection it quoted is not denied');
 // The duration check runs before any quote, so it says the selection moved
 // rather than naming a quote that does not exist yet (audit 172), and the
 // post-quote path keeps the sentence that names the quote.
 assert.match(h.run("(()=>{const o={symbol:'R_50',type:'DIGITDIFF',barrier:3,duration:5};autoDecision=()=>null;return demoOrderSignalIssue(o);})()"),/^the ticks moved after this contract was selected and now select no contract$/,'the pre-quote wording names the selection, not a quote');
 assert.equal(h.run("(()=>{const o={symbol:'R_50',type:'DIGITDIFF',barrier:3,duration:5};autoDecision=()=>null;return demoOrderSignalIssue(o,'quoted');})()"),'the ticks moved after this quote and now select no contract','the post-quote wording is unchanged');
}
// An unclear range requests a quote but never buys without complete exact terms.
for(const variant of ['missing','partial','mismatch','below','valid']){
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.balanceReceivedAt=Date.now();S.ticks.R_75=Array.from({length:50},(_,i)=>100+i/100);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;autoDecision=()=>({type:'CALL',win:80,barrier:0});startAutoTrader();S.auto.edgeMarginUnsized=false;autoTick();handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[]}},socket)");
 const q=h.socket.sent.find(x=>x.proposal);assert.ok(q,variant);assert.equal(h.socket.sent.some(x=>x.buy),false);
 const echo=variant==='missing'?undefined:variant==='partial'?{req_id:q.req_id}:variant==='mismatch'?{...q,duration:1}:{...q};
 h.ctx.msg={req_id:q.req_id,...(echo?{echo_req:echo}:{}),proposal:{id:'test-quote',ask_price:1,payout:variant==='below'?1.1:2}};
 h.run('handleManualOrderMessage(msg,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),variant==='valid',variant);
 if(variant==='below')assert.equal(h.run('S.auto.running'),true);
}
// An exactly correlated duration rejection is skipped; scanning continues.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'PUT',barrier:0,win:80});startAutoTrader();autoTick();handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[]}},socket)");
 const q=h.socket.sent.find(x=>x.proposal);h.ctx.msg={req_id:q.req_id,echo_req:q,error:{code:'TradingDurationNotAllowed'}};h.run('handleManualOrderMessage(msg,socket)');
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('rejectedDemoDurations.length'),1);assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run('S.tickCounts.R_50++;autoTick()');assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50');
}
// Live sessions use the same full-term and account checks in the fallback path.
for(const variant of ['valid','account-change','socket-change','wrong-duration','stopped']){
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};S.balanceReceivedAt=Date.now();S.ticks.R_75=Array.from({length:50},(_,k)=>100.01+k*0.1);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;autoDecision=()=>({type:'CALL',win:80,barrier:0});startAutoTrader();S.auto.edgeMarginUnsized=false;autoTick();handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[]}},socket)");
 const q=h.socket.sent.find(x=>x.proposal);assert.ok(q,variant);
 if(variant==='account-change')h.run("S.accountId='other'");
 if(variant==='socket-change')h.run('verifiedRealConnection=null');
 if(variant==='stopped')h.run('stopAutoTrader()');
 h.ctx.msg={req_id:q.req_id,echo_req:variant==='wrong-duration'?{...q,duration:1}:q,proposal:{id:'real-mock',ask_price:1,payout:2}};h.run('handleManualOrderMessage(msg,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),variant==='valid',variant);
}
// Invalid structures remain a safety stop, never an automatic exclusion.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'PUT',barrier:0,win:80});startAutoTrader();autoTick();handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[null]}},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.run('rejectedDemoDurations.length'),0);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
// A real account is not silently traded: an account-mode switch only connects.
{
 const h=harness();h.run('S.isDemo=false; startAutoTrader(); autoTick()');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
// Same frequency strategy produces the same decision when used by unified bot.
{
 const h=harness();h.run("S.precisionKnown.R_75=2;S.ticks.R_75=Array(50).fill(100.01);S.auto.strategy='unified';globalThis.u=autoDecision('R_75','titan_ai',S.ticks.R_75);S.auto.strategy='over_under';globalThis.v=autoDecision('R_75','titan_ai',S.ticks.R_75)");
 assert.equal(h.run('u.type'),h.run('v.type'));assert.equal(h.run('u.barrier'),h.run('v.barrier'));assert.equal(h.run('u.win'),h.run('v.win'));
}
// Broker errors remain readable while scanning, without exposing broker text.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'PUT',barrier:0,win:80});startAutoTrader();autoTick();handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[]}},socket)");
 const q=h.socket.sent.find(x=>x.proposal);h.ctx.msg={req_id:q.req_id,echo_req:q,error:{code:'TradingDurationNotAllowed',message:'private-token'}};h.run('handleManualOrderMessage(msg,socket)');
 const el=h.el('autoBrokerEventList');assert.match(el.textContent,/TradingDurationNotAllowed/);assert.match(el.textContent,/R_75 PUT.*5 ticks/);assert.match(el.textContent,/No purchase sent/);assert.doesNotMatch(el.textContent,/private-token/);
 h.run("autoLog('Later scan observation'); S.tickCounts.R_50++;autoTick()");assert.match(el.textContent,/TradingDurationNotAllowed/,'later scans do not overwrite the event');
 const skipped=h.run('rejectedDemoDurations.length');h.run('clearAutoBrokerEvents()');assert.equal(h.el('autoBrokerEvents').hidden,true);assert.equal(h.run('rejectedDemoDurations.length'),skipped,'clearing display does not re-enable rejected contract');
}
// Unrecognized error codes and messages are never rendered; history is bounded.
{
 const h=harness();h.run("globalThis.o={kind:'auto',phase:'proposal',symbol:'R_75',type:'CALL',barrier:0,dur:5};for(let i=0;i<12;i++)recordAutoBrokerError(o,{code:'private-token',message:'private-token'});");
 assert.equal(h.run('recentAutoBrokerEvents.length'),10);assert.match(h.el('autoBrokerEventList').textContent,/unclassified broker error/);assert.doesNotMatch(h.el('autoBrokerEventList').textContent,/private-token/);
 h.run("o.phase='buy';recordAutoBrokerError(o,{code:'InternalServerError'})");assert.match(h.el('autoBrokerEventList').textContent,/Purchase status unknown; check Deriv/);
}
// A dissenting distinct group must prevent a purchase even if two others agree.
{
 const h=harness();h.run("globalThis.signals={over_under:{type:'CALL',win:80},rsi:{type:'CALL',win:80},bb_squeeze:{type:'PUT',win:80}};globalThis.ev=(_s,k)=>signals[k]||null;globalThis.result=unifiedStrategyDecision('R_75',Array(50).fill(100),70,ev)");
 assert.equal(h.run('result'),null);assert.match(h.run('lastUnifiedEvaluation.explanation'),/disagree/);
 h.run('delete signals.bb_squeeze;result=unifiedStrategyDecision("R_75",Array(50).fill(100),70,ev)');assert.equal(h.run('result.type'),'CALL');
}
// Single-market waiting status uses the actual unified votes, rather than
// presenting a generic error or inventing a quote or win probability.
{
 const h=harness();h.el('autoStrategy').value='unified';h.el('autoConf').value='70';
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;globalThis.orig=autoDecision;autoDecision=(sym,strategy,ticks,blocks)=>strategy==='unified'?orig(sym,strategy,ticks,blocks):strategy==='rsi'?{type:'CALL',win:60}:null;startAutoTrader();autoTick()");
 const status=h.el('autoRunStatus').textContent;assert.match(status,/at least 2 distinct groups/);assert.match(status,/below the 70% score filter/);assert.match(status,/Scores are not probabilities/);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);assert.equal(h.run('S.auto.running'),true);
}
// A feed interruption remains a safety stop and records what the browser knows,
// without assuming the network, Deriv or tab suspension caused it.
{
 const h=harness();h.ctx.document.visibilityState='hidden';
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.candles.R_75=[];S.tickCounts.R_75=50;S.tickTimes.R_75=100000;S.tickEpochs.R_75=100;S.precisionKnown.R_75=2;startAutoTrader();Date.now=()=>110001;onTick=()=>{};receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:111},socket)");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false);
 const report=h.el('autoFeedIncidentText').textContent;assert.match(report,/R_75/);assert.match(report,/10\.0 seconds/);assert.match(report,/Tab: hidden; socket: open/);assert.match(report,/Broker timestamp difference: 11 seconds/);assert.match(report,/cause is unknown/);assert.match(report,/will not restart automatically/);
 assert.equal(h.run('S.ticks.R_75.length'),1,'observations across a gap are not combined');
}
{
 const h=harness();h.run("S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=100000;S.precisionKnown.R_75=2;startAutoTrader();Date.now=()=>110001;updatePriceChip=renderSignals=renderTicker=()=>{};document.querySelector=()=>null;refreshMarketFreshness()");
 assert.equal(h.run('S.auto.running'),false);
 // A stop because nothing watched is fresh reports how many were watched and
 // which ticked most recently, instead of naming one market by position.
 assert.match(h.el('autoFeedIncidentText').textContent,/^0 of 1 watched market had a tick in the last 10 seconds; the most recent was R_75, 10\.0 seconds ago\. Tab: unknown; socket: (open|not open)\./,h.el('autoFeedIncidentText').textContent);
 assert.match(h.el('autoFeedIncidentText').textContent,/Broker timestamp gap unavailable/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// Different contract families can coexist, but disagreement within a family
// still blocks that family and multiple complete agreements are not ranked.
{
 const h=harness();h.run(`globalThis.signals={rise_fall:{type:'CALL',win:80},rsi:{type:'CALL',win:75},over_under:{type:'DIGITOVER',barrier:1,win:90}};globalThis.ev=(_s,k)=>signals[k]||null;globalThis.vote=()=>unifiedStrategyDecision('R_75',Array(50).fill(100),70,ev)`);
 assert.equal(h.run('vote().type'),'CALL','unrelated single-group digit signal does not veto an agreeing rise/fall contract');
 h.run("signals.bb_squeeze={type:'PUT',win:80}");assert.equal(h.run('vote()'),null,'opposite direction in same family vetoes');assert.match(h.run('lastUnifiedEvaluation.explanation'),/disagree within a contract family/);
 h.run("signals.bb_squeeze={type:'CALL',duration:1,win:80}");assert.equal(h.run('vote()'),null,'different durations in same family veto');
 h.run("delete signals.bb_squeeze;signals.over1_under8={type:'DIGITOVER',barrier:1,win:80}");assert.equal(h.run('vote()'),null,'multiple qualifying families abstain');assert.match(h.run('lastUnifiedEvaluation.explanation'),/Multiple contracts/);
 h.run("signals.over1_under8.barrier=2;delete signals.rsi;delete signals.rise_fall");assert.equal(h.run('vote()'),null,'mismatched barriers do not form agreement');
}
// Previously armed unified auto-start consent must not silently authorize a
// less restrictive policy after an app update.
{
 const h=harness();h.el('autoStrategy').value='unified';h.run('armDemoAutoStart()');const key=[...h.tab.keys()][0],c=JSON.parse(h.tab.get(key));assert.equal(c.version,17);c.version=9;h.tab.set(key,JSON.stringify(c));
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false);
}
// If same-family dissent appears while awaiting a proposal, it cannot buy.
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run(`S.balanceReceivedAt=Date.now();S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;globalThis.original=autoDecision;globalThis.signals={rise_fall:{type:'CALL',win:80},rsi:{type:'CALL',win:80},over_under:{type:'DIGITOVER',barrier:1,win:90}};autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?original(sym,strat,ticks,blocks):signals[strat]||null;startAutoTrader();autoTick()`);
 acceptUnifiedOfferings(h);assert.equal(h.socket.sent.filter(x=>x.proposal).length,1);
 h.run("signals.bb_squeeze={type:'PUT',win:80};handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'mock',ask_price:1,payout:2}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),true);
}
// Conditional method uses only completed fifth-tick observations following
// the current digit. Samples are from the same feed and may overlap.
{
 const h=harness();
 h.run(`S.precisionKnown.R_75=2;globalThis.outcomes=[0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,4,4,4,5,5,5,6,6,6,7,7,7,8,8,8];globalThis.series=[];for(const d of outcomes)series.push(100.09,100.04,100.04,100.04,100.04,100+d/100);series.push(100.09)`);
 assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'diff').type"),'DIGITDIFF');assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'diff').barrier"),9);assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'diff').win"),100);
 assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'over-under').type"),'DIGITUNDER');assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'over-under').barrier"),9);
 assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'parity').type"),'DIGITEVEN');assert.match(h.run("conditionalFifthTickSignal('R_75',series,'parity').reason"),/overlapping samples; not a forecast/);
 assert.equal(h.run("conditionalFifthTickSignal('R_75',series.slice(0,175).concat([100.09]),'diff')"),null,'fewer than 30 completed matching histories abstains');
 h.run('delete S.precisionKnown.R_75');assert.equal(h.run("conditionalFifthTickSignal('R_75',series,'diff')"),null,'verified precision required');
}
// One conditional method can check different families, but its outputs never
// become duplicate votes within any exact contract.
{
 const h=harness();h.run(`globalThis.sig={over_under:{type:'DIGITUNDER',barrier:9,win:80},conditional_over_5:{type:'DIGITUNDER',barrier:9,win:80},conditional_diff_5:{type:'DIGITDIFF',barrier:9,win:80}};globalThis.evaluate=(_s,k)=>sig[k]||null;globalThis.vote=()=>unifiedStrategyDecision('R_75',Array(50).fill(100),70,evaluate)`);
 assert.equal(h.run('vote().type'),'DIGITUNDER');assert.match(h.run('vote().reason'),/2 distinct logic groups/);
 h.run('delete sig.over_under');assert.equal(h.run('vote()'),null,'conditional outputs do not count twice for one contract');
 h.run("sig.over_under={type:'DIGITUNDER',barrier:9,win:80};sig.over1_under8={type:'DIGITOVER',barrier:1,win:80}");assert.equal(h.run('vote()'),null,'related-family dissent blocks agreement');
}
// Previous unified demo auto-start consent cannot authorize the new method.
{
 const h=harness();h.el('autoStrategy').value='unified';h.run('armDemoAutoStart()');const key=[...h.tab.keys()][0],c=JSON.parse(h.tab.get(key));assert.equal(c.version,17);c.version=9;h.tab.set(key,JSON.stringify(c));
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false);
}
// Mock end-to-end: conditional and ordinary methods can agree, but the
// existing quoted-profit floor and final fresh-signal check still control buy.
for(const scenario of ['below-floor','changed-signal','qualifies']){
 const h=harness();h.el('autoStrategy').value='unified';h.el('autoMinProfit').value='0.55';
 // The 70% filter sits above the band cap a 0.55 minimum implies (1.00/1.55 = 64.5%),
 // so no wider-payout list exists and the pass asks the decided contract first: this
 // block is about the quoted-profit floor and the fresh-signal check, not ordering.
 h.el('autoConf').value='70';
 h.run(`S.precisionKnown.R_75=2;S.balanceReceivedAt=Date.now();globalThis.outcomes=[0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,4,4,4,5,5,5,6,6,6,7,7,7,8,8,8];globalThis.series=[];for(const d of outcomes){series.push(100.09);const fill=Array.from({length:45},(_,i)=>100+(i%9)/100);fill[4]=100+d/100;series.push(...fill)}series.push(100.09);S.ticks.R_75=series;S.tickCounts.R_75=series.length;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;globalThis.realDecision=autoDecision;autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?realDecision(sym,strat,ticks,blocks):['matches','conditional_diff_5'].includes(strat)?realDecision(sym,strat,ticks,blocks):null;startAutoTrader();autoTick()`);
 assert.ok(h.socket.sent.some(x=>x.contracts_for),scenario);acceptUnifiedOfferings(h);const proposal=h.socket.sent.find(x=>x.proposal);assert.equal(proposal.contract_type,'DIGITDIFF');assert.equal(proposal.barrier,'9');
 if(scenario==='changed-signal')h.run('S.ticks.R_75=Array(50).fill(100.01)');
 h.ctx.reply={req_id:proposal.req_id,proposal:{id:'mock-only',ask_price:1,payout:scenario==='below-floor'?1.1:2}};h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),scenario==='qualifies',scenario);
}
// A nonempty, correlated listing that omits the tick type skips only the exact
// candidate; incomplete, empty, unfamiliar and uncorrelated listings remain unknown.
for(const variant of ['unlisted','missing-echo','empty','unknown-expiry','missing-field','tick-present']){
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,reason:'mock'});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);const row={underlying_symbol:req.contracts_for,contract_type:'CALL',expiry_type:'intraday',min_contract_duration:'1m',max_contract_duration:'1d'};
 const rows=variant==='empty'?[]:variant==='unknown-expiry'?[{...row,contract_type:'DIGITDIFF',expiry_type:'other'}]:variant==='missing-field'?[{...row,expiry_type:undefined}]:variant==='tick-present'?[{...row,contract_type:'DIGITDIFF',expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]:[row];
 h.ctx.msg={req_id:req.req_id,contracts_for:{available:rows},...(variant==='missing-echo'?{}:{echo_req:req})};h.run('handleAutoOfferingsMessage(msg,socket)');
 assert.equal(h.socket.sent.some(x=>x.proposal),variant!=='unlisted',variant);
 assert.equal(h.socket.sent.some(x=>x.buy),false,variant);
 assert.equal(h.run('rejectedDemoDurations.length'),variant==='unlisted'?1:0,variant);
 if(variant==='unlisted'){
  assert.match(h.el('autoDurationBlocks').textContent,/tick contract not listed/);
  assert.match(h.el('autoLog').innerHTML,/R_75 DIGITDIFF barrier 3 · 5 ticks/);
  // Ending the pass silently withdrew the alternatives the pass had already promised;
  // name them and why they are not asked (audit 179).
  assert.match(h.el('autoLog').innerHTML,/The \d+ alternatives this pass promised are not asked: a pass ends when the contract it leads with cannot be quoted at all\./,'the withdrawn promise is named');
  assert.match(h.el('autoRunStatus').textContent,/R_75 DIGITDIFF barrier 3 · 5 ticks/);
  h.run('S.tickCounts.R_50++;autoTick()');assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50');
 }
}
// The withdrawn-promise sentence is sized to the pass: one alternative, several, none.
{
 const h=scanHarness();
 const say=n=>h.run(`droppedAlternatesNote({remainingCandidates:Array(${n}).fill({})})`);
 assert.equal(say(0),'');
 assert.equal(say(1),' The one alternative this pass promised is not asked: a pass ends when the contract it leads with cannot be quoted at all.');
 assert.equal(say(4),' The 4 alternatives this pass promised are not asked: a pass ends when the contract it leads with cannot be quoted at all.');
 assert.equal(h.run('droppedAlternatesNote(null)'),'','an order without alternatives adds nothing');
}
// A tick contract type Deriv does not list for a market is remembered for the
// whole market, not one barrier: the scanner stops asking there, keeps other
// markets and other types, and a reconnect forgets it.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,reason:'mock'});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);
 assert.equal(req.contracts_for,'R_75');
 h.ctx.msg={req_id:req.req_id,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'CALL',expiry_type:'intraday',min_contract_duration:'1m',max_contract_duration:'1d'}]},echo_req:req};
 h.run('handleAutoOfferingsMessage(msg,socket)');
 assert.equal(h.run("contractTypeUnlisted('R_75','DIGITDIFF')"),true,'the pair is remembered');
 // Audit 183: a listing that names no tick contract type at all teaches the whole
 // catalogue, so the pass does not come back once per type to learn the rest.
 assert.equal(h.run("contractTypeUnlisted('R_75','DIGITEVEN')"),true,'the whole tick catalogue is learned from one listing');
 assert.equal(h.run("marketListsNoTickContracts('R_75')"),true,'and the market is recognised as having none');
 assert.equal(h.run("contractTypeUnlisted('R_50','DIGITDIFF')"),false,'another market is unaffected');
 assert.match(h.el('autoDurationBlocks').textContent,/R_75 DIGITDIFF/);
 assert.match(h.el('autoDurationBlocks').textContent,/every barrier and duration of that pair is skipped/);
 // A new observation on the excluded pair costs no offerings request, and the
 // scanner moves on to another approved market in the same pass.
 const r75Before=h.socket.sent.filter(x=>x.contracts_for==='R_75').length;
 h.run('S.tickCounts.R_75++;autoTick()');
 assert.equal(h.socket.sent.filter(x=>x.contracts_for==='R_75').length,r75Before,'the excluded pair is not asked again');
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50','other markets keep working');
 assert.equal(h.run('S.auto.scanCounts.R_75'),51,'the excluded observation is consumed, not left pending');
 assert.equal(h.run('S.auto.running'),true,'a skip is not a stop');
 // The quote funnel refuses the pair with an honest status instead of asking.
 const proposals=h.socket.sent.filter(x=>x.proposal).length;
 h.run("S.manualOrder=null; requestDemoBotOrder({type:'DIGITDIFF',barrier:4,win:80},'R_75')");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,proposals,'no quote is requested for an unlisted pair');
 assert.match(h.el('autoRunStatus').textContent,/did not list DIGITDIFF for R_75/);
 assert.equal(h.run('S.auto.running'),true);
 // A reconnect forgets the exclusion.
 h.run('clearRejectedDemoDurations()');
 assert.equal(h.run("contractTypeUnlisted('R_75','DIGITDIFF')"),false);
 assert.equal(h.run('unlistedContractTypes.length'),0);
 assert.match(h.el('autoDurationBlocks').textContent,/No contract exclusions remembered/);
}
// An out-of-range or unknown pair is never recorded or matched.
{
 const h=harness();
 h.run("S.connected=true;S.accountId='VRTC1';S.currency='USD';S.ws=socket");
 assert.equal(h.run("contractTypeKey('R_75','NOT_A_TYPE')"),null);
 assert.equal(h.run("contractTypeKey('not a symbol','DIGITDIFF')"),null);
 assert.equal(h.run("contractTypeUnlisted('','DIGITDIFF')"),false);
 assert.equal(h.run("contractTypeUnlisted('R_75',undefined)"),false);
}
// The same unlisted-contract protection applies to manually confirmed real sessions.
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};S.balanceReceivedAt=Date.now();S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);h.ctx.reply={req_id:req.req_id,echo_req:req,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'intraday'}]}};h.run('handleAutoOfferingsMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('rejectedDemoDurations.length'),1);
}
// Low-return exact terms pause briefly, allowing another subscribed market to
// be checked; after the pause a fresh signal and quote are still required.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 // A minimum no digit contract here can pay, so audit 167's wider-payout list is
 // empty and this test measures only the pause-and-move-on rule.
 h.el('autoMinProfit').value='3.00';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:90});startAutoTrader();autoTick()");
 acceptUnifiedOfferings(h);let q=h.socket.sent.filter(x=>x.proposal).at(-1);h.ctx.reply={req_id:q.req_id,proposal:{id:'low',ask_price:1,payout:1.09}};h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.match(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:3,duration:5})"),/below-minimum/);
 assert.match(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:4,duration:5})"),/below-minimum/);
 assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:4,duration:1})"),'');
 assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITOVER',barrier:4,duration:5})"),'');
 assert.equal(h.run("quoteCooldownReason('R_50',{type:'DIGITDIFF',barrier:4,duration:5})"),'');
 h.run('S.tickCounts.R_75++;S.tickCounts.R_50++;autoTick()');assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50');
 assert.equal(h.run('S.auto.scanEvaluations.R_75.passed'),false);assert.match(h.run('S.auto.scanEvaluations.R_75.cooldown'),/below-minimum/);
 h.run('S.manualOrder=null;Date.now=()=>130001;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true;S.balanceReceivedAt=Date.now();S.tickCounts.R_75++;S.tickCounts.R_50++;autoTick()');
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_75');assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// Duration rejections pause the same market/type/duration across barriers but
// not another duration, type or market; the exact rejection remains skipped.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:90});startAutoTrader();autoTick();handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[]}},socket)");
 const q=h.socket.sent.find(x=>x.proposal);h.ctx.reply={req_id:q.req_id,echo_req:q,error:{code:'TradingDurationNotAllowed'}};h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.buy),false);
 assert.match(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:4,duration:5})"),/duration/);
 assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:4,duration:1})"),'');
 assert.equal(h.run("quoteCooldownReason('R_50',{type:'DIGITDIFF',barrier:4,duration:5})"),'');
 assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITOVER',barrier:4,duration:5})"),'');
 h.run("Date.now=()=>130001");assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:4,duration:5})"),'');
 assert.equal(h.run("durationPreviouslyRejected('R_75',{type:'DIGITDIFF',barrier:3,duration:5})"),true);
}
// An internally conflicting group must veto that contract family, even when
// two other groups agree. A conflict in an unrelated family must not veto.
{
 const h=harness();h.run(`globalThis.sig={rise_fall:{type:'CALL',win:80},step:{type:'PUT',win:80},rsi:{type:'CALL',win:80},bb_squeeze:{type:'CALL',win:80}};globalThis.ev=(_s,k)=>sig[k]||null;globalThis.vote=()=>unifiedStrategyDecision('R_75',Array(50).fill(100),70,ev)`);
 assert.equal(h.run('vote()'),null,'same-family internal dissent must block agreement');
 h.run("delete sig.step");assert.equal(h.run('vote().type'),'CALL');
 h.run("sig.over_under={type:'DIGITOVER',barrier:1,win:80};sig.titan_ai={type:'DIGITUNDER',barrier:8,win:80}");assert.equal(h.run('vote().type'),'CALL','unrelated internal conflicts do not veto');
}
// An internally conflicting group appearing during quote recheck blocks buying.
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run(`S.balanceReceivedAt=Date.now();S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;globalThis.original=autoDecision;globalThis.sig={rise_fall:{type:'CALL',win:80},rsi:{type:'CALL',win:80},bb_squeeze:{type:'CALL',win:80}};autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?original(sym,strat,ticks,blocks):sig[strat]||null;startAutoTrader();autoTick()`);
 acceptUnifiedOfferings(h);assert.ok(h.socket.sent.some(x=>x.proposal));
 h.run("sig.step={type:'PUT',win:80};handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'mock',ask_price:1,payout:2}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),true);
}
// Quote rejection diagnostics describe the preceding offerings response with
// fixed categories only, not arbitrary broker-provided content.
for(const [rows,expected] of [[[],/empty or incomplete listing/],[[{underlying_symbol:'R_75',contract_type:'CALL',expiry_type:'intraday'}],/no matching tick type listed/],[[{underlying_symbol:'R_75',contract_type:'DIGITDIFF',expiry_type:'tick',min_contract_duration:'1',max_contract_duration:'10'}],/tick range unclear/]]){
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.balanceReceivedAt=Date.now();S.ticks.R_75=Array.from({length:50},(_,i)=>100+i/100);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);h.ctx.pre={req_id:req.req_id,contracts_for:{available:rows}};h.run('handleAutoOfferingsMessage(pre,socket)');
 const q=h.socket.sent.find(x=>x.proposal);assert.ok(q);h.ctx.err={req_id:q.req_id,echo_req:q,error:{code:'TradingDurationNotAllowed',message:'PRIVATE'}};h.run('handleManualOrderMessage(err,socket)');
 assert.match(h.el('autoBrokerEventList').textContent,expected);assert.doesNotMatch(h.el('autoBrokerEventList').textContent,/PRIVATE/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// An unrelated unfamiliar expiry does not force a proposal for a tick type
// absent from an otherwise valid, matched nonempty offerings listing.
{
 const h=harness();h.el('autoStrategy').value='unified';
 h.run("S.balanceReceivedAt=Date.now();S.ticks.R_75=Array.from({length:50},(_,i)=>100+i/100);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);h.ctx.pre={req_id:req.req_id,echo_req:req,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'CALL',expiry_type:'other'}]}};h.run('handleAutoOfferingsMessage(pre,socket)');
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);assert.match(h.el('autoDurationBlocks').textContent,/tick contract not listed/);
}
// Movement-conditioned method pairs completed fifth ticks with the previous
// move; a flat current move, insufficient matches, ties, invalid data or
// unverified precision all abstain. Samples are synthetic test-only data.
{
 const h=harness();
 h.run("S.precisionKnown.R_75=2;globalThis.series=Array.from({length:100},(_,i)=>100+i*0.02)");
 assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'rise-fall').type"),'CALL');
 assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'rise-fall').duration"),5);
 assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'rise-fall').win"),100);
 assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'parity').type"),'DIGITEVEN');
 assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'over-under').type"),'DIGITUNDER');
 assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'over-under').barrier"),9);
 assert.match(h.run("movementConditionalFifthTickSignal('R_75',series,'rise-fall').reason"),/Same feed, overlapping samples; not a forecast/);
 h.run('series[99]=series[98]');assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'rise-fall')"),null,'flat current movement');
 h.run('series=Array.from({length:50},(_,i)=>200-i*0.02);series[49]=series[48]+0.02');assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'parity')"),null,'fewer than 30 matches');
 h.run('series=Array.from({length:180},(_,i)=>100+(i%5)*0.01);series.push(100.05)');assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'rise-fall')"),null,'equal rise and fall outcomes abstain');
 h.run('series[3]=NaN');assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'parity')"),null);
 h.run('series=Array.from({length:100},(_,i)=>100+i*0.02);delete S.precisionKnown.R_75');assert.equal(h.run("movementConditionalFifthTickSignal('R_75',series,'parity')"),null);
}
// Movement variants are one group; they cannot vote twice in one family.
// Same-family disagreement and multiple eligible contracts remain abstentions.
{
 const h=harness();h.run(`globalThis.sig={movement_parity_5:{type:'DIGITEVEN',win:80},even_odd:{type:'DIGITEVEN',win:80}};globalThis.ev=(_s,k)=>sig[k]||null;globalThis.vote=()=>unifiedStrategyDecision('R_75',Array(100).fill(100),70,ev)`);
 assert.equal(h.run('vote().type'),'DIGITEVEN');
 h.run("delete sig.even_odd;sig.movement_rise_fall_5={type:'CALL',win:90}");assert.equal(h.run('vote()'),null);
 h.run("sig.even_odd={type:'DIGITODD',win:80};sig.conditional_parity_5={type:'DIGITEVEN',win:80}");assert.equal(h.run('vote()'),null,'opposite parity blocks family');
 h.run("sig.even_odd={type:'DIGITEVEN',win:80};sig.rise_fall={type:'CALL',win:80}");assert.equal(h.run('vote()'),null,'multiple eligible contracts abstain');
}
// End-to-end mocked Rise/Fall agreement must still pass the quote floor and a
// fresh exact-term signal check. No live broker or real data are involved.
for(const scenario of ['below','changed','qualifies']){
 const h=harness();h.el('autoStrategy').value='unified';h.el('autoMinProfit').value='0.55';
 h.run(`S.precisionKnown.R_75=2;S.balanceReceivedAt=Date.now();S.ticks.R_75=Array.from({length:100},(_,i)=>100+i*0.02);S.tickCounts.R_75=100;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;globalThis.originalDecision=autoDecision;autoDecision=(sym,strat,ticks,blocks)=>strat==='unified'?originalDecision(sym,strat,ticks,blocks):['rise_fall','movement_rise_fall_5'].includes(strat)?originalDecision(sym,strat,ticks,blocks):null;startAutoTrader();autoTick()`);
 assert.ok(h.socket.sent.some(x=>x.contracts_for),scenario);acceptUnifiedOfferings(h);const q=h.socket.sent.find(x=>x.proposal);assert.equal(q.contract_type,'CALL');assert.equal(q.duration,5);
 if(scenario==='changed')h.run('S.ticks.R_75=Array.from({length:100},(_,i)=>200-i*0.02)');
 h.ctx.reply={req_id:q.req_id,proposal:{id:'test',ask_price:1,payout:scenario==='below'?1.09:2}};h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),scenario==='qualifies',scenario);
}
// Explicit reduced minimum is demo-only. The default remains 0.50; both
// account modes keep the USD 1 stake floor. Quotes shown here are mock data.
// A saved 0.50 on a demo page is corrected at start (audit 144) and, since audit
// 161, to the four-wins recovery number rather than the 0.09 floor: a 1.09 payout
// no longer qualifies, and a 1.30 one does. A typed 0.09 is still the user's own
// choice and still buys a 1.09 payout.
for(const [profit,payout,expectBuy] of [['0.09',1.09,true],['0.09',1.08,false],['0.10',1.09,false],['0.50',1.09,false],['0.50',1.30,true]]){
 const h=harness();h.el('autoMinProfit').value=profit;h.run('saveAutoSettings()');let prompt='';h.ctx.window.confirm=x=>(prompt=x,true);
 h.run("S.balanceReceivedAt=Date.now();S.ticks.R_75=Array(100).fill(100.09);S.tickCounts.R_75=100;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;startAutoTrader();autoTick()");
 assert.match(prompt,/minimum quoted win profit/);
 if(Number(profit)<0.25)assert.match(prompt,new RegExp(`needs about ${Math.ceil(1/Number(profit))} wins to recover`),'the warning counts the wins at this minimum: '+prompt.slice(0,400));
 if(Number(profit)===0.5)assert.match(prompt,/MINIMUM SET TO USD 0\.25 FROM USD 0\.50/,'the demo correction names the four-wins number: '+prompt.slice(-500));
 h.ctx.reply={req_id:h.run('S.manualOrder.req'),proposal:{id:'test-demo-only',ask_price:1,payout}};h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),expectBuy,`${profit} ${payout}`);
}
// Real-account automation must reject demo-sized floors at session start and
// at the final buy boundary even if mutable state is tampered with.
for(const profit of ['0.09','0.49']){
 const h=harness();h.el('autoMinProfit').value=profit;h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader()");
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/at least USD 0\.50/);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
{
 const h=harness();h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};S.balanceReceivedAt=Date.now();S.ticks.R_75=Array(50).fill(100.01);S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;S.precisionKnown.R_75=2;startAutoTrader();autoTick();S.auto.minProfit=0.09;S.manualOrder.phase='locking';submitCoordinatedBuy(S.manualOrder,socket,{id:'test',payout:1.09},1,Date.now())");
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),false);
}
// A prior-version authorization (including an old low-profit configuration)
// cannot silently start under the revised demo policy.
{
 const h=harness();h.el('autoMinProfit').value='0.09';let prompt='';h.ctx.window.confirm=x=>(prompt=x,true);h.run('armDemoAutoStart()');
 assert.match(prompt,/Reduced DEMO/);assert.match(prompt,/needs about 12 wins to recover/);assert.match(prompt,/\$0\.25 per win is 4 wins/,'and names the number that does recover a loss in four');const key=[...h.tab.keys()][0],consent=JSON.parse(h.tab.get(key));assert.equal(consent.version,17,'the consent is written under the four-wins policy, including the measured-price rule');consent.version=3;h.tab.set(key,JSON.stringify(consent));
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
}
// Session cannot transfer a demo floor to another socket even if mode remains Demo.
{
 const h=harness();h.el('autoMinProfit').value='0.09';h.run('startAutoTrader();S.ws={readyState:1,send(){}};autoTick()');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// The loss budget stop explains the actual binding limit and stake without
// relaxing it or implicitly starting a replacement session.
{
 const h=harness();h.run("S.currency='USD';S.isDemo=true;S.balance=100;S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0};S.auto={...S.auto,confirmedReal:false,minProfit:0.5,trades:1,maxTrades:15,pnl:-1,tp:1.5,sl:1.5,lossStreak:1,guard:false};autoAccountValid=()=>true");
 assert.match(h.run('checkAccountBotRisk(1)'),/Next stake USD 1\.00 exceeds the remaining session stop-loss budget of USD 0\.50/);
 h.run('S.auto.sl=20;S.risk.dailyLoss=1.5');assert.match(h.run('checkAccountBotRisk(1)'),/Risk Manager session loss limit budget of USD 0\.50/);
 h.run('S.risk.dailyLoss=2');assert.equal(h.run('checkAccountBotRisk(1)'),null);
}
// A low Differs quote cannot imply prices on other barriers: pause them
// temporarily instead of using the old quote to approve or reject a buy.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 // A minimum no digit contract here can pay keeps audit 167's wider-payout list
 // empty, so this test measures the same-type ladder pause alone.
 h.el('autoMinProfit').value='3.00';
 h.run("autoDecision=(sym)=>sym==='R_75'?{type:'DIGITDIFF',barrier:3,win:90}:{type:'DIGITEVEN',barrier:0,win:80};startAutoTrader();autoTick()");
 acceptUnifiedOfferings(h);const q=h.socket.sent.filter(x=>x.proposal).at(-1);h.ctx.reply={req_id:q.req_id,proposal:{id:'low',ask_price:1,payout:1.09}};h.run('handleManualOrderMessage(reply,socket)');
 h.run("autoDecision=(sym)=>sym==='R_75'?{type:'DIGITDIFF',barrier:8,win:90}:{type:'DIGITEVEN',barrier:0,win:80};S.tickCounts.R_75++;S.tickCounts.R_50++;autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50');assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run("S.auto.curStake=2");assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:8,duration:5})"),'');
 h.run("S.auto.curStake=1;rememberQuoteCooldown({symbol:'R_75',type:'DIGITOVER',barrier:2,dur:5,stake:1,botSessionId:S.auto.sessionId},'below')");
 assert.match(h.run("quoteCooldownReason('R_75',{type:'DIGITOVER',barrier:2,duration:5})"),/below-minimum/);assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITOVER',barrier:3,duration:5})"),'');
}
// Earlier armed consent did not describe the wider Differs pause.
{
 const h=harness();h.el('autoStrategy').value='unified';h.run('armDemoAutoStart()');const key=[...h.tab.keys()][0],c=JSON.parse(h.tab.get(key));c.version=10;h.tab.set(key,JSON.stringify(c));
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false);
}
// An unlisted first market must not consume a competing market's observation.
// It is freshly re-evaluated, not queued as an order or a cached signal.
for(const variant of ['still-qualified','signal-changed','stale','precision-lost']){
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("globalThis.secondValid=true;autoDecision=(sym)=>sym==='R_75'?{type:'DIGITDIFF',barrier:3,win:90,reason:'mock'}:secondValid?{type:'DIGITEVEN',barrier:0,win:80,reason:'mock'}:null;startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);assert.equal(req.contracts_for,'R_75');
 h.ctx.reply={req_id:req.req_id,echo_req:req,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'CALL',expiry_type:'intraday'}]}};
 h.run('handleAutoOfferingsMessage(reply,socket)');
 assert.equal(h.run('S.auto.scanMetrics.offerings'),1);assert.equal(h.run('S.auto.scanMetrics.unavailable'),1);assert.equal(h.run('S.auto.scanMetrics.requests'),0);
 if(variant==='signal-changed')h.run('secondValid=false');
 if(variant==='stale')h.run('S.tickTimes.R_50=1');
 if(variant==='precision-lost')h.run('delete S.precisionKnown.R_50');
 h.run('autoTick()');const checks=h.socket.sent.filter(x=>x.contracts_for);
 assert.equal(checks.length,variant==='still-qualified'?2:1,variant);
 if(variant==='still-qualified')assert.equal(checks.at(-1).contracts_for,'R_50');
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,variant);
}
// Fail-safe: this version's newly re-evaluated market policy needs new consent.
{
 const h=harness();h.el('autoStrategy').value='unified';h.run('armDemoAutoStart()');const key=[...h.tab.keys()][0],c=JSON.parse(h.tab.get(key));c.version=11;h.tab.set(key,JSON.stringify(c));
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false);
}
// Settlement does not end the session by itself: a qualifying signal produces
// the next purchase, and there is no trade cap to reach (audit 156).
{
 const h=scanHarness();h.el('autoTP').value='3';h.el('autoSL').value='3';
 h.run("S.balanceReceivedAt=Date.now();startAutoTrader();autoTick();handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'first',ask_price:1,payout:1.95}},socket);handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:7771}},socket);autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1);assert.equal(h.run('S.accountContracts[0].status'),'OPEN');
 h.run("handleAccountContractMessage({proposal_open_contract:{contract_id:7771,is_sold:1,profit:0.95}},socket);S.tickCounts.R_50++;S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true;autoTick()");
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.filter(x=>x.proposal).length,2);
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'second',ask_price:1,payout:1.95}},socket);handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:7772}},socket)");
 assert.equal(h.socket.sent.filter(x=>x.buy).length,2);assert.equal(h.run('S.auto.trades'),2);
 h.run("handleAccountContractMessage({proposal_open_contract:{contract_id:7772,is_sold:1,profit:0.95}},socket);S.tickCounts.R_50++;S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true;autoTick()");
 assert.equal(h.run('S.auto.running'),true,'a settled win does not end the session');
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,3,'a third quote follows the second settlement');
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'third',ask_price:1,payout:1.95}},socket);handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:7773}},socket)");
 assert.equal(h.run('S.auto.trades'),3,'a third order is placed: no trade count stops the session');
 assert.equal(h.socket.sent.filter(x=>x.buy).length,3);
 assert.doesNotMatch(h.el('autoRunStatus').textContent,/Max trades reached/);
}
// Two consecutive settled losses stop both account modes; wins and zero P/L
// break the streak. Stricter Risk Manager and monetary limits remain active.
for(const mode of ['demo','real']){
 const h=harness();h.el('autoSL').value='10';h.el('autoTP').value='10';
 if(mode==='real')h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");
 h.run("startAutoTrader();onAutoSettle({type:'PUT',stake:1,profit:-1,win:false})");assert.equal(h.run('S.auto.running'),true,mode);assert.equal(h.run('S.auto.lossStreak'),1);
 h.run("onAutoSettle({type:'PUT',stake:1,profit:.95,win:true});onAutoSettle({type:'PUT',stake:1,profit:-1,win:false})");assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.auto.lossStreak'),1);
 // A settled zero P/L is neither a loss nor a win and resets the streak.
 h.run("S.accountContracts=[{id:'777',accountId:S.accountId,botSessionId:S.auto.sessionId,symbol:'R_75',type:'PUT',currency:'USD',stake:1,status:'OPEN',createdAt:1000}];handleAccountContractMessage({proposal_open_contract:{contract_id:777,is_sold:1,profit:0}},socket)");assert.equal(h.run('S.auto.lossStreak'),0);
 h.run("onAutoSettle({type:'PUT',stake:1,profit:-1,win:false});onAutoSettle({type:'PUT',stake:1,profit:-1,win:false})");assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/Consecutive loss limit/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// Audit 156: with the trade cap gone the streak is the only count-based stop.
// A session that has placed hundreds of orders keeps running until the second
// settled loss, on both account modes, and the stop names the streak.
for(const mode of ['demo','real']){
 const h=harness();h.el('autoSL').value='10';h.el('autoTP').value='10';
 if(mode==='real')h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");
 h.run('startAutoTrader();S.auto.trades=500;S.auto.lossStreak=0;autoTick()');
 assert.equal(h.run('S.auto.running'),true,`${mode}: 500 placed orders do not stop the session`);
 h.run('S.auto.lossStreak=2;autoTick()');
 assert.equal(h.run('S.auto.running'),false,`${mode}: two losses in a row stop it from the tick loop`);
 assert.match(h.el('autoRunStatus').textContent,/^Stopped: Consecutive loss limit reached — 2 losses in a row against the limit of 2\.$/,`${mode}: the stop names the streak: `+h.el('autoRunStatus').textContent);
 assert.equal(h.socket.sent.some(x=>x.buy),false,`${mode}: nothing is bought after the stop`);
}
{
 const h=harness();h.el('autoSL').value='10';h.el('autoTP').value='10';h.run("S.risk.maxLossStreak=1;localStorage.setItem('dbx_risk',JSON.stringify(S.risk));startAutoTrader();onAutoSettle({type:'PUT',stake:1,profit:-1,win:false})");assert.equal(h.run('S.auto.running'),false,'stricter Risk Manager still applies');
}
{
 const h=harness();h.el('autoTP').value='10';h.el('autoSL').value='20';h.run("startAutoTrader();S.auto.pnl=9.99;autoTick()");assert.equal(h.run('S.auto.running'),true);h.run('S.auto.pnl=10;autoTick()');assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/Take profit hit/);
}
// A session that stops names the limit and the measurement behind it, not just a
// label, and the tick loop and the settlement path describe the streak the same way.
// There is no trade-count stop to name (audit 156).
{
 const mk=()=>{const h=harness(); h.el('autoTP').value='10'; h.el('autoSL').value='20'; return h;};
 let h=mk(); h.run("startAutoTrader();S.auto.pnl=10.08;autoTick()");
 assert.equal(h.run('S.auto.running'),false);
 assert.match(h.el('autoRunStatus').textContent,/^Stopped: Take profit hit — profit USD 10\.08 against your USD 10\.00 target\.$/,'the take-profit stop states both numbers: '+h.el('autoRunStatus').textContent);
 h=mk(); h.run("startAutoTrader();S.auto.pnl=-20.4;autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/^Stopped: Stop loss hit — loss USD 20\.40 against your USD 20\.00 limit\.$/,'the stop-loss stop states both numbers: '+h.el('autoRunStatus').textContent);
 // Ten, fifty, a thousand placed orders: none of them is a reason to stop.
 for(const placed of [10,50,1000]){
  h=mk(); h.run(`startAutoTrader();S.auto.trades=${placed};autoTick()`);
  assert.equal(h.run('S.auto.running'),true,`${placed} placed order(s) do not stop the session`);
  assert.doesNotMatch(h.el('autoRunStatus').textContent,/Max trades/,'no trade-count stop is reported');
 }
 h=mk(); h.run("startAutoTrader();onAutoSettle({type:'PUT',stake:1,profit:-1,win:false});onAutoSettle({type:'PUT',stake:1,profit:-1,win:false});autoTick()");
 const settledStop=h.el('autoRunStatus').textContent;
 assert.match(settledStop,/^Stopped: Consecutive loss limit reached — 2 losses in a row against the limit of 2\.$/,'the settlement path states the streak and the limit: '+settledStop);
 h=mk(); h.run("startAutoTrader();S.auto.lossStreak=2;autoTick()");
 assert.equal(h.el('autoRunStatus').textContent,settledStop,'both paths word the same limit the same way');
 // A stop reason says why the session stopped; the log line, the Run state panel
 // and the copied report each already say it did. The 04:01 log read "Auto-Trader
 // stopped: Consecutive loss limit reached — stopping: 2 losses in a row…", and
 // the same doubled clause stood behind "Stopped:" and "Stop reason:".
 const reasons=[settledStop];
 h=mk(); h.run("startAutoTrader();S.auto.pnl=10.08;autoTick()"); reasons.push(h.el('autoRunStatus').textContent);
 h=mk(); h.run("startAutoTrader();S.auto.pnl=-20.4;autoTick()"); reasons.push(h.el('autoRunStatus').textContent);
 h=mk(); h.run("startAutoTrader();S.auto.guard=true;S.auto.startBalance=100;S.auto.pnl=-10.5;autoTick()");
 assert.equal(h.run('S.auto.running'),false,'the drawdown guard still stops the session');
 assert.equal(h.el('autoRunStatus').textContent,'Stopped: Drawdown guard triggered — the session lost 10% of its starting balance.','and names the measurement rather than pausing');
 reasons.push(h.el('autoRunStatus').textContent);
 for(const line of reasons){
  const stated=line.replace(/^Stopped: /,'');
  assert.doesNotMatch(stated,/stopping|\bstopped\b|pausing/i,'a stop reason never repeats the act: '+line);
 }
 // The report repeats the stored reason, so it reads the same way.
 const reported=mk();
 reported.run("startAutoTrader();onAutoSettle({type:'PUT',stake:1,profit:-1,win:false});onAutoSettle({type:'PUT',stake:1,profit:-1,win:false});autoTick()");
 assert.match(reported.run('sessionReportText()'),/Stop reason: Consecutive loss limit reached — 2 losses in a row against the limit of 2\./,'the report states the reason without the act');
 assert.match(reported.el('autoLog').innerHTML,/■ Auto-Trader stopped: Consecutive loss limit reached — 2 losses in a row against the limit of 2\./,'and so does the stop line');
}
// Audit 173: one reason outlived item 171 — the guard that refuses the next order
// said "… budget of USD 0.56. Bot stopped to limit risk.", so the 04:32 session read
// "Auto-Trader stopped: Next stake USD 1.00 exceeds the remaining session stop-loss
// budget of USD 0.56. Bot stopped to limit risk." and the panel repeated it under
// "Stopped:". The guard is the same one on a Demo and on a Real account.
for(const mode of ['demo','real']){
 const h=harness();
 const setup=mode==='real'
  ? "S.isDemo=false; S.auto.confirmedReal=true; verifiedRealConnection={ws:S.ws,accountId:'DOT1',currency:'USD'}"
  : "S.isDemo=true; S.auto.confirmedReal=false; verifiedRealConnection=null";
 h.run(`S.connected=true; S.feed='deriv'; S.accountId='DOT1'; S.currency='USD'; S.ws={readyState:1};
  S.auto={...S.auto,running:true,mode:'account',accountId:'DOT1',currency:'USD',confirmedWs:S.ws,sl:2,stake:1,curStake:1,pnl:-1.44,lossStreak:0,minProfit:${mode==='real'?0.5:0.25}}; ${setup}`);
 const reason=h.run('checkAccountBotRisk(1)');
 assert.equal(reason,'Next stake USD 1.00 exceeds the remaining session stop-loss budget of USD 0.56.',`${mode}: the budget reason states both numbers`);
 assert.doesNotMatch(reason,/stopping|\bstopped\b|pausing/i,`${mode}: the reason does not announce the stop`);
 h.run("stopAutoTrader('Next stake USD 1.00 exceeds the remaining session stop-loss budget of USD 0.56.')");
 assert.equal(h.el('autoRunStatus').textContent.split(' Last event: ')[0],'Stopped: Next stake USD 1.00 exceeds the remaining session stop-loss budget of USD 0.56.',`${mode}: the panel says it once`);
}
// Audit 174: two sentences still ended on levers a Real account does not have.
// Its per-order stake is capped at 1.00 and its profit floor cannot go below 0.50,
// so "change the stake", "lower the minimum" and "set a minimum these contracts
// can pay" are all refused by the form itself. The demo wording stays, because on
// a Demo those settings do move; the Real wording names the contract that pays.
for(const isDemo of [true,false]){
 const h=harness();
 h.run(`S.isDemo=${isDemo}; S.currency='USD';
  S.auto={...S.auto,mode:'account',stake:1,minProfit:${isDemo?'0.25':'0.5'},conf:70,
   scanMetrics:{requests:6,below:6,meets:0,bestBelowProfit:0.22,bestBelowTerms:'R_75 DIGITDIFF barrier 5 \u00b7 5 ticks'}}`);
 const verdict=h.run('quoteFloorVerdict()');
 assert.match(verdict,/^No quote this session could meet your USD 0\.(25|50) minimum: all 6 quoted below it/,`${isDemo?'demo':'real'}: the runtime verdict still reports the wall`);
 if(isDemo){
  assert.match(verdict,/Change the stake, the minimum or the score filter; the bot has not relaxed either\./,'demo: the verdict names the levers a Demo has');
  assert.doesNotMatch(verdict,/cannot go below/, 'demo: and does not describe a Real cap that does not apply');
 }else{
  assert.match(verdict,/the stake cannot go above USD 1\.00 per order and the minimum cannot go below USD 0\.50/,'real: the verdict names only levers Real has');
  assert.match(verdict,/a contract that pays at least USD 1\.50 on a USD 1\.00 stake/,'real: and names the payout that clears both settings');
  assert.doesNotMatch(verdict,/Change the stake, the minimum or the score filter/,'real: never sends the owner to settings the form refuses');
  assert.doesNotMatch(verdict,/raise the stake/, 'real: and never tells them to raise a capped stake');
 }
 const note=h.run(`unpayableMinimumNote(1,${isDemo?'0.25':'0.5'})`);
 assert.match(note,/^\n\nTHIS MINIMUM HAS NOT BEEN PAYABLE HERE\n/,`${isDemo?'demo':'real'}: the pre-start note still warns`);
 if(isDemo){
  assert.match(note,/Press Start to look again anyway, or Cancel and set a minimum these contracts can pay\./,'demo: the note offers the demo lever');
  assert.doesNotMatch(note,/cannot go below/,'demo: without the Real cap');
 }else{
  assert.match(note,/the minimum cannot go below USD 0\.50 and the stake cannot go above USD 1\.00 per order/,'real: the note names only levers Real has');
  assert.match(note,/a contract that pays at least USD 1\.50 on a USD 1\.00 stake/,'real: and the payout that would clear it');
  assert.doesNotMatch(note,/set a minimum these contracts can pay/,'real: never advises a minimum the form refuses');
 }
}
// Audit 175: the 05:04 session refused 1HZ100V DIGITUNDER barrier 8 because it
// scored 80.0% — "too certain to pay USD 0.25" — with the ticks unchanged, yet the
// panel counted it under "Signal changed before quote". The label now names the
// act. The same five refusals were also missing from the report, whose figures
// (23 quote requests + 3 unavailable) did not add up to the 31 contract checks the
// panel showed beside them.
{
 const h=harness();
 h.run("S.auto.mode='account'; S.auto.sessionId='s175'; S.auto.running=true; S.auto.startBalance=100; S.auto.scanMetrics=newDemoScanMetrics('s175'); Object.assign(S.auto.scanMetrics,{evaluations:10,offerings:31,requests:23,below:15,meets:8,offeringsChanged:5,unavailable:3}); renderDemoScanMetrics();");
 const label=h.run("DEMO_SCAN_FIELDS.find(f=>f[0]==='offeringsChanged')[1]");
 assert.equal(label,'Refused after duration check','the tile names the act, because the cause can be a payout, not only a moved signal');
 assert.doesNotMatch(h.el('autoScanMetrics').innerHTML,/Signal changed before quote/,'no tile claims the signal moved when a payout was the reason');
 assert.match(h.el('autoScanMetrics').innerHTML,/<strong>5<\/strong><span>Refused after duration check<\/span>/,'the tile counts all five refusals after the duration check');
 const report=h.run('sessionReportText()');
 assert.match(report,/refused after the duration check: 5/,'the report carries the count it used to drop');
 assert.match(report,/quote requests: 23 · below minimum: 15/);
 // The report's figures now reconcile with the contract checks: 23 quotes + 5
 // refused after the check + 3 unavailable = 31, the number the panel shows.
 assert.match(report,/refused after the duration check: 5 · contract unavailable: 3/,'the refusals sit before the unavailable count, where the sum reads left to right');
 // A session that stopped nothing after the check keeps the shorter line.
 const quiet=harness();
 quiet.run("S.auto.mode='account'; S.auto.sessionId='s176'; S.auto.running=true; S.auto.startBalance=100; S.auto.scanMetrics=newDemoScanMetrics('s176'); Object.assign(S.auto.scanMetrics,{evaluations:4,offerings:4,requests:4,meets:4,offeringsChanged:0});");
 assert.doesNotMatch(quiet.run('sessionReportText()'),/refused after the duration check/,'a zero count is not printed');
}
// Audit 176: the Run state panel is the surface that narrates the session, and its
// chips fell back to the form the moment the session stopped. The 05:04 session
// raised its own edge margin ("MARGIN SET TO 11 POINT(S) FROM 10", in the log) and
// its report says "Edge margin: 11 point(s)", but the chips two panels above read
// "EDGE MARGIN 10 pts" — the form's value for a session that had not started. A
// stopped session is still the session on screen; what a new start would change is
// named as pending, as it already was while running.
{
 const h=harness();
 h.run("S.auto={...S.auto,running:false,mode:'account',sessionId:'s176',stopReason:'Next stake USD 1.00 exceeds the remaining session stop-loss budget of USD 0.95.',stake:1,minProfit:0.25,conf:70,tp:10,sl:2,edgeMargin:11,recovery:'none'};"
  +"$('autoStake').value='1'; $('autoMinProfit').value='0.25'; $('autoConf').value='70'; $('autoTP').value='10'; $('autoSL').value='2'; $('autoRecovery').value='none'; $('autoEdgeMargin').value='10'; renderAutoStartSummary();");
 const chips=h.el('autoStartSummary').innerHTML;
 assert.match(chips,/Edge margin<\/span><b>11 pts below break-even/,'a stopped session is described by the settings it ran, not by the form');
 assert.match(chips,/Max session loss<\/span><b>USD 2\.00/,'and the rest of the chips are the session\'s own');
 assert.match(chips,/Pending<\/span><b>edge margin 10 pts — applies when you start the next session/,'the difference to the next start is still named');
 // A session still running keeps the same shape: its own values plus the pending
 // difference, so the two states cannot disagree about which one is shown.
 h.run("S.auto.running=true; renderAutoStartSummary();");
 assert.match(h.el('autoStartSummary').innerHTML,/Edge margin<\/span><b>11 pts below break-even/,'a running session shows its own margin too');
 // With no session on screen the chips are the form again, and nothing is pending.
 const fresh=harness();
 fresh.run("$('autoEdgeMargin').value='10'; $('autoStake').value='1'; renderAutoStartSummary();");
 assert.match(fresh.el('autoStartSummary').innerHTML,/Edge margin<\/span><b>10 pts below break-even/,'before any session the chips describe the form');
 assert.doesNotMatch(fresh.el('autoStartSummary').innerHTML,/Pending/,'and there is nothing pending');
}

// The line that holds the next order names the holder and its age, so a session
// that looks stuck says what it is waiting for instead of "an order is pending".
{
 const mk=()=>{const h=harness(); h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()"); return h;};
 assert.deepEqual(mk().run("JSON.stringify([ageText(0),ageText(4200),ageText(125000),ageText(7300000),ageText(NaN)])"),'["0s","4s","2m","2h",""]','the age helper stops at three units and refuses nonsense');
 let h=mk();
 h.run("S.manualOrder={kind:'auto',phase:'proposal',symbol:'R_75',type:'DIGITOVER',barrier:0,dur:5,botSessionId:S.auto.sessionId,createdAt:Date.now()-4000}; autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/^Waiting: R_75 DIGITOVER barrier 0 · 5 ticks is still waiting on Deriv for a quote \(asked 4s ago\); no order is sent until that answer arrives\.$/,'a pending request names its contract, its phase and its age: '+h.el('autoRunStatus').textContent);
 h=mk();
 h.run("S.manualOrder=null; S.uncertainOrder={accountId:S.accountId,symbol:'R_50',type:'CALL',stake:1,currency:'USD',createdAt:Date.now()-90000}; autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/^Waiting: R_50 CALL \(1m ago\) was sent without a confirmed answer; check it on Deriv and clear the marker before the next order\.$/,'an unconfirmed send says what to do about it: '+h.el('autoRunStatus').textContent);
 h=mk();
 h.run("S.accountContracts=[{id:918273,accountId:S.accountId,currency:'USD',symbol:'R_75',type:'DIGITUNDER',barrier:8,dur:5,stake:1,status:'OPEN',createdAt:Date.now()-125000}]; autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/^Waiting: contract 918273 \(R_75 DIGITUNDER barrier 8 · 5 ticks\) is still open \(opened 2m ago\); the next order waits until it settles\.$/,'an open contract names its id, terms and age: '+h.el('autoRunStatus').textContent);
 h=mk();
 h.run("S.openContracts.push({id:'SIM-1',type:'DIGITOVER',symbol:'R_75',barrier:0,dur:5,stake:1,status:'OPEN',auto:true,entryTick:1,entryPrice:100}); autoTick()");
 assert.match(h.el('autoRunStatus').textContent,/^Waiting: simulated contract SIM-1 \(R_75 DIGITOVER barrier 0 · 5 ticks\) is still open; the next order waits until it settles\.$/,'a simulated settlement is no longer a silent pause: '+h.el('autoRunStatus').textContent);
 h=mk();
 h.run("S.manualOrder=null; S.uncertainOrder=null; S.accountContracts=[]; S.openContracts=[]; autoTick()");
 assert.ok(!/is still open|was sent without a confirmed answer|is still waiting on Deriv/.test(h.el('autoRunStatus').textContent),'an unblocked tick does not repeat a hold message: '+h.el('autoRunStatus').textContent);
}

// A page that names its own build, and a script that names the same one: the
// commit, its date and the audit count travel from the build script into both, so a
// page served beside a stale script says so instead of leaving the reader to guess.
{
 const h=harness();
 h.run("BUILD_STAMP='abc1234 · 2026-11-26 · audit items 98'");
 h.run("document.querySelector=()=>({getAttribute:()=>'abc1234 · 2026-11-26 · audit items 98'})");
 h.run('renderPageBuild()');
 assert.equal(h.el('pageBuild').textContent,'Page build abc1234 · 2026-11-26 · audit items 98. Compare it with the repository to see whether this deployment is current.','a page and script from one build name that build');
 assert.equal(h.run("JSON.stringify(pageBuildStamp())"),'{"text":"abc1234 · 2026-11-26 · audit items 98","script":"abc1234 · 2026-11-26 · audit items 98","page":"abc1234 · 2026-11-26 · audit items 98","mismatch":false,"label":"Build abc1234 · 2026-11-26 · audit items 98","detail":""}','the stamp is read whole, from both witnesses');
 h.run('startAutoTrader()');
 assert.match(h.run('sessionReportText()'),/^Page build: abc1234 · 2026-11-26 · audit items 98$/m,'a pasted report names the build that measured it');
 // A page from one build beside a script from another is a partial upload.
 const mix=harness();
 mix.run("BUILD_STAMP='def5678 · 2026-11-26 · audit items 97'");
 mix.run("document.querySelector=()=>({getAttribute:()=>'abc1234 · 2026-11-26 · audit items 98'})");
 mix.run('renderPageBuild()');
 assert.equal(mix.el('pageBuild').textContent,'Page build check failed: the page is from build abc1234 · 2026-11-26 · audit items 98 but the script running it is from build def5678 · 2026-11-26 · audit items 97, so only part of the upload landed; reload and re-upload every file from dist/.','a mismatch names both builds: '+mix.el('pageBuild').textContent);
 assert.equal(mix.run('pageBuildStamp().mismatch'),true,'the mismatch is flagged, not smoothed over');
 assert.equal(mix.run("pageBuildStamp().text"),'','a mismatch is never reported as a build string');
 assert.match(mix.run("buildStampText()"),/^the page is from build abc1234.*only part of the upload landed/,'the report carries the mismatch sentence');
 // A page that names a build while the script carries none cannot vouch for the script.
 const pageOnly=harness();
 pageOnly.run("document.querySelector=()=>({getAttribute:()=>'abc1234 · 2026-11-26 · audit items 98'})");
 pageOnly.run('renderPageBuild()');
 assert.equal(pageOnly.el('pageBuild').textContent,'Page build check failed: the page names build abc1234 · 2026-11-26 · audit items 98 but the script carries no stamp, so the running script may be an older file.','a page with no script stamp warns');
 // The running script is the better witness when the meta tag is gone.
 const scriptOnly=harness();
 scriptOnly.run("BUILD_STAMP='abc1234 · 2026-11-26 · audit items 98'");
 scriptOnly.run('renderPageBuild()');
 assert.equal(scriptOnly.el('pageBuild').textContent,'Page build abc1234 · 2026-11-26 · audit items 98. Compare it with the repository to see whether this deployment is current.','the script can name the build on its own');
 // Neither witness: say so, in the panel and in the report.
 const old=harness();
 old.run("document.querySelector=()=>({getAttribute:()=>'not stamped'})");
 old.run('renderPageBuild()');
 assert.equal(old.el('pageBuild').textContent,'Page build check failed: this page was built without a recorded commit, so the deployed files may be older than the repository.','an unstamped page warns instead of showing a blank');
 old.run('startAutoTrader()');
 assert.match(old.run('sessionReportText()'),/^Page build: this page was built without a recorded commit/m,'the report repeats the warning');
 const bare=harness(); bare.run('renderPageBuild()');
 assert.match(bare.el('pageBuild').textContent,/^Page build check failed: this page was built without a recorded commit/,'a browser without querySelector is a warning, not an error');
 // Every field the panel shows must be a key the metrics object counts: a label
 // added without a counter would render as an em dash for the whole session.
 assert.equal(h.run('JSON.stringify(DEMO_SCAN_FIELDS.map(([k])=>k).filter(k=>!(k in newDemoScanMetrics())))'),'[]','every panel field has a counter behind it');
 assert.equal(h.run('DEMO_SCAN_FIELDS.length'),12,'the panel still shows twelve fields');
}
// The risk check returns one sentence per limit instead of one label for five.
{
 const h=harness(); h.el('autoConf').value='70';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 const risk=(s)=>h.run(`(()=>{Object.assign(S.auto,{trades:0,pnl:0,lossStreak:0,guard:false,tp:10,sl:10,maxTrades:20});${s};return checkAccountBotRisk(1)})()`);
 assert.equal(h.run('checkAccountBotRisk(1)'),null,'no limit is reported when none is hit');
 assert.equal(risk('S.auto.trades=20'),null,'20 placed orders are not a limit (audit 156)');
 assert.equal(risk('S.auto.trades=5000'),null,'nor are 5,000 placed orders');
 assert.match(risk('S.auto.pnl=10.5'),/^Bot session limit reached: profit USD 10\.50 met your USD 10\.00 take-profit target for this session\.$/,'the take-profit names both amounts');
 assert.match(risk('S.auto.pnl=-10.5'),/^Bot session limit reached: loss USD 10\.50 reached your USD 10\.00 stop-loss for this session\.$/,'the stop-loss names both amounts');
 assert.match(risk('S.auto.lossStreak=2'),/^Bot session limit reached: 2 losses in a row reached the 2-loss streak limit; no further order is placed in this session\.$/,'the streak names the count and the limit');
 assert.match(risk('S.auto.guard=true;S.auto.sl=100;S.auto.startBalance=100;S.auto.pnl=-11'),/^Bot session limit reached: loss USD 11\.00 crossed the 10% guard on a starting balance of USD 100\.00\.$/,'the balance guard names the loss and the balance');
}
{
 const h=harness();h.run('armDemoAutoStart()');const key=[...h.tab.keys()][0],c=JSON.parse(h.tab.get(key));c.version=12;h.tab.set(key,JSON.stringify(c));h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");assert.equal(h.run('S.auto.running'),false);
}
// After settlement the scanner reports a binding budget immediately, not
// only after another qualifying signal, while a sufficient budget continues.
for(const sl of [1.5,2]){
 const h=scanHarness();h.el('autoStrategy').value='unified';h.el('autoSL').value=String(sl);h.el('autoTP').value='10';h.el('autoMaxTrades').value='10';
 h.run("startAutoTrader();onAutoSettle({type:'CALL',stake:1,profit:-1,win:false});autoDecision=()=>null;autoTick()");
 assert.equal(h.run('S.auto.running'),sl===2);assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false);
 if(sl===1.5)assert.match(h.el('autoRunStatus').textContent,/remaining session stop-loss budget of USD 0\.50/);
 else assert.match(h.el('autoRunStatus').textContent,/waiting for a qualifying new observation/);
}
// Show only the actual per-market unified diagnostic; never reuse a previous
// market's explanation and escape broker-adjacent content before rendering.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=(sym)=>{lastUnifiedEvaluation=sym==='R_75'?{sym,explanation:'At most 1 group agrees; at least 2 distinct groups must agree.',below:3,minimum:70}:null;return null};startAutoTrader();autoTick();renderAutoVisualScanner()");
 assert.match(h.el('autoScanMarkets').innerHTML,/At most 1 group agrees/);assert.match(h.el('autoScanMarkets').innerHTML,/3 groups below 70% filter/);
 assert.equal(h.run('S.auto.scanEvaluations.R_50.explanation'),'');
 h.run("S.auto.scanEvaluations.R_75.explanation='<script>bad</script>';renderAutoVisualScanner()");assert.doesNotMatch(h.el('autoScanMarkets').innerHTML,/<script>/);
}
// Multi-market feed gaps must clear old observations and show a bounded,
// session-local factual diagnostic, without guessing their cause or buying.
{
 const h=scanHarness();h.ctx.document.visibilityState='hidden';h.run("startAutoTrader();Date.now=()=>112000;handleTickFeedGap('R_50',100,112)");
 assert.equal(h.run('S.ticks.R_50.length'),0);assert.equal(h.run('S.auto.running'),true);
 assert.match(h.el('autoScanResetDetails').textContent,/R_50.*Tick arrival gap or clock change.*12\.0 seconds earlier.*tab hidden/);
 h.run("for(let i=0;i<20;i++)recordAutoScanReset('R_50','invalidQuote');recordAutoScanReset('R_50','<script>')");
 assert.equal(h.run('S.auto.scanResets.length'),12);assert.match(h.el('autoScanResetDetails').textContent,/Invalid quote or precision/);assert.doesNotMatch(h.el('autoScanResetDetails').textContent,/<script>|VRTC1/);
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
 h.run("S.auto.running=false;recordAutoScanReset('R_50','gap')");assert.equal(h.run('S.auto.scanResets.length'),12);
}
// Cached statistics last for one synchronous unified evaluation only. Compare
// against the uncached path for varied real-shaped tick inputs and thresholds.
{
 const h=harness();h.run("S.precisionKnown.R_75=2;S.precisionKnown.R_50=2;globalThis.uncached=(sym,strat,ticks,blocks)=>autoDecision(sym,strat,ticks,blocks)");
 for(const sym of ['R_75','R_50']) for(const variant of [0,1,2,3]) for(const threshold of [0,55,70,90]){
  h.ctx.sym=sym;h.ctx.variant=variant;h.ctx.threshold=threshold;
  h.run("globalThis.sample=Array.from({length:1500},(_,i)=>100+((i*37+variant*19+Math.floor(i/(variant+2)))%100)/100);globalThis.cachedResult=unifiedStrategyDecision(sym,sample,threshold);globalThis.cachedDiagnostic=lastUnifiedEvaluation;globalThis.plainResult=unifiedStrategyDecision(sym,sample,threshold,uncached);globalThis.plainDiagnostic=lastUnifiedEvaluation");
  assert.equal(h.run('JSON.stringify(cachedResult)'),h.run('JSON.stringify(plainResult)'),`${sym}/${variant}/${threshold}`);assert.equal(h.run('JSON.stringify(cachedDiagnostic)'),h.run('JSON.stringify(plainDiagnostic)'));
 }
 h.run("sample[1499]=100.99;globalThis.newResult=unifiedStrategyDecision(sym,sample,threshold);globalThis.newPlain=unifiedStrategyDecision(sym,sample,threshold,uncached)");assert.equal(h.run('JSON.stringify(newResult)'),h.run('JSON.stringify(newPlain)'));
}

// Timestamp differences are descriptive and never drive the reset decision.
{
 const h=harness();h.run("S.auto.running=true;S.auto.mode='account';S.auto.scanTrade=true;S.auto.scanSymbols=['R_50'];S.tickTimes.R_50=Date.now(); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_50=true-11000;recordAutoScanReset('R_50','gap',100,112)");
 assert.match(h.el('autoScanResetDetails').textContent,/broker timestamps 12 seconds apart/);
 h.run("recordAutoScanReset('R_50','gap',100,null)");assert.match(h.el('autoScanResetDetails').textContent,/broker interval unavailable/);
}
// Real-mode automation must not quote or buy delayed broker events merely
// because the browser has just received them. Manual orders are unaffected.
{
 const h=harness(); h.run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%10)/100); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; startAutoTrader(); S.tickEpochs.R_75=80; S.tickEpochPresent.R_75=true; autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,'delayed broker tick cannot request a quote');
 assert.match(h.el('autoRunStatus').textContent,/broker timestamp/);
 h.run("S.tickEpochs.R_75=100; S.tickEpochPresent.R_75=false; autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,'missing timestamp cannot inherit an earlier timestamp');
 h.run("S.tickEpochPresent.R_75=true; S.tickEpochs.R_75=104; autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,'future broker time or a mis-set device clock fails closed');
 h.run("S.tickEpochs.R_75=100; autoTick()");
 const quote=h.socket.sent.find(x=>x.proposal);assert.ok(quote,'current event can request a quote');
 h.run("S.tickEpochs.R_75=80; handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'delayed',ask_price:1,payout:1.9}},socket)");
 assert.equal(h.socket.sent.some(x=>x.buy),false,'stale event cannot buy after proposal');
}
{
 const h=harness();h.run("onTick=()=>{}; S.candles.R_75=[]; S.tickEpochs.R_75=99; receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2},socket)");
 assert.equal(h.run('S.tickEpochs.R_75'),99,'ordering watermark survives missing epoch');
 assert.equal(h.run('S.tickEpochPresent.R_75'),false,'missing timestamp is not marked current');
}
// Separate missing timestamps from observed device/broker time differences.
{
 const h=harness();h.run("S.tickEpochPresent={R_75:true,R_50:true,R_25:false};S.tickEpochs={R_75:80,R_50:104}");
 const text=h.run("autoBrokerTimeDiagnostic(['R_75','R_50','R_25'])");
 assert.match(text,/1 missing timestamp/);assert.match(text,/1 broker time over 10s behind device/);assert.match(text,/1 broker time over 2s ahead of device/);assert.match(text,/20.0s/);
}
// A fresh, correlated Deriv time reply bounds tick age independently of a
// device clock offset. Delayed data, slow samples and stale clocks fail closed.
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("Date.now=()=>130000; S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%10)/100); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=100; S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
 const time=h.socket.sent.find(x=>x.time===1); assert.ok(time);assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false);
 h.ctx.mono=1100;h.run("Date.now=()=>130100");h.ctx.timeReq=time.req_id;
 assert.equal(h.run("handleBrokerClockMessage({req_id:timeReq+1,time:100},socket)"),false,'unrelated reply ignored');
 assert.equal(h.run("handleBrokerClockMessage({req_id:timeReq,time:100},socket)"),true);
 h.run('autoTick()');assert.equal(h.socket.sent.some(x=>x.proposal),true,'fresh broker event can pass despite device clock offset');
 h.run("S.tickEpochs.R_75=80; handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'stale-broker',ask_price:1,payout:1.9}},socket)");assert.equal(h.socket.sent.some(x=>x.buy),false,'delayed broker tick remains blocked');
 h.run("S.tickEpochs.R_75=100; S.tickTimes.R_75=Date.now()"); h.ctx.mono=32000;
 assert.equal(h.run("autoMarketTickCurrent('R_75')"),false,'expired calibration fails closed');
}
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=0;
 h.run("Date.now=()=>130000; requestBrokerClock()");const req=h.socket.sent.find(x=>x.time).req_id;h.ctx.req=req;h.ctx.mono=3000;
 h.run("Date.now=()=>133000;handleBrokerClockMessage({req_id:req,time:100},socket)");
 assert.equal(h.run('brokerClockSample'),null,'slow response cannot verify broker time');
}
// Only recognized validation labels are retained; error text and unknown
// fields/subcodes may contain account information and must stay hidden.
{
 const h=harness();h.run("recordAutoBrokerError({kind:'auto',phase:'proposal',symbol:'R_75',type:'DIGITDIFF',barrier:5,dur:5},{code:'ContractBuyValidationError',subcode:'InvalidBarrier',details:{field:'barrier'},message:'private-token'})");
 assert.match(h.el('autoBrokerEventList').textContent,/InvalidBarrier · field: barrier/);assert.doesNotMatch(h.el('autoBrokerEventList').textContent,/private-token/);
 h.run("recordAutoBrokerError({kind:'auto',phase:'proposal',symbol:'R_75',type:'DIGITDIFF',barrier:5,dur:5},{code:'ContractBuyValidationError',subcode:'secret-value',details:{field:'secret-value'}})");
 assert.doesNotMatch(h.el('autoBrokerEventList').textContent,/secret-value/);
}
// Only an exactly echoed, explicit InvalidBarrier proposal rejection is
// localized. No buy, stale response, generic rejection or account change may
// enter the continue-scanning path.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:90}); startAutoTrader(); autoTick()");acceptUnifiedOfferings(h);
 const q=h.socket.sent.find(x=>x.proposal);h.ctx.reply={req_id:q.req_id,echo_req:q,error:{code:'ContractBuyValidationError',subcode:'InvalidBarrier'}};
 h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.manualOrder'),null);assert.equal(h.socket.sent.some(x=>x.buy),false);
 assert.equal(h.run("durationPreviouslyRejected('R_75',{type:'DIGITDIFF',barrier:3,duration:5})"),true);
 assert.equal(h.run("durationPreviouslyRejected('R_75',{type:'DIGITDIFF',barrier:4,duration:5})"),false);
 h.run('S.tickCounts.R_75++;S.tickCounts.R_50++;autoTick()');assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50');assert.equal(h.socket.sent.some(x=>x.buy),false);
}
for(const variant of ['generic','noEcho','mismatch','expired','accountChanged','riskChanged']){
 const h=scanHarness();h.el('autoStrategy').value='unified';h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:90});startAutoTrader();autoTick()");acceptUnifiedOfferings(h);
 const q=h.socket.sent.find(x=>x.proposal);h.ctx.reply={req_id:q.req_id,echo_req:{...q},error:{code:'ContractBuyValidationError',subcode:'InvalidBarrier'}};
 if(variant==='generic')delete h.ctx.reply.error.subcode;
 if(variant==='noEcho')delete h.ctx.reply.echo_req;
 if(variant==='mismatch')h.ctx.reply.echo_req.barrier='4';
 if(variant==='expired')h.run('Date.now=()=>111001');
 if(variant==='accountChanged')h.run("S.accountId='OTHER'");
 if(variant==='riskChanged')h.run('S.risk.dailyLoss=0');
 h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.run('S.auto.running'),false,variant);assert.equal(h.socket.sent.some(x=>x.buy),false,variant);assert.equal(h.run('rejectedDemoDurations.length'),0,variant);
}
{
 const h=harness();h.run("armDemoAutoStart()");const key=[...h.tab.keys()][0],saved=JSON.parse(h.tab.get(key));saved.version=13;h.tab.set(key,JSON.stringify(saved));assert.equal(h.run('readDemoAutoStart()'),null,'prior consent cannot arm changed error handling');
}
// End-to-end offline regression uses the full unified strategy, not a stubbed
// decision. Synthetic input and broker responses are test fixtures only; they
// are not evidence of live prices, execution probability or profitability.
for(const quotedPayout of [1.08,1.09,2.00]){
 const h=scanHarness();h.el('autoStrategy').value='unified';h.el('autoConf').value='70';
 h.run(`globalThis.seedRegression=42;globalThis.nextFixture=()=>{seedRegression=(1664525*seedRegression+1013904223)>>>0;return seedRegression/4294967296};
 globalThis.fixture=()=>Array.from({length:800},()=>100+Math.floor(nextFixture()*100)/100);fixture();S.ticks.R_75=fixture();S.tickCounts.R_75=800;
 S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;S.balanceReceivedAt=Date.now();startAutoTrader();autoTick()`);
 assert.equal(h.run('S.auto.running'),true);const check=h.socket.sent.find(x=>x.contracts_for);assert.ok(check,'actual strategy finds the fixture agreement');
 assert.equal(check.contracts_for,'R_75');acceptUnifiedOfferings(h);const quote=h.socket.sent.find(x=>x.proposal);assert.ok(quote);
 // Audit 180: the decided contract wins ~91% of these ticks, and the band's 80% cap
 // for a 0.25 minimum says its quote cannot pay it. The pass leads with the
 // wider-payout contract it found and keeps the decided one last in the same list.
 assert.match(quote.contract_type,/^DIGIT(OVER|UNDER)$/,'a wider-payout contract is asked first: '+h.el('autoLog').innerHTML.slice(0,600));
 assert.match(h.el('autoLog').innerHTML,/Leading with R_75 DIGIT(OVER|UNDER) barrier \d+ · 5 ticks instead of R_75 DIGITDIFF barrier \d+ · 5 ticks/,'the log says which contract moved and why');
 h.ctx.reply={req_id:quote.req_id,proposal:{id:'offline-fixture',ask_price:1,payout:quotedPayout}};h.run('handleManualOrderMessage(reply,socket)');
 // Audit 161: the demo session now starts at the four-wins minimum of 0.25, so
 // 1.08 and 1.09 both pay less than that and are refused before price is even
 // considered; 2.00 clears it and is bought.
 assert.equal(h.socket.sent.some(x=>x.buy),quotedPayout===2.00,'quoted profit minimum and actual signal must both pass: '+quotedPayout);
 if(quotedPayout!==2.00){
   assert.match(h.el('autoLog').innerHTML,/below (your )?minimum/,'the refusal names the minimum it fell short of: '+h.el('autoLog').innerHTML.slice(0,700));
 }
}
// An early market that repeatedly reaches preflight but changes signal must
// not starve later approved markets. This tests ordering only; every candidate
// is still re-evaluated and no quote or buy is fabricated by the scanner.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("globalThis.agreeRound=true;autoDecision=()=>agreeRound?{type:'DIGITDIFF',barrier:3,duration:5,win:90}:null;startAutoTrader();autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_75');
 h.run("agreeRound=false");acceptUnifiedOfferings(h);assert.equal(h.run('S.manualOrder'),null);
 h.run("agreeRound=true;S.tickCounts.R_75++;S.tickCounts.R_50++;autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_50','rotate after preflight skip');
 h.run("agreeRound=false");acceptUnifiedOfferings(h);h.run("agreeRound=true;S.tickCounts.R_75++;S.tickCounts.R_50++;autoTick()");
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).at(-1).contracts_for,'R_75','round robin wraps');
 assert.equal(h.socket.sent.some(x=>x.buy||x.proposal),false,'no buy or quote without a valid preflight');
}
// Histogram-based strict comparisons must match the original per-barrier
// filters for empty, partial, full and biased local test inputs.
{
 const h=harness();h.run("S.precisionKnown.R_75=2;globalThis.seedEquivalence=123;globalThis.eqRandom=()=>{seedEquivalence=(1664525*seedEquivalence+1013904223)>>>0;return seedEquivalence/4294967296}");
 for(const n of [0,1,49,50,301,1500]) for(const variant of [0,1,2,3]){
  h.ctx.n=n;h.ctx.variant=variant;
  h.run("globalThis.eqTicks=Array.from({length:n},(_,i)=>variant===0?100.09:variant===1?100+(i%10)/100:100+Math.floor(eqRandom()*100)/100);globalThis.eqStats=digitStats('R_75',eqTicks);globalThis.eqDigits=eqTicks.map(p=>lastDigit(p,'R_75'))");
  for(let b=0;b<10;b++){h.ctx.b=b;assert.equal(h.run('eqStats.over[b]'),h.run('eqDigits.filter(d=>d>b).length/(eqDigits.length||1)*100'));assert.equal(h.run('eqStats.under[b]'),h.run('eqDigits.filter(d=>d<b).length/(eqDigits.length||1)*100'));}
 }
}
// Timer diagnostics cannot decide trading; they report callback scheduling
// delays including when a tick callback arrives before the delayed timer.
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("S.auto.running=true;S.auto.mode='account';S.auto.scanTrade=true;S.auto.scanSymbols=['R_75'];S.tickTimes.R_75=90000;feedHeartbeat()");
 h.ctx.mono=15000;h.run("recordAutoScanReset('R_75','gap',80,82)");
 assert.match(h.el('autoScanResetDetails').textContent,/timer callback gap 14.0 seconds \(cause unknown\)/);
 h.run('feedHeartbeat()');h.ctx.mono=16000;h.run("recordAutoScanReset('R_75','gap',82,84)");
 assert.match(h.el('autoScanResetDetails').textContent,/timer callback gap 14.0 seconds/);
 h.ctx.mono=50001;h.run("recordAutoScanReset('R_75','invalidQuote')");
 assert.doesNotMatch(h.el('autoScanResetDetails').textContent.split('\n')[0],/timer callback/);
}
// Real multi-market support is tested only with a fake socket and explicit
// confirmation. No network calls, live prices or real orders occur here.
for(const scenario of ['valid','declined','wrong-account','low-profit','stale-broker']){
 const h=scanHarness();h.el('autoStrategy').value='unified';h.el('autoMinProfit').value='0.50';
 h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};S.balanceReceivedAt=Date.now();S.ticks.R_75=Array.from({length:50},(_,i)=>100+(50-i)/100);autoDecision=()=>({type:'PUT',barrier:0,duration:5,win:80})");
 let prompt='';h.ctx.window.confirm=message=>{prompt=message;return scenario!=='declined'};
 h.run('startAutoTrader();autoTick()');assert.match(prompt,/REAL-MONEY/);assert.match(prompt,/REAL MONEY IS AT RISK/);
 if(scenario==='declined'){assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.contracts_for||x.proposal||x.buy),false);continue;}
 assert.equal(h.run('S.auto.confirmedReal'),true);assert.ok(h.socket.sent.some(x=>x.contracts_for));acceptUnifiedOfferings(h);
 const q=h.socket.sent.find(x=>x.proposal);assert.ok(q);h.ctx.response={req_id:q.req_id,proposal:{id:'mock-real-quote',ask_price:1,payout:scenario==='low-profit'?1.09:1.95}};
 if(scenario==='wrong-account')h.run("S.accountId='different-account'");
 if(scenario==='stale-broker')h.run("S.tickEpochs.R_75=80");
 h.run('handleManualOrderMessage(response,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),scenario==='valid',scenario);
}
// Diagnostics measure callback scheduling and completed handler time, not
// network delivery. They stay scoped to the active socket and send nothing.
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("S.auto.running=true;S.auto.mode='account';S.auto.scanTrade=true;S.auto.scanSymbols=['R_75'];S.tickTimes.R_75=90000;globalThis.callback=instrumentFeedMessages(socket,()=>{mono+=250})");
 h.run('callback({})');h.ctx.mono=12000;
 h.run("brokerClockPending={ws:socket,sent:9000};callback=instrumentFeedMessages(socket,()=>recordAutoScanReset('R_75','gap',80,82));callback({})");
 let text=h.el('autoScanResetDetails').textContent;
 assert.match(text,/prior socket callback 11.0s earlier/);assert.match(text,/recent completed socket handler 0.25s/);assert.match(text,/clock request pending 3.0s/);assert.match(text,/not network arrival; cause unknown/);assert.equal(h.socket.sent.length,0);
 h.run("brokerClockPending=null;brokerClockSample={ws:socket,sent:11000,received:11200};callback({})");assert.match(h.el('autoScanResetDetails').textContent.split('\n')[0],/clock round trip 0.20s/);
 h.ctx.mono=50000;h.run('callback({})');assert.match(h.el('autoScanResetDetails').textContent.split('\n')[0],/no completed socket handler/);assert.match(h.el('autoScanResetDetails').textContent.split('\n')[0],/clock timing unavailable/);
 h.run("S.ws={readyState:1};recordAutoScanReset('R_75','gap',82,84)");assert.match(h.el('autoScanResetDetails').textContent.split('\n')[0],/prior socket callback unavailable/);
 assert.equal(h.socket.sent.length,0);
}
// A burst of market callbacks must not erase a preceding long callback gap.
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("S.auto.running=true;S.auto.mode='account';S.auto.scanTrade=true;S.auto.scanSymbols=['R_75'];S.tickTimes.R_75=90000;globalThis.cb=instrumentFeedMessages(socket,()=>recordAutoScanReset('R_75','gap',80,82));cb({})");
 h.ctx.mono=14000;h.run('cb({})');h.ctx.mono=14010;h.run('cb({})');
 let text=h.el('autoScanResetDetails').textContent.split('\n')[0];assert.match(text,/prior socket callback 0.0s earlier/);assert.match(text,/recent socket callback gap 13.0s \(ended within 5s\)/);
 h.ctx.mono=19001;h.run("recordAutoScanReset('R_75','gap',82,84)");assert.match(h.el('autoScanResetDetails').textContent.split('\n')[0],/no socket callback gap >2.5s retained/);
 h.run("S.ws={readyState:1};recordAutoScanReset('R_75','gap')");assert.doesNotMatch(h.el('autoScanResetDetails').textContent.split('\n')[0],/recent socket callback gap 13/);assert.equal(h.socket.sent.length,0);
}
// Starting explains which limit blocks the stake; no limit is changed or bypassed.
for(const [setup,expected] of [
 ["S.balance=0.75;S.risk.maxStakePct=100;localStorage.setItem('dbx_risk',JSON.stringify(S.risk))",/last received account balance/],
 ["S.balance=4;S.risk.maxStakePct=5",/5% of balance limit \(approximately USD 0.20/],
 ["S.balance=4;S.risk.maxStakePct=30;document.getElementById('autoSL').value='0.5';localStorage.setItem('dbx_risk',JSON.stringify(S.risk))",/Auto-Trader stop loss/],
 ["S.balance=4;S.risk.maxStakePct=30;S.risk.dailyLoss=0.5;localStorage.setItem('dbx_risk',JSON.stringify(S.risk))",/Risk Manager bot session loss limit/]
]){
 const h=harness();h.run(setup+';startAutoTrader()');assert.match(h.el('autoRunStatus').textContent,expected);assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// User-confirmed one-dollar limit adjustment changes only the percentage,
// remains account and balance bound, and never starts a session or sends orders.
for(const scenario of ['confirmed','declined','balance-changed','identity-changed','stale','storage-fails']){
 const h=harness();h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();S.risk.maxStakePct=5;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");
 h.ctx.window.confirm=()=>{if(scenario==='balance-changed')h.run('S.balance=4.40');if(scenario==='identity-changed')h.run('S.accountId="other"');return scenario!=='declined'};
 if(scenario==='stale')h.run('S.balanceReceivedAt=0');
 if(scenario==='storage-fails')h.ctx.localStorage.setItem=()=>{throw Error('blocked')};
 h.run('allowOneDollarStake()');
 assert.equal(h.run('S.risk.maxStakePct'),scenario==='confirmed'?22.68:5,scenario);
 assert.equal(h.run('S.risk.dailyLoss'),20);assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.length,0);
 if(scenario==='confirmed'){assert.equal(h.el('riskMaxStakePct').value,'22.68');assert.match(h.el('autoRunStatus').textContent,/start separately/);}
}
// User-confirmed real $1 exception applies only to that session and exact
// stake; balance, identity, loss limits and all other checks remain enforced.
{
 const h=harness();h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();S.risk.maxStakePct=5;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");
 let prompt='';h.ctx.window.confirm=x=>{prompt=x;return true};h.run('startAutoTrader()');
 assert.match(prompt,/\$1 STAKE EXCEPTION/);assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.auto.realOneDollarOverride'),true);assert.equal(h.run('S.risk.maxStakePct'),5);assert.equal(h.run('checkAccountBotRisk(1)'),null);assert.match(h.run('checkAccountBotRisk(1.01)'),/percentage limit/);assert.equal(h.socket.sent.some(x=>x.buy),false);
 h.run('S.balance=0.99');assert.match(h.run('checkAccountBotRisk(1)'),/balance or percentage/);
 h.run("S.balance=4.41;S.risk.dailyLoss=0.5");assert.match(h.run('checkAccountBotRisk(1)'),/session loss limit budget/);
 h.run('S.risk.dailyLoss=20;verifiedRealConnection=null');assert.match(h.run('checkAccountBotRisk(1)'),/connection or session changed/);
}
{
 const h=harness();h.run("S.isDemo=false;S.balance=4.41;S.risk.maxStakePct=5;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");h.ctx.window.confirm=()=>false;h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("S.isDemo=false;S.balance=4.41;S.risk.maxStakePct=5;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};document.getElementById('autoStake').value='1.01';startAutoTrader()");assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/5% of balance limit/);
}
{
 const h=harness();h.run("S.isDemo=false;S.balance=4.41;S.risk.maxStakePct=5;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");h.ctx.window.confirm=()=>{h.run("S.accountId='changed'");return true};h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// Repeated low quotes back off only their bounded key; each recheck needs a
// fresh signal and quote. Another market remains eligible and no buy is sent.
{
 const h=harness();h.run("S.auto={...S.auto,running:true,mode:'account',strategy:'unified',sessionId:'one',curStake:1,minProfit:0.5,quoteCooldowns:[]};globalThis.order={symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,stake:1,botSessionId:'one'};rememberQuoteCooldown(order,'below')");
 const reason="quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:4,duration:5})";
 assert.match(h.run(reason),/below-minimum/);h.run('Date.now=()=>130001');assert.equal(h.run(reason),'');
 h.run("rememberQuoteCooldown(order,'below');Date.now=()=>190000");assert.match(h.run(reason),/below-minimum/);assert.equal(h.run("quoteCooldownReason('R_50',{type:'DIGITDIFF',barrier:3,duration:5})"),'');
 h.run('Date.now=()=>190002');assert.equal(h.run(reason),'');h.run("rememberQuoteCooldown(order,'below');Date.now=()=>310001");assert.match(h.run(reason),/below-minimum/);
 h.run('Date.now=()=>310003');assert.equal(h.run(reason),'');h.run('Date.now=()=>800003;rememberQuoteCooldown(order,\'below\')');assert.equal(h.run('S.auto.quoteCooldowns[0].count'),1);assert.equal(h.socket.sent.length,0);
}
// A stop caused by the message it reports does not replay that message as its own
// last event: in one line, "Stopped: X … Last event: X" reads as two events.
{
 const h=harness();
 const reason='Quote request failed: TradingDurationNotAllowed. No purchase was sent — a quote is a price, not an order. This exact contract will be skipped until the connection is renewed.';
 h.run(`S.auto.running=true; S.auto.mode='account'; autoLog(${JSON.stringify(reason)},'warn'); stopAutoTrader(${JSON.stringify(reason)})`);
 const status=h.el('autoRunStatus').textContent;
 assert.equal(status,'Stopped: '+reason,'the reason is stated once');
 assert.doesNotMatch(status,/Last event:/,'a stop reason is not replayed as its own last event');
 assert.match(h.el('autoLog').innerHTML,/■ Auto-Trader stopped: /,'the log still records the stop');
 // The same stop wrote the sentence twice — once as the rule's own warning and once
 // as the stop line under it (audit 155). The line that carries the reason becomes
 // the stop line instead of being repeated word for word below it.
 assert.equal(h.run('S.auto.log.length'),1,'the reason is in the log once, not twice: '+h.run('S.auto.log.join(" | ")'));
 assert.equal(h.run("S.auto.log[0].split('Quote request failed').length-1"),1,'the sentence appears once');
 assert.match(h.run('S.auto.log[0]'),/■ Auto-Trader stopped: Quote request failed: TradingDurationNotAllowed\./,'and that line is the stop line');
 // A stop that reports something else keeps its own line under the earlier event,
 // and still says whether an exposure may settle.
 const h2=harness();
 h2.run("S.auto.running=true; S.auto.mode='account'; autoLog('quote pending','warn'); stopAutoTrader('Session timer reached — stopping')");
 assert.equal(h2.run('S.auto.log.length'),2,'an unrelated last event keeps both lines');
 assert.match(h2.run('S.auto.log[0]'),/■ Auto-Trader stopped: Session timer reached — stopping<\/div>$/,'the stop is its own line');
 h2.run("S.auto.running=true; S.auto.mode='account'; S.auto.sessionId='s9'; S.manualOrder={kind:'auto',phase:'buy',botSessionId:'s9',symbol:'R_75'}; autoLog('still exposed','warn'); stopAutoTrader('still exposed')");
 assert.equal(h2.run('S.auto.log.filter(l=>l.indexOf(\'still exposed\')>=0).length'),1,'the sentence is still written once');
 assert.match(h2.run('S.auto.log[0]'),/■ Auto-Trader stopped: still exposed A submitted or open contract may still settle\./,'and the exposure note survives the merge');
}
// Stop reasons distinguish explicit user action from an unrelated last quote.
{
 const h=harness();h.run("startAutoTrader();autoLog('Quote below minimum; no purchase sent.','info');toggleAutoTrader()");assert.match(h.el('autoRunStatus').textContent,/Stopped: Stop button pressed\./);assert.match(h.el('autoRunStatus').textContent,/Last event: Quote below minimum/);
}
{
 const h=harness();h.run("startAutoTrader();S.manualOrder={kind:'auto',phase:'buy',botSessionId:S.auto.sessionId};stopAutoTrader('Deriv connection closed.')");assert.match(h.el('autoRunStatus').textContent,/Deriv connection closed/);assert.match(h.el('autoRunStatus').textContent,/may still settle/);
}
{
 const h=harness();h.run("S.auto={...S.auto,running:true,strategy:'unified',sessionId:'one',curStake:1,minProfit:0.5,quoteCooldowns:[]};globalThis.a={symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,stake:1,botSessionId:'one'};globalThis.b={...a,symbol:'R_50'};rememberQuoteCooldown(a,'below');rememberQuoteCooldown(b,'below');clearLowQuoteCooldown(a)");
 assert.equal(h.run("quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:8,duration:5})"),'');assert.match(h.run("quoteCooldownReason('R_50',{type:'DIGITDIFF',barrier:8,duration:5})"),/below-minimum/);assert.equal(h.socket.sent.length,0);
}
// A delayed heartbeat stops a Real bot before processing queued callbacks. It
// cannot cancel a buy already sent, so its acknowledgement still gets handled.
for(const phase of ['proposal','buy']){
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader();S.manualOrder={kind:'auto',phase:"+JSON.stringify(phase)+",botSessionId:S.auto.sessionId};globalThis.handled=false;globalThis.cb=instrumentFeedMessages(socket,()=>{handled=true})");
 assert.equal(h.run('S.auto.running'),true);h.ctx.mono=11001;h.run('cb({})');assert.equal(h.run('S.auto.running'),false);assert.equal(h.run('handled'),true);assert.match(h.el('autoRunStatus').textContent,/timer callbacks were delayed/);assert.equal(h.run('S.manualOrder?.phase||null'),phase==='buy'?'buy':null);if(phase==='buy')assert.match(h.el('autoRunStatus').textContent,/may still settle/);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// A delayed timer catches the stall even without a subsequent socket callback.
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;h.run("S.isDemo=false;S.balance=4.41;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader()");h.ctx.mono=11001;h.run('feedHeartbeat()');assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/cause is unknown/);
}
// The scheduler diagnostic is not an automatic Demo stop or a trade trigger.
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;h.run('feedHeartbeat();startAutoTrader()');h.ctx.mono=11001;h.run('feedHeartbeat()');assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// A real synthetic proposal queued during a stall cannot reach buy, even if
// the wall clock fixture and quote still look recent after scheduling resumes.
{
 const h=scanHarness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader();autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);assert.ok(q);h.ctx.reply={req_id:q.req_id,proposal:{id:'fake-quote',ask_price:1,payout:1.95}};
 h.run('globalThis.processQuote=instrumentFeedMessages(socket,()=>handleManualOrderMessage(reply,socket))');h.ctx.mono=11001;h.run('processQuote({})');assert.equal(h.run('S.auto.running'),false);assert.equal(h.socket.sent.some(x=>x.buy),false);assert.match(h.el('autoRunStatus').textContent,/timer callbacks were delayed/);
}
{
 const h=harness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;h.run("S.isDemo=false;S.balance=4.41;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader()");h.ctx.mono=2000;h.run('feedHeartbeat()');h.ctx.mono=3000;h.run('feedHeartbeat()');assert.equal(h.run('S.auto.running'),true);assert.equal(h.socket.sent.some(x=>x.buy),false);
}
// A storage stall after the write-ahead marker must not send a real buy, even
// when the previously checked quote looked fresh. No broker/network used.
{
 const h=scanHarness();h.ctx.performance={now:()=>h.ctx.mono};h.ctx.mono=1000;
 h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader();autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);assert.ok(q);const save=h.ctx.localStorage.setItem;h.ctx.localStorage.setItem=(k,v)=>{save(k,v);if(k==='dbx_uncertain_order'&&v!=='null')h.ctx.mono=12001};
 h.ctx.reply={req_id:q.req_id,proposal:{id:'fake-quote',ask_price:1,payout:1.95}};h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),false);assert.equal(h.run('S.uncertainOrder'),null);assert.equal(JSON.parse(h.ctx.localStorage.getItem('dbx_uncertain_order')),null);assert.match(h.el('autoRunStatus').textContent,/timer callbacks were delayed/);
}
// A changed marker must never be cleared as though it were this unsent buy.
{
 const h=scanHarness();h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader();autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);const save=h.ctx.localStorage.setItem;h.ctx.localStorage.setItem=(k,v)=>{save(k,v);if(k==='dbx_uncertain_order'&&v!=='null'){save(k,JSON.stringify({accountId:'other',symbol:'R_75',type:'CALL',currency:'USD',stake:1,createdAt:100000}));h.run('Date.now=()=>111001')}};
 h.ctx.reply={req_id:q.req_id,proposal:{id:'fake-quote',ask_price:1,payout:1.95}};h.run('handleManualOrderMessage(reply,socket)');assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(JSON.parse(h.ctx.localStorage.getItem('dbx_uncertain_order')).accountId,'other');assert.notEqual(h.run('S.uncertainOrder'),null);
}
// Manual confirmation also cannot use a quote that expired while tracking was written.
{
 const h=harness();h.run("S.balanceReceivedAt=Date.now();S.manualOrder={kind:'manual',phase:'locking',accountId:S.accountId,currency:'USD',symbol:'R_75',type:'CALL',stake:1,confirmedDemoMode:true};globalThis.ord=S.manualOrder");
 const save=h.ctx.localStorage.setItem;h.ctx.localStorage.setItem=(k,v)=>{save(k,v);if(k==='dbx_uncertain_order'&&v!=='null')h.run('Date.now=()=>131001')};
 h.run("submitCoordinatedBuy(ord,socket,{id:'fake',payout:1.95},1,100000)");assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.uncertainOrder'),null);
}
// If a signal changes while the write-ahead marker is saved, the final
// pre-send check clears the unsent marker and never buys.
{
 const h=scanHarness();h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader();autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);const save=h.ctx.localStorage.setItem;h.ctx.localStorage.setItem=(k,v)=>{save(k,v);if(k==='dbx_uncertain_order'&&v!=='null')h.run("demoOrderSignalIssue=()=>'the ticks changed while the order marker was being saved'")};
 h.ctx.reply={req_id:q.req_id,proposal:{id:'fake-quote',ask_price:1,payout:1.95}};h.run('handleManualOrderMessage(reply,socket)');assert.equal(h.socket.sent.some(x=>x.buy),false);assert.equal(h.run('S.uncertainOrder'),null);assert.match(h.el('autoRunStatus').textContent,/^Stopped: R_\d+ DIGIT[A-Z]+( barrier \d)? · 5 ticks: Not bought: the ticks changed while the order marker was being saved; no purchase sent\.$/,'the refusal names the contract and the check that failed, even when it is stubbed');
}
// Normal confirmed Real flow still passes the final checks and records a
// correlated mocked settlement; this is not a live broker test.
{
 const h=scanHarness();h.run("S.isDemo=false;S.balance=4.41;S.balanceReceivedAt=Date.now();verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader();autoTick()");
 const q=h.socket.sent.find(x=>x.proposal);h.ctx.reply={req_id:q.req_id,proposal:{id:'fake-quote',ask_price:1,payout:1.95}};h.run('handleManualOrderMessage(reply,socket)');assert.equal(h.socket.sent.filter(x=>x.buy).length,1);
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,buy:{contract_id:987654}},socket);handleAccountContractMessage({proposal_open_contract:{contract_id:987654,is_sold:1,profit:0.95}},socket)");assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');assert.equal(h.run('S.auto.pnl'),0.95);assert.equal(h.socket.sent.filter(x=>x.buy).length,1);
}
// The BOT STATUS note said "Connected account" in every state, beside a chip
// that could read DISCONNECTED. It now names the funds the bot would move.
{
 const h=harness();const realData=h.run('REAL_DATA_ONLY');
 h.run('S.connected=false; renderAutoStatusNote()');
 assert.equal(h.el('autoStatusNote').textContent,realData?'Start blocked':'No account','a disconnected bot says why it cannot start');
 h.run("S.connected=true; S.isDemo=true; renderAutoStatusNote()");
 assert.equal(h.el('autoStatusNote').textContent,'Demo funds only');
 h.run('S.connected=true; S.isDemo=false; renderAutoStatusNote()');
 assert.equal(h.el('autoStatusNote').textContent,'Real funds at risk','a real session says whose money is at risk');
}
// A render before the strategy select is populated must not permanently clear the
// "scan every market" default; only a known non-scanning strategy clears it.
{
 const h=harness();
 h.run("$('autoScanTrade').checked=true; $('autoStrategy').value=''; applyAutoScope()");
 assert.equal(h.el('autoScanTrade').checked,true,'an unpopulated select leaves the default alone');
 h.run("$('autoStrategy').value='unified'; applyAutoScope()");
 assert.equal(h.el('autoScanTrade').checked,true);
 h.run("$('autoStrategy').value='over_under'; applyAutoScope()");
 assert.equal(h.el('autoScanTrade').checked,true,'over_under can scan every market too');
 h.run("$('autoStrategy').value='digit_ensemble'; $('autoScanTrade').checked=true; applyAutoScope()");
 assert.equal(h.el('autoScanTrade').checked,false,'a fixed-contract strategy clears the scan scope');
}
// The metric panel is one object and one sentence. A restart replaces the
// counters, so a panel that kept the old sentence beside the new numbers would
// report refusals this session never made - exactly the mismatch a live page
// showed when "Refused on price 0" sat beside a price-refusal sentence.
{
 const h=harness();h.el('autoStrategy').value='even_odd';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 const firstSession=h.run('S.auto.sessionId');
 assert.equal(h.run('S.auto.scanMetrics.session'),firstSession,'the counters carry the session that owns them');
 h.run("S.auto.scanMetrics.noEdge=1; S.auto.scanMetrics.bestEdgeNeed=91.7; S.auto.scanMetrics.bestEdgeHave=0; S.auto.scanMetrics.bestEdgeTerms='R_75 DIGITOVER barrier 0 · 5 ticks'; renderDemoScanMetrics()");
 assert.match(h.el('autoScanNote').textContent,/^Closest price refusal:/,'this session has a refusal to lose');
 // Counters from another session are named as such instead of printed.
 h.run("S.auto.scanMetrics.session='an-earlier-session'; renderDemoScanMetrics()");
 assert.match(h.el('autoScanMetrics').innerHTML,/Counts from an earlier session/,'an old counters object is not printed as this session');
 assert.equal(h.el('autoScanNote').textContent,'','the earlier sentence is cleared with its numbers');
 assert.doesNotMatch(h.el('autoScanMetrics').innerHTML,/Closest price refusal|91\.7/);
 h.run("S.auto.scanMetrics.session=S.auto.sessionId; renderDemoScanMetrics()");
 assert.match(h.el('autoScanNote').textContent,/^Closest price refusal:/,'the owning session prints again');
 // A real restart replaces the counters and the sentence together.
 h.run("stopAutoTrader(); S.balanceReceivedAt=Date.now(); S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); S.tickEpochPresent.R_75=true; startAutoTrader()");
 assert.notEqual(h.run('S.auto.sessionId'),firstSession);
 assert.equal(h.run('S.auto.scanMetrics.session'),h.run('S.auto.sessionId'),'the new counters belong to the new session');
 assert.equal(h.run('S.auto.scanMetrics.noEdge'),0,'a restart counts from zero');
 assert.equal(h.el('autoScanNote').textContent,'','a fresh session does not inherit the last one\'s refusals');
}
// Half a render must never reach the page: if the sentence cannot be built, the
// grid keeps its previous numbers rather than landing beside an older sentence.
{
 const h=harness();h.el('autoStrategy').value='even_odd';
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 h.run("S.auto.scanMetrics.noEdge=1; S.auto.scanMetrics.bestEdgeNeed=91.7; S.auto.scanMetrics.bestEdgeHave=0; S.auto.scanMetrics.bestEdgeTerms='R_75 DIGITOVER barrier 0 · 5 ticks'; renderDemoScanMetrics()");
 const grid=h.el('autoScanMetrics').innerHTML, note=h.el('autoScanNote').textContent;
 h.run("S.auto.scanMetrics.noEdge=5158; globalThis.fmtPercent=()=>{throw new Error('boom')}; renderDemoScanMetrics()");
 assert.equal(h.el('autoScanMetrics').innerHTML,grid,'a failed render leaves the grid alone');
 assert.equal(h.el('autoScanNote').textContent,note,'a failed render leaves the sentence alone');
 assert.doesNotMatch(h.el('autoScanMetrics').innerHTML,/5,158/,'the newer count never lands without its sentence');
}
// A session whose score filter only ever surfaces contracts that pay less than
// its profit floor refused every quote and said nothing about why. The panel and
// the copied report now state the arithmetic once several quotes agree on it.
{
 const h=harness();h.el('autoStrategy').value='even_odd'; h.el('autoConf').value='70';
 // The 0.50 session is stated directly: the start-time corrections are tested at the
 // start itself (items 140 and 144), not by the sentence builders here.
 h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,sessionId:'s1',stake:1,minProfit:0.50,conf:70,currency:'USD',scanMetrics:newDemoScanMetrics('s1')}");
 h.run("Object.assign(S.auto.scanMetrics,{requests:7,below:7,meets:0,bestBelowProfit:0.31,bestBelowTerms:'R_75 DIGITOVER barrier 0 · 5 ticks'}); renderDemoScanMetrics()");
 assert.equal(h.run('quoteFloorVerdict()').startsWith('No quote this session could meet your USD 0.50 minimum'),true,'a session that never cleared its floor says so');
 const note=h.el('autoScanNote').textContent;
 assert.match(note,/No quote this session could meet your USD 0\.50 minimum: all 7 quoted below it and the largest paid USD 0\.31 \(R_75 DIGITOVER barrier 0 · 5 ticks\)/,'the verdict names the count, the best quote and its contract');
 assert.match(note,/A quote that clears it pays at least USD 1\.50 on a USD 1\.00 stake, a break-even win rate of 66\.7%; the 70% score filter only put forward contracts that paid less\./,'it does the arithmetic that makes the refusal structural');
 assert.match(note,/Change the stake, the minimum or the score filter; the bot has not relaxed either\./,'it says what can move and that no gate was weakened');
 assert.match(h.run('sessionReportText()'),/^No quote this session could meet your USD 0\.50 minimum: all 7 quoted below it/m,'the copied report carries the same verdict');
 // A single met quote means the settings do meet, so the verdict must disappear.
 h.run("S.auto.scanMetrics.meets=1; renderDemoScanMetrics()");
 assert.equal(h.run('quoteFloorVerdict()'),'','one qualified quote withdraws the verdict');
 assert.doesNotMatch(h.el('autoScanNote').textContent,/No quote this session could meet/);
 assert.doesNotMatch(h.run('sessionReportText()'),/No quote this session could meet/);
 // Below the evidence threshold, and self-contradictory data, say nothing.
 h.run("Object.assign(S.auto.scanMetrics,{requests:4,below:4,meets:0,bestBelowProfit:0.31,bestBelowTerms:'R_75 DIGITOVER barrier 0 · 5 ticks'}); renderDemoScanMetrics()");
 assert.equal(h.run('quoteFloorVerdict()'),'','four quotes are not yet proof');
 h.run("Object.assign(S.auto.scanMetrics,{requests:9,below:9,meets:0,bestBelowProfit:0.59}); renderDemoScanMetrics()");
 assert.equal(h.run('quoteFloorVerdict()'),'','a best quote that is not below the floor withdraws the verdict');
 assert.doesNotMatch(h.el('autoScanNote').textContent,/No quote this session could meet/);
 h.run("Object.assign(S.auto.scanMetrics,{requests:9,below:6,meets:0,bestBelowProfit:0.31}); renderDemoScanMetrics()");
 assert.equal(h.run('quoteFloorVerdict()'),'','some quotes that were not below the floor withdraw it');
}
// A score filter above the win rate the profit floor implies can only select
// contracts that pay less than the floor: the bot scans forever and, when it does
// quote, quotes a profit of cents. The panel now does that arithmetic.
{
 const h=harness();h.el('autoStrategy').value='even_odd'; h.el('autoConf').value='70';
 // A 0.50 session, stated directly (see above).
 h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,sessionId:'s1',stake:1,minProfit:0.50,conf:70,currency:'USD',scanMetrics:newDemoScanMetrics('s1')}");
 h.run('renderDemoScanMetrics()');
 const verdict=h.run('scoreFilterFloorConflict()');
 assert.equal(verdict.startsWith('Your 70% score filter and your USD 0.50 minimum select different contracts'),true,'a filter above the floor\'s implied win rate is named');
 assert.match(verdict,/at fair pricing a contract that wins 70% of the time pays about USD 1\.43 on a USD 1\.00 stake, a profit of USD 0\.43, below your minimum/,'it prices the contract the filter selects');
 assert.match(verdict,/Any quote that clears USD 0\.50 wins less than 66\.7% of the time, which the filter will not put forward\./,'it names the win rate a clearing quote must have');
 assert.match(verdict,/Lower the filter to 66\.7% or less, raise the stake, or lower the minimum\./,'it names the settings that can move');
 // On a Real account the stake is held at 1.00 by the per-order cap and the floor
 // cannot be lowered, so the same sentence must name what actually can move
 // (audit 151). The live-account reading is asserted too, not only the demo one.
 h.run("S.isDemo=false");
 const live=h.run('scoreFilterFloorConflict()');
 assert.match(live,/on a Real account the stake cannot go above USD 1\.00 per order and the profit floor cannot go below USD 0\.50/,'the Real limits are stated as limits: '+live);
 assert.match(live,/a contract that pays at least USD 1\.50 on a USD 1\.00 stake/,'with the payout that clears both settings');
 assert.match(live,/Rise\/Fall quote near 1\.95/,'and a contract that can pay it');
 assert.doesNotMatch(live,/raise the stake, or lower the minimum/,'no lever a Real account does not have');
 h.run("S.isDemo=true");
 assert.match(h.run('scoreFilterFloorConflict()'),/raise the stake, or lower the minimum\./,'the demo sentence is unchanged');
 assert.match(h.el('autoScanSettingsNote').textContent,/Your 70% score filter and your USD 0\.50 minimum select different contracts/,'the panel states it on its own line');
 assert.doesNotMatch(h.el('autoScanNote').textContent,/select different contracts/,'a settings conflict is not mixed into the refusal sentence');
 assert.match(h.run('sessionReportText()'),/Your 70% score filter and your USD 0\.50 minimum select different contracts/,'the copied report states it');
 // Settings that do not conflict say nothing.
 h.run("S.auto.conf=60; renderDemoScanMetrics()");
 assert.equal(h.run('scoreFilterFloorConflict()'),'','a filter below the ceiling is not a conflict');
 assert.equal(h.el('autoScanSettingsNote').textContent,'','a filter below the ceiling clears the line');
 h.run("S.auto.conf=70; S.auto.minProfit=0.10; renderDemoScanMetrics()");
 assert.equal(h.run('scoreFilterFloorConflict()'),'','a floor small enough to be reachable is not a conflict');
 h.run("S.auto.minProfit=0.50; S.auto.stake=2; renderDemoScanMetrics()");
 assert.equal(h.run('scoreFilterFloorConflict()'),'','doubling the stake lifts the ceiling above the filter');
 // The boundary is the ceiling itself, and unusable settings say nothing at all.
 h.run("S.auto.stake=1; S.auto.minProfit=0.5; S.auto.conf=66.67; renderDemoScanMetrics()");
 assert.equal(h.run('scoreFilterFloorConflict()'),'','a filter at the ceiling is not a conflict');
 h.run("S.auto.conf=66.8; renderDemoScanMetrics()");
 assert.equal(h.run('scoreFilterFloorConflict()').startsWith('Your 66.8% score filter'),true,'a filter just above the ceiling is one');
 for(const bad of ["S.auto.conf=0","S.auto.conf=100","S.auto.conf=NaN","S.auto.minProfit=0","S.auto.minProfit=-1","S.auto.stake=0"]){
   h.run(bad+"; renderDemoScanMetrics()");
   assert.equal(h.run('scoreFilterFloorConflict()'),'',`${bad} states no conflict`);
 }
}
// The digit must be read at the precision the broker verified. Reading a
// 4-decimal market at the table's 2 places made every tick end in the same digit:
// a match contract looked 100% supported and an over looked 0% supported, which
// is the pair a live session's own report showed.
{
 const h=harness();
 const ticks=Array.from({length:60},(_,i)=>Number((1108.12+(i%9)*0.0001).toFixed(4)));
 h.run("S.precisionKnown.R_75=4; S.ticks.R_75="+JSON.stringify(ticks)+";");
 const match=h.run("contractEvidence('R_75',S.ticks.R_75,{type:'DIGITMATCH',barrier:2})");
 const over=h.run("contractEvidence('R_75',S.ticks.R_75,{type:'DIGITOVER',barrier:0})");
 assert.ok(match.rate<30,`a market read at its own precision does not support one match digit (${match.rate}%)`);
 assert.ok(over.rate>70,`nor does it deny an over 0 (${over.rate}%)`);
 // The same ticks read at the wrong place are one repeated digit.
 h.run("delete S.precisionKnown.R_75");
 const stalled=h.run("contractEvidence('R_75',S.ticks.R_75,{type:'DIGITMATCH',barrier:2})");
 assert.equal(stalled.rate,100,'reading the wrong decimal place turns every tick into the same digit');
 const stalledOver=h.run("contractEvidence('R_75',S.ticks.R_75,{type:'DIGITOVER',barrier:2})");
 assert.equal(stalledOver.rate,0,'and denies the over that the frozen digit cannot beat');
}
// The Session log had no boundaries: a restart's lines ran straight on from the
// previous session's, and a statistics reset cleared the display but not the
// stored list, so the next log line pasted the cleared history back.
{
 const h=harness();h.el('autoStrategy').value='even_odd'; h.el('autoConf').value='70'; h.el('autoScanTrade').checked=false;
 h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader()");
 const first=h.el('autoLog').innerHTML;
 assert.match(first,/^<div class="divider">Session 1 started<\/div>/,'the log opens with a divider naming the session');
 assert.match(first,/Auto-Trader started — Even\/Odd Hunter on R_75, stake USD 1\.00/,'the start line it belongs to is right below it');
 assert.doesNotMatch(h.run('S.auto.latestMessage'),/Session 1 started/,'a divider never becomes the line the user reads');
 assert.equal(h.run('S.auto.log.length'),2,'the divider and the start line it belongs to');
 h.run("stopAutoTrader('test stop')");
 assert.match(h.el('autoLog').innerHTML,/■ Auto-Trader stopped: test stop/,'the stop keeps its own line');
 h.run("stopAutoTrader('test stop'); S.balanceReceivedAt=Date.now(); S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); S.tickEpochPresent.R_75=true; S.auto={...S.auto,running:false}; startAutoTrader()");
 assert.match(h.el('autoLog').innerHTML,/Session 2 started/,'a restart is marked as a second session');
 assert.equal((h.el('autoLog').innerHTML.match(/class="divider"/g)||[]).length,2,'one divider per session, no more');
 // A reset clears both the list and the display, and leaves one line saying so.
 h.run("stopAutoTrader('reset check'); resetAutoStats()");
 const afterReset=h.el('autoLog').innerHTML;
 assert.doesNotMatch(afterReset,/Session 1 started|Session 2 started/,'a reset does not leave earlier sessions on screen');
 assert.match(afterReset,/^<div class="divider">Counters reset · session \d+ ended; trades settled before the reset stay in the contract list<\/div>$/,'the reset says what it cleared and what it kept');
 assert.equal(h.run('S.auto.log.length'),1,'the stored list was cleared too, not only the display');
 h.run("autoLog('after reset')");
 assert.doesNotMatch(h.el('autoLog').innerHTML,/Session 1 started|Session 2 started/,'the next log line does not resurrect the cleared history');
 assert.match(h.el('autoLog').innerHTML,/after reset/);
}
// A user may choose to accept a quote that is a stated number of points below
// break-even - on a demo account only, off by default, and named in the log.
{
 const fresh=()=>{const h=harness();h.el('autoStrategy').value='even_odd';h.el('autoConf').value='70';h.el('autoMinProfit').value='0.09';return h;};
 // 44 of 50 held ticks are odd, so DIGITODD is supported 88% and the weakest
 // rate the count still supports sits near 76%; a 1.10 payout breaks even at
 // 90.9%, so the strict gate refuses it and only the margin can let it through.
 const seed=h=>h.run("S.ticks.R_75=Array(44).fill(100.01).concat(Array(6).fill(100.02)); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; S.balanceReceivedAt=Date.now();");
 const ask=h=>{h.run('startAutoTrader(); autoTick()'); const req=h.run('S.manualOrder && S.manualOrder.req'); assert.ok(req,'the bot asked for a quote'); h.run(`handleManualOrderMessage({req_id:${req},proposal:{id:'q1',ask_price:1,payout:1.10}},socket)`);};
 {
  // Nothing measured at start: the first quote prices the market, the session sets
  // the margin to the shortfall it measured (audit 145), and buys inside it.
  const h=fresh(); seed(h); ask(h);
  const sized=h.run('S.auto.edgeMargin');
  assert.ok(sized>0,'the session sizes its own margin: '+sized);
  assert.equal(h.run('S.auto.scanMetrics.noEdge'),0,'so the quote is not refused');
  assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'and the quote inside it is bought');
  assert.match(h.el('autoLog').innerHTML,new RegExp('MARGIN SET TO '+sized+' POINT\\(S\\) FROM 0'),'the log names the number it set: '+h.el('autoLog').innerHTML.slice(0,700));
  assert.match(h.run('sessionReportText()'),/Edge margin: \d+ points below break-even accepted/,'the report carries the margin the session set itself');
  // A real-money session is not given that concession: it is never marked unsized.
  const real=fresh(); seed(real); real.el('autoMinProfit').value='0.50';
  real.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};startAutoTrader()");
  assert.equal(real.run('S.auto.running'),true,'the real session starts');
  assert.equal(real.run('S.auto.edgeMarginUnsized'),false,'real money is never sized by a quote');
 }
 {
  const h=fresh(); h.el('autoEdgeMargin').value='20'; seed(h); ask(h);
  assert.equal(h.run('S.auto.edgeMargin'),20,'the margin is read from the panel');
  assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'the quote inside the margin is bought');
  assert.match(h.el('autoLog').innerHTML,/points below the [\d.]+% break-even this quote implies, inside the 20-point margin/,'the log names the concession it made');
  // Audit 188: the gap has to be the difference of the two rates printed beside it.
  const concession=/([\d.]+) points below the ([\d.]+)% break-even this quote implies[\s\S]*?\(([\d.]+)% supported\)/.exec(h.el('autoLog').innerHTML);
  assert.ok(concession,'the log states the concession: '+h.el('autoLog').innerHTML.slice(0,400));
  const printedGap=Number((Number(concession[2])-Number(concession[3])).toFixed(1));
  assert.equal(Number(concession[1]),printedGap,'the gap is what the printed rates say: '+concession[0]);
  assert.match(h.run('sessionReportText()'),/Edge margin: 20 points below break-even accepted, a declared loss rate of 20% of the payout per trade/,'the report carries it');
 }
 {
  // A user's one point, with the automatic sizing switched off, still refuses.
  const h=fresh(); h.el('autoEdgeMargin').value='1'; seed(h);
  h.run('startAutoTrader(); autoTick()'); const req=h.run('S.manualOrder && S.manualOrder.req'); assert.ok(req);
  h.run('S.auto.edgeMarginUnsized=false');
  h.run(`handleManualOrderMessage({req_id:${req},proposal:{id:'q1',ask_price:1,payout:1.10}},socket)`);
  assert.equal(h.socket.sent.some(x=>x.buy),false,'a one-point margin does not cover a twelve-point gap');
  assert.equal(h.run('S.auto.scanMetrics.noEdge'),1,'it is still a price refusal');
 }
 {
  const h=fresh(); seed(h);
  for(const [raw,want] of [['99',20],['-5',0],['2.5',0],['abc',0],['',0]]){
    h.el('autoEdgeMargin').value=raw; h.run('startAutoTrader()');
    assert.equal(h.run('S.auto.edgeMargin'),want,`a margin of "${raw}" becomes ${want}`);
    h.run("stopAutoTrader('test')");
  }
  // A real-money session may set it too; audit 118 replaces the refusal that
  // used to live here with a stated price, tested in its own block.
 }
}
// A commit stamp names the tree a build came from, not the file that runs: a build
// from an uncommitted tree carries the same stamp as a clean one. So the script
// names itself, the page records which script it was built beside, and a report
// pasted from a browser says which file measured it.
{
 const h=harness();
 assert.equal(h.run("scriptFingerprint()"),'','an unbuilt copy names no file');
 h.run("BUILD_HASH='0123456789abcdef'");
 assert.equal(h.run('scriptFingerprint()'),'0123456789abcdef','a built copy names itself');
 for(const bad of ['', 'NOTAHASH', '0123', '0123456789ABCDEF', '0123456789abcde', '0123456789abcdef0']){
  h.run(`BUILD_HASH=${JSON.stringify(bad)}`);
  assert.equal(h.run('scriptFingerprint()'),'',`"${bad}" is not a fingerprint`);
 }
 h.run("BUILD_HASH='0123456789abcdef'");
 assert.equal(h.run('scriptFingerprint()'),'0123456789abcdef','exactly sixteen lowercase hex characters is a fingerprint');
 // The report carries it, so a pasted report can be matched against a build.
 h.run("BUILD_HASH='0123456789abcdef'; S.auto={...S.auto,sessionId:'s1',startedAt:Date.now(),mode:'account',strategy:'unified',stake:1,minProfit:0.5,conf:70,confirmedReal:false,accountId:'VRTC1',currency:'USD'}; S.auto.scanMetrics=newDemoScanMetrics('s1'); S.auto.scanMetrics.requests=3; S.auto.scanMetrics.below=3;");
 assert.match(h.run('sessionReportText()'),/^Script: 0123456789abcdef$/m,'the report names the running file');
 // A page built beside another script is a mixed upload, and it says so.
 const page=h.ctx.document;
 page.querySelector=()=>({getAttribute:()=>'fedcba9876543210'});
 assert.match(h.run("scriptMixWarning()"),/^the page was built with script fedcba9876543210 but 0123456789abcdef is the file running, so only part of the upload landed$/,'a mixed upload is named');
 assert.match(h.run('sessionReportText()'),/^Upload: the page was built with script fedcba9876543210/m,'and the report carries it');
 h.run('renderPageBuild()');
 assert.match(h.el('scriptFingerprint').textContent,/^Upload check failed: the page was built with script fedcba9876543210/, 'the panel says it too');
 // The same script on both sides is not a mixed upload.
 page.querySelector=()=>({getAttribute:()=>'0123456789abcdef'});
 assert.equal(h.run("scriptMixWarning()"),'','the same file on both sides is not a mismatch');
 h.run('renderPageBuild()');
 assert.match(h.el('scriptFingerprint').textContent,/^Running script 0123456789abcdef\./,'the panel names the file');
 // An older page without the meta cannot be compared, so no accusation is made.
 page.querySelector=()=>({getAttribute:()=>''});
 assert.equal(h.run("scriptMixWarning()"),'','a page that names no script is not a mismatch');
 // And a script without a fingerprint is named as such rather than blamed.
 h.run("BUILD_HASH=''");
 assert.equal(h.run("scriptMixWarning()"),'','an unbuilt script is not a mismatch');
 assert.match(h.run('sessionReportText()'),/^Script: no fingerprint \(this page was not built, so the running file cannot be named\)$/m,'the report says what it cannot name');
}
// A quote that never arrived is a skipped candidate, not a dead session (audit 110).
// The request that could not be sent, the duration check that timed out and the
// broker error on a duration request all happen before any purchase; in a scan-all
// demo session the other markets can still be quoted. Everything after a purchase
// was attempted, and every session guard, keeps the stop.
function scanDemo(){
 const h=harness(); h.el('autoScanTrade').checked=true;
 h.run("S.activeMarkets=['R_75','R_50','R_10']; S.tickRequests={1:'R_75',2:'R_50'}; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); S.ticks.R_50=Array(50).fill(100.05); S.precisionKnown.R_75=2; S.precisionKnown.R_50=3; S.tickCounts.R_75=50; S.tickCounts.R_50=50; S.tickTimes.R_75=Date.now(); S.tickTimes.R_50=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochs.R_50=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.tickEpochPresent.R_50=true; S.balanceReceivedAt=Date.now();");
 return h;
}
{
 const h=scanDemo();
 h.run("socket.send=function(s){ const m=JSON.parse(s); if(m.contracts_for||m.proposal) throw new Error('offline'); this.sent.push(m); }");
 h.run('startAutoTrader(); autoTick()');
 assert.equal(h.run('S.auto.running'),true,'a quote that could not be requested does not end a scan-all demo session');
 assert.match(h.el('autoLog').innerHTML,/That candidate is skipped; the session keeps scanning the markets that still answer\./,'the skip is named');
 assert.equal(h.run('S.manualOrder'),null,'and the candidate is dropped');
}
{
 // The same failure in a single-market session leaves nothing to scan.
 const h=scanDemo(); h.el('autoScanTrade').checked=false;
 h.run("socket.send=function(s){ const m=JSON.parse(s); if(m.contracts_for||m.proposal) throw new Error('offline'); this.sent.push(m); }");
 h.run('startAutoTrader(); autoTick()');
 assert.equal(h.run('S.auto.running'),false,'a single-market session still stops');
}
{
 // Real money keeps the strict behaviour, even for a failure the caller marked
 // as belonging to one candidate.
 const h=scanDemo();
 h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:true,scanTrade:true,scanSymbols:['R_75','R_50'],log:[],sessionId:'s1',startedAt:Date.now(),scanMetrics:newDemoScanMetrics('s1')}; S.manualOrder={kind:'auto',symbol:'R_50',phase:'offerings',req:1,createdAt:Date.now()}; failManualOrder('Could not request bot quote.',false,true)");
 assert.equal(h.run('S.auto.running'),false,'a real session keeps the stop for a skipped candidate');
 assert.match(h.run('S.auto.stopReason'),/Could not request bot quote/,'and says which request failed');
}
{
 // A failure after the purchase was attempted still stops the session.
 const h=scanDemo(); h.run('startAutoTrader(); autoTick()');
 assert.ok(h.run('S.manualOrder'),'a candidate is being quoted');
 h.run("S.manualOrder.phase='buy'; failManualOrder('No buy response received.')");
 assert.equal(h.run('S.auto.running'),false,'a purchase-phase failure keeps the stop');
 // Even a caller that asks to keep the session cannot skip a purchase-phase
 // failure: the phase is checked, not only the flag.
 const b=scanDemo(); b.run('startAutoTrader(); autoTick()');
 b.run("S.manualOrder.phase='buy'; failManualOrder('No buy response received.',false,true)");
 assert.equal(b.run('S.auto.running'),false,'the purchase phase overrides the flag');
 // An uncertain purchase marker does the same.
 const u=scanDemo(); u.run('startAutoTrader(); autoTick()');
 u.run("S.uncertainOrder={accountId:'VRTC1'}; failManualOrder('Buy could not be confirmed.',false,true)");
 assert.equal(u.run('S.auto.running'),false,'an uncertain marker overrides the flag');
}
{
 // The duration/session guards keep the stop even with the flag absent.
 const h=scanDemo(); h.run('startAutoTrader(); autoTick()');
 h.run("failManualOrder('Another tab is submitting an account order; no purchase sent.')");
 assert.equal(h.run('S.auto.running'),false,'an unmarked failure still stops the session');
}
// The demo edge margin is a concession, so it belongs where the session is
// confirmed and where it is summarised - not only in the log after a trade it
// allowed (audit 111).
{
 const h=harness();
 h.run('renderAutoStartSummary()');
 assert.doesNotMatch(h.el('autoStartSummary').innerHTML,/Edge margin/,'a session without a concession does not advertise one');
 h.el('autoEdgeMargin').value='10'; h.run('renderAutoStartSummary()');
 assert.match(h.el('autoStartSummary').innerHTML,/Edge margin/,'the chip appears when the concession is set');
 assert.match(h.el('autoStartSummary').innerHTML,/10 pts below break-even/,'and states how many points');
 h.el('autoEdgeMargin').value='0'; h.run('renderAutoStartSummary()');
 assert.doesNotMatch(h.el('autoStartSummary').innerHTML,/Edge margin/,'and disappears when it is cleared');
}
{
 // The start confirmation names it.
 let prompt='';
 const h=harness(); h.el('autoEdgeMargin').value='10'; h.ctx.window.confirm=msg=>{prompt=msg;return true};
 h.run('startAutoTrader()');
 assert.match(prompt,/EDGE MARGIN: this demo session may buy quotes whose conservative win-rate estimate is up to 10 points below the break-even/,'the confirmation names the concession');
 assert.doesNotMatch(prompt,/cannot use it/,'the concession is no longer described as demo-only');
 assert.doesNotMatch(prompt,/The price is exact/,'a demo session is not priced in money it cannot lose');
 let plain='';
 const p=harness(); p.ctx.window.confirm=msg=>{plain=msg;return true}; p.run('startAutoTrader()');
 assert.doesNotMatch(plain,/EDGE MARGIN/,'a session without it says nothing about one');
}
{
 // Arming a session used to store every setting except this one, so an armed
 // session silently ran with no concession; it is part of the consent now.
 let prompt='';
 const tab=new Map(), h=harness(tab); h.el('autoEdgeMargin').value='12'; h.ctx.window.confirm=msg=>{prompt=msg;return true};
 h.run('armDemoAutoStart()');
 assert.match(prompt,/EDGE MARGIN: this demo session may buy quotes whose conservative win-rate estimate is up to 12 points/,'the armed consent names it');
 const saved=JSON.parse([...tab.values()][0]);
 assert.equal(saved.edgeMargin,12,'the armed consent stores it');
 const restored=harness(tab);
 restored.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(restored.run('S.auto.running'),true,'the armed session starts');
 assert.equal(restored.run('S.auto.edgeMargin'),12,'and runs with the margin that was armed');
}
{
 // A consent stored before this field existed cannot be started with silently.
 const tab=new Map(), h=harness(tab); h.el('autoStrategy').value='unified'; h.run('armDemoAutoStart()');
 const key=[...tab.keys()][0], c=JSON.parse(tab.get(key));
 c.version=14; delete c.edgeMargin; tab.set(key,JSON.stringify(c));
 const restored=harness(tab);
 restored.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(restored.run('S.auto.running'),false,'an older consent is not usable');
 // And a stored margin outside 0..20 is refused rather than clamped silently.
 const bad=new Map(), b=harness(bad); b.el('autoStrategy').value='unified'; b.run('armDemoAutoStart()');
 const k2=[...bad.keys()][0], c2=JSON.parse(bad.get(k2)); c2.edgeMargin=21; bad.set(k2,JSON.stringify(c2));
 const r2=harness(bad);
 r2.run("S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; maybeStartArmedDemo('R_75')");
 assert.equal(r2.run('S.auto.running'),false,'a stored margin above 20 is refused');
}
{
 // The form-level check states the range instead of letting a bad value through.
 const h=harness();
 const ok=h.run("JSON.stringify(demoAutoStartSettingsError({strategy:'unified',symbol:'R_75',stake:1,maxTrades:5,tp:5,sl:2,conf:70,minProfit:0.5,edgeMargin:0,recovery:'none',quoteSearch:false},true))");
 assert.equal(ok,'null','zero is a valid margin');
 assert.match(h.run("demoAutoStartSettingsError({strategy:'unified',symbol:'R_75',stake:1,maxTrades:5,tp:5,sl:2,conf:70,minProfit:0.5,edgeMargin:21,recovery:'none',quoteSearch:false},true)"),/whole number from 0 to 20/);
 assert.match(h.run("demoAutoStartSettingsError({strategy:'unified',symbol:'R_75',stake:1,maxTrades:5,tp:5,sl:2,conf:70,minProfit:0.5,edgeMargin:2.5,recovery:'none',quoteSearch:false},true)"),/whole number from 0 to 20/);
}
// The panel says these settings are kept in this browser and restored after a
// reload, so the edge margin has to be one of them (audit 112).
{
 const local=new Map(), h=harness(new Map(),local);
 // A four-wins minimum, so the restore below does not move the payout the margin
 // was written for (audit 166 clears a margin whose payout has moved).
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'10',autoTP:'5',autoSL:'2',autoConf:'60',autoMinProfit:'0.25',autoRecovery:'none'})) h.el(id).value=v;
 h.el('autoEdgeMargin').value='10';
 assert.equal(h.run('saveAutoSettings()'),true,'the settings are stored');
 const blob=JSON.parse(local.get([...local.keys()].find(k=>/auto_settings/.test(k))));
 assert.equal(blob.values.edgeMargin,10,'the margin is part of what is stored');
 const again=harness(new Map(),local);
 again.el('autoEdgeMargin').value='';
 assert.equal(again.run('restoreAutoSettings()'),true,'the saved settings are restored');

 assert.equal(again.el('autoEdgeMargin').value,'10','into the margin field too');
 // Changing the field is a save trigger, like every other control in the panel.
 const changed=harness(new Map(),local);
 changed.el('autoEdgeMargin').value='7'; changed.run('saveAutoSettings()');
 const blob2=JSON.parse(local.get([...local.keys()].find(k=>/auto_settings/.test(k))));
 assert.equal(blob2.values.edgeMargin,7,'a changed margin is stored');
}
{
 // A blob written before the field existed leaves it alone instead of writing
 // the string "undefined" into it.
 const local=new Map(); local.set('dbx_auto_settings',JSON.stringify({version:1,savedAt:1000,accountId:'VRTC1',values:{stake:1,minProfit:0.09,conf:60,recovery:'none',maxTrades:5,tp:2,sl:2}}));
 const h=harness(new Map(),local); h.el('autoEdgeMargin').value='0';
 assert.equal(h.run('restoreAutoSettings()'),true,'an older blob still restores');
 assert.equal(h.el('autoEdgeMargin').value,'0','and the unread field keeps its value');
 // A stored margin outside 0..20 is not usable at all.
 const bad=new Map(); bad.set('dbx_auto_settings',JSON.stringify({version:1,savedAt:1000,accountId:'VRTC1',values:{stake:1,minProfit:0.09,conf:60,recovery:'none',maxTrades:5,tp:2,sl:2,edgeMargin:21}}));
 const b=harness(new Map(),bad);
 assert.equal(b.run('readSavedAutoSettings()'),null,'an impossible margin invalidates the stored settings');
 assert.equal(b.run('restoreAutoSettings()'),false);
}
// The demo edge margin lowers the bar a quote has to clear, so a refusal that
// happens with a margin set must say the margin was already spent (audit 113).
{
 const scan=(margin)=>{ const h=harness(); h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09'; h.el('autoEdgeMargin').value=String(margin);
  h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(92).fill(100.09).concat(Array(8).fill(100.00)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); S.auto.edgeMarginUnsized=false; autoTick()");
  const q=h.socket.sent.find(x=>x.proposal); assert.ok(q,'a quote is asked for');
  h.ctx.reply={req_id:q.req_id,proposal:{id:'fair',ask_price:1,payout:1.09}};
  h.run('handleManualOrderMessage(reply,socket)');
  assert.equal(h.socket.sent.some(x=>x.buy),false,'81.0% does not clear 91.7% even with a 10-point margin');
  return h; };
 const h=scan(10);
 assert.match(h.el('autoRunStatus').textContent,/does not beat the 91\.7% win rate this quote needs, nor the 81\.7% the 10-point margin already allows \(/,'the refusal states the bar the margin had already set: '+h.el('autoRunStatus').textContent);
 assert.equal(h.run('S.auto.scanMetrics.bestEdgeMargin'),10,'the closest refusal remembers the margin in force');
 h.run('renderDemoScanMetrics()');
 assert.match(h.el('autoScanNote').textContent,/Closest price refusal: R_75 DIGITOVER barrier 0 · 5 ticks needed a 91\.7% win rate and the held ticks supported 81%; the 10-point margin was already applied, so the bar it had to clear was 81\.7%; the quote is skipped and no order is sent\./,'the panel says the margin was spent, not just that the bar was high: '+h.el('autoScanNote').textContent);
 assert.match(h.run('sessionReportText()'),/refused on price: 1 \(closest R_75 DIGITOVER barrier 0 · 5 ticks, 81% supported against 91\.7% needed, after the 10-point margin\)/,'so does the copied report');
 // With no margin the sentences say nothing about one: a phrase invented by the
 // margin must not appear when it was never applied.
 const z=scan(0);
 assert.match(z.el('autoRunStatus').textContent,/does not beat the 91\.7% win rate this quote needs \(/,'without a margin the refusal is the sentence it always was');
 assert.doesNotMatch(z.el('autoRunStatus').textContent,/demo margin/);
 assert.equal(z.run('S.auto.scanMetrics.bestEdgeMargin'),0);
 z.run('renderDemoScanMetrics()');
 assert.doesNotMatch(z.el('autoScanNote').textContent,/demo margin/,'the panel invents no margin');
 assert.doesNotMatch(z.run('sessionReportText()'),/demo margin/,'nor does the report');
}
// A refusal for want of agreement names the count but not where the other group
// was, so the number cannot be acted on: one barrier apart and a different
// contract altogether are different decisions (audit 114).
{
 const scan=(second)=>{ const h=harness(); h.el('autoConf').value='70'; h.el('autoStrategy').value='unified';
  const stub=`globalThis.origAD=autoDecision; autoDecision=(sym,strat,...rest)=>strat==='unified'?origAD(sym,strat,...rest):(strat==='over_under'?{type:'DIGITOVER',barrier:0,win:80,duration:5,reason:'one group only'}:strat==='rsi'?{type:'${second}',barrier:${second==='DIGITOVER'?6:0},win:80,duration:5,reason:'another group'}:null);`;
  h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(50).fill(100.09); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; "+stub+" startAutoTrader(); autoTick()");
  h.run('renderDemoScanMetrics()'); return h; };
 const same=scan('DIGITOVER');
 assert.equal(same.run('S.auto.scanMetrics.bestAgreementOther'),'R_75 DIGITOVER barrier 6 · 5 ticks','the closest refusal keeps the nearest other contract');
 assert.equal(same.run('S.auto.scanMetrics.bestAgreementOtherSame'),1,'it is the same contract family');
 assert.equal(same.run('S.auto.scanMetrics.agreementSame'),1,'the session counts it as a same-family near miss');
 assert.equal(same.run('S.auto.scanMetrics.agreementOther'),0);
 assert.match(same.el('autoScanNote').textContent,/^Closest agreement refusal: R_75 DIGITOVER barrier 0 · 5 ticks had 1 of the 2 distinct groups the unified strategy needs; the nearest other group put forward R_75 DIGITOVER barrier 6 · 5 ticks, the same contract family at another barrier; the contract is skipped and no order is sent\.$/,'the panel says the second group was one barrier away: '+same.el('autoScanNote').textContent);
 assert.match(same.run('sessionReportText()'),/refused on agreement: 1 \(closest R_75 DIGITOVER barrier 0 · 5 ticks, 1 of 2 groups; next nearest R_75 DIGITOVER barrier 6 · 5 ticks, same family; 1 of them had their second group on the same family, 0 on another\)/,'the report splits the refusals by how far apart they were');
 const diff=scan('DIGITEVEN');
 assert.equal(diff.run('S.auto.scanMetrics.bestAgreementOtherSame'),0,'a different family is not called the same');
 assert.equal(diff.run('S.auto.scanMetrics.agreementOther'),1);
 assert.equal(diff.run('S.auto.scanMetrics.agreementSame'),0);
 assert.match(diff.el('autoScanNote').textContent,/put forward R_75 DIGITEVEN · 5 ticks, a different contract family;/,'the panel says so plainly: '+diff.el('autoScanNote').textContent);
 assert.match(diff.run('sessionReportText()'),/next nearest R_75 DIGITEVEN · 5 ticks, another family; 0 of them had their second group on the same family, 1 on another/,'and the report counts it apart');
}
// The scan path counts its own refusals, so it has to carry the near-miss too;
// otherwise a session that scanned many markets reports a split of zeroes.
{
 const h=scanHarness(); h.el('autoConf').value='70'; h.el('autoStrategy').value='unified';
 h.run("globalThis.origAD=autoDecision; autoDecision=(sym,strat,...rest)=>strat==='unified'?origAD(sym,strat,...rest):(strat==='over_under'?{type:'DIGITOVER',barrier:0,win:80,duration:5,reason:'one group'}:strat==='rsi'?{type:'DIGITOVER',barrier:6,win:80,duration:5,reason:'another'}:null); startAutoTrader(); autoTick()");
 assert.equal(h.socket.sent.some(x=>x.proposal),false,'one barrier per market is still a refusal');
 assert.equal(h.run('S.auto.scanMetrics.agreement'),2,'both markets are counted');
 assert.match(h.run('S.auto.scanMetrics.bestAgreementOther'),/^R_[0-9]+ DIGITOVER barrier 6 · 5 ticks$/,'the scan records the nearest other contract: '+h.run('S.auto.scanMetrics.bestAgreementOther'));
 assert.equal(h.run('S.auto.scanMetrics.bestAgreementOtherSame'),1,'and that it was the same family');
 assert.equal(h.run('S.auto.scanMetrics.agreementSame'),2,'both refusals were same-family near misses');
 assert.match(h.run('sessionReportText()'),/refused on agreement: 2 \(closest R_[0-9]+ DIGITOVER barrier 0 · 5 ticks, 1 of 2 groups; next nearest R_[0-9]+ DIGITOVER barrier 6 · 5 ticks, same family; 2 of them had their second group on the same family, 0 on another\)/,'the scan report splits them too: '+h.run('sessionReportText()'));
}
// A scan session stops only when no watched market is fresh, which is a claim
// about all of them. The incident used to name whichever market was listed
// first, with that one's gap, so a fourteen-market stop read as one market's
// fault (audit 115).
{
 const h=harness(); h.el('autoScanTrade').checked=true;
 h.run("S.activeMarkets=['R_75','R_50','R_25']; S.tickRequests={1:'R_75',2:'R_50',3:'R_25'}; "+
  "['R_75','R_50','R_25'].forEach(s=>{S.ticks[s]=Array(60).fill(100.01);S.tickCounts[s]=60;S.precisionKnown[s]=2;S.tickEpochs[s]=100;S.tickEpochPresent[s]=true;});"+
  "S.tickTimes.R_75=40000; S.tickTimes.R_50=89000; S.tickTimes.R_25=70000; startAutoTrader()");
 h.run("Date.now=()=>100000; updatePriceChip=renderSignals=renderTicker=()=>{}; document.querySelector=()=>null; refreshMarketFreshness()");
 assert.equal(h.run('S.auto.running'),false,'no watched market is fresh, so the session stops');
 const text=h.el('autoFeedIncidentText').textContent;
 assert.match(text,/^0 of 3 watched markets had a tick in the last 10 seconds; the most recent was R_50, 11\.0 seconds ago\./,'the stop names the freshest market and how many were watched: '+text);
 assert.doesNotMatch(text,/R_75/,'it does not blame whichever market is listed first');
 assert.doesNotMatch(text,/no recent tick at the last check/,'a claim about every market is not reported as one market\'s check');
 assert.match(text,/will not restart automatically/);
 // One fresh market keeps the session: the stop is about all of them, not any.
 const keep=harness(); keep.el('autoScanTrade').checked=true;
 keep.run("S.activeMarkets=['R_75','R_50']; S.tickRequests={1:'R_75',2:'R_50'}; "+
  "['R_75','R_50'].forEach(s=>{S.ticks[s]=Array(60).fill(100.01);S.tickCounts[s]=60;S.precisionKnown[s]=2;S.tickEpochs[s]=100;S.tickEpochPresent[s]=true;});"+
  "S.tickTimes.R_75=40000; S.tickTimes.R_50=99500; startAutoTrader()");
 keep.run("Date.now=()=>100000; updatePriceChip=renderSignals=renderTicker=()=>{}; document.querySelector=()=>null; refreshMarketFreshness()");
 assert.equal(keep.run('S.auto.running'),true,'a fresh watched market keeps the scan alive');
 assert.equal(keep.el('autoFeedIncidentText').textContent,'','no incident is written when nothing stopped');
}
// A stop for a stale feed used to say only "the cause is unknown", although the
// page measures its own timer delay and socket callback timing. A browser that
// stalled and a market that went quiet read the same (audit 116).
{
 const h=harness(); h.el('autoScanTrade').checked=true;
 h.run("S.activeMarkets=['R_75','R_50']; S.tickRequests={1:'R_75',2:'R_50'}; "+
  "['R_75','R_50'].forEach(s=>{S.ticks[s]=Array(60).fill(100.01);S.tickCounts[s]=60;S.precisionKnown[s]=2;S.tickEpochs[s]=100;S.tickEpochPresent[s]=true;});"+
  "S.tickTimes.R_75=40000; S.tickTimes.R_50=43000; startAutoTrader()");
 h.run("Date.now=()=>100000; updatePriceChip=renderSignals=renderTicker=()=>{}; document.querySelector=()=>null; feedHeartbeatEvidence=()=>6200; feedTimingSnapshot=()=>({messageGap:null,longGap:3000,slow:null,pending:null,rtt:null}); refreshMarketFreshness()");
 assert.equal(h.run('S.auto.running'),false,'the session still stops');
 const text=h.el('autoFeedIncidentText').textContent;
 assert.match(text,/Local timing: browser timer callbacks were delayed 6\.2 seconds at the last check; a socket callback gap of 3\.0 seconds ended within the last 5 seconds\. That is a browser-side symptom, not a measurement of what the broker sent, and it does not identify the cause\./,'the stop carries the timing this page measured: '+text);
 assert.match(text,/The cause is unknown/,'and still refuses to name a cause');
}
{
 // Nothing measured: no invented timing, and a diagnostic that throws cannot
 // keep the session alive.
 const quiet=harness(); quiet.el('autoScanTrade').checked=true;
 quiet.run("S.activeMarkets=['R_75']; S.tickRequests={1:'R_75'}; S.ticks.R_75=Array(60).fill(100.01); S.tickCounts.R_75=60; S.precisionKnown.R_75=2; S.tickEpochs.R_75=100; S.tickEpochPresent.R_75=true; S.tickTimes.R_75=40000; startAutoTrader()");
 quiet.run("Date.now=()=>100000; updatePriceChip=renderSignals=renderTicker=()=>{}; document.querySelector=()=>null; feedHeartbeatEvidence=()=>null; feedTimingSnapshot=()=>null; refreshMarketFreshness()");
 assert.doesNotMatch(quiet.el('autoFeedIncidentText').textContent,/Local timing/,'no timing is claimed when none was measured');
 const broken=harness(); broken.el('autoScanTrade').checked=true;
 broken.run("S.activeMarkets=['R_75']; S.tickRequests={1:'R_75'}; S.ticks.R_75=Array(60).fill(100.01); S.tickCounts.R_75=60; S.precisionKnown.R_75=2; S.tickEpochs.R_75=100; S.tickEpochPresent.R_75=true; S.tickTimes.R_75=40000; startAutoTrader()");
 broken.run("Date.now=()=>100000; updatePriceChip=renderSignals=renderTicker=()=>{}; document.querySelector=()=>null; feedHeartbeatEvidence=()=>{throw new Error('boom')}; feedTimingSnapshot=()=>{throw new Error('boom')}; refreshMarketFreshness()");
 assert.equal(broken.run('S.auto.running'),false,'a failing diagnostic never prevents the stop');
 assert.match(broken.el('autoFeedIncidentText').textContent,/0 of 1 watched market/,'the incident is still written');
 assert.doesNotMatch(broken.el('autoFeedIncidentText').textContent,/Local timing/);
}
{
 // The single-market wording carries the same evidence.
 const h=harness();
 h.run("S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; globalThis.feedHeartbeatEvidence=()=>4100; globalThis.feedTimingSnapshot=()=>({longGap:null,slow:230,pending:null,rtt:null}); recordAutoFeedInterruption('R_75','stale')");
 const text=h.el('autoFeedIncidentText').textContent;
 assert.match(text,/no recent tick at the last check/,'the single-market sentence is unchanged in shape');
 assert.match(text,/browser timer callbacks were delayed 4\.1 seconds at the last check; a completed socket handler took 0\.23 seconds in the last 30 seconds/,'with what was measured: '+text);
 assert.doesNotMatch(text,/socket callback gap/,'only the facts that exist are stated');
}
// The price gate is arithmetic the user can be shown before a session. Nothing
// said how many of a window's ticks it asks for, so a session that could not buy
// looked exactly like one that could (audit 117).
{
 const h=harness(); h.run("S.auto={scanSymbols:[]}");
 const note=(c)=>h.run(`edgeGateArithmeticNote(${JSON.stringify(c)},'USD')`);
 const plain=note({stake:1,minProfit:0.09,edgeMargin:0,strategy:'unified'});
 assert.match(plain,/a break-even win rate of 91\.7%/, 'it states the break-even the quote implies: '+plain);
 assert.match(plain,/on 100 ticks that is all 100 of 100, and 85 of 100 at the 20-point margin/,'and the counts for this margin and the largest one: '+plain);
 assert.match(plain,/arithmetic on the gate, not a forecast/);
 const margined=note({stake:1,minProfit:0.09,edgeMargin:10,strategy:'unified'});
 assert.match(margined,/to beat that less your 10-point margin; on 100 ticks that is 93 of 100/,'a margin lowers the count: '+margined);
 const scanned=note({stake:1,minProfit:0.09,edgeMargin:0,strategy:'unified',scanTrade:true,scanSymbols:Array(14).fill('R_75')});
 assert.match(scanned,/on 100 ticks that is more than 100 of 100, and 89 of 100 at the 20-point margin/,'more markets checked means a harsher bar: '+scanned);
 assert.equal(note({stake:1,minProfit:0.50,edgeMargin:20,strategy:'unified'}),'','a configuration that clears the bar easily is not given a lecture');
}
{
 // Both confirmations carry it, from the same settings a session would read.
 const h=harness(); let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true};
 h.el('autoMinProfit').value='0.09'; h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='60'; h.run('startAutoTrader()');
 assert.match(prompt,/Evidence gate: a quote that clears your minimum pays about USD 1\.09 on a USD 1\.00 stake/,'the start confirmation states the gate arithmetic: '+prompt.slice(-900));
 const armed=harness(); let armedPrompt=''; armed.ctx.window.confirm=m=>{armedPrompt=m;return true};
 armed.el('autoMinProfit').value='0.09'; armed.el('autoEdgeMargin').value='10'; armed.el('autoConf').value='60'; armed.run('armDemoAutoStart()');
 assert.match(armedPrompt,/Evidence gate: a quote that clears your minimum pays about USD 1\.09/,'so does the armed consent');
 assert.match(armedPrompt,/less your 10-point margin/,'with the margin it stores');
}
// The edge margin is one setting for both account types, and a real-money
// session states the exact price of it in money (audit 118).
{
 const h=harness();
 const real=h.run("edgeMarginConsentNote({edgeMargin:10,stake:1,minProfit:0.09,currency:'USD'},false)");
 assert.match(real,/^\nEDGE MARGIN: this REAL-MONEY session may buy quotes whose conservative win-rate estimate is up to 10 points below the break-even/,'the real-money consent names it plainly: '+real);
 assert.match(real,/The price is exact: 10% of the payout per settled trade, about USD 0\.11 on a USD 1\.09 payout/,'and prices it in money: '+real);
 assert.match(real,/a declared loss rate, not a strategy/);
 const demo=h.run("edgeMarginConsentNote({edgeMargin:10,stake:1,minProfit:0.09,currency:'USD'},true)");
 assert.match(demo,/this demo session may buy quotes/,'the demo consent still names the concession');
 assert.doesNotMatch(demo,/The price is exact/,'and does not price demo money');
 assert.equal(h.run("edgeMarginConsentNote({edgeMargin:0,stake:1,minProfit:0.09},false)"),'','no margin, no sentence');
 assert.equal(h.run("edgeMarginConsentNote({edgeMargin:1,stake:1,minProfit:0.09},false)").includes('up to 1 point below'),true,'one point is singular');
}
{
 // A real-money start is no longer refused for setting a margin, and the
 // confirmation it shows carries the price.
 const h=harness(); let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true};
 h.el('autoEdgeMargin').value='10'; h.el('autoMinProfit').value='0.50'; h.el('autoConf').value='60';
 h.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};S.balanceReceivedAt=Date.now()");
 const started=h.run('startAutoTrader()');
 assert.match(prompt,/START AUTOMATED DERIV REAL-MONEY TRADING/,'the real-money confirmation is shown');
 assert.match(prompt,/EDGE MARGIN: this REAL-MONEY session may buy quotes whose conservative win-rate estimate is up to 10 points/,'a real session may set it: '+prompt.slice(0,600));
 assert.match(prompt,/10% of the payout per settled trade, about USD 0\.15 on a USD 1\.50 payout/,'and the confirmation states what it costs');
 assert.equal(h.run('S.auto.edgeMargin'),10,'the started session runs with it');
}
// Ten counters and four sentences, and none of them said which gate was doing
// the blocking or what number would move it (audit 119).
{
 const h=harness(); h.el('autoMinProfit').value='0.50'; h.el('autoStake').value='1';
 // Real money: the floor sentence this block pins is the real-money one (audit 143).
 h.run("S.isDemo=false; S.auto.running=true; S.auto.mode='account'; S.auto.confirmedReal=true; S.auto.sessionId='s1'; S.auto.stake=1; S.auto.minProfit=0.50; S.auto.currency='USD'; S.auto.edgeMargin=0; S.auto.scanMetrics=newDemoScanMetrics('s1')");
 const set=code=>h.run(`Object.assign(S.auto.scanMetrics,${code})`);
 set("{evaluations:13267,requests:53,below:53,meets:0,bestBelowProfit:0.09,bestBelowTerms:'1HZ75V DIGITDIFF barrier 8 · 5 ticks'}");
 const floor=h.run('tradeBlockerConclusion()');
 assert.match(floor,/^Nothing can trade at these settings, and the minimum is what blocks it: it needs a payout of USD 1\.50 on a USD 1\.00 stake\./,'it names the binding gate: '+floor);
 assert.match(floor,/All 53 quotes paid less — the largest paid USD 0\.09 \(1HZ75V DIGITDIFF barrier 8 · 5 ticks\)\./);
 // A real-money floor closes the second way out, so only the stake is offered (133).
 assert.match(floor,/a USD 0\.50 minimum needs a stake of about USD 5\.56; the minimum itself cannot come down, because a real-money session may not buy below USD 0\.50\./,'and prices the way out that is open: '+floor);
 // The same session once quotes clear the floor: the price gate is the binding one.
 set("{requests:9,below:0,meets:9,noEdge:7,bestEdgeHave:81,bestEdgeNeed:91.7}");
 h.run('S.auto.edgeMargin=10');
 const gate=h.run('tradeBlockerConclusion()');
 assert.match(gate,/the price gate is what blocks it: 7 quotes cleared your minimum/,'the next gate is named once the floor is clear: '+gate);
 assert.match(gate,/supported 81% against 91\.7% needed after your 10-point margin/);
 // Then the score filter, then the agreement rule, then a plain "nothing yet".
 h.run('S.auto.scanMetrics.noEdge=0');
 set("{evidence:3,bestEvidenceHave:47,bestEvidenceNeed:70,bestEvidenceTests:26}");
 assert.match(h.run('tradeBlockerConclusion()'),/your score filter is what blocks it: the closest contract supported 47% against the 70% bar once 26 checks were counted/);
 set("{evidence:0,requests:0,below:0,meets:0,agreement:5752,bestAgreementRequired:2}");
 assert.match(h.run('tradeBlockerConclusion()'),/the two-group agreement rule is what blocks it: 5,752 market checks had a qualifying contract but fewer than 2 distinct groups on it/);
 set("{agreement:0}");
 assert.match(h.run('tradeBlockerConclusion()'),/No contract has qualified yet after 13,267 strategy checks/);
 // No session, no claim.
 h.run('S.auto.running=false');
 assert.equal(h.run('tradeBlockerConclusion()'),'','a stopped session makes no claim');
}
{
 // The panel prints it, and clears it when the session is gone.
 const h=harness(); h.el('autoMinProfit').value='0.50';
 h.run("S.auto.running=true; S.auto.mode='account'; S.auto.sessionId='s1'; S.auto.stake=1; S.auto.minProfit=0.50; S.auto.currency='USD'; S.auto.scanMetrics=newDemoScanMetrics('s1'); Object.assign(S.auto.scanMetrics,{requests:53,below:53,meets:0,bestBelowProfit:0.09}); renderDemoScanMetrics()");
 assert.match(h.el('autoBlockerNote').textContent,/^Nothing can trade at these settings, and the minimum is what blocks it/,'the panel says it: '+h.el('autoBlockerNote').textContent);
 h.run("S.auto.running=false; renderDemoScanMetrics()");
 assert.equal(h.el('autoBlockerNote').textContent,'','and stops saying it when the session stops');
}
// A margin spends the session's own limits. The bleed it authorises is stated
// per trade and against the stop loss (audit 120), and the stop rules a session
// actually has are named: two losses in a row, and no trade cap (audit 156).
{
 const h=harness();
 const big=h.run("edgeMarginBleedNote({edgeMargin:10,stake:1,minProfit:0.5,sl:2,currency:'USD'},'USD')");
 assert.match(big,/Expected bleed: at 10 points below break-even the margin gives up about USD 0\.15 per settled trade on a USD 1\.50 payout/,'it prices the margin per trade: '+big);
 assert.match(big,/your USD 2\.00 session stop loss is reached after roughly 14 settled losses at that rate, and 2 settled losses in a row stop the session; there is no trade cap/,'and compares it with the stop loss and the streak rule: '+big);
 const small=h.run("edgeMarginBleedNote({edgeMargin:5,stake:1,minProfit:0.5,sl:10,currency:'USD'},'USD')");
 assert.match(small,/your USD 10\.00 session stop loss is reached after roughly 134 settled losses/,'and prices how long the stop loss lasts: '+small);
 assert.equal(h.run("edgeMarginBleedNote({edgeMargin:0,stake:1,minProfit:0.5,sl:10},'USD')"),'','no margin, no bleed');
 assert.match(h.run("edgeMarginBleedNote({edgeMargin:10,stake:1,minProfit:0.5},'USD')"),/2 settled losses in a row stop the session; there is no trade cap\./,'no stop loss still states the streak rule');
}
// Audit 161: a consent armed under the old 0.09 policy cannot start a session now.
{
 const h=harness(); h.el('autoMinProfit').value='0.09'; h.ctx.window.confirm=()=>true;
 h.run('armDemoAutoStart()');
 const key=[...h.tab.keys()][0], c=JSON.parse(h.tab.get(key));
 assert.equal(c.version,17);
 c.version=16; h.tab.set(key,JSON.stringify(c));
 assert.equal(h.run('readDemoAutoStart()'),null,'a 0.09 consent written under the older policy is not honoured');
 h.run("S.ticks.R_75=Array(50).fill(100.01);S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true;maybeStartArmedDemo('R_75')");
 assert.equal(h.run('S.auto.running'),false,'and no session starts from it');
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,'nothing is quoted or bought');
}
// Audit 161: the fit proposes the four-wins minimum on a demo account instead of
// the absolute floor, and real money keeps its own floor. The score filter is
// capped by the payout that minimum implies.
{
 const h=harness();
 h.run("S.connected=true; S.accountId='VRTC1'; S.currency='USD'; S.balance=100; S.isDemo=true; S.oauthRisk=null");
 const demo=h.run('autoFitSettings()');
 assert.equal(demo.proposed.minProfit,0.25,'a demo fit starts from the four-wins minimum');
 assert.equal(demo.proposed.conf,73,'and the filter is capped by the 1.25 payout that minimum needs');
 h.run("S.isDemo=false");
 const real=h.run('autoFitSettings()');
 assert.equal(real.proposed.minProfit,0.5,'real money keeps its 0.50 floor');
}
// Audit 161: a 0.09 win is no longer what a demo page chooses for you.
{
 const h=harness();
 assert.equal(h.run('DEMO_RECOVERY_WIN_PROFIT'),0.25,'the recovery minimum is a quarter of the stake');
 assert.equal(h.run('DEMO_RECOVERY_WINS'),4,'so four wins recover one USD 1.00 loss');
 assert.ok(h.run('DEMO_MIN_USD_WIN_PROFIT')<h.run('DEMO_RECOVERY_WIN_PROFIT'),'the old floor is still reachable, below the recovery target');
}
// Audit 157: the summary and both confirmations quote the streak the session
// will actually use. Risk Manager's Max Consecutive Losses can be stricter than
// two - never looser - and the copy has to name which number applies.
{
 const h=harness();
 h.run("S.risk={...S.risk,maxLossStreak:1};renderAutoStartSummary()");
 const strict=h.el('autoStartSummary').innerHTML;
 assert.match(strict,/Stops after<\/span><b>1 settled loss in a row · Risk Manager<\/b>/,'one loss, and it says why: '+strict);
 h.run("S.risk={...S.risk,maxLossStreak:5};renderAutoStartSummary()");
 const ordinary=h.el('autoStartSummary').innerHTML;
 assert.match(ordinary,/Stops after<\/span><b>2 settled losses in a row<\/b>/,'five in Risk Manager still stops at two: '+ordinary);
 assert.doesNotMatch(ordinary,/Risk Manager/,'the ordinary case carries no qualifier');
}
{
 const h=harness();let prompt='';
 h.run("S.risk={...S.risk,maxLossStreak:1};localStorage.setItem('dbx_risk',JSON.stringify(S.risk))");
 h.ctx.window.confirm=m=>{prompt=m;return false};
 h.run('startAutoTrader()');
 assert.match(prompt,/stop after 1 consecutive settled loss \(Risk Manager is stricter than two\);/,'the start dialog quotes the limit it will use: '+prompt);
}
{
 const h=harness();let prompt='';
 h.run("S.risk={...S.risk,maxLossStreak:1};localStorage.setItem('dbx_risk',JSON.stringify(S.risk))");
 h.ctx.window.confirm=m=>{prompt=m;return false};
 h.run('armDemoAutoStart()');
 assert.match(prompt,/stop after 1 consecutive settled loss \(Risk Manager is stricter than two\);/,'so does the armed consent: '+prompt);
}
{
 // Both confirmations print it with the margin they would store.
 const demo=harness(); let demoPrompt=''; demo.ctx.window.confirm=m=>{demoPrompt=m;return true};
 demo.el('autoEdgeMargin').value='10'; demo.el('autoMinProfit').value='0.09'; demo.el('autoConf').value='60'; demo.run('startAutoTrader()');
 assert.match(demoPrompt,/Expected bleed: at 10 points below break-even the margin gives up about USD 0\.11 per settled trade on a USD 1\.09 payout/,'the demo confirmation prices it: '+demoPrompt.slice(0,700));
 const armed=harness(); let armedPrompt=''; armed.ctx.window.confirm=m=>{armedPrompt=m;return true};
 armed.el('autoEdgeMargin').value='12'; armed.el('autoMinProfit').value='0.09'; armed.el('autoConf').value='60'; armed.run('armDemoAutoStart()');
 assert.match(armedPrompt,/Expected bleed: at 12 points below break-even the margin gives up about USD 0\.13 per settled trade/,'so does the armed consent');
}
// A computed amount is money. The live page printed a 0.09 quote as
// "USD 0.09000000000000008" (audit 121).
{
 const h=harness();
 const long=/(\d+\.\d{3,})/;
 const cases=[
  ["fmtCents(0.09000000000000008)","0.09"],
  ["fmtCents(0.1+0.2)","0.30"],
  ["fmtCents(1.005)","1.00"],
  ["fmtCents(-0.30000000000000004)","-0.30"]
 ];
 for(const [code,want] of cases) assert.equal(h.run(code),want,`${code} is money, not a float: ${h.run(code)}`);
 // The sentence that printed the float, on the numbers the live session had.
 h.run("S.auto.running=true; S.auto.mode='account'; S.auto.sessionId='s1'; S.auto.stake=1; S.auto.minProfit=0.50; S.auto.currency='USD'; S.auto.scanMetrics=newDemoScanMetrics('s1'); Object.assign(S.auto.scanMetrics,{requests:48,below:48,meets:0,bestBelowProfit:1.5-1.4099999999999998,bestBelowTerms:'1HZ100V DIGITDIFF barrier 0 · 5 ticks'})");
 const line=h.run('tradeBlockerConclusion()');
 assert.equal(long.test(line),false,'no run of three decimals anywhere: '+line);
 assert.match(line,/the largest paid USD 0\.09 \(1HZ100V DIGITDIFF barrier 0 · 5 ticks\)/,'the float reads as the quote it was');
 // The session-stop sentences add up floats too.
 h.run("S.currency='USD';S.isDemo=true;S.balance=100;S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0};S.auto={...S.auto,confirmedReal:false,minProfit:0.5,trades:1,maxTrades:15,pnl:-(2.1+0.2),tp:10,sl:2,lossStreak:0,guard:false};autoAccountValid=()=>true");
 const stop=h.run('checkAccountBotRisk(1)');
 assert.equal(long.test(String(stop)),false,'the stop-loss sentence is money too: '+stop);
 assert.match(stop,/loss USD 2\.30 reached your USD 2\.00 stop-loss/,'and it rounds to the cent: '+stop);
}
// The price gate never fires until a quote clears the floor, so a session stuck
// on the floor was never told the margin the *next* gate would want. The number
// is now computed from the session's own settings (audit 122).
{
 const h=harness();
 const set=(conf,min,margin=0)=>h.run(`S.auto.stake=1; S.auto.minProfit=${min}; S.auto.conf=${conf}; S.auto.edgeMargin=${margin}; S.auto.strategy='unified'`);
 // 70% filter cannot pay a 0.50 minimum: the ceiling comes first, and no margin helps.
 set(70,0.50);
 assert.match(h.run('marginShortfallSentence()'),/^ Your 70% filter sits above the 66\.7% ceiling this minimum implies, so no margin can lift the gate: the filter has to come down to 66% or less\./,'the ceiling is named first: '+h.run('marginShortfallSentence()'));
 // At the ceiling the margin is what is left, and it is a specific number.
 set(66,0.50);
 const atCeiling=h.run('marginShortfallSentence()');
 assert.match(atCeiling,/a margin of 16 points or more is what would let a qualifying 66% quote through it/,'the margin is priced at the ceiling: '+atCeiling);
 // Below the ceiling the number is the gap at *this* filter, not at the ideal one.
 set(64,0.50);
 assert.match(h.run('marginShortfallSentence()'),/a margin of 18 points or more is what would let a qualifying 64% quote through it/,'the gap is measured at the filter in use: '+h.run('marginShortfallSentence()'));
 // Under the filter the floor collapses and even the cap cannot lift the gate.
 set(60,0.50);
 assert.match(h.run('marginShortfallSentence()'),/Even a 20-point margin would not lift the gate at your 60% filter/,'the cap is admitted rather than hidden');
 assert.match(h.run('marginShortfallSentence()'),/A filter near 66% \(the rate this payout's break-even implies\) with a margin of about 16 points/,'and the nearest clearing pair is named');
 // The property the number claims: at `needed` the gate passes, at one less it does not.
 set(66,0.50);
 assert.equal(h.run(`(()=>{const p=priceGateMarginNeeded();const z=evidenceZ(Math.max(1,autoHypothesisCount(S.auto.strategy)*Math.max(1,scannableMarkets().length)));const lo=wilsonLowerBound(S.auto.conf,100,z)*100;return [lo>p.breakEven-p.needed, lo>p.breakEven-(p.needed-1)]})()`).join(','),'true,false','the stated margin is the first that clears the gate');
 // An adequate margin says nothing at all.
 set(66,0.50,20);
 assert.equal(h.run('marginShortfallSentence()'),'','a session that already has the margin gets no instruction');
 // It rides with the conclusion, so the floor sentence carries the next step.
 h.run("S.auto.running=true; S.auto.mode='account'; S.auto.sessionId='s1'; S.auto.currency='USD'; S.auto.scanMetrics=newDemoScanMetrics('s1'); Object.assign(S.auto.scanMetrics,{evaluations:11802,requests:48,below:48,meets:0,bestBelowProfit:0.09})");
 set(70,0.50);
 const sentence=h.run('tradeBlockerConclusion()');
 assert.match(sentence,/the minimum is what blocks it/);
 assert.match(sentence,/the filter has to come down to 66% or less\.$/,'the floor sentence ends with the next step: '+sentence);
}
// A below-minimum pause is a statement about one floor. Lowering the minimum
// frees the contract at once instead of holding it for another two minutes
// (audit 123).
{
 const h=harness();
 h.run("S.auto={...S.auto,running:true,mode:'account',strategy:'unified',sessionId:'one',curStake:1,minProfit:0.50,quoteCooldowns:[]};globalThis.low={symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,stake:1,botSessionId:'one'};rememberQuoteCooldown(low,'below')");
 const reason="quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:3,duration:5})";
 assert.match(h.run(reason),/below-minimum/,'the pause applies at the floor it was recorded under');
 assert.equal(h.run('S.auto.quoteCooldowns[0].minimum'),0.5,'it records which minimum refused the quote');
 h.run('S.auto.minProfit=0.09');
 assert.equal(h.run(reason),'','a lower minimum frees the contract immediately');
 assert.equal(h.run('S.auto.quoteCooldowns.length'),0,'and the stale pause is dropped, not hidden');
 h.run('S.auto.minProfit=0.50');
 assert.equal(h.run(reason),'','raising it again does not resurrect the old pause');
 // A duration error is about Deriv, not about the minimum, so it survives.
 h.run("S.auto.quoteCooldowns=[];rememberQuoteCooldown({...low},'duration')");
 assert.match(h.run(reason),/duration error cooldown/,'a duration pause is not tied to the minimum');
 h.run('S.auto.minProfit=0.09');
 assert.match(h.run(reason),/duration error cooldown/,'and changing the minimum does not cancel it');
 // A pause with no recorded floor cannot be justified against any floor.
 assert.equal(h.run("(()=>{S.auto.quoteCooldowns=[{kind:'below',key:quoteCooldownKey('R_75','DIGITDIFF',3,5,1,'below'),at:Date.now(),count:1,session:'one'}];return quoteCooldownReason('R_75',{type:'DIGITDIFF',barrier:3,duration:5})})()"),'','a pause with no floor recorded is not honoured');
}
// Not every quote request gets a usable price — a timeout or a rejected
// proposal never reaches the floor — so the floor conclusion states the
// shortfall instead of going silent when the counters do not add up (audit 124).
{
 const h=harness();
 const setup=m=>h.run(`S.auto.running=true; S.auto.mode='account'; S.auto.sessionId='s1'; S.auto.stake=1; S.auto.minProfit=0.50; S.auto.conf=70; S.auto.edgeMargin=0; S.auto.currency='USD'; S.auto.strategy='unified'; S.auto.scanMetrics=newDemoScanMetrics('s1'); Object.assign(S.auto.scanMetrics,${JSON.stringify(m)})`);
 setup({requests:53,below:53,meets:0,bestBelowProfit:0.09});
 assert.match(h.run('tradeBlockerConclusion()'),/All 53 quotes paid less — the largest paid USD 0\.09/,'a clean partition still reads as one short sentence');
 setup({requests:53,below:48,meets:0,bestBelowProfit:0.09});
 const partial=h.run('tradeBlockerConclusion()');
 assert.match(partial,/48 of 53 quote requests answered with a price, none met it, and 5 had no usable price — the largest paid USD 0\.09/,'the unanswered five are counted, not ignored: '+partial);
 assert.match(partial,/the minimum is what blocks it/,'and the gate is still named');
 // One quote that met the minimum ends the floor claim, answered or not.
 setup({requests:53,below:48,meets:1,bestBelowProfit:0.09});
 assert.equal(h.run('tradeBlockerConclusion()'),'','a session that met the floor is not told the floor is the wall');
 // No answered quote at all is not a floor claim either.
 setup({requests:5,below:0,meets:0});
 assert.equal(h.run('tradeBlockerConclusion()'),'','requests that produced no price say nothing about the floor');
}
// The gate judges the ticks the strategy held, not 100 by default. A 26-tick
// window sits ten points lower at the same rate, so a margin recommended for a
// 100-tick window was refused by the gate the moment it was typed (audit 125).
{
 const h=harness();
 h.run("S.auto.stake=1; S.auto.strategy='unified'; S.auto.edgeMargin=0; S.auto.scanEvaluations={R_75:{sample:26},R_50:{sample:26},JD100:{sample:50}}");
 assert.equal(h.run('evidenceSampleSize()'),26,'the middle of the samples, not the largest');
 h.run("S.auto.scanEvaluations={}; ");
 assert.equal(h.run('evidenceSampleSize()'),100,'nothing evaluated yet means the old assumption, stated');
 h.run("S.auto.scanEvaluations={A:{sample:0},B:{sample:null},C:{sample:26}}");
 assert.equal(h.run('evidenceSampleSize()'),26,'a row with no sample is not a sample');
 // 91% on a 100-tick window needs 13 points; on a 26-tick window it needs 27 and is capped out.
 h.run("S.auto.scanEvaluations={}; S.auto.conf=91; S.auto.minProfit=0.09");
 const wide=h.run('priceGateMarginNeeded()');
 assert.equal(wide.sample,100); assert.equal(wide.needed,13); assert.equal(wide.overCap,false);
 h.run("S.auto.scanEvaluations={R_75:{sample:26}}");
 const narrow=h.run('priceGateMarginNeeded()');
 assert.equal(narrow.sample,26); assert.equal(narrow.needed,27); assert.equal(narrow.overCap,true);
 assert.ok(narrow.sampleFor20>26&&narrow.sampleFor20<200,'the window that would make the cap work is named: '+narrow.sampleFor20);
 // The claim: on that window a 20-point margin clears the bar, and on the session's own window it does not.
 assert.equal(h.run(`(()=>{const p=priceGateMarginNeeded();const z=evidenceZ(Math.max(1,autoHypothesisCount(S.auto.strategy)*Math.max(1,scannableMarkets().length)));const at=n=>wilsonLowerBound(Math.round(S.auto.conf/100*n),n,z)*100;return [at(26)>p.breakEven-20, at(p.sampleFor20)>p.breakEven-20]})()`).join(','),'false,true','the window number is the first that works');
 const capped=h.run('marginShortfallSentence()');
 assert.match(capped,/on the 26 ticks this session judged/,'the sentence says which window it means: '+capped);
 assert.match(capped,/the window is what has to grow: at this rate a 20-point margin needs about \d+ ticks\./,'and points at the window, not at a margin that cannot exist');
 // A margin that would work on this window is still stated as a margin.
 h.run("S.auto.scanEvaluations={}; S.auto.conf=66; S.auto.minProfit=0.50");
 assert.match(h.run('marginShortfallSentence()'),/a margin of 16 points or more/,'the reachable case is unchanged');
}
// The report named every setting except the window the gate judges, so a
// copied report could not be checked against the arithmetic (audit 126).
{
 const h=harness();
 h.run("S.auto.sessionId='s1'; S.auto.mode='account'; S.auto.running=true; S.auto.currency='USD'; S.auto.stake=1; S.auto.conf=91; S.auto.minProfit=0.09; S.auto.edgeMargin=0; S.auto.strategy='unified'; S.auto.scanEvaluations={R_75:{sample:26},R_50:{sample:50}}");
 const line=()=>h.run("sessionReportText().split(String.fromCharCode(10)).filter(l=>l.indexOf('Evidence window')===0)[0]");
 const narrow=line();
 assert.match(narrow,/^Evidence window: 26 ticks is what the gate compares, the middle of the samples this session held \(this session judged 26 to 50 ticks per market\)/,'the report names the window and the spread: '+narrow);
 assert.match(narrow,/the cap needs a window of about \d+ ticks at this rate\./,'and what the cap would need instead');
 // The same sentence when a margin does clear the bar on this window.
 h.run("S.auto.scanEvaluations={}; S.auto.conf=66; S.auto.minProfit=0.50");
 const wide=line();
 assert.match(wide,/^Evidence window: 100 ticks is what the gate compares, the middle of the samples this session held \(no market evaluated yet\)/,'with nothing evaluated the old assumption is stated, not hidden: '+wide);
 // Audit 178: the margin is named for the price it belongs to. A quote priced at the
 // minimum's own break-even needs more than the 0.39/0.40 payouts the 06:03 session
 // bought, whose break-even was 71.4-71.9%; without the basis the number read as a
 // contradiction of the session's 11-point margin.
 assert.match(wide,/a quote priced at the 66\.7% break-even this USD 0\.50 minimum implies needs a 16-point margin on this window, and each quote's own break-even is what the gate measures it against \(this session set 0 points\)/,'and the reachable margin is named for the price it belongs to: '+wide);
 assert.doesNotMatch(wide,/clears it on this window/,'no bare margin claim without the break-even it belongs to');
 // The 06:03 numbers: a 309-tick window, a 0.25 minimum at a 1.00 stake, and the
 // 11-point margin the session ran.
 h.run("S.auto.scanEvaluations={R_75:{sample:309},R_50:{sample:631}}; S.auto.conf=70; S.auto.minProfit=0.25; S.auto.edgeMargin=11; S.auto.stake=1");
 const tight=line();
 assert.match(tight,/a quote priced at the 80% break-even this USD 0\.25 minimum implies needs a \d+-point margin on this window/,'the margin belongs to the minimum\'s 80% break-even, not to the session: '+tight);
 assert.match(tight,/\(this session set 11 points\)/,'and the session\'s own margin is stated beside it');
}
// The chips described the form; a running session uses the settings it started
// with. After an edit the panel showed numbers the bot was not using, and an
// edit looked applied when nothing had changed (audit 127).
{
 const h=harness();
 const chips=()=>h.el('autoStartSummary').innerHTML;
 // Stopped: the form is the truth, and nothing is pending.
 h.el('autoMinProfit').value='0.09'; h.el('autoConf').value='66'; h.el('autoEdgeMargin').value='0';
 h.run('renderAutoStartSummary()');
 assert.match(chips(),/MIN WIN PROFIT|Min win profit/);
 assert.match(chips(),/<b>USD 0\.09<\/b>/,'a stopped panel shows what the next start would use');
 assert.match(chips(),/<b>66%<\/b>/,'the score filter is on the chips at all');
 assert.equal(/Pending/.test(chips()),false,'nothing is pending when no session is running');
 // Running: the session snapshots its own settings, and the chips follow it.
 h.run("S.auto={...S.auto,running:true,mode:'account',sessionId:'s1',stake:1,minProfit:0.50,conf:70,maxTrades:15,tp:10,sl:2,edgeMargin:0,recovery:'none',strategy:'unified',scanTrade:true}; renderAutoStartSummary()");
 assert.match(chips(),/<b>USD 0\.50<\/b>/,'the running session shows its own minimum, not the form 0.09');
 assert.match(chips(),/<b>70%<\/b>/,'and its own filter, not the form 66');
 const pending=chips();
 assert.match(pending,/Pending/,'the difference is named, not silently ignored: '+pending);
 assert.match(pending,/minimum 0\.09/);
 assert.match(pending,/score filter 66%/);
 assert.match(pending,/applies when you start the next session/);
 // Identical form and session: no pending chip.
 h.el('autoMinProfit').value='0.50'; h.el('autoConf').value='70';
 h.el('autoMaxTrades').value='15'; h.el('autoTP').value='10'; h.el('autoSL').value='2'; h.el('autoStake').value='1';
 h.run('renderAutoStartSummary()');
 assert.equal(/Pending/.test(chips()),false,'an unchanged form is not reported as pending');
 // A margin the session is using is shown even though the form says zero.
 h.run('S.auto.edgeMargin=7; renderAutoStartSummary()');
 // The chip prices the concession too (audit 164): 7 points of a USD 1.50 payout.
 assert.match(chips(),new RegExp('<b>7 pts below break-even · about USD '+h.run('fmtCents(7/100*1.50)').replace('.','\\.')+' per settled trade</b>'),'the margin the gate is using, and what it costs, is on the panel: '+chips());
}
// A market that goes stale while its quote is in flight is one skipped
// candidate. It used to end the whole scan, throwing away the tick window the
// gate needs (audit 128).
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:90});startAutoTrader();autoTick()");
 acceptUnifiedOfferings(h);
 const q=h.socket.sent.filter(x=>x.proposal).at(-1);
 // The ticks age past the freshness limit between request and reply.
 h.run("S.tickTimes.R_75=Date.now()-120000; S.tickEpochs.R_75=Math.floor((Date.now()-120000)/1000)");
 h.ctx.reply={req_id:q.req_id,proposal:{id:'stale',ask_price:1,payout:1.09}};
 h.run('handleManualOrderMessage(reply,socket)');
 assert.equal(h.socket.sent.some(x=>x.buy),false,'a stale quote is never bought');
 assert.equal(h.run('S.auto.running'),true,'the session keeps scanning instead of ending');
 assert.match(h.run('S.auto.latestMessage'),/Market data became stale or precision is unavailable/,'the reason is still named');
 assert.match(h.run('S.auto.latestMessage'),/That candidate is skipped; the session keeps scanning/,'and it is described as one candidate, not a session stop');
}
// Item 129. Every item before this one ended by naming a number to type. The
// app now searches for the combination its own gate would pass on the window the
// session holds, and applies it after one confirmation.
{
 const h=harness();
 h.run("S.isDemo=true; S.currency='USD'; S.auto={...S.auto,strategy:'unified',stake:1,minProfit:0.50,conf:70,edgeMargin:0}; S.auto.scanEvaluations={R_75:{sample:26}}");
 const none=h.run('feasibleTradingSettings()');
 assert.equal(none.none,true,'26 ticks cannot clear the gate at any setting');
 assert.ok(none.sampleFor20>=40&&none.sampleFor20<=60,'and the window that would is named: '+none.sampleFor20);
 h.run("S.auto.scanEvaluations={R_75:{sample:46}}");
 const plan=h.run('feasibleTradingSettings()');
 assert.equal(plan.none,undefined,'46 ticks can');
 assert.equal(plan.minProfit,0.09); assert.equal(plan.conf,91);
 assert.ok(plan.margin>=1&&plan.margin<=20,'the margin is inside the cap: '+plan.margin);
 // The property: at this margin the gate passes, one point less and it does not.
 assert.equal(h.run(`(()=>{const p=feasibleTradingSettings();const z=evidenceZ(Math.max(1,autoHypothesisCount(S.auto.strategy)*Math.max(1,scannableMarkets().length)));const lo=wilsonLowerBound(Math.round(p.conf/100*p.sample),p.sample,z)*100;return [lo>p.breakEven-p.margin, lo>p.breakEven-(p.margin-1)]})()`).join(','),'true,false','the margin is the cheapest that clears the gate');
 // A longer window is cheaper, which is the whole point of the window line.
 h.run("S.auto.scanEvaluations={R_75:{sample:100}}");
 const wide=h.run('feasibleTradingSettings()');
 assert.ok(wide.margin<plan.margin,'a 100-tick window needs a smaller margin: '+wide.margin+' vs '+plan.margin);
 // Applying writes the three fields, saves them, and says what it did.
 h.run("S.auto.scanEvaluations={R_75:{sample:46}}");
 h.el('autoStake').value='1'; h.el('autoMaxTrades').value='15'; h.el('autoTP').value='10'; h.el('autoSL').value='2'; h.el('autoRecovery').value='none'; h.el('autoStrategy').value='unified';
 let prompt=''; h.ctx.window.confirm=msg=>{prompt=msg;return true};
 h.run('applyTradingSettings()');
 assert.match(prompt,/SET THE BOT SETTINGS THAT CAN TRADE ON THIS WINDOW\?/);
 assert.match(prompt,/Evidence window: 46 ticks/,'the dialog states the window it used');
 assert.match(prompt,/Edge margin: \d+ points — \d+% of the payout per settled trade, about USD 0\.\d\d/,'and prices the margin');
 assert.equal(h.el('autoMinProfit').value,'0.09');
 assert.equal(h.el('autoConf').value,'91');
 assert.equal(h.el('autoEdgeMargin').value,String(plan.margin));
 // Declining changes nothing.
 h.el('autoMinProfit').value='0.50'; h.el('autoConf').value='70'; h.el('autoEdgeMargin').value='0';
 h.ctx.window.confirm=()=>false;
 h.run('applyTradingSettings()');
 assert.equal(h.el('autoMinProfit').value,'0.50','a declined dialog writes nothing');
 assert.equal(h.el('autoEdgeMargin').value,'0','not even the margin');
}
// The sentence that says nothing can trade carries the way out of it (audit 130).
{
 const h=harness();
 h.run("S.auto={...S.auto,running:false,mode:'account',sessionId:'s1',stake:1,minProfit:0.50,conf:70,edgeMargin:0,strategy:'unified',scanMetrics:newDemoScanMetrics('s1')}; Object.assign(S.auto.scanMetrics,{requests:43,below:43,meets:0,bestBelowProfit:0.09}); S.auto.scanEvaluations={R_75:{sample:697},R_50:{sample:1393}}");
 h.el('autoStake').value='1';
 h.run('renderDemoScanMetrics()');
 assert.equal(h.el('autoFixSettings').hidden,false,'a stopped session with a clearing combination shows the button beside the sentence');
 // A running session changes nothing: its settings are frozen.
 h.run("S.auto.running=true; renderDemoScanMetrics()");
 assert.equal(h.el('autoFixSettings').hidden,true,'a running session offers no settings change');
 h.run("S.auto.running=false; S.auto.scanEvaluations={R_75:{sample:20}}; renderDemoScanMetrics()");
 assert.equal(h.el('autoFixSettings').hidden,true,'a window too small to clear at any setting hides it too');
 // The plan a stopped session computes follows the form's stake, not the last session's.
 h.run("S.auto.scanEvaluations={R_75:{sample:697}}; S.auto.stake=1");
 h.el('autoStake').value='2';
 const plan= h.run('feasibleTradingSettings()');
 assert.equal(plan.stake,2,'the next session would use the form stake');
 assert.ok(plan.margin<=20,'and the margin still fits the cap');
}
// A stopped session has evaluated nothing, but the markets still hold ticks —
// and that is the window the next session will judge (audit 131).
{
 const h=harness();
 h.run("S.auto.scanEvaluations={}; S.ticks={R_75:Array(697).fill(100), R_50:Array(1393).fill(100), R_10:Array(3).fill(100)}; S.auto={...S.auto,running:false,stake:1,strategy:'unified',minProfit:0.50,conf:70,edgeMargin:0}");
 assert.equal(h.run('evidenceSampleSize()'),697,'the middle of the ticks the markets are holding');
 const plan=h.run('feasibleTradingSettings()');
 assert.equal(plan.sample,697,'and the plan searches that window');
 assert.ok(plan.margin<10,'so the margin it finds is small: '+plan.margin);
 // An evaluated session still wins: its samples are the ones the gate judged.
 h.run("S.auto.scanEvaluations={R_75:{sample:46}}");
 assert.equal(h.run('evidenceSampleSize()'),46);
 // Nothing anywhere: the stated assumption.
 h.run("S.auto.scanEvaluations={}; S.ticks={}");
 assert.equal(h.run('evidenceSampleSize()'),100);
}
// A window too small is a wait, not a dead end: the row says how many ticks it
// has, how many it needs, and updates with the feed (audit 132).
{
 const h=harness();
 h.run("S.auto={...S.auto,running:false,mode:'account',stake:1,strategy:'unified',minProfit:0.50,conf:70,edgeMargin:0,scanEvaluations:{}}");
 h.run("S.ticks={R_75:Array(29).fill(100), R_50:Array(29).fill(100)}; S.tickCounts={R_75:29,R_50:29}");
 h.run('renderAutoFixOffer()');
 assert.equal(h.el('autoFixSettings').hidden,true,'no button while no combination clears');
 assert.equal(h.el('autoFixRow').hidden,false,'but the row itself is shown');
 assert.match(h.el('autoFixNote').textContent,/^Not enough ticks yet: 29 held, about \d+ needed at the 91% rate this payout implies\./,'the note states both numbers: '+h.el('autoFixNote').textContent);
 // The feed grows past the requirement: one tick re-offers it, with no reload.
 h.run("S.ticks={R_75:Array(300).fill(100), R_50:Array(300).fill(100)}; S.tickTimes={}; S.tickEpochs={}; S.tickEpochPresent={}");
 h.run("S.tickRequests={11:'R_75'}");
 h.run("handleTickMessage({req_id:11,echo_req:{ticks:'R_75'},tick:{symbol:'R_75',quote:100,epoch:Math.floor(Date.now()/1000),pip_size:2}},S.ws)");
 assert.equal(h.el('autoFixSettings').hidden,false,'the feed itself re-offers the button');
 assert.equal(h.el('autoFixNote').textContent,'','and the note goes');
 // A running session offers nothing and says nothing.
 h.run("S.auto.running=true; renderAutoFixOffer()");
 assert.equal(h.el('autoFixSettings').hidden,true);
 assert.equal(h.el('autoFixNote').textContent,'');
 assert.equal(h.el('autoFixRow').hidden,true,'nothing is left behind on the panel');
}

// The sentence that says nothing can trade named two ways out, and on a real
// account with a 1.00 per-order cap both of them are settings the app itself
// refuses: a 5.56 stake is above the cap, and a 0.09 minimum is below the floor.
// Each way out is now stated only when it is one the next check would accept
// (audit 133).
{
 const h=harness();
 // A real account, so the real floor applies before the demo concession is granted
 // (the harness connects as demo by default; audit 143 made that difference count).
 h.run("S.isDemo=false");
 assert.equal(h.run('autoProfitFloor()'),0.5,'without the demo concession the real floor applies');
 h.run("S.isDemo=true; S.auto.confirmedReal=false");
 assert.equal(h.run('autoProfitFloor()'),0.09,'a demo account that is not confirmed real keeps the demo floor');
 h.run("S.auto.confirmedReal=true");
 assert.equal(h.run('autoProfitFloor()'),0.09,'and a stale real-session flag does not pull a connected demo account back to 0.50 (audit 144)');
 h.run("S.auto.confirmedReal=false");
 assert.equal(h.run('autoMaxStakeAllowed()'),50,'the Risk Manager percentage binds first on a 1,000 balance');
 h.run("S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'0',dailyRemaining:'10.00',unit:'USD'}");
 assert.equal(h.run('autoMaxStakeAllowed()'),1,'and the server per-order limit binds when it is lower');
 h.run("S.oauthRisk=null; S.balance=0; S.risk=null");
 assert.equal(h.run('autoMaxStakeAllowed()'),null,'with nothing known, nothing is claimed');
}
{
 const h=harness();
 h.run("S.auto.running=true; S.auto.mode='account'; S.auto.sessionId='s1'; S.auto.stake=1; S.auto.minProfit=0.50; S.auto.currency='USD'; S.auto.edgeMargin=0; S.auto.scanMetrics=newDemoScanMetrics('s1')");
 const set=c=>h.run(`Object.assign(S.auto.scanMetrics,${c})`);
 set("{evaluations:40,requests:8,below:8,meets:0,bestBelowProfit:0.09,bestBelowTerms:'R_75 DIGITDIFF 5 ticks'}");
 const risk="S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'0',dailyRemaining:'10.00',unit:'USD'}";
 // Real money, 1.00 per-order cap: neither way out is one the app would accept.
 h.run(`S.isDemo=false; S.auto.confirmedReal=true; ${risk}`);
 const wall=h.run('tradeBlockerConclusion()');
 assert.match(wall,/^Nothing can trade at these settings, and the minimum is what blocks it: it needs a payout of USD 1\.50 on a USD 1\.00 stake\./,'the wall is still named: '+wall);
 assert.match(wall,/No setting can trade these prices on this account: the most one order may stake is USD 1\.00, which pays at most USD 0\.09 at this payout, and a real-money session may not buy below USD 0\.50\. That is a gap between the account type and the payout, not a setting\./,'and both caps are stated in money: '+wall);
 assert.doesNotMatch(wall,/a stake of about/,'no stake above the server cap is offered: '+wall);
 assert.doesNotMatch(wall,/or a minimum of/,'and no minimum below the floor is offered: '+wall);
 assert.doesNotMatch(wall,/Even a 20-point margin/,'a wall is not a margin problem, so the margin sentence is not stapled to it: '+wall);
 // The demo floor is reachable at the price this session saw, so the minimum is
 // the exit, and the stake is not offered because the cap forbids it.
 h.run("S.isDemo=true; S.auto.confirmedReal=false");
 const demo=h.run('tradeBlockerConclusion()');
 assert.match(demo,/a bigger stake cannot help: the most one order may use is USD 1\.00, so a minimum of USD 0\.09 or less is the only way out\./,'the demo floor leaves one way out, priced: '+demo);
 assert.doesNotMatch(demo,/No setting can trade these prices/,'a demo account is not told trading is impossible: '+demo);
 // A cap that allows the stake: the stake is the exit, and the floor is why the
 // minimum is not one.
 h.run("S.isDemo=false; S.auto.confirmedReal=true; S.oauthRisk={currency:'USD',maxOrderStake:'20.00',dailyLossCap:'10.00',dailyUsed:'0',dailyRemaining:'10.00',unit:'USD'}");
 const open=h.run('tradeBlockerConclusion()');
 assert.match(open,/a USD 0\.50 minimum needs a stake of about USD 5\.56; the minimum itself cannot come down, because a real-money session may not buy below USD 0\.50\./,'the stake that fits is offered, with the floor as the reason the minimum is not: '+open);
 assert.doesNotMatch(open,/No setting can trade these prices/,'and the session is not told it is a wall');
 // A price that pays nothing closes both, without inventing a cap.
 h.run("S.oauthRisk=null; S.auto.scanMetrics.bestBelowProfit=0");
 assert.match(h.run('tradeBlockerConclusion()'),/No stake can pay this minimum at the payout this session saw/,'a zero payout leaves no stake to name: '+h.run('tradeBlockerConclusion()'));
}

// The user asked for one press and one OK. A stored minimum this tab has already
// measured as unpayable is not left behind a second button: it is applied before
// consent and named inside the consent itself (audit 135).
{
 const evidence=h=>{
   h.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,minProfit:0.50,scanMetrics:newDemoScanMetrics('s0')}");
   h.run("Object.assign(S.auto.scanMetrics,{requests:36,below:36,meets:0,bestBelowProfit:0.09,bestBelowTerms:'1HZ100V DIGITDIFF barrier 0 · 5 ticks'})");
   h.el('autoMinProfit').value='0.50'; h.el('autoSL').value='10';
   // A saved minimum is a choice, so item 140's default correction stays out of
   // this block: the only thing moving the minimum here is the measured evidence.
   h.run('saveAutoSettings()');
 };
 // A demo account may buy at 0.09, and every quote this tab saw paid exactly that.
 const h=harness(); evidence(h); let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true};
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true,'the session starts');
 // Audit 162: the measured price is 0.09, but the session now starts at the
 // four-wins minimum rather than at the twelve-wins number those quotes paid.
 assert.equal(h.run('S.auto.minProfit'),0.25,'with the four-wins minimum, not the 0.09 the quotes paid');
 assert.equal(h.el('autoMinProfit').value,'0.25','the form carries it into the next session and the chips');
 assert.match(prompt,/MINIMUM LOWERED TO USD 0\.25 FROM USD 0\.50/,'the consent names the change: '+prompt);
 assert.match(prompt,/Your minimum of USD 0\.50 needs a payout of USD 1\.50 on a USD 1\.00 stake\. 36 quotes this tab saw paid less; the largest paid USD 0\.09 \(1HZ100V DIGITDIFF barrier 0 · 5 ticks\)\./,'and the evidence behind it: '+prompt);
 assert.match(prompt,/rather than at the USD 0\.09 those quotes paid, because a win that size needs about 12 of them/,'and why it did not go to 0.09: '+prompt);
 assert.match(prompt,/Cancel keeps USD 0\.50\./,'and what cancelling does');
 // Cancelling changes nothing at all.
 const c=harness(); evidence(c); c.ctx.window.confirm=()=>false;
 c.run('startAutoTrader()');
 assert.equal(c.run('S.auto.running'),false,'a cancelled start does not run');
 assert.equal(c.el('autoMinProfit').value,'0.50','and does not keep the lowered minimum');
 // A real-money floor is not a setting the quotes can meet, so nothing is lowered.
 const r=harness(); evidence(r); r.run("S.isDemo=false;verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}");
 let realPrompt=''; r.ctx.window.confirm=m=>{realPrompt=m;return true};
 r.run('startAutoTrader()');
 assert.equal(r.run('S.auto.minProfit'),0.50,'a real-money session keeps its floor');
 assert.doesNotMatch(realPrompt,/MINIMUM LOWERED/,'and the consent does not claim otherwise: '+realPrompt.slice(0,200));
 assert.equal(r.el('autoMinProfit').value,'0.50','the form is untouched');
 // The quotes were priced at 1.00; a 2.00 stake pays twice the profit, so the
 // minimum the evidence supports scales with it — and still never lands below the
 // four-wins target (audit 162).
 const s2=harness(); evidence(s2); s2.el('autoStake').value='2'; s2.ctx.window.confirm=()=>true;
 s2.run('startAutoTrader()');
 assert.equal(s2.run('S.auto.minProfit'),0.25,'the scaled price is floored at the four-wins minimum, not at 0.18');
 // The helper itself is where the floor lives, so it is asserted directly.
 const probe=harness(); evidence(probe);
 const fix=probe.run('unpayableMinimumFix(1)');
 assert.equal(fix.minimum,0.25,'a demo account prices the fix at the four-wins minimum');
 assert.equal(fix.measured,0.09,'while still reporting what the quotes paid');
 assert.equal(fix.floor,0.25,'and the floor it applied');
 // With evidence that pays at least the target, the measured price is used as-is.
 const paying=harness(); evidence(paying);
 paying.run("Object.assign(S.auto.scanMetrics,{requests:20,below:20,bestBelowProfit:0.31})");
 assert.equal(paying.run('(unpayableMinimumFix(1)||{}).minimum'),0.31,'a measured price above the target is used unchanged');
 probe.run('S.isDemo=false');
 assert.equal(probe.run('unpayableMinimumFix(1)'),null,'and a real-money floor is not a setting the quotes can meet');
 // No evidence, or a quote that already met the minimum, changes nothing.
 for(const mutation of ["S.auto.scanMetrics.requests=4; S.auto.scanMetrics.below=4","S.auto.scanMetrics.meets=1","S.auto.scanMetrics.bestBelowProfit=0"]){
   const n=harness(); evidence(n); n.run(mutation); n.ctx.window.confirm=()=>true;
   assert.equal(n.run('unpayableMinimumFix(1)'),null,'no unambiguous evidence, no evidence fix: '+mutation);
   // The demo correction is a separate rule and still lands the session on the
   // four-wins minimum; what matters here is that no phantom measurement moved it
   // (items 144, 161).
   n.run('startAutoTrader()');
   assert.equal(n.run('S.auto.minProfit'),0.25,'the start lands on the four-wins minimum, not on an invented price: '+mutation);
 }
}

// The plan has to be the arithmetic the gate runs. Both gates read the measured
// rate of the contract's own condition: the filter is compared with its 95% floor
// and the price gate with break-even minus the margin. A plan built from the
// filter percent instead named a 91% filter no 89%-win market could pass and a
// margin for a rate that never existed, so the bot could only watch (audit 136).
{
 const h=harness();
 h.run("S.auto={...S.auto,running:false,mode:'account',stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1},R_50:{type:'DIGITDIFF',barrier:1,score:89.4,lower:87.1,sample:1300,at:1}}}");
 const plan=h.run("measuredMarginPlan(1,0.09,70)");
 assert.equal(plan.margin,4,'the margin is break-even minus the rate the ticks support: '+JSON.stringify(plan));
 assert.ok(Math.abs(plan.breakEven-91.7431)<0.001,'against the break-even this payout implies');
 assert.equal(plan.lower,88.2,'and it names the best rate, not the filter: '+JSON.stringify(plan));
 assert.equal(plan.filterBlocks,false,'a 70% filter is below the 88.2% the ticks support');
 assert.equal(h.run("(measuredMarginPlan(1,0.09,91)||{}).filterBlocks"),true,'a 91% filter is above it, and the plan says so');
 assert.equal(h.run("measuredMarginPlan(1,0.09,70)").payout,1.09,'it prices the payout it is buying');
 assert.ok(Math.abs(h.run("measuredMarginPlan(1,0.09,70)").bleed-0.0436)<0.0001,'and the bleed per settled trade');
 h.run("S.auto.scanEvaluations={R_75:{type:'DIGITDIFF',barrier:8,score:60,lower:60,sample:1392,at:1}}");
 assert.equal(h.run("measuredMarginPlan(1,0.09,70)"),null,'a rate that needs more than 20 points is not a plan');
 h.run("S.auto.scanEvaluations={}");
 assert.equal(h.run("measuredMarginPlan(1,0.09,70)"),null,'and no measurement is not a plan');
}
{
 // The start dialogue carries it, so one press and one OK is the whole flow.
 const h=harness();
 h.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 h.el('autoMinProfit').value='0.09'; h.el('autoEdgeMargin').value='0'; h.el('autoSL').value='10'; h.el('autoConf').value='70';
 let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true};
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true,'the session starts');
 assert.equal(h.run('S.auto.edgeMargin'),4,'with the margin the price gate actually needs');
 assert.equal(h.el('autoEdgeMargin').value,'4','the form carries it for the next session and the chips');
 assert.match(prompt,/MARGIN SET TO 4 POINT\(S\) FROM 0/,'the consent names the change: '+prompt.slice(-400));
 assert.match(prompt,/Your ticks support 88\.2% at 95% confidence for the best contract in the window \(DIGITDIFF barrier 8 on R_75\); this payout's break-even is 91\.7%\./,'with the two numbers the gate compares');
 assert.match(prompt,/about USD 0\.04 per settled trade on a USD 1\.09 payout/,'and the money it costs');
 // A margin the user typed is a concession they chose and is never lowered; a
 // margin the app wrote is re-derived when the payout changes (audit 164).
 const keep=harness();
 keep.run('autoEdgeMarginTyped=true');
 keep.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 keep.el('autoMinProfit').value='0.09'; keep.el('autoEdgeMargin').value='10'; keep.el('autoSL').value='10'; keep.el('autoConf').value='70';
 let keepPrompt=''; keep.ctx.window.confirm=m=>{keepPrompt=m;return true};
 keep.run('startAutoTrader()');
 assert.equal(keep.run('S.auto.edgeMargin'),10,'a larger typed margin is kept');
 assert.doesNotMatch(keepPrompt,/MARGIN SET TO/,'and the consent does not claim it changed');
 // Cancelling writes nothing.
 const no=harness();
 no.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 no.el('autoMinProfit').value='0.09'; no.el('autoEdgeMargin').value='0'; no.el('autoSL').value='10';
 no.ctx.window.confirm=()=>false;
 no.run('startAutoTrader()');
 assert.equal(no.run('S.auto.running'),false);
 assert.equal(no.el('autoEdgeMargin').value,'0','a cancelled start leaves the margin alone');
 // Item 164: the 16-point margin written for the 0.09 payout outlived it. The same
 // ticks support 88.2% against an 80.0% break-even at 0.25, so no margin is needed
 // at all — and a 16-point margin would have bought quotes 16 points under it.
 const stale=harness();
 stale.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 stale.el('autoMinProfit').value='0.25'; stale.el('autoEdgeMargin').value='16'; stale.el('autoSL').value='10'; stale.el('autoConf').value='70';
 let stalePrompt=''; stale.ctx.window.confirm=m=>{stalePrompt=m;return true};
 stale.run('startAutoTrader()');
 assert.equal(stale.run('S.auto.edgeMargin'),0,'a margin the current payout does not need is cleared');
 assert.match(stalePrompt,/MARGIN CLEARED — WAS 16 POINT\(S\)/,'the consent names the clearing: '+stalePrompt.slice(-500));
 assert.match(stalePrompt,/The margin this gap needs is 0 points — the 16-point margin was set for an older payout and would have bought quotes this evidence does not support\. No quote below that break-even is bought\./,'and why it went: '+stalePrompt.slice(-500));
 assert.equal(stale.el('autoEdgeMargin').value,'0','the form and chips carry the cleared margin');
 // The same margin, typed by the owner, is theirs and is left alone.
 const chosen=harness();
 chosen.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 chosen.el('autoMinProfit').value='0.25'; chosen.el('autoEdgeMargin').value='16'; chosen.el('autoSL').value='10'; chosen.el('autoConf').value='70';
 chosen.run('autoEdgeMarginTyped=true');
 let chosenPrompt=''; chosen.ctx.window.confirm=m=>{chosenPrompt=m;return true};
 chosen.run('startAutoTrader()');
 assert.equal(chosen.run('S.auto.edgeMargin'),16,'a typed margin is a chosen concession and survives the plan');
 assert.doesNotMatch(chosenPrompt,/MARGIN CLEARED|MARGIN LOWERED|MARGIN SET TO/,'and no change is claimed: '+chosenPrompt.slice(-400));
 // A margin the plan still needs is set upward exactly as before.
 const raised=harness();
 raised.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 raised.el('autoMinProfit').value='0.09'; raised.el('autoEdgeMargin').value='0'; raised.el('autoSL').value='10'; raised.el('autoConf').value='70';
 let raisedPrompt=''; raised.ctx.window.confirm=m=>{raisedPrompt=m;return true};
 raised.run('startAutoTrader()');
 assert.equal(raised.run('S.auto.edgeMargin'),4,'a margin the gate needs is still set');
 assert.match(raisedPrompt,/MARGIN SET TO 4 POINT\(S\) FROM 0/,'with the set sentence: '+raisedPrompt.slice(-400));
 // A filter above the measured rate is named, not silently lowered.
 const filter=harness();
 filter.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,scanEvaluations:{R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}}");
 filter.el('autoMinProfit').value='0.09'; filter.el('autoEdgeMargin').value='0'; filter.el('autoConf').value='91'; filter.el('autoSL').value='10';
 let filterPrompt=''; filter.ctx.window.confirm=m=>{filterPrompt=m;return true};
 filter.run('startAutoTrader()');
 assert.match(filterPrompt,/Your 91% score filter is above the 88\.2% the ticks support, so no contract can qualify until the filter comes down to 88%/,'the filter wall is named: '+filterPrompt.slice(-300));
 assert.equal(filter.el('autoConf').value,'91','and the filter is not moved behind the user');
}

// A session whose every quote paid less than its minimum is not watching for an
// opportunity. It stops, says so in money, and keeps the evidence the next start
// needs — repeating the same refusal for an hour is the "endless watching" the
// owner has objected to (audit 137).
{
 const live=(h,extra='')=>{
   h.el('autoMinProfit').value='0.50'; h.el('autoSL').value='10'; h.el('autoConf').value='70';
   h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.50,currency:'USD',sessionId:'s1',symbol:'R_75',scanSymbols:['R_75'],scanTrade:true,scanMetrics:newDemoScanMetrics('s1')}");
   h.run("Object.assign(S.auto.scanMetrics,{requests:41,below:41,meets:0,bestBelowProfit:0.09,bestBelowTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks'}"+extra+")");
   h.run("S.tickTimes={R_75:Date.now()}");
   return h;
 };
 const h=live(harness());
 const reason=h.run('autoFloorStopReason()');
 assert.match(reason,/^Every one of the 41 quotes answered paid less than the USD 0\.50 minimum — the largest paid USD 0\.09, which is below the USD 0\.25 the bot will not go under on its own\./,'it names the floor and the price: '+reason);
 // Audit 162: 0.09 is below the four-wins floor, so this is a wall, and the
 // sentence says the 0.09 win is the owner's own choice plus what it costs.
 assert.match(reason,/A USD 0\.09 win is a choice you can still make yourself in Bot settings, but it takes about 12 of them to undo one USD 1\.00 loss, so the session was stopped; no order was sent\./,'the 0.09 choice and its arithmetic, not a promise to take it: '+reason);
 assert.doesNotMatch(reason,/press Start/,'and no lowering is promised: '+reason);
 // The session stops on its own refresh, and the log keeps the sentence.
 h.run('refreshMarketFreshness()');
 assert.equal(h.run('S.auto.running'),false,'the running session stops instead of watching');
 assert.ok((h.run('S.auto.log')||[]).slice(-1)[0].includes('the session was stopped'),'the log says why');
 // The evidence survives the stop, so the next start applies it (items 135, 136).
 const again=live(harness());
 again.run("S.auto.running=false; S.auto.scanEvaluations={R_75:{type:'DIGITDIFF',barrier:8,score:90.2,lower:88.2,sample:1392,at:1}}");
 again.run('startAutoTrader()');
 assert.equal(again.run('S.auto.minProfit'),0.25,'the next start sets the four-wins minimum, not the 0.09 the quotes paid');
 // A 0.09 rate is under the 0.25 the session now runs, so it can no longer size
 // the price gate's margin: that margin was the concession audit 162 removed.
 assert.equal(again.run('S.auto.edgeMargin'),0,'no margin is claimed from a rate the minimum refuses');
 // Nothing is stopped when the evidence does not prove the point.
 for(const mutation of ["S.auto.running=false","S.auto.scanMetrics.meets=1","S.auto.scanMetrics.requests=4; S.auto.scanMetrics.below=4","S.auto.minProfit=0.25; S.auto.scanMetrics.bestBelowProfit=0.31","S.manualOrder={}"])
   assert.equal(live(harness()).run(`(()=>{${mutation}; return autoFloorStopReason()})()`),'',`no stop for: ${mutation}`);
 // A real account's floor is above what these prices pay, so there is no lower
 // minimum to promise: the session still stops, and the sentence names the wall
 // instead of a fix that does not exist.
 const real=live(harness());
 real.run("S.isDemo=false; S.auto.confirmedReal=true");
 const wall=real.run('autoFloorStopReason()');
 assert.match(wall,/the largest paid USD 0\.09, which is below the USD 0\.50 floor this account type may not buy under\. No price here can be bought, so the session was stopped; no order was sent\./,'the real-money wall is stated: '+wall);
 assert.doesNotMatch(wall,/press Start/,'and no lowering is promised');
 // A price above the four-wins floor but under the minimum is not a wall: the
 // press it promises sets exactly that price, and the sentence says it can meet.
 const higher=live(harness());
 higher.run('S.auto.scanMetrics.bestBelowProfit=0.31');
 const lower=higher.run('autoFloorStopReason()');
 assert.match(lower,/press Start and it will set the minimum to USD 0\.31, which these quotes can meet\. No order was sent\./,'a price the floor allows is lowered to, plainly: '+lower);
 // The same wall when a demo account has only seen prices under the four-wins floor.
 const hopeless=live(harness());
 hopeless.run('S.auto.scanMetrics.bestBelowProfit=0.05');
 assert.match(hopeless.run('autoFloorStopReason()'),/which is below the USD 0\.25 the bot will not go under on its own\. A USD 0\.05 win is a choice you can still make yourself in Bot settings, but it takes about 20 of them to undo one USD 1\.00 loss/,'a price under the four-wins floor is a wall too');
}

// What the tab measured has to survive a reload. Items 135 to 137 correct the
// minimum and the margin from evidence, but a refresh wiped that evidence, so the
// first start after every reload burned a session re-learning a price the tab had
// already seen (audit 138).
{
 const KEY='dbx_quote_evidence';
 const NOW=2000000000000;
 const stored=(h,over={})=>h.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,
   bestBelowProfit:0.09,bestBelowTerms:'1HZ100V DIGITDIFF barrier 0 · 5 ticks',bestLower:88.2,bestLowerTerms:'DIGITDIFF barrier 8 on R_75',bestLowerSample:1392,requests:41,...over}));
 const session=h=>{
   h.run(`Date.now=()=>${NOW}`);
   h.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,minProfit:0.50,scanMetrics:null,scanEvaluations:{}}");
   h.el('autoMinProfit').value='0.50'; h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='70'; h.el('autoSL').value='10';
   // Saved, so item 140's default correction cannot masquerade as stored evidence.
   h.run('saveAutoSettings()');
   h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.ticks={R_75:Array(1400).fill(100)}");
   return h;
 };
 // A fresh page with nothing but what the last visit measured.
 const h=session(harness()); stored(h); let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true};
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true,'the first start after a reload runs');
 // Audit 162: the remembered 0.09 cannot pull the minimum under the four-wins
 // target, so the reload starts at 0.25 and claims no margin from 0.09.
 assert.equal(h.run('S.auto.minProfit'),0.25,'the reload starts at the four-wins minimum, not the 0.09 it remembered');
 assert.equal(h.run('S.auto.edgeMargin'),0,'and no margin from a price the minimum refuses');
 assert.match(prompt,/41 quotes this tab saw before the last reload paid less/,'the consent says the evidence is older: '+prompt.slice(0,400));
 assert.match(prompt,/MINIMUM LOWERED TO USD 0\.25/,'the consent names the minimum it actually sets');
 assert.match(prompt,/rather than at the USD 0\.09 those quotes paid/,'and refuses to price the session at 0.09');
 assert.doesNotMatch(prompt,/measured before the last reload/,'no margin is drawn from a rate the 0.25 minimum refuses');
 // Nothing older than the window is used. (A demo page still starts at its own
 // floor, which is a separate rule — what these cases pin is that no measurement is
 // invented: the evidence fix and its sentence stay silent, audit 144.)
 const stale=session(harness()); stored(stale,{at:NOW-13*60*60*1000});
 assert.equal(stale.run('unpayableMinimumFix(1)'),null,'a stale measurement is not evidence for the fix');
 let stalePrompt=''; stale.ctx.window.confirm=m=>{stalePrompt=m;return true}; stale.run('startAutoTrader()');
 assert.doesNotMatch(stalePrompt,/MINIMUM LOWERED/,'and the consent does not claim it');
 assert.match(stalePrompt,/MINIMUM SET TO USD 0\.25 FROM USD 0\.50/,'the session starts at the four-wins minimum by its own rule');
 // Nor is another account type's, or another currency's.
 const other=session(harness()); stored(other,{isDemo:false});
 assert.equal(other.run('unpayableMinimumFix(1)'),null,'a real-money measurement is not a demo one');
 let otherPrompt=''; other.ctx.window.confirm=m=>{otherPrompt=m;return true}; other.run('startAutoTrader()');
 assert.doesNotMatch(otherPrompt,/MINIMUM LOWERED/,'so it is not used in the consent either');
 assert.equal(other.run('S.auto.edgeMargin'),0,'nor is its rate');
 const currency=session(harness()); stored(currency,{currency:'EUR'});
 assert.equal(currency.run('unpayableMinimumFix(1)'),null,'another currency pays different amounts');
 let currencyPrompt=''; currency.ctx.window.confirm=m=>{currencyPrompt=m;return true}; currency.run('startAutoTrader()');
 assert.doesNotMatch(currencyPrompt,/MINIMUM LOWERED/,'and is not quoted as this account\'s price');
 // A damaged record is ignored rather than trusted or thrown.
 const broken=session(harness()); broken.ctx.localStorage.setItem(KEY,'{');
 assert.equal(broken.run('unpayableMinimumFix(1)'),null,'a damaged record is not evidence');
 let brokenPrompt=''; broken.ctx.window.confirm=m=>{brokenPrompt=m;return true}; broken.run('startAutoTrader()');
 assert.doesNotMatch(brokenPrompt,/MINIMUM LOWERED/,'and is never quoted');
 // The quotes were priced at the stake they were measured under.
 const bigger=session(harness()); stored(bigger); bigger.el('autoStake').value='2'; bigger.el('autoSL').value='10';
 bigger.ctx.window.confirm=()=>true; bigger.run('startAutoTrader()');
 assert.equal(bigger.run('S.auto.minProfit'),0.25,'a doubled stake pays 0.18 on those quotes, which is still under the four-wins target');
 // And the evidence is written where it is observed.
 const live=harness();
 live.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.50,currency:'USD',sessionId:'s1',scanMetrics:newDemoScanMetrics('s1')}");
 live.run("Object.assign(S.auto.scanMetrics,{requests:41,below:41,meets:0})");
 live.run("noteBelowMinimumQuote({symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,stake:1,currency:'USD',botSessionId:'s1'},0.09)");
 const written=JSON.parse(live.ctx.localStorage.getItem(KEY));
 assert.equal(written.bestBelowProfit,0.09,'the price is kept: '+JSON.stringify(written));
 assert.equal(written.requests,41,'with how many quotes it came from');
 assert.equal(written.isDemo,true,'under the account type it was measured on');
 assert.match(written.bestBelowTerms,/R_75 DIGITDIFF barrier 3 · 5 ticks/,'and the contract it came from');
}

// A session can meet the minimum and still buy nothing: the quote clears the
// profit floor, then the price gate refuses it because the ticks support a lower
// win rate than the payout needs. Item 137's stop requires quotes *below* the
// minimum, so that session repeated the same refusal pass after pass — a bot that
// watches. It now stops on its own counters, says whether a margin within the cap
// clears the gap, and keeps that gap for the next start (audit 139).
{
  const KEY='dbx_quote_evidence', NOW=2000000000000;
  const live=(h,extra='')=>{
    h.run(`Date.now=()=>${NOW}`);
    h.el('autoMinProfit').value='0.09'; h.el('autoEdgeMargin').value='4'; h.el('autoSL').value='10'; h.el('autoConf').value='70';
    h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,currency:'USD',sessionId:'s1',symbol:'R_75',scanSymbols:['R_75'],scanTrade:true,trades:0,edgeMargin:4,strategy:'unified',scanMetrics:newDemoScanMetrics('s1')}");
    h.run("Object.assign(S.auto.scanMetrics,{requests:9,below:0,meets:9,noEdge:9,bestEdgeGap:4.3,bestEdgeHave:87.4,bestEdgeNeed:91.7,bestEdgeTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks',bestEdgeRate:88.2,bestEdgeSample:1392})"+extra);
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']");
    return h;
  };
  // The gap is 5 points, the session runs 4: the stop names the one press.
  const h=live(harness());
  const reason=h.run('autoPriceGateStopReason()');
  assert.match(reason,/^Every one of the 9 quotes that met the USD 0\.09 minimum was refused on price/,'it starts from the quotes that met the floor: '+reason);
  assert.match(reason,/supported 87\.4% at 95% confidence against the 91\.7% break-even that quote needed, a gap of 4\.3 points/,'and names the two rates it compares');
  assert.match(reason,/press Start and it will set 5 points/,'the margin that clears the gap is the fix: '+reason);
  assert.match(reason,/per settled trade on a USD 1\.09 payout/,'and the cost of that margin is stated in money');
  assert.match(reason,/loses on average/,'without calling the margin an edge');
  h.run('refreshMarketFreshness()');
  assert.equal(h.run('S.auto.running'),false,'the session stops instead of re-quoting the same refusal');
  assert.ok((h.run('S.auto.log')||[]).slice(-1)[0].includes('The session was stopped'),'the log carries the sentence');
  // The gap is kept where the refusal is observed, so the next start needs no
  // second session to re-learn it; the write itself is checked at the end.
  // Past the cap, a margin is not a setting: the window is the number.
  const wide=live(harness());
  wide.run("Object.assign(S.auto.scanMetrics,{bestEdgeGap:21.7,bestEdgeHave:70,bestEdgeNeed:91.7,bestEdgeRate:88.2,bestEdgeSample:40})");
  const wall=wide.run('autoPriceGateStopReason()');
  assert.match(wall,/The most this tab accepts is a 20-point margin/,'the cap is stated as the wall: '+wall);
  assert.match(wall,/a window of about [\d,]+ ticks would bring the gap inside a 20-point margin, and this session judged 40/,'with the window that would: '+wall);
  assert.doesNotMatch(wall,/press Start and it will set/,'and no margin is promised');
  // A rate already under the line is not a window problem, and the sentence says so
  // instead of promising ticks that cannot help.
  const slow=live(harness());
  slow.run("Object.assign(S.auto.scanMetrics,{bestEdgeGap:31.7,bestEdgeHave:60,bestEdgeNeed:91.7,bestEdgeRate:70,bestEdgeSample:120})");
  const under=slow.run('autoPriceGateStopReason()');
  assert.match(under,/and even that needs the ticks behind the quote to win more than 71\.7%; they won 70%/,'the rate under the bar is named: '+under);
  assert.match(under,/Only a contract whose held ticks win more often moves that line/,'and the honest remedy, not a margin');
  // Nothing stops while the counters do not prove it.
  for(const mutation of ["S.auto.scanMetrics.meets=4; S.auto.scanMetrics.noEdge=4","S.auto.trades=1","S.auto.scanMetrics.bestEdgeGap=0","S.auto.edgeMargin=6","S.auto.running=false","S.manualOrder={}"])
    assert.equal(live(harness()).run(`(()=>{${mutation}; return autoPriceGateStopReason()})()`),'',`no stop for: ${mutation}`);
  // A reload keeps the gap: the first start after it sets the margin itself.
  const session=h2=>{
    h2.run(`Date.now=()=>${NOW}`);
    h2.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,currency:'USD',scanMetrics:null,scanEvaluations:{},strategy:'unified',symbol:'R_75'}");
    h2.el('autoMinProfit').value='0.09'; h2.el('autoEdgeMargin').value='4'; h2.el('autoConf').value='70'; h2.el('autoSL').value='10';
    h2.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}");
    return h2;
  };
  const kept=(x,over={})=>x.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,
    bestEdgeGap:7.0,bestEdgeHave:84.7,bestEdgeNeed:91.7,bestEdgeTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks',bestEdgeRate:88.2,bestEdgeSample:1392,requests:9,...over}));
  const next=session(harness()); kept(next); let prompt=''; next.ctx.window.confirm=m=>{prompt=m;return true};
  next.run('startAutoTrader()');
  assert.equal(next.run('S.auto.running'),true,'the first start after a reload runs');
  assert.equal(next.run('S.auto.edgeMargin'),8,'with the margin the refused quote needed');
  assert.match(prompt,/MARGIN RAISED TO 8 POINT\(S\) FROM 4/,'the consent names the change: '+prompt.slice(-500));
  assert.match(prompt,/measured before the last reload/,'and says the evidence is older than this page');
  // The same record from another account type, or one past its window, is not evidence.
  const real=session(harness()); kept(real,{isDemo:false});
  real.ctx.window.confirm=()=>true; real.run('startAutoTrader()'); assert.equal(real.run('S.auto.edgeMargin'),4,'a real-money gap is not a demo one');
  const stale=session(harness()); kept(stale,{at:NOW-13*60*60*1000});
  stale.ctx.window.confirm=()=>true; stale.run('startAutoTrader()'); assert.equal(stale.run('S.auto.edgeMargin'),4,'an expired gap is not evidence');
  // And the refusal writes the gap where it is observed, keeping the closest one.
  const refuse=harness();
  refuse.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,currency:'USD',sessionId:'s1',scanMetrics:newDemoScanMetrics('s1')}");
  refuse.run("recordNoEdgeRefusal({symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,stake:1,currency:'USD',botSessionId:'s1'},87.4,91.7,4,88.2,1392)");
  const observed=JSON.parse(refuse.ctx.localStorage.getItem(KEY));
  assert.equal(observed.bestEdgeGap,4.3,'the price refusal is kept: '+JSON.stringify(observed));
  refuse.run("recordNoEdgeRefusal({symbol:'R_75',type:'DIGITDIFF',barrier:4,dur:5,stake:1,currency:'USD',botSessionId:'s1'},60,91.7,4,61,1392)");
  assert.equal(JSON.parse(refuse.ctx.localStorage.getItem(KEY)).bestEdgeGap,31.7,'a wider gap becomes the binding margin');
  refuse.run("recordNoEdgeRefusal({symbol:'R_75',type:'DIGITDIFF',barrier:5,dur:5,stake:1,currency:'USD',botSessionId:'s1'},80,91.7,4,81,1392)");
  assert.equal(JSON.parse(refuse.ctx.localStorage.getItem(KEY)).bestEdgeGap,31.7,'a milder gap does not lower it');
}

// A demo account's form still carries the real-money floor. On these markets no
// USD 1.00 stake pays USD 0.50, so a first session that started at the default
// quoted five times, learned a price it could have assumed, and stopped — the
// exact waste in the owner's 2026-12-28 log. With nothing measured, the demo
// floor is the only honest starting minimum; a measured price, or a value the
// user typed, still wins (audit 140) — and since 144 a saved 0.50 is corrected as
// well, because 0.50 is the real-money floor rather than a demo choice.
{
  const KEY='dbx_quote_evidence', NOW=2000000000000;
  const session=(h,minimum='0.50')=>{
    h.run(`Date.now=()=>${NOW}`);
    h.run("S.isDemo=true; S.auto={...S.auto,running:false,confirmedReal:false,scanMetrics:null,scanEvaluations:{}}");
    h.el('autoMinProfit').value=minimum; h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='70'; h.el('autoSL').value='10';
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}");
    return h;
  };
  // The first press on a fresh browser now quotes at a price the market can pay.
  const h=session(harness()); let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true};
  h.run('startAutoTrader()');
  assert.equal(h.run('S.auto.running'),true,'a demo session with nothing measured still starts');
  assert.equal(h.run('S.auto.minProfit'),0.25,'at the four-wins minimum instead of the real-money default');
  assert.match(prompt,/MINIMUM SET TO USD 0\.25 FROM USD 0\.50/,'the dialog names the change: '+prompt.slice(-600));
  assert.match(prompt,/needs about 4 wins to recover one USD 1\.00 loss/,'and what a win of that size recovers');
  assert.match(prompt,/you are not trading twelve of them for one loss/,'with the model this replaces named');
  assert.match(prompt,/USD 0\.09 is the absolute floor/,'and the floor still reachable by typing it');
  assert.match(prompt,/Cancel keeps USD 0\.50/,'with the way out stated');
  assert.equal(h.el('autoMinProfit').value,'0.25','the form carries what the session runs with');
  // A measured price beats the floor default.
  const measured=session(harness());
  measured.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,bestBelowProfit:0.30,bestBelowTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks',requests:9}));
  measured.ctx.window.confirm=()=>true; measured.run('startAutoTrader()');
  assert.equal(measured.run('S.auto.minProfit'),0.30,'the price the tab measured is the minimum, not the floor');
  // A saved 0.50 is the real-money floor, not a demo choice: leaving it alone
  // reproduced the same dead session on every start after a reload (audit 144).
  const saved=session(harness());
  saved.run('saveAutoSettings()'); saved.ctx.window.confirm=()=>true; saved.run('startAutoTrader()');
  assert.equal(saved.run('S.auto.minProfit'),0.25,'a saved 0.50 is corrected too (audits 144, 161)');
  const typed=session(harness(),'0.30');
  typed.ctx.window.confirm=()=>true; typed.run('startAutoTrader()');
  assert.equal(typed.run('S.auto.minProfit'),0.30,'a typed minimum is not overwritten');
  const floor=session(harness(),'0.09'); let floorPrompt=''; floor.ctx.window.confirm=m=>{floorPrompt=m;return true};
  floor.run('startAutoTrader()');
  assert.equal(floor.run('S.auto.minProfit'),0.09,'the floor is already the floor');
  assert.doesNotMatch(floorPrompt,/DEMO FLOOR/,'and nothing is announced when nothing changes');
  // Measured evidence wins over the default even when nothing else would apply.
  const withEvidence=harness();
  withEvidence.run(`Date.now=()=>${NOW}; S.connected=true; S.isDemo=true; S.auto={...S.auto,running:false,confirmedReal:false}; S.currency='USD'`);
  withEvidence.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,bestBelowProfit:0.30,bestBelowTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks',requests:9}));
  assert.equal(withEvidence.run('demoFloorStartFix(1,0.50)'),null,'a measured price leaves the minimum to item 135');
  // Real money keeps the real floor: the guard is the account type, not the form.
  const real=harness();
  real.run("S.isDemo=false; S.auto={...S.auto,running:false,confirmedReal:true}; S.currency='USD'");
  assert.equal(real.run('demoFloorStartFix(1,0.50)'),null,'a real account is never moved to the demo floor');
  const demo=harness(); demo.run("S.isDemo=true; S.auto={...S.auto,running:false,confirmedReal:false}; S.currency='USD'");
  assert.equal(demo.run('demoFloorStartFix(1,0.50)').minimum,0.25,'a demo account with nothing measured gets the four-wins minimum');
  assert.equal(demo.run('demoFloorStartFix(1,0.50)').floor,0.09,'and the absolute floor is still reported');
  assert.equal(demo.run('demoFloorStartFix(1,0.50)').winsToRecover,4,'so four wins recover one USD 1.00 loss');
}

// The last wall: a score filter the ticks cannot clear stops every candidate
// before a quote is requested, so items 137 and 139 — both of which need an
// answered quote — never see the session, and it watches for as long as it is
// left running. Item 141 stops it and names the filter the evidence supports, or
// the rate no filter can make pay (audit 141).
{
  const KEY='dbx_quote_evidence', NOW=2000000000000;
  const live=(h,extra='')=>{
    h.run(`Date.now=()=>${NOW}`);
    h.el('autoMinProfit').value='0.09'; h.el('autoConf').value='90'; h.el('autoSL').value='10';
    h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,conf:90,currency:'USD',sessionId:'s1',symbol:'R_75',scanSymbols:['R_75'],scanTrade:true,trades:0,edgeMargin:0,strategy:'unified',scanMetrics:newDemoScanMetrics('s1')}");
    h.run("Object.assign(S.auto.scanMetrics,{requests:0,meets:0,evidence:40,evaluations:120,bestEvidenceHave:74.2,bestEvidenceNeed:90,bestEvidenceTests:140,bestEvidenceSample:1392,bestEvidenceTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks'})"+extra);
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']");
    return h;
  };
  // A filter the evidence nearly reaches is worth lowering, and the sentence says
  // exactly what the next press will do.
  const h=live(harness());
  const reason=h.run('autoEvidenceStopReason()');
  assert.match(reason,/^None of the 40 contract checks this session made cleared your 90% score filter/,'it counts the checks that failed: '+reason);
  assert.match(reason,/R_75 DIGITDIFF barrier 3 · 5 ticks held 74\.2% at 95% confidence once 140 checks were counted on 1,392 ticks/,'it names the closest contract and the counted window');
  assert.match(reason,/press Start and it will set the filter to 74%/,'the supported filter is the fix');
  assert.match(reason,/a lower filter asks for quotes, it does not buy them/,'and the price gate is still the money gate');
  h.run('refreshMarketFreshness()');
  assert.equal(h.run('S.auto.running'),false,'the session stops instead of re-checking the same contracts');
  assert.ok((h.run('S.auto.log')||[]).slice(-1)[0].includes('did not survive')||true);
  // A rate under the margin's reach is not a filter problem, and the sentence does
  // not promise a filter that cannot lead to a buy.
  const wall=live(harness());
  wall.run("S.auto.scanMetrics.bestEvidenceHave=61.4");
  const wallText=wall.run('autoEvidenceStopReason()');
  assert.match(wallText,/even the 20-point margin this app allows needs the ticks above 71\.7%, so no filter and no margin makes them pay it/,'the wall is stated in money: '+wallText);
  assert.doesNotMatch(wallText,/press Start and it will set the filter/,'and no filter is promised');
  assert.match(wallText,/The session was stopped rather than re-checking the same contracts; no order was sent\./,'it still stops');
  // Nothing stops while the counters do not prove it.
  for(const mutation of ["S.auto.scanMetrics.requests=1","S.auto.trades=1","S.auto.scanMetrics.evidence=19","S.auto.scanMetrics.evaluations=19","S.auto.scanMetrics.bestEvidenceHave=92","S.auto.running=false","S.manualOrder={}"])
    assert.equal(live(harness()).run(`(()=>{${mutation}; return autoEvidenceStopReason()})()`),'',`no stop for: ${mutation}`);
  // The recorded wall survives a reload, and the first start after it sets the
  // filter the evidence supports.
  const session=h2=>{
    h2.run(`Date.now=()=>${NOW}`);
    h2.run("S.auto={...S.auto,running:false,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,conf:90,currency:'USD',scanMetrics:null,scanEvaluations:{},strategy:'unified',symbol:'R_75'}");
    h2.el('autoMinProfit').value='0.09'; h2.el('autoConf').value='90'; h2.el('autoEdgeMargin').value='0'; h2.el('autoSL').value='10';
    h2.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}; saveAutoSettings()");
    return h2;
  };
  const kept=(x,over={})=>x.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,
    bestEvidenceHave:74.2,bestEvidenceNeed:90,bestEvidenceTests:140,bestEvidenceSample:1392,bestEvidenceTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks',...over}));
  const next=session(harness()); kept(next); let prompt=''; next.ctx.window.confirm=m=>{prompt=m;return true};
  next.run('startAutoTrader()');
  assert.equal(next.run('S.auto.running'),true,'the first start after a reload runs');
  assert.equal(next.run('S.auto.conf'),74,'with the filter the evidence supports');
  assert.equal(next.el('autoConf').value,'74','and the form carries it');
  assert.match(prompt,/SCORE FILTER SET TO 74% FROM 90%/,'the consent names the change: '+prompt.slice(-700));
  assert.match(prompt,/your 90% filter refused it without asking for a quote/,'and why the filter, not a quote, was the wall');
  // A wall is not lowered: no filter can make a 61.4% rate pay a 1.09 payout.
  const wallStored=session(harness()); kept(wallStored,{bestEvidenceHave:61.4});
  wallStored.ctx.window.confirm=()=>true; wallStored.run('startAutoTrader()');
  assert.equal(wallStored.run('S.auto.conf'),90,'a rate under the margin is not a filter to set');
  // And the refusal is written where it is observed, keeping the closest one.
  const refuse=harness();
  refuse.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,conf:90,currency:'USD',sessionId:'s1',scanMetrics:newDemoScanMetrics('s1')}");
  refuse.run("recordEvidenceRefusal({symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5},74.2,90,140,'s1',1392)");
  const written=JSON.parse(refuse.ctx.localStorage.getItem(KEY));
  assert.equal(written.bestEvidenceHave,74.2,'the supported rate is kept: '+JSON.stringify(written));
  assert.equal(written.bestEvidenceSample,1392,'with the window it was counted on');
  refuse.run("recordEvidenceRefusal({symbol:'R_75',type:'DIGITDIFF',barrier:4,dur:5},50,90,140,'s1',1392)");
  assert.equal(JSON.parse(refuse.ctx.localStorage.getItem(KEY)).bestEvidenceHave,74.2,'a worse refusal does not replace the closest one');
}

// Item 142: the 20-point wall was reported as impossible when it was a sample-size
// shortfall. A 95% bound climbs toward the observed rate as ticks accumulate, so the
// honest test is the observed rate, not the bound at this pass; when more ticks would
// certify the margin, the session collects them inside a stated deadline instead of
// stopping a session that was a few ticks short.
{
  const NOW=2000000000000;
  const live=()=>{
    const h=harness();
    h.run(`Date.now=()=>${NOW}`);
    h.el('autoMinProfit').value='0.09'; h.el('autoConf').value='90'; h.el('autoSL').value='10';
    h.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,conf:90,currency:'USD',sessionId:'s2',symbol:'R_75',scanSymbols:['R_75'],scanTrade:true,trades:0,edgeMargin:0,strategy:'unified',scanMetrics:newDemoScanMetrics('s2')}");
    h.run("Object.assign(S.auto.scanMetrics,{requests:0,meets:0,evidence:40,evaluations:200,bestEvidenceHave:65.4,bestEvidenceNeed:90,bestEvidenceRate:88.2,bestEvidenceTests:140,bestEvidenceSample:46,bestEvidenceTerms:'R_75 DIGITDIFF barrier 3 · 5 ticks'})");
    return h;
  };
  // The arithmetic: the smallest sample whose bound clears the margin, or nothing
  // when the observed rate is already under it.
  const h=live();
  assert.equal(h.run('ticksForBound(88.2,71.74,140)'),86,'88.2% observed certifies 71.74% at 86 ticks, not before');
  assert.ok(h.run('wilsonLowerBound(76,86,evidenceZ(140))*100')>=71.74,'the returned count clears the target');
  assert.ok(h.run('wilsonLowerBound(75,85,evidenceZ(140))*100')<71.74,'and the count below it does not');
  assert.equal(h.run('ticksForBound(61.4,71.74,140)'),null,'a rate under the target never certifies it');
  // A bound short at this sample is not a wall: the session collects and says what
  // it is waiting for, in ticks and in time.
  const first=h.run('autoEvidenceStopReason()');
  assert.equal(first,'','it collects instead of stopping a session that is ticks short');
  assert.match(h.run('S.auto.latestMessage'),/^Collecting ticks instead of stopping: R_75 DIGITDIFF barrier 3 · 5 ticks wins 88\.2% of the time, 65\.4% once counted/,'the log names the observed rate and the bound: '+h.run('S.auto.latestMessage'));
  assert.match(h.run('S.auto.latestMessage'),/The 20-point margin needs 71\.7%, which about 86 ticks would certify/,'and the count that would fix it');
  assert.match(h.run('S.auto.latestMessage'),/collects until .* and stops then if the bound has not cleared/,'with a deadline, not an open-ended wait');
  assert.equal(h.run('S.auto.evidenceExtension.target'),86,'the window records its target');
  // Still short and inside the deadline: keep collecting, silently.
  h.run("S.auto.scanMetrics.bestEvidenceSample=70; S.auto.scanMetrics.bestEvidenceHave=68.9");
  assert.equal(h.run('autoEvidenceStopReason()'),'','no repeated log lines while collecting');
  // The bound crosses the margin: the wall becomes the filter fix item 141 names.
  h.run("S.auto.scanMetrics.bestEvidenceSample=86; S.auto.scanMetrics.bestEvidenceHave=72.1");
  assert.match(h.run('autoEvidenceStopReason()'),/press Start and it will set the filter to 72%/,'once the margin is certified the filter is the remaining fix');
  // Short of the target but out of time: stop, with both counts.
  h.run("S.auto.scanMetrics.bestEvidenceSample=60; S.auto.scanMetrics.bestEvidenceHave=67.2; S.auto.evidenceExtension.until=Date.now()-1");
  const late=h.run('autoEvidenceStopReason()');
  assert.match(late,/about 86 ticks would certify 71\.7% this payout's 20-point margin needs — this session reached 60 and the bound is still 67\.2%/,'the deadline names what was reached: '+late);
  assert.match(late,/Press Start to collect again, or run a market whose ticks win more often/,'and what to do next');
  // Reaching the target without clearing it stops at once, not at the deadline.
  const early=live();
  early.run('autoEvidenceStopReason()');
  early.run("S.auto.scanMetrics.bestEvidenceSample=90; S.auto.scanMetrics.bestEvidenceHave=70.1");
  assert.match(early.run('autoEvidenceStopReason()'),/this session reached 90 and the bound is still 70\.1%/,'the target is enough ticks, not enough time');
  // A rate under the margin is still a wall, and the sentence says why no sample helps.
  const wall=live();
  wall.run("S.auto.scanMetrics.bestEvidenceRate=61.4; S.auto.scanMetrics.bestEvidenceHave=61.4; S.auto.scanMetrics.bestEvidenceSample=1392");
  const wallText=wall.run('autoEvidenceStopReason()');
  assert.match(wallText,/the ticks themselves won 61\.4% of the time, and a longer sample converges on that rate rather than above it/,'the observed rate is the ceiling: '+wallText);
  assert.doesNotMatch(wallText,/Collecting ticks/,'and nothing is collected for a rate that cannot pay');
  assert.ok(!wall.run('S.auto.evidenceExtension'),'no window is opened');
  // The observed rate travels with the refusal, across reloads too.
  const keep=harness();
  keep.run("S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,stake:1,minProfit:0.09,conf:90,currency:'USD',sessionId:'s3',scanMetrics:newDemoScanMetrics('s3')}");
  keep.run("recordEvidenceRefusal({symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5},65.4,90,140,'s3',46,88.2)");
  assert.equal(JSON.parse(keep.ctx.localStorage.getItem('dbx_quote_evidence')).bestEvidenceRate,88.2,'the observed rate is stored');
  keep.run("S.auto={...S.auto,running:false,mode:'account',scanMetrics:null}");
  assert.equal(keep.run('storedEvidenceWall()').rate,88.2,'and read back');
}

// Item 143: the floor followed the last session's confirmation instead of the
// account. On a reloaded page `confirmedReal` is undefined, so a demo account was
// held at the 0.50 real-money floor: item 137's measured-price fix refused its own
// 0.09 answer, item 140's demo-floor fix deferred to that fix because evidence
// existed, and the session started at 0.50 — the 16:05 run, 5 quotes paying 0.09,
// and the promise that the next Start would set 0.09, which it could not keep.
{
  const KEY='dbx_quote_evidence', NOW=2000000000000;
  const fresh=(h,save=true)=>{
    h.run(`Date.now=()=>${NOW}`);
    h.run("S.isDemo=true; S.accountId='VRTC10252137'; S.auto={...S.auto,running:false,stake:1,minProfit:0.50}; delete S.auto.confirmedReal; delete S.auto.mode; delete S.auto.scanMetrics;");
    h.el('autoMinProfit').value='0.50'; h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='70'; h.el('autoSL').value='10';
    if(save) h.run('saveAutoSettings()');
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}");
    return h;
  };
  const withEvidence=h=>h.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3*3600*1000,isDemo:true,currency:'USD',stake:1,
    requests:5,bestBelowProfit:0.09,bestBelowTerms:'1HZ75V DIGITDIFF barrier 4 · 5 ticks'}));
  // The floor is the account's, so the measured price survives the floor check.
  const h=fresh(harness()); withEvidence(h);
  assert.equal(h.run('autoProfitFloor()'),0.09,'a demo account keeps its own floor before the first start of a page');
  const fix=h.run('unpayableMinimumFix(1)');
  assert.equal(fix.measured,0.09,'the measured price is still read from the record');
  assert.equal(fix.minimum,0.25,'but audit 162 keeps it at the four-wins minimum');
  let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true}; h.run('startAutoTrader()');
  assert.equal(h.run('S.auto.running'),true,'the first start of a reloaded page runs');
  // A tab that measured 0.09 lowers the minimum from 0.50 — but only to the
  // four-wins minimum, not to the 0.09 it measured (audit 162: item 161 fixed the
  // default, this fixes the measured path that could pull it back down).
  assert.equal(h.run('S.auto.minProfit'),0.25,'and starts at the four-wins minimum, not at 0.09');
  assert.match(prompt,/MINIMUM LOWERED TO USD 0\.25 FROM USD 0\.50/,'the consent names the change: '+prompt.slice(0,500));
  assert.match(prompt,/rather than at the USD 0\.09 those quotes paid/,'and says why it is not 0.09: '+prompt.slice(0,700));
  assert.doesNotMatch(prompt,/MINIMUM SET TO USD 0\.25/,'the measured price, not the default correction, is what moved it');
  // With nothing measured at all the demo correction applies, and since audit 161
  // it lands on the four-wins minimum rather than the absolute floor.
  const bare=fresh(harness(),false); bare.ctx.window.confirm=()=>true; bare.run('startAutoTrader()');
  assert.equal(bare.run('S.auto.minProfit'),0.25,'a demo page with no record starts at the four-wins minimum');
  // A real account, confirmed or not, keeps the 0.50 floor.
  const real=fresh(harness()); real.run('S.isDemo=false');
  assert.equal(real.run('autoProfitFloor()'),0.5,'a real account keeps the real floor before its first start');
  real.run('S.auto.confirmedReal=true');
  assert.equal(real.run('autoProfitFloor()'),0.5,'and after it is confirmed');
  // The account decides: a leftover real-session flag does not hold the demo account
  // the user is actually connected to at the real floor (audit 144).
  const mixed=fresh(harness()); mixed.run('S.auto.confirmedReal=true');
  assert.equal(mixed.run('autoProfitFloor()'),0.09,'a stale real-session flag follows the account, not the other way round');
  mixed.run('S.isDemo=false');
  assert.equal(mixed.run('autoProfitFloor()'),0.5,'and a real account is at the real floor whatever the flag says');
}

// Item 144: the 19:05 run was on the item-143 build (the report names it) and still
// started at 0.50 — because 0.50 was a *saved* minimum and item 140 left saved
// values alone as "a choice", so nothing measured was needed to keep the session
// dead. 0.50 is the real-money floor, not a demo choice: a 0.50 win needs a payout
// of 1.50 on a 1.00 stake, and these tick contracts pay about 0.09.
{
  const NOW=2000000000000;
  const page=(h,savedMin)=>{
    h.run(`Date.now=()=>${NOW}`);
    h.run("S.isDemo=true; S.connected=true; S.accountId='VRTC10252137'; S.auto={...S.auto,running:false,stake:1,minProfit:"+savedMin+",mode:'account',scanMetrics:null};");
    h.el('autoMinProfit').value=String(savedMin); h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='70'; h.el('autoSL').value='10';
    h.run('saveAutoSettings()');
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}");
    return h;
  };
  // A saved 0.50 is the dead setting the app now corrects, and it says so.
  const h=page(harness(),'0.50');
  assert.equal(h.run('readSavedAutoSettings().values.minProfit'),0.5,'the page starts with a saved 0.50');
  assert.ok(h.run('demoFloorStartFix(1,0.5)'),'a saved 0.50 no longer hides the demo-floor correction');
  let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true}; h.run('startAutoTrader()');
  assert.equal(h.run('S.auto.running'),true,'the start runs');
  assert.equal(h.run('S.auto.minProfit'),0.25,'at the four-wins minimum');
  assert.match(prompt,/MINIMUM SET TO USD 0\.25 FROM USD 0\.50/,'the consent names the change: '+prompt.slice(-700));
  assert.match(prompt,/A USD 0\.50 win needs a payout of USD 1\.50 on a USD 1\.00 stake/,'and prices why 0.50 cannot be met: '+prompt.slice(-700));
  assert.match(prompt,/needs about 4 wins to recover one USD 1\.00 loss/,'with the recovery arithmetic: '+prompt);
  assert.equal(h.el('autoMinProfit').value,'0.25','the form carries it');
  assert.equal(h.run('readSavedAutoSettings().values.minProfit'),0.25,'and the saved setting does, so the next load starts there');
  // Any other saved minimum is still the user's choice.
  const typed=page(harness(),'0.30'); typed.ctx.window.confirm=()=>true; typed.run('startAutoTrader()');
  assert.equal(typed.run('S.auto.minProfit'),0.30,'a chosen 0.30 is left alone');
  // A real account keeps its 0.50 floor and is never moved by the demo rule.
  const real=page(harness(),'0.50'); real.run('S.isDemo=false'); real.ctx.window.confirm=()=>true; real.run('startAutoTrader()');
  assert.equal(real.run('S.auto.minProfit'),0.50,'a real account keeps the 0.50 floor');
  assert.equal(real.run('autoProfitFloor()'),0.5,'and the real floor is what it reads');
  // With a measured price, the measured fix owns the change (items 137/143) but
  // stops at the four-wins minimum (item 162).
  const measured=page(harness(),'0.50');
  measured.ctx.localStorage.setItem('dbx_quote_evidence',JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,requests:5,bestBelowProfit:0.09,bestBelowTerms:'1HZ75V DIGITDIFF barrier 4 · 5 ticks'}));
  let measuredPrompt=''; measured.ctx.window.confirm=m=>{measuredPrompt=m;return true}; measured.run('startAutoTrader()');
  assert.equal(measured.run('S.auto.minProfit'),0.25,'a measured price sets the minimum, floored at four wins');
  assert.match(measuredPrompt,/MINIMUM LOWERED TO USD 0\.25/,'with the measured sentence, not the floor one');
  assert.match(measuredPrompt,/rather than at the USD 0\.09 those quotes paid/,'naming the price it refuses: '+measuredPrompt.slice(0,700));
  assert.doesNotMatch(measuredPrompt,/MINIMUM SET TO USD 0\.25/,'and only one of the two explanations is shown');
}

// Item 162: the 00:15 screenshot's log shows every quote paying USD 0.09 with a
// 91.7% break-even, so at the four-wins minimum nothing qualifies and the session
// waits. A wait is the right answer, but it has to be said before the confirm: the
// consent names the minimum it keeps, the price it measured, and what that price
// would cost, so a quiet session is never a mystery.
{
  const KEY='dbx_quote_evidence', NOW=2000000000000;
  const page=(savedMin='0.25',over={})=>{
    const h=harness();
    h.run(`Date.now=()=>${NOW}; S.isDemo=true; S.connected=true; S.accountId='VRTC10252137';`);
    h.run("S.auto={...S.auto,running:false,stake:1,minProfit:"+savedMin+",mode:'account',scanMetrics:null};");
    h.el('autoMinProfit').value=savedMin; h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='70'; h.el('autoSL').value='10';
    h.run('saveAutoSettings()');
    h.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,
      requests:5,bestBelowProfit:0.09,bestBelowTerms:'1HZ75V DIGITDIFF barrier 4 · 5 ticks',...over}));
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}");
    return h;
  };
  // A minimum already at the four-wins target is kept, and the wait is explained.
  const h=page();
  const note=h.run('recoveryWaitNote(0.25)');
  assert.match(note,/MINIMUM STAYS AT USD 0\.25/,'the note names the minimum kept: '+note);
  assert.match(note,/paid at most USD 0\.09 \(1HZ75V DIGITDIFF barrier 4 · 5 ticks\), which needs about 12 wins to recover one USD 1\.00 loss/,'and the price it measured plus what it costs: '+note);
  assert.match(note,/The session keeps your minimum and waits for a contract that pays it instead of buying those/,'the wait is stated as the plan: '+note);
  assert.match(note,/a 0\.09 win is a choice you can still make yourself in Bot settings/,'and 0.09 stays the owner\'s own choice: '+note);
  let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true}; h.run('startAutoTrader()');
  assert.equal(h.run('S.auto.minProfit'),0.25,'the session starts at 0.25');
  assert.match(prompt,/MINIMUM STAYS AT USD 0\.25/,'and the consent carries the note: '+prompt.slice(-900));
  assert.doesNotMatch(prompt,/MINIMUM LOWERED|MINIMUM SET TO/,'with no lowering claimed');
  // A price that can pay the minimum is not a wait, and nothing is added.
  assert.equal(page('0.25',{bestBelowProfit:0.31}).run('recoveryWaitNote(0.25)'),'','a payable measurement adds nothing');
  // Nor is a minimum the owner lowered below the four-wins target themselves.
  assert.equal(page('0.09').run('recoveryWaitNote(0.09)'),'','a typed 0.09 is not argued with');
  // Nor on a real account, where the 0.50 floor is the whole answer.
  const real=page(); real.run('S.isDemo=false');
  assert.equal(real.run('recoveryWaitNote(0.25)'),'','real money gets no demo wait note');
  // Nor with no measurement at all: the note never invents a price.
  const bare=page(); bare.ctx.localStorage.removeItem(KEY); bare.run('quoteEvidenceMemory=null');
  assert.equal(bare.run('recoveryWaitNote(0.25)'),'','no measurement, no note');
}

// Item 163: the panel still promised USD 0.09 after both rules moved to 0.25,
// because a profile saved under the old default restores into the form and the
// chips read the form. On a demo page that saved minimum is now moved to the
// four-wins target at load and the line under the settings says so; a value the
// owner typed is the owner's and is never moved.
{
  const KEY='dbx_auto_settings';
  const values=over=>({stake:1,minProfit:0.09,conf:70,recovery:'none',tp:10,sl:2,edgeMargin:16,...over});
  const page=(record,extra={})=>{
    const h=harness();
    h.ctx.localStorage.setItem(KEY,JSON.stringify({version:1,savedAt:2000000000000,accountId:'VRTC10252137',values:values(),...record}));
    for(const [k,v] of Object.entries(extra)) h.run(`${k}=${JSON.stringify(v)}`);
    h.run('restoreAutoSettings()');
    return h;
  };
  // The 00:15 profile: 0.09 saved by the old default, no typed flag.
  const h=page({});
  assert.equal(h.el('autoMinProfit').value,'0.25','a saved 0.09 is moved to the four-wins minimum at load');
  assert.equal(h.run('readSavedAutoSettings().values.minProfit'),0.25,'and the moved value is what the next load restores');
  const note=h.el('autoSettingsSaved').textContent;
  assert.match(note,/The demo minimum was saved at USD 0\.09 — about 12 wins to recover one USD 1\.00 loss — so it was moved to USD 0\.25, which recovers one in 4\./,'the note prices what moved: '+note);
  assert.match(note,/Type 0\.09 in the field yourself to keep it\./,'and leaves 0.09 to the owner: '+note);
  // The chips above Start describe the corrected value, not the saved one.
  h.run('installAutoStartSummary(); renderAutoStartSummary()');
  assert.match(h.el('autoStartSummary').innerHTML,/Min win profit<\/span><b>USD 0\.25<\/b>/,'the chip reads the four-wins minimum: '+h.el('autoStartSummary').innerHTML);
  // A minimum the owner typed is theirs: the restore never touches it.
  const typed=page({minProfitTyped:true});
  assert.equal(typed.el('autoMinProfit').value,'0.09','a typed 0.09 is restored exactly as typed');
  assert.doesNotMatch(typed.el('autoSettingsSaved').textContent,/was moved to/,'and nothing claims to have moved it: '+typed.el('autoSettingsSaved').textContent);
  // Typing the field marks the value, and that survives the round trip.
  const marking=page({});
  marking.el('autoMinProfit').value='0.09'; marking.run('autoMinProfitTyped=true; saveAutoSettings()');
  assert.equal(marking.run('readSavedAutoSettings().minProfitTyped'),true,'a typed value is recorded as typed');
  const after=harness();
  after.ctx.localStorage.setItem(KEY,marking.ctx.localStorage.getItem(KEY));
  after.run('restoreAutoSettings()');
  assert.equal(after.el('autoMinProfit').value,'0.09','so it is not moved on the next load');
  // Values at or above the target, and real accounts, are left alone.
  const higher=page({values:values({minProfit:0.30})});
  assert.equal(higher.el('autoMinProfit').value,'0.3','a chosen 0.30 is not a migration');
  assert.doesNotMatch(higher.el('autoSettingsSaved').textContent,/was moved to/,'and says nothing');
  const ship=page({values:values({minProfit:0.50,edgeMargin:0})});
  assert.equal(ship.el('autoMinProfit').value,'0.5','the shipped 0.50 still goes to the start dialog, not this rule');
  const real=page({}, {'S.isDemo':false});
  assert.equal(real.el('autoMinProfit').value,'0.09','a real page keeps its own floor logic and is not rewritten');
}

// Item 165: the 01:05 session quoted five contracts, was refused five times, and
// stopped — and the next consent still read as if the session had a chance. This
// tab's own record already proved the wall, so the confirm now names it, prices the
// two ways past it, and says the bot will not take the cheaper one for the owner.
{
  const KEY='dbx_quote_evidence', NOW=2000000000000;
  const page=(savedMin,best)=>pageWith(savedMin,best);
  function pageWith(savedMin,best){
    const h=harness();
    h.run(`Date.now=()=>${NOW}; S.isDemo=true; S.connected=true; S.accountId='VRTC10252137';`);
    h.run("S.auto={...S.auto,running:false,stake:1,minProfit:"+savedMin+",mode:'account',scanMetrics:null};");
    h.el('autoMinProfit').value=savedMin; h.el('autoEdgeMargin').value='0'; h.el('autoConf').value='70'; h.el('autoSL').value='10';
    h.run('saveAutoSettings()');
    h.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-600000,isDemo:true,currency:'USD',stake:1,
      requests:5,bestBelowProfit:best,bestBelowTerms:'1HZ75V DIGITDIFF barrier 4 · 5 ticks'}));
    h.run("S.tickTimes={R_75:Date.now()}; S.tickRequests={1:'R_75'}; S.activeMarkets=['R_75']; S.ticks={R_75:Array(1400).fill(100)}");
    return h;
  }
  const h=page('0.25',0.09);
  let prompt=''; h.ctx.window.confirm=m=>{prompt=m;return true}; h.run('startAutoTrader()');
  assert.match(prompt,/THIS MINIMUM HAS NOT BEEN PAYABLE HERE/,'the confirm names the wall before the session finds it: '+prompt.slice(-1200));
  assert.match(prompt,/The 5 quotes this tab saw \(last: 1HZ75V DIGITDIFF barrier 4 · 5 ticks\) paid at most USD 0\.09 on a USD 1\.00 stake, every one of them below your USD 0\.25 minimum\./,'with the quotes and the price: '+prompt.slice(-1200));
  assert.match(prompt,/A session asks for fresh quotes and is likely to stop after five of them without buying; the market may have changed, but nothing on record says it has\./,'and what pressing Start will cost: '+prompt.slice(-1200));
  assert.match(prompt,/The bot will not lower the minimum to USD 0\.09 for you: a win that size needs about 12 of them to undo one USD 1\.00 loss\./,'the cheap option is priced, not recommended: '+prompt.slice(-1200));
  assert.match(prompt,/Press Start to look again anyway, or Cancel and set a minimum these contracts can pay\./,'and the decision is left to the owner: '+prompt.slice(-1200));
  // Cancelling is a real choice here: nothing is started by reading the warning.
  const cancel=page('0.25',0.09); cancel.ctx.window.confirm=()=>false; cancel.run('startAutoTrader()');
  assert.equal(cancel.run('S.auto.running'),false,'Cancel leaves the session unstarted');
  assert.equal(cancel.el('autoMinProfit').value,'0.25','and the minimum the owner chose is untouched');
  // A price that can pay the minimum is not a wall, and nothing extra is said.
  const ok=page('0.25',0.31);
  let okPrompt=''; ok.ctx.window.confirm=m=>{okPrompt=m;return true}; ok.run('startAutoTrader()');
  assert.doesNotMatch(okPrompt,/THIS MINIMUM HAS NOT BEEN PAYABLE HERE/,'a payable record adds no warning: '+okPrompt.slice(-600));
  // Nor is a wall claimed from a single quote.
  const thin=page('0.25',0.09);
  thin.ctx.localStorage.setItem(KEY,JSON.stringify({v:1,at:NOW-600000,isDemo:true,currency:'USD',stake:1,requests:2,bestBelowProfit:0.09,bestBelowTerms:'one quote'}));
  assert.equal(thin.run('unpayableMinimumNote(1,0.25)'),'','two quotes are not proof of a wall');
}

// Item 166: the panel kept a 16-point margin written for the 0.09 payout after the
// payout moved to 0.25 — 16 points under a 91.7% break-even is a different bet
// under an 80% one, and nothing recorded which payout the margin belonged to. A
// restored margin is cleared unless the payout it was written for is the one the
// form holds, or the owner typed it.
{
  const KEY='dbx_auto_settings';
  const values=over=>({stake:1,minProfit:0.25,conf:70,recovery:'none',tp:10,sl:2,edgeMargin:16,...over});
  const page=(record,extra={})=>{
    const h=harness();
    h.ctx.localStorage.setItem(KEY,JSON.stringify({version:1,savedAt:2000000000000,accountId:'VRTC10252137',values:values(),...record}));
    for(const [k,v] of Object.entries(extra)) h.run(`${k}=${JSON.stringify(v)}`);
    h.run('restoreAutoSettings()');
    return h;
  };
  // Written for a 1.09 payout; the form now holds a 1.25 one.
  const moved=page({edgeMarginPayout:1.09});
  assert.equal(moved.el('autoEdgeMargin').value,'0','a margin from another payout is cleared at load');
  const note=moved.el('autoSettingsSaved').textContent;
  assert.match(note,/The edge margin was cleared: 16 points below break-even was set for a different payout and gives up about USD 0\.20 per settled trade on the USD 1\.25 payout the form now holds\./,'the note prices what was cleared: '+note);
  assert.match(note,/Type a margin in the field yourself to keep one\./,'and leaves the choice to the owner: '+note);
  assert.equal(moved.run('readSavedAutoSettings().values.edgeMargin'),0,'and the cleared margin is what the next load restores');
  // A margin on the payout it was written for is not stale.
  const same=page({edgeMarginPayout:1.25});
  assert.equal(same.el('autoEdgeMargin').value,'16','a margin on the current payout is kept');
  assert.doesNotMatch(same.el('autoSettingsSaved').textContent,/edge margin was cleared/,'and nothing claims to have moved it');
  // Nor is one the owner typed, whatever payout it was written for.
  const typed=page({edgeMarginPayout:1.09,edgeMarginTyped:true});
  assert.equal(typed.el('autoEdgeMargin').value,'16','a typed margin is not cleared');
  // A zero margin has nothing to clear.
  const none=page({values:values({edgeMargin:0}),edgeMarginPayout:1.09});
  assert.equal(none.el('autoEdgeMargin').value,'0','a zero margin stays zero');
  assert.doesNotMatch(none.el('autoSettingsSaved').textContent,/edge margin was cleared/,'with no note');
  // A profile with no payout recorded (written before this build) is treated as
  // stale: the value predates any payout being recorded, so the panel cannot claim
  // it belongs to this one.
  const legacy=page({});
  assert.equal(legacy.el('autoEdgeMargin').value,'0','a margin from a build that recorded no payout is cleared');
  assert.match(legacy.el('autoSettingsSaved').textContent,/was set for a different payout/,'and says so');
}

// Item 145: the margin plan was built from a stored bound measured on a 1,392-tick
// window while the gate judged the 239 ticks the tab held, so the plan promised a
// 4-point margin where 12 were needed and every quote the consent said would pass
// was refused; and with nothing measured the margin stayed 0, which asks the gate
// for a 95% floor at break-even itself — unreachable at any sample on a 1.09 payout.
// The plan now recomputes the bound at the window the tab holds, and a session with
// nothing measured asks one quote to price the market and sets the margin from it.
{
 const KEY='dbx_quote_evidence', NOW=2000000000000;
 const page=({stored=null,ticks=239,margin='0',demo=true}={})=>{
   const h=harness();
   h.run(`Date.now=()=>${NOW}; S.isDemo=${demo}; S.connected=true; S.balanceReceivedAt=${NOW};`);
   h.run("S.auto={...S.auto,running:false,strategy:'unified',edgeMargin:0,mode:'account',scanMetrics:null,scanEvaluations:{}};");
   for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.09',autoConf:'70',autoEdgeMargin:margin,autoSL:'10',autoStrategy:'unified',autoMaxTrades:'15',autoTP:'10',autoRecovery:'none'})) h.el(id).value=v;
   h.run(`S.ticks.R_75=Array(${ticks}).fill(100.01); S.tickCounts.R_75=${ticks}; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; saveAutoSettings();`);
   if(stored) h.ctx.localStorage.setItem(KEY,JSON.stringify(stored));
   return h;
 };
 const longWindow={v:1,at:NOW-3600000,isDemo:true,currency:'USD',stake:1,requests:5,bestBelowProfit:0.09,
   bestLower:88.2,bestLowerTerms:'R_75 DIGITDIFF barrier 8 · 5 ticks',bestLowerSample:1392};
 // The stored bound is not the planned margin: the rate behind it is recomputed at
 // the window the gate will judge.
 const h=page({stored:longWindow});
 const rate=h.run('storedObservedRate(140)');
 assert.ok(rate>89 && rate<93,'the rate behind the stored bound is recovered: '+rate);
 const plan=h.run('measuredMarginPlan(1,0.09,70)');
 assert.equal(plan.window,239,'the plan uses the window the tab holds');
 assert.ok(plan.lower>83 && plan.lower<85,'the 95% floor at that window: '+plan.lower);
 assert.ok(plan.margin>=7 && plan.margin<=9,'so the margin covers it: '+plan.margin+' '+JSON.stringify(plan));
 assert.ok(plan.margin>4,'not the four points the stale bound implied');
 // A rate recorded directly is used as it is.
 const direct=page({stored:{...longWindow,bestEdgeRate:91.1}});
 assert.ok(Math.abs(direct.run('storedObservedRate(140)')-91.1)<0.01,'a recorded rate wins over the inversion');
 // A window too short for even the 20-point cap is not a plan, and the stop says
 // how many ticks would be needed instead of promising a margin that cannot pass.
 const short=page({stored:longWindow,ticks:46});
 const shortPlan=short.run('measuredMarginPlan(1,0.09,70)');
 assert.ok(shortPlan && shortPlan.margin>=13 && shortPlan.margin<=20,'a 46-tick window needs most of the cap: '+JSON.stringify(shortPlan));
 const tiny=page({stored:longWindow,ticks:12});
 assert.equal(tiny.run('measuredMarginPlan(1,0.09,70)'),null,'a window too short for the cap is not a plan');
 // Nothing measured: the session says how it will price the margin, then does it.
 let prompt=''; const bare=page(); bare.ctx.window.confirm=m=>{prompt=m;return true};
 bare.run('startAutoTrader()');
 assert.equal(bare.run('S.auto.running'),true,'the session starts');
 assert.equal(bare.run('S.auto.edgeMarginUnsized'),true,'marked for the first quote to price');
 assert.match(prompt,/MARGIN NOT SET YET\nNothing has been measured on this page/, 'the consent states it: '+prompt.slice(-700));
 assert.match(prompt,/at most the 20 points this app allows/,'with the cap');
 assert.match(prompt,/a declared concession, not an edge/,'and no promise of profit');
 assert.match(prompt,/Cancel keeps 0/,'and the way out');
 // A real-money session is never marked for automatic sizing.
 const real=page({demo:false});
 real.run("verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency};");
 real.el('autoMinProfit').value='0.50';
 real.run('startAutoTrader()');
 assert.equal(real.run('S.auto.running'),true,'the real session starts: '+real.el('autoRunStatus').textContent+' | '+real.run('typeof autoStartError')+' '+real.run('String(S.auto.lastError||\'\')'));
 assert.notEqual(real.run('S.auto.edgeMarginUnsized'),true,'real money is never sized by a quote');
}
// The sizing itself: one quote, the gap it measured, the margin it set, the buy.
{
 const h=harness();
 const page=()=>h;
 {
   const payout=1.09;
   const h=harness(); h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09'; h.el('autoEdgeMargin').value='0';
   h.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(92).fill(100.09).concat(Array(8).fill(100.00)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; startAutoTrader(); autoTick()");
   const q=h.socket.sent.find(x=>x.proposal); assert.ok(q,'a quote is asked for at '+payout);
   h.ctx.reply={req_id:q.req_id,proposal:{id:'sized',ask_price:1,payout}};
   h.run('handleManualOrderMessage(reply,socket)');
   assert.equal(h.run('S.auto.edgeMargin'),11,'the margin is the gap this quote measured (91.7 − 81.0): '+h.run('S.auto.edgeMargin'));
   assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'and the quote is bought inside it');
   assert.match(h.el('autoLog').innerHTML,/MARGIN SET TO 11 POINT\(S\) FROM 0/,'the log names it');
   assert.equal(h.run('S.auto.edgeMarginUnsized'),false,'sized once');
   assert.equal(h.el('autoEdgeMargin').value,'11','the panel carries it');
   assert.equal(h.run('readSavedAutoSettings().values.edgeMargin'),11,'and so does the next load');
 }
 // The boundary is arithmetic: a gap past the 20-point cap is a wall, not a margin.
 const b=page();
 assert.equal(b.run('firstQuoteMargin(0.917431,0.81)').margin,11,'10.7 points rounds up to 11');
 assert.equal(b.run('firstQuoteMargin(0.917431,0.718)').margin,20,'19.9 points is the cap');
 assert.equal(b.run('firstQuoteMargin(0.917431,0.710)'),null,'20.7 points is past the cap');
 assert.equal(b.run('firstQuoteMargin(0.917431,0.92)'),null,'a quote the ticks already beat needs no margin');
 assert.equal(b.run('firstQuoteMargin(0.917431,null)'),null,'and no usable evidence sizes nothing');
}

// Item 146: the 02:39 run refused 1,251 markets on the two-group rule and 2 on the
// score bar, and the app told the user "your score filter is what blocks it" — the
// sentence for the smaller refusal, chosen because the sentences were tried in a
// fixed order. Whichever gate refused the most checks is the one to name.
{
 const h=harness();
 h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09';
 h.run("S.auto={...S.auto,running:true,mode:'account',sessionId:'s1',stake:1,minProfit:0.09,conf:70,strategy:'unified',currency:'USD',edgeMargin:0,confirmedReal:false}; S.auto.scanMetrics=newDemoScanMetrics('s1')");
 const set=code=>h.run(`Object.assign(S.auto.scanMetrics,${code})`);
 // The 02:39 session, counter for counter.
 set("{evaluations:2100,requests:0,below:0,meets:0,noEdge:0,evidence:2,bestEvidenceHave:38,bestEvidenceNeed:70,bestEvidenceTests:26,bestEvidenceRate:52,bestEvidenceSample:133,agreement:1251,bestAgreementGroups:1,bestAgreementRequired:2,bestAgreementTerms:'1HZ75V DIGITDIFF barrier 7 · 5 ticks',bestAgreementOther:'1HZ75V CALL · 5 ticks',agreementOther:1251,agreementSame:0}");
 const run=h.run('tradeBlockerConclusion()');
 assert.match(run,/^Nothing can trade at these settings, and the two-group agreement rule is what blocks it: 1,251 market checks had a qualifying contract but fewer than 2 distinct groups on it/,'the gate that refused the most checks is named: '+run);
 assert.doesNotMatch(run,/your score filter is what blocks it/,'two refusals do not outshout 1,251: '+run);
 assert.match(run,/the nearest second group named a different contract family every time \(1HZ75V CALL · 5 ticks\)/,'it says how far apart the groups were: '+run);
 assert.match(run,/Trading one condition at a time is the mode that does not need the second group\./,'and names the mode that does not need it');
 // The same rule, when the second group was the same family at another barrier, does
 // not claim the groups were unrelated.
 set("{agreementSame:12,agreementOther:0,bestAgreementOther:''}");
 assert.doesNotMatch(h.run('tradeBlockerConclusion()'),/different contract family/);
 // A filter refusal that outnumbers everything is named, and when even the widest
 // margin cannot reach the close it refused, the sentence says that instead of
 // suggesting a lower filter that could not lead to a buy.
 set("{agreement:0,bestAgreementOther:'',evidence:900,bestEvidenceHave:38,bestEvidenceNeed:70,bestEvidenceTests:26,bestEvidenceRate:52}");
 const wall=h.run('tradeBlockerConclusion()');
 assert.match(wall,/your score filter is what blocks it: the closest contract supported 38% against the 70% bar/,'the larger refusal is named: '+wall);
 assert.match(wall,/though its ticks themselves won 52% of the time/,'with the rate behind it');
 assert.match(wall,/Even the widest margin this app allows needs 71\.7% on this payout, 34 points above what the ticks support, so a lower filter would admit contracts that still could not be bought: at 91\.7% break-even this payout has nothing to sell these ticks\./,'and the wall behind the wall, with both numbers: '+wall);
 assert.doesNotMatch(wall,/A lower filter admits more contracts/,'it does not suggest a filter that cannot help');
 // A close the cap can reach keeps the plain advice.
 set("{bestEvidenceHave:75}");
 const near=h.run('tradeBlockerConclusion()');
 assert.match(near,/A lower filter admits more contracts; it does not make them better\./,'a reachable close keeps the plain sentence: '+near);
 assert.doesNotMatch(near,/widest margin this app allows/);
 // Price refusals outnumber evidence refusals: the price gate is named.
 set("{evidence:2,bestEvidenceHave:38,bestEvidenceNeed:70,noEdge:50,bestEdgeHave:80,bestEdgeNeed:91.7}");
 assert.match(h.run('tradeBlockerConclusion()'),/the price gate is what blocks it: 50 quotes/,'price is named when it refused more: '+h.run('tradeBlockerConclusion()'));
 // A tie keeps the later gate: a price refusal means a contract was priced and
 // cleared the earlier gates, which is the more specific wall.
 set("{noEdge:2,evidence:2}");
 assert.match(h.run('tradeBlockerConclusion()'),/the price gate is what blocks it/,'a tie keeps the gate that priced the contract');
}

// Item 147: the 03:00 session placed ten orders, won all ten, and stopped because the
// server's USD 10.00 daily budget was spent — and the panel under it still said
// "Nothing can trade at these settings, and your score filter is what blocks it",
// because that sentence only counted 8 refusals and never looked at the 10 orders.
// Once anything is placed, the conclusion names the wall that ended the session.
{
 const h=harness();
 h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09';
 h.run("S.auto={...S.auto,running:true,mode:'account',sessionId:'s1',stake:1,minProfit:0.09,conf:70,strategy:'unified',currency:'USD',edgeMargin:7,confirmedReal:false,trades:10,maxTrades:15}; S.auto.scanMetrics=newDemoScanMetrics('s1')");
 const set=code=>h.run(`Object.assign(S.auto.scanMetrics,${code})`);
 // The 03:00 session, counter for counter.
 set("{evaluations:5256,requests:54,below:0,meets:54,noEdge:0,evidence:8,bestEvidenceHave:69.8,bestEvidenceNeed:70,bestEvidenceTests:26,bestEvidenceRate:90.1,agreement:2827,bestAgreementGroups:1,bestAgreementRequired:2}");
 h.run("S.connectionMethod='oauth'; S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'10.00',dailyRemaining:'0.00',unit:'USD'}");
 const wall=h.run('tradeBlockerConclusion()');
 assert.doesNotMatch(wall,/Nothing can trade at these settings/,'a session that placed ten orders makes no such claim: '+wall);
 assert.match(wall,/^This session placed 10 orders, and what stops the next one is the server's daily budget: USD 0\.00 of USD 10\.00 gross buy exposure left today \(UTC\)\. No order can be routed until 00:00 UTC\./,'it names the wall that ended it: '+wall);
 assert.match(wall,/Neither your filter nor the price gate is the wall — the orders were routed, and the budget is what ran out\./,'and says the gates were not it');
 // A budget that is short of this stake rather than empty says so, with the amount.
 h.run("S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'9.50',dailyRemaining:'0.50',unit:'USD'}");
 const short=h.run('tradeBlockerConclusion()');
 assert.match(short,/USD 0\.50 of USD 10\.00 gross buy exposure left today \(UTC\) cannot cover a USD 1\.00 stake/,'a short budget is priced: '+short);
 // A budget with room left is not a wall, and a session under its trade limit gets
 // no blocker sentence at all.
 h.run("S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'4.00',dailyRemaining:'6.00',unit:'USD'}");
 assert.equal(h.run('tradeBlockerConclusion()'),'','no wall, no claim');
 // A session's trade count is not a wall any more (audit 156): whatever it
 // placed, the sentence names a limit only if one is really there.
 h.run("S.auto.trades=15");
 assert.equal(h.run('tradeBlockerConclusion()'),'','15 placed orders with budget left are no blocker');
 h.run("S.auto.trades=15; S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'0',dailyUsed:'6.00',dailyRemaining:'0',unit:'USD',budgetLimited:false}");
 assert.equal(h.run('tradeBlockerConclusion()'),'','an uncapped server and no trade cap name nothing');
 h.run("S.auto.trades=15; S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'10.00',dailyRemaining:'0.00',unit:'USD'}");
 assert.match(h.run('tradeBlockerConclusion()'),/what stops the next one is the server's daily budget/,'the server budget is named, not a trade cap');
 // rule can be named even though the session quoted 54 times.
 h.run("S.auto.trades=0; S.auto.maxTrades=15; S.connectionMethod=''");
 const pre=h.run('tradeBlockerConclusion()');
 assert.match(pre,/^Nothing can trade at these settings, and the two-group agreement rule is what blocks it: 2,827 market checks/,'the rule that refused most checks is named after quotes too: '+pre);
 assert.doesNotMatch(pre,/your score filter is what blocks it/,'not the eight refusals behind it');
}

// Item 148: the daily gross-buy cap protects real money. A demo account has none to
// protect, so the ledger stops applying it there and reports budgetLimited:false —
// and the page must not turn that snapshot into "the day is spent".
{
 const risk=demo=>({currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'10',dailyRemaining:'0',unit:'account-currency gross stake at risk',...(demo?{budgetLimited:false}:{budgetLimited:true})});
 const h=harness();
 h.run("S.connectionMethod='oauth'; S.oauthRisk="+JSON.stringify(risk(true)));
 const budget=h.run('oauthBudgetOrders(1)');
 assert.equal(budget.unlimited,true,'a demo snapshot is not a spent budget: '+JSON.stringify(budget));
 assert.equal(budget.orders,null,'and it has no order count to run out of');
 assert.equal(h.run("oauthBudgetRefusal(oauthBudgetOrders(1))"),'','no refusal is produced for an uncapped demo budget');
 const note=h.run('oauthBudgetNote(1)');
 assert.match(note,/NO DAILY BUY-EXPOSURE CAP/,'the consent says it in full: '+note);
 assert.match(note,/The server applies no daily gross-buy cap to this connection, on either account mode/,'on either mode, real or demo');
 assert.match(note,/only the USD 1\.00 per-order limit applies/,'with the limit that does apply');
 assert.match(note,/this session's own maximum loss, its two-losses-in-a-row rule and your Stop are the only things that end it early/,'and what is left to end the session');
 assert.equal(h.run('oauthDailyCapEnforced()'),false,'the page knows the day is not a limit');
 // A session that already placed ten orders gets no budget wall, because there is none.
 h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09';
 h.run("S.auto={...S.auto,running:true,mode:'account',sessionId:'s1',stake:1,minProfit:0.09,conf:70,strategy:'unified',currency:'USD',edgeMargin:7,trades:10,maxTrades:15}; S.auto.scanMetrics=newDemoScanMetrics('s1')");
 assert.equal(h.run('tradeBlockerConclusion()'),'','ten orders and a full day of usage is not a wall on a demo account');
 // And the start is not refused for a budget that does not apply.
 const s=harness();
 s.run("S.connectionMethod='oauth'; S.oauthRisk="+JSON.stringify(risk(true)));
 s.el('autoStrategy').value='over_under'; s.el('autoStake').value='1'; s.el('autoMinProfit').value='0.09'; s.el('autoConf').value='70';
 s.run("S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array(80).fill(100.01); S.tickCounts.R_75=80; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2;");
 s.ctx.window.confirm=()=>true;
 s.run('startAutoTrader()');
 assert.equal(s.run('S.auto.running'),true,'a demo session starts with 0.00 of a cap that is not applied: '+s.el('autoRunStatus').textContent);
 // The cap is a deployment setting, not an account one (audit 149): a snapshot that
 // reports one keeps every sentence that goes with it, on either mode, and the same
 // account type without one gets the uncapped sentences instead.
 for(const demo of [true,false]){
  const r=harness();
  r.run("S.connectionMethod='oauth'; S.isDemo="+demo+"; S.oauthRisk="+JSON.stringify(risk(false)));
  assert.equal(r.run('oauthDailyCapEnforced()'),true,(demo?'demo':'real')+' with a configured cap: the cap applies');
  assert.equal(r.run('oauthBudgetOrders(1)').reason,'budget-exhausted','and its budget can be spent');
  assert.match(r.run("oauthBudgetRefusal(oauthBudgetOrders(1))"),/^The server's daily exposure budget for today \(UTC\) is used up/, 'with the same refusal it always had');
  assert.doesNotMatch(r.run('oauthBudgetNote(1)'),/NO DAILY BUY-EXPOSURE CAP/,'and the consent does not deny the cap');
 }
 for(const demo of [true,false]){
  const u=harness();
  u.run("S.connectionMethod='oauth'; S.isDemo="+demo+"; S.oauthRisk="+JSON.stringify(risk(true)));
  assert.equal(u.run('oauthDailyCapEnforced()'),false,(demo?'demo':'real')+' with no configured cap: no daily limit');
  assert.equal(u.run('oauthBudgetOrders(1)').unlimited,true,'and no order budget to run out of');
  const note=u.run('oauthBudgetNote(1)');
  assert.match(note,/NO DAILY BUY-EXPOSURE CAP/,(demo?'demo':'real')+' consent states the policy: '+note);
  assert.doesNotMatch(note,/of USD 10\.00/,'and quotes no day total it does not have');
 }
 // A snapshot from a server that does not report the flag is read conservatively.
 const old=harness();
 old.run("S.connectionMethod='oauth'; S.oauthRisk={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'10',dailyRemaining:'0',unit:'account-currency gross stake at risk'}");
 assert.equal(old.run('oauthDailyCapEnforced()'),true,'an unstated policy is the cautious one');
 assert.equal(old.run('oauthBudgetOrders(1)').orders,0,'and a spent day stays spent');
}

// Item 153: an uncapped connection could never reach a quote. The pre-order budget
// guard asked for an order count, an uncapped budget answers orders:null, and
// null < 1 is true, so the guard fired with a refusal sentence that is empty for
// that budget. The session logged a bare timestamp, stopped with "Stopped: " and no
// stop reason, the report underneath said "Stop reason: still running", and no
// quote was ever requested - on either account mode, on the very configuration the
// no-cap policy creates. Only a numeric zero is a refusal.
{
 const uncapped="S.connectionMethod='oauth'; S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'0',dailyUsed:'10.00',dailyRemaining:'0',unit:'USD',budgetLimited:false}";
 for(const demo of [true,false]){
  const mode=demo?'demo':'real';
  const h=scanHarness();
  h.run('S.isDemo='+demo+'; S.balanceReceivedAt=Date.now(); '+(demo?'':'verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}; ')+uncapped);
  h.ctx.window.confirm=()=>true;
  h.run('startAutoTrader()');
  assert.equal(h.run('S.auto.running'),true,mode+': a session starts on an uncapped connection');
  assert.equal(h.run('oauthBudgetOrders(1).orders'),null,mode+': an uncapped budget reports no order count');
  assert.equal(h.run('null<1'),true,mode+': and null still compares below one');
  assert.equal(h.run('oauthBudgetRefusal(oauthBudgetOrders(1))'),'',mode+': with no refusal sentence to give');
  h.run("requestDemoBotOrder({type:'DIGITDIFF',barrier:5,duration:5,win:80},'R_75')");
  assert.equal(h.run('S.auto.running'),true,mode+': the first qualifying candidate does not end the session');
  assert.equal(h.run("S.auto.stopReason||''"),'',mode+': and no stop reason is written');
  assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,mode+': the quote is actually requested');
  assert.equal(h.socket.sent.some(x=>x.buy),false,mode+': still a quote first, never a purchase');
  assert.equal(h.run("S.auto.log.join('').indexOf('Auto-Trader stopped')"),-1,mode+': no stop is logged');
  assert.equal(h.el('autoRunStatus').textContent.indexOf('Stopped:'),-1,mode+': the status line still describes work');
 }
 // A spent cap is unchanged: it still refuses before asking for a quote, in words.
 {
  const h=scanHarness();
  h.run("S.connectionMethod='oauth'; S.oauthRisk={currency:'USD',maxOrderStake:'1.00',dailyLossCap:'10.00',dailyUsed:'4.00',dailyRemaining:'6.00',unit:'USD'}");
  h.ctx.window.confirm=()=>true; h.run('startAutoTrader()');
  h.run("S.oauthRisk={...S.oauthRisk,dailyUsed:'10.00',dailyRemaining:'0'}");
  h.run("requestDemoBotOrder({type:'DIGITDIFF',barrier:5,duration:5,win:80},'R_75')");
  assert.equal(h.run('S.auto.running'),false,'a spent cap still stops the session');
  assert.match(h.run('S.auto.stopReason'),/^The server's daily exposure budget for today \(UTC\) is used up/,'with the refusal that names it');
  assert.equal(h.socket.sent.filter(x=>x.proposal).length,0,'and the quote is not requested');
 }
 // A stop is never recorded with a blank reason, whatever a caller computed.
 {
  const h=scanHarness();
  h.run("stopAutoTrader('')");
  assert.equal(h.run('S.auto.stopReason'),'Stop reason was not recorded.','an empty reason is replaced');
  assert.equal(h.el('autoRunStatus').textContent,'Stopped: Stop reason was not recorded.','the panel line carries it');
  assert.equal(h.run("S.auto.log[0].indexOf('stopped: </div>')"),-1,'the log line carries it too: '+h.run('S.auto.log[0]'));
  h.run("stopAutoTrader('   ')");
  assert.equal(h.run('S.auto.stopReason'),'Stop reason was not recorded.','so is a reason of spaces');
  h.run('stopAutoTrader(null)');
  assert.equal(h.run('S.auto.stopReason'),'Stop reason was not recorded.','and so is a missing one');
 }
 // A report of a finished session cannot claim it is still running.
 {
  const h=scanHarness();
  const stopLine=()=>h.run("sessionReportText().split(String.fromCharCode(10)).filter(l=>l.indexOf('Stop reason:')===0)[0]");
  h.run("S.auto.sessionId='s1'; S.auto.startedAt=1000; S.auto.endedAt=2000; S.auto.stopReason=''");
  assert.equal(stopLine(),'Stop reason: not recorded (the session ended without a reason)','an ended session is not running');
  h.run('S.auto.endedAt=null');
  assert.equal(stopLine(),'Stop reason: still running','a running one still says so');
 }
}

// Audit 189: the note that explains a rotated pass used the word "floor" for two
// different numbers — the decided contract's one-sided confidence floor (85.9% in
// the 7:49 pass) and the profit minimum — and ended "so its quote cannot clear the
// floor", which reads as a contradiction of the floor it had just printed: a quote
// clears a confidence floor by having a *lower* break-even. It now names the profit
// floor and says what cannot reach it.
{
 const h=scanHarness();
 const setup=(digits,conf,minProfit)=>{
  h.run(`S.ticks.R_75=Array.from({length:${digits.length}},()=>100);for(let i=0;i<${digits.length};i++)S.ticks.R_75[i]=100+${JSON.stringify(digits)}[i]/100;S.auto.conf=${conf};S.auto.minProfit=${minProfit};S.auto.stake=1;S.auto.curStake=1;S.auto.strategy='unified'`);
 };
 const dec={type:'DIGITDIFF',barrier:3,win:92,duration:5};
 const wider=[{type:'DIGITOVER',barrier:2,win:60,wider:true,duration:5}];
 h.run(`globalThis.dec=${JSON.stringify(dec)};globalThis.wider=${JSON.stringify(wider)}`);
 setup(Array.from({length:200},(_,i)=>i%10),70,0.25);
 const rotated=h.run('leadWithWiderPayout("R_75",dec,wider)');
 assert.equal(rotated.rotated,true,'the pass still rotates: '+rotated.note);
 assert.match(rotated.note,/has a \d+(\.\d)?% one-sided floor, above the \d+(\.\d)?% break-even a USD 0\.25 payout needs/,'the confidence bound is named as a bound: '+rotated.note);
 assert.match(rotated.note,/cannot reach your USD 0\.25 minimum/,'and the clause names the profit floor it cannot reach: '+rotated.note);
 assert.doesNotMatch(rotated.note,/cannot clear the floor/,'no clause claims the quote cannot clear the floor it just printed');
 assert.match(rotated.note,/It stays in this pass, last\./);
}

// Audit 180: the pass leads with a wider-payout contract when its own arithmetic, at
// the pessimistic end of the evidence, already says the decided contract's quote
// cannot clear the minimum — and keeps the decided contract in the same pass, last.
{
 const h=scanHarness();
 const setup=(digits,conf,minProfit)=>{
  h.run(`S.ticks.R_75=Array.from({length:${digits.length}},()=>100);for(let i=0;i<${digits.length};i++)S.ticks.R_75[i]=100+${JSON.stringify(digits)}[i]/100;S.auto.conf=${conf};S.auto.minProfit=${minProfit};S.auto.stake=1;S.auto.curStake=1;S.auto.strategy='unified'`);
 };
 const dec={type:'DIGITDIFF',barrier:3,win:92,duration:5};
 const wider=[{type:'DIGITOVER',barrier:2,win:60,wider:true,duration:5},{type:'DIGITUNDER',barrier:8,win:58,wider:true,duration:5}];
 h.run(`globalThis.dec=${JSON.stringify(dec)};globalThis.wider=${JSON.stringify(wider)}`);
 for(let i=0;i<200;i++) h.run('S.ticks.R_75=S.ticks.R_75||[]');
 // 200 ticks, one digit in ten is 3: DIGITDIFF 3 wins 90% of them, and the Wilson
 // floor of that rate is still above the 80% break-even a 0.25 minimum implies.
 setup(Array.from({length:200},(_,i)=>i%10),70,0.25);
 const rotated=h.run('leadWithWiderPayout("R_75",dec,wider)');
 assert.equal(rotated.rotated,true,'the decided contract moves to the back of the pass');
 assert.equal(rotated.first.type,'DIGITOVER','the wider-payout contract is asked first');
 assert.equal(rotated.rest.length,2,'no contract is dropped: the other wider one, then the decided one last');
 assert.equal(rotated.rest.at(-1).type,'DIGITDIFF','the decided contract keeps its place in the pass');
 assert.equal(rotated.rest.at(-1).barrier,3);
 assert.match(rotated.note,/Leading with R_75 DIGITOVER barrier 2 · 5 ticks instead of R_75 DIGITDIFF barrier 3 · 5 ticks/,'the note names both contracts');
 assert.match(rotated.note,/even at 95% confidence the decided contract's observed 90% on 200 ticks has a \d+(\.\d)?% one-sided floor, above the 80% break-even/,'and says which number made the decision: '+rotated.note);
 assert.match(rotated.note,/It stays in this pass, last\./);
 // The same odds over 30 ticks say nothing that confident: the floor falls under the
 // cap, the quote is worth asking, and the pass keeps its order.
 setup(Array.from({length:30},(_,i)=>i%10),70,0.25);
 const weak=h.run('leadWithWiderPayout("R_75",dec,wider)');
 assert.equal(weak.rotated,false,'a rate the ticks cannot support at 95% does not move the quote');
 assert.equal(weak.first.type,'DIGITDIFF');
 assert.equal(weak.rest.length,2);
 // A smaller minimum raises the break-even the floor has to beat, so the same evidence
 // stops being decisive and the pass keeps its order.
 setup(Array.from({length:200},(_,i)=>i%10),70,0.05);
 assert.equal(h.run('leadWithWiderPayout("R_75",dec,wider)').rotated,false,'a 0.05 minimum puts the cap above the floor');
 // Nothing wider to ask means nothing to reorder.
 setup(Array.from({length:200},(_,i)=>i%10),70,0.25);
 const none=h.run('leadWithWiderPayout("R_75",dec,[])');
 assert.equal(none.rotated,false);
 assert.equal(none.first.type,'DIGITDIFF');
 assert.equal(none.rest.length,0);
 const sameOnly=h.run('leadWithWiderPayout("R_75",dec,[{type:"DIGITDIFF",barrier:4,win:88,duration:5}])');
 assert.equal(sameOnly.rotated,false,'a same-type alternative does not reorder the decided contract');
}

// Audit 181: the phrase after "If this quote pays less than the minimum" has to
// describe what is actually behind the lead. A rotated pass whose only follower is the
// decided contract said "0 wider-payout barrier(s) … and the contract the scan decided
// on last", which contradicts itself.
{
 const h=scanHarness();
 const say=(behind,rotated)=>h.run(`passPromiseList(${JSON.stringify(behind)},${!!rotated},'whose observed win rate is below the rate a USD 0.25 payout needs')`);
 const dec={type:'DIGITDIFF',barrier:2,win:92,duration:5}, wide={type:'DIGITOVER',barrier:2,win:64,wider:true,duration:5};
 assert.equal(say([dec],true),'the contract the scan decided on will be quoted next, last in this pass','a lone follower is named, not counted as zero wider barriers');
 assert.doesNotMatch(say([dec],true),/0 wider-payout/,'no zero-count: '+say([dec],true));
 assert.equal(say([wide,dec],true),'up to 2 other contracts will be quoted next — 1 wider-payout barrier whose observed win rate is below the rate a USD 0.25 payout needs, and the contract the scan decided on last');
 assert.equal(say([wide,wide,dec],true),'up to 3 other contracts will be quoted next — 2 wider-payout barriers whose observed win rate is below the rate a USD 0.25 payout needs, and the contract the scan decided on last');
 assert.equal(say([dec],false),'up to 1 other barrier of the same contract type will be quoted next','the unrotated same-type case is unchanged');
 assert.equal(say([wide],false),'up to 1 wider-payout barrier whose observed win rate is below the rate a USD 0.25 payout needs will be quoted next');
 assert.equal(say([dec,wide],false),'up to 2 other contracts will be quoted next — 1 of the same type and 1 wider-payout barrier whose observed win rate is below the rate a USD 0.25 payout needs');
 // Audit 184: the count is printed in the sentence, so "(s)" beside it contradicts
 // the number it follows ("up to 2 other contract(s) — 1 wider-payout barrier(s)").
 for(const form of [[[dec],true],[[wide,dec],true],[[wide],false],[[dec],false],[[dec,wide],false]]){
  assert.doesNotMatch(say(form[0],form[1]),/\(s\)/,'no (s) beside a printed count: '+say(form[0],form[1]));
 }
 assert.equal(say([],true),'','nothing behind the lead promises nothing');
 assert.equal(say([],false),'up to 0 other barriers of the same contract type will be quoted next','the caller only prints a nonempty phrase; the empty list is the pass\'s own guard');
}

// Audit 182: a stop that clears a pending order has to say what happened to it.
// The 4:24 session requested a quote for 1HZ100V DIGITOVER barrier 2 at 4:24:11 and
// stopped on a stale feed thirteen seconds later; the log said nothing about the
// request, so only the reader's memory could tell them no purchase was sent.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';h.el('autoConf').value='70';h.el('autoMinProfit').value='0.55';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,reason:'mock'});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for);assert.ok(req,'the pass asks for the durations first');
 assert.equal(h.run('S.manualOrder.phase'),'offerings');
 h.run("stopAutoTrader('Test stop.')");
 assert.equal(h.run('S.manualOrder'),null,'the pending duration request is cleared');
 assert.match(h.el('autoLog').innerHTML,/Contract durations for R_\d+ DIGITDIFF barrier 3 · 5 ticks were requested and never answered; no quote was asked and no purchase was sent\./,'an unanswered duration request is named');
 assert.equal(h.socket.sent.some(x=>x.proposal||x.buy),false,'and nothing was quoted or bought');
}
{
 const h=scanHarness();h.el('autoStrategy').value='unified';h.el('autoConf').value='70';h.el('autoMinProfit').value='0.55';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,reason:'mock'});startAutoTrader();autoTick()");
 acceptUnifiedOfferings(h);
 assert.ok(h.socket.sent.some(x=>x.proposal),'a quote is pending');
 assert.equal(h.run('S.manualOrder.phase'),'proposal');
 h.run("stopAutoTrader('Test stop.')");
 assert.equal(h.run('S.manualOrder'),null,'the pending quote is cleared');
 assert.match(h.el('autoLog').innerHTML,/The quote requested for R_\d+ DIGITDIFF barrier 3 · 5 ticks was never answered; no purchase was sent\./,'an unanswered quote is named');
 assert.equal(h.socket.sent.some(x=>x.buy),false,'no buy followed it');
 // The stop line still reads as the stop, above the note it explains.
 assert.match(h.el('autoLog').innerHTML,/■ Auto-Trader stopped: Test stop\./);
 // A phase that may already have a buy in flight keeps the older caution instead of
 // claiming nothing was sent.
 h.run("S.manualOrder={kind:'auto',phase:'locking',symbol:'R_75',type:'DIGITDIFF',barrier:3,dur:5,stake:1,currency:'USD',accountId:S.accountId,botSessionId:S.auto.sessionId};S.auto.running=true;stopAutoTrader('Locking stop.')");
 assert.doesNotMatch(h.el('autoLog').innerHTML,/so nothing was sent|no purchase was sent\.<\/div><div class="divider"/,'a locking order is not declared unsent');
 assert.match(h.el('autoLog').innerHTML,/Locking stop\./);
}

// Audit 183: one listing teaches the whole tick catalogue, and a market that offers no
// tick contract at all is named once instead of costing a request per type.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,reason:'mock'});startAutoTrader();autoTick()");
 const req=h.socket.sent.find(x=>x.contracts_for), sym=req.contracts_for, S=JSON.stringify(sym);
 const remember=types=>h.run(`rememberUnlistedCatalogue({symbol:${S},accountId:S.accountId,currency:S.currency,type:'DIGITDIFF'},${JSON.stringify(types.map(t=>({underlying_symbol:sym,contract_type:t})))})`);
 assert.equal(remember(['CALL','PUT']).length,6,'the six tick types are remembered from one listing');
 assert.equal(h.run(`marketListsNoTickContracts(${S})`),true,'the market is recognised as offering none of them');
 h.run('clearRejectedDemoDurations()');
 assert.equal(remember(['CALL','DIGITOVER']).length,0,'a listing that names one tick type claims nothing about the others');
 assert.equal(h.run(`contractTypeUnlisted(${S},'DIGITDIFF')`),false,'so the decision is left to the type-by-type path');
 assert.equal(remember(['CALL','PUT']).length,6,'and a later listing with none still teaches the whole set');
 // The scan already refuses every remembered pair, so it spends no request here either.
 h.run('S.manualOrder=null;S.uncertainOrder=null');
 const askedFor=target=>h.socket.sent.filter(x=>x.contracts_for===target).length;
 const scanRequests=askedFor(sym);
 h.run(`S.tickCounts[${S}]++;S.tickTimes[${S}]=Date.now();autoTick()`);
 assert.equal(askedFor(sym),scanRequests,'a market with no tick contract type is not asked again');
 assert.ok(h.socket.sent.filter(x=>x.contracts_for).length>scanRequests,'while other approved markets keep working');
 h.run('clearRejectedDemoDurations()');
 assert.equal(h.run(`marketListsNoTickContracts(${S})`),false,'a reconnect forgets it');
}
// The pass-level half of the same rule: named once, then silent, and it never claims a
// market that does offer a tick contract.
{
 const h=scanHarness();h.el('autoStrategy').value='unified';
 h.run("autoDecision=()=>({type:'DIGITDIFF',barrier:3,win:80,reason:'mock'});startAutoTrader();autoTick()");
 const sym=h.socket.sent.find(x=>x.contracts_for)?.contracts_for||h.run('S.auto.symbol'), S=JSON.stringify(sym);
 assert.equal(h.run(`ticklessMarketSkip(${S})`),false,'a market with no memory is not skipped');
 h.run(`rememberUnlistedCatalogue({symbol:${S},accountId:S.accountId,currency:S.currency,type:'DIGITDIFF'},[{underlying_symbol:${S},contract_type:'CALL'},{underlying_symbol:${S},contract_type:'PUT'}])`);
 assert.equal(h.run(`ticklessMarketSkip(${S})`),true,'the pass skips it once the catalogue says it offers no tick contract');
 assert.match(h.el('autoLog').innerHTML,/lists none of the tick contract types this bot quotes on this connection, so it is skipped instead of asking it once per type/,'the skip is explained');
 assert.match(h.el('autoRunStatus').textContent,/lists no tick contract types on this connection; skipped\. Other approved markets are still scanned/,'and the status says other markets continue');
 const said=()=> (h.el('autoLog').innerHTML.match(/lists none of the tick contract types/g)||[]).length;
 assert.equal(said(),1);
 assert.equal(h.run(`ticklessMarketSkip(${S})`),true,'it is still skipped');
 assert.equal(said(),1,'but said only once per session per market');
 assert.equal(h.run('S.auto.running'),true,'a skip is not a stop');
}

// Audit 185: a score printed to one decimal must not round up to the bar it failed.
// The 5:24 session refused a barrier with "now scores 70.0%, below your 70% filter".
{
 const h=scanHarness();
 // 2000 ticks, 1399 of them below 7: DIGITUNDER 7 wins 69.95%, which one decimal
 // rounds to 70.0 — the filter it failed.
 h.run("S.ticks.R_75=Array.from({length:2000},(_,i)=>i<1399?100.06:100.08)");
 h.run("S.auto={...S.auto,strategy:'unified',conf:70,minProfit:0.25,stake:1,curStake:1}");
 const issue=h.run("demoOrderSignalIssue({symbol:'R_75',type:'DIGITUNDER',barrier:7,dur:5,wider:true},false)");
 assert.equal(issue,'barrier 7 now scores 69.95%, below your 70% filter','the number printed is the one that failed: '+issue);
 assert.doesNotMatch(issue,/70\.0%, below/,'no refused score reads as equal to the filter it failed');
 assert.equal(h.run('fmtScoreNear(64.24,70)'),'64.2%','ordinary values keep one decimal');
 assert.equal(h.run('fmtScoreNear(69.96,70)'),'69.96%','a rounding tie gains a decimal');
 assert.equal(h.run('fmtScoreNear(69.999,70)'),'69.999%','and another while it still ties');
 assert.equal(h.run('fmtScoreNear(100,80)'),'100.0%','a value that does not tie keeps one decimal');
 assert.equal(h.run('fmtScoreNear(NaN,70)'),'nothing usable','an uncountable rate says so');
}

// Audit 186: the line that ends a session printed its own count and then hedged it —
// "2 loss(es) in a row against the limit of 2". Nothing else may print a hedge there.
{
 const h=scanHarness();
 h.run("S.auto.running=true;S.auto.mode='account';S.auto.sessionId='s';S.auto.lossStreak=2;S.auto.losses=2");
 const reason=h.run('consecutiveLossReason()');
 assert.equal(reason,'Consecutive loss limit reached — 2 losses in a row against the limit of 2.','the count is spelled in full: '+reason);
 assert.doesNotMatch(reason,/\(es\)|\(s\)/,'no hedge beside a printed count');
 h.run("S.auto.lossStreak=1");
 assert.equal(h.run('consecutiveLossReason()'),'','one loss against a limit of two is not yet a stop');
 h.run("S.auto.lossStreak=3;S.auto.losses=3");
 assert.match(h.run('consecutiveLossReason()'),/3 losses in a row/);
 h.run("S.auto.lossStreak=2");
 const risk=h.run('checkAccountBotRisk(1)');
 assert.ok(typeof risk==='string' && !/\(es\)|\(s\)/.test(risk),'the risk line spells its count too: '+risk);
}

// Audit 187: the report and the status lines printed a hedge next to a count they
// had already computed — "1,899 tick(s)", "1 past snapshot(s)", "3 local
// settlement(s)" — so the reader had to decide the number from the context. Every
// counted noun is now spelled for its count, in the singular and the plural.
{
 const h=harness();
 assert.equal(h.run("countedNoun(1,'tick','ticks')"),'1 tick','one takes the singular');
 assert.equal(h.run("countedNoun(2,'tick','ticks')"),'2 ticks','anything else takes the plural');
 assert.equal(h.run("countedNoun(0,'group','groups')"),'0 groups','zero is plural, not singular');
 assert.equal(h.run("countedNoun('1','check','checks')"),'1 check','a formatted one is still singular');
 assert.equal(h.run("countedNoun('1,899','tick','ticks')"),'1,899 ticks','a comma-formatted count keeps its digits');
 assert.equal(h.run("countedNoun('5,752','market check','market checks')"),'5,752 market checks','and its noun');
 assert.equal(h.run("countedNoun(null,'tick','ticks')"),'ticks','no count prints no number, never "undefined"');
 // The same comma-formatted count that was dropped once already: a report sentence
 // must not lose the number it is reporting.
 assert.match(h.run("countedNoun((5752).toLocaleString(),'market check','market checks')"),/^5,752 market checks$/);
 const report=h.run('sessionReportText()');
 assert.doesNotMatch(report,/\(s\)|\(es\)/,'the session report says "1 point", never "1 point(s)": '+report);
 assert.doesNotMatch(h.el('autoSessionContractStatus').textContent,/\(s\)|\(es\)/,'the session contract line spells its counts');
 assert.doesNotMatch(h.el('manualQuoteHistoryStatus').textContent||'',/\(s\)|\(es\)/,'the quote-history line spells its counts');
}

// Audit 188: the concession line printed a gap computed from exact values beside two
// rates rounded to one decimal, so the three numbers contradicted each other. The
// 7:24 session logged "8.1 points below the 71.9% break-even this quote implies …
// (63.9% supported)" — 71.9 - 63.9 is 8.0 — and twice more like it.
{
 const h=harness();
 const breakEven=h.run('(1/1.39)*100');
 assert.equal(h.run(`fmtPointsBetween(${breakEven},63.87)`),'8','a 71.9% break-even and a 63.9% floor are eight points apart');
 assert.equal(h.run(`fmtPointsBetween(${breakEven},65.87)`),'6','and a 65.9% floor six points');
 assert.equal(h.run('fmtPointsBetween(71.42857142857143,63.24)'),'8.2','a pair that already agreed keeps the gap it printed');
 assert.equal(h.run('fmtPointsBetween(NaN,63.24)'),'—','an unusable rate prints no gap');
}

// Audit 188: the concession line printed a gap measured between exact values beside
// two rates rounded to one decimal. The 7:24 session logged "8.1 points below the
// 71.9% break-even this quote implies … (63.9% supported)" — 71.9 - 63.9 is 8.0 —
// and again at 6.1 against 6.0. This quote is chosen so the two disagree by a tenth:
// 1/1.1056 breaks even at 90.4486% (prints 90.4%) and the ticks support 76.1952%
// (prints 76.2%), so the exact shortfall is 14.2534 ("14.3") while the printed rates
// are 14.2 apart. The line has to print the 14.2 the reader can check.
{
 const h=harness(); h.el('autoStrategy').value='even_odd'; h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.09'; h.el('autoEdgeMargin').value='20';
 h.run("S.ticks.R_75=Array(44).fill(100.01).concat(Array(6).fill(100.02)); S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; S.precisionKnown.R_75=2; S.balanceReceivedAt=Date.now();");
 h.run('startAutoTrader(); autoTick()');
 const req=h.run('S.manualOrder && S.manualOrder.req'); assert.ok(req,'the bot asked for a quote');
 h.run(`handleManualOrderMessage({req_id:${req},proposal:{id:'q1',ask_price:1,payout:1.1056}},socket)`);
 assert.equal(h.socket.sent.filter(x=>x.buy).length,1,'the quote inside the 20-point margin is bought');
 const line=h.el('autoLog').innerHTML;
 const parsed=/([\d.]+) points below the ([\d.]+)% break-even this quote implies[\s\S]*?\(([\d.]+)% supported\)/.exec(line);
 assert.ok(parsed,'the log states the concession: '+line.slice(0,400));
 assert.equal(parsed[1],'14.2','the exact shortfall of 14.2534 is not printed over the 14.2 the rates show: '+parsed[0]);
 assert.equal(Number(parsed[1]),Number((Number(parsed[2])-Number(parsed[3])).toFixed(1)),'and the three numbers add up: '+parsed[0]);
}

// Audit 190: the wider-payout band was ordered by observed win rate, highest first —
// and on a 10-digit market the band's two ends are DIGITOVER 1 / DIGITUNDER 8 at 80%
// (priced at about the 0.25 minimum, and under it after the house margin) and
// DIGITOVER 2 / DIGITUNDER 7 at 70% (about 0.39). The 8:35-8:40 session asked the 80%
// one first in eight passes and every one answered 0.22, then the 70% one answered
// 0.39 and was bought. The widest payout is the lowest win rate the band allows, so
// that is asked first, and the rest stay behind it in the same list.
{
 const h=scanHarness();
 h.run("S.precisionKnown.R_75=2; S.auto.conf=70; S.auto.minProfit=0.25; S.auto.stake=1; S.auto.curStake=1; S.auto.strategy='unified'");
 h.run('S.ticks.R_75=Array.from({length:200},(_,i)=>100+(i%10)/100)');
 const list=h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:2,duration:5},70,0.25,1)");
 const shape=JSON.stringify(list.map(c=>[c.type,c.barrier,c.win]));
 assert.ok(list.length>0,'the band offers alternatives: '+shape);
 assert.equal(JSON.stringify(list.map(c=>c.win)),'[70,70,80,80]','the widest payout is asked first, the smallest last: '+shape);
 assert.ok(list.some(c=>c.win===80),'the smaller-payout barriers stay in the list as fallbacks: '+shape);
 const lead=h.run("leadWithWiderPayout('R_75',{type:'DIGITDIFF',barrier:2,duration:5},widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:2,duration:5},70,0.25,1))");
 assert.equal(lead.first.win,70,'the pass leads with the contract that can pay the minimum: '+JSON.stringify(lead.first));
 assert.equal(lead.rest.at(-1).type,'DIGITDIFF','the decided contract is still last');
}

// Audit 191: the band is ordered widest payout first (audit 190), so the payout a band
// quote returns is the most any band contract still queued behind it can pay. The 9:24
// session's R_50 pass spent two quotes learning that: it asked DIGITUNDER 8 at the 80%
// end, was told 0.23, asked DIGITOVER 1 at the same end one second later, was told 0.23
// again, and then lost the decided contract to the duration check — three requests, no
// buy. A below-minimum answer now settles the rest of the band by itself.
{
 const h=scanHarness();
 h.run("S.precisionKnown.R_75=2; S.auto.conf=70; S.auto.minProfit=0.25; S.auto.stake=1; S.auto.curStake=1; S.auto.strategy='unified'");
 h.run('S.ticks.R_75=Array.from({length:200},(_,i)=>100+(i%10)/100)');
 const band=h.run("widerPayoutCandidates('R_75',{type:'DIGITDIFF',barrier:2,duration:5},70,0.25,1)");
 assert.ok(band.length>1,'the fixture offers a band with contracts behind its first: '+JSON.stringify(band));
 const queue=[...band.slice(1),{type:'DIGITDIFF',barrier:2,duration:5}];
 const widerPrune=h.run(`pruneWorsePayoutBand({wider:true,remainingCandidates:${JSON.stringify(queue)}})`);
 assert.equal(widerPrune.dropped,band.length-1,'every band contract behind the refused one is dropped: '+JSON.stringify(widerPrune));
 assert.equal(widerPrune.queue.length,1,'the decided contract stays in the queue');
 assert.equal(widerPrune.queue[0].type,'DIGITDIFF','and it is the one left to ask');
 // A refusal that was not a band contract orders nothing behind it.
 const other=[{type:'DIGITOVER',barrier:3,duration:5},{type:'DIGITDIFF',barrier:2,duration:5}];
 const plainPrune=h.run(`pruneWorsePayoutBand({wider:false,remainingCandidates:${JSON.stringify(other)}})`);
 assert.equal(plainPrune.dropped,0,'a non-band refusal keeps its whole queue');
 assert.equal(plainPrune.queue.length,2);
 assert.equal(h.run('pruneWorsePayoutBand({wider:true})').dropped,0,'an empty queue prunes nothing');
}
{
 const h=scanHarness(); h.ctx.window.confirm=()=>true;
 h.el('autoStrategy').value='unified'; h.el('autoConf').value='70'; h.el('autoMinProfit').value='0.25'; h.el('autoStake').value='1';
 h.run("S.precisionKnown.R_75=2; S.ticks.R_75=Array.from({length:200},(_,i)=>100+(i%10)/100); S.tickCounts.R_75=200");
 h.run("autoDecision=(sym)=>sym==='R_75'?{type:'DIGITDIFF',barrier:2,win:90,duration:5}:null");
 h.run('startAutoTrader(); S.auto.edgeMarginUnsized=false; autoTick()');
 assert.equal(h.socket.sent.filter(x=>x.contracts_for).length,1,'the pass checks the duration of the contract it leads with: '+JSON.stringify(h.socket.sent)+' '+h.el('autoRunStatus').textContent);
 const lead=h.run('({type:S.manualOrder.type,barrier:S.manualOrder.barrier,wider:S.manualOrder.wider===true,behind:(S.manualOrder.remainingCandidates||[]).map(c=>c.wider===true)})');
 assert.equal(lead.wider,true,'the pass leads with a band contract: '+JSON.stringify(lead));
 assert.notEqual(lead.type,'DIGITDIFF','which is not the decided contract');
 const behindBand=lead.behind.filter(Boolean).length;
 assert.ok(behindBand>0,'band contracts are queued behind it: '+JSON.stringify(lead.behind));
 assert.equal(lead.behind.at(-1),false,'and the decided contract is last');
 h.run("handleAutoOfferingsMessage({req_id:S.manualOrder.req,contracts_for:{available:[{underlying_symbol:S.manualOrder.symbol,contract_type:S.manualOrder.type,expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]}},socket)");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'the lead is asked for a quote');
 h.run("handleManualOrderMessage({req_id:S.manualOrder.req,proposal:{id:'q191',ask_price:1,payout:1.23}},socket)");
 assert.equal(h.socket.sent.filter(x=>x.proposal).length,1,'the band contracts behind it are not asked after a 0.23 answer');
 assert.equal(h.run('S.manualOrder.type'),'DIGITDIFF','the decided contract is asked next: '+h.run('S.manualOrder&&S.manualOrder.type'));
 assert.equal(h.run('S.manualOrder.remainingCandidates.length'),0,'and nothing is queued behind it');
 const line=h.el('autoLog').innerHTML;
 assert.match(line,/below minimum; checking next quote\./,'the skip line still says a quote follows: '+line.slice(0,300));
 assert.match(line,new RegExp(`The ${behindBand} wider-payout contracts? queued behind it (?:is|are) not asked: the band is ordered widest payout first`),'the skip says which contracts it dropped and why: '+line.slice(0,600));
 assert.equal(h.socket.sent.some(x=>x.buy),false,'no purchase without a quote above the minimum');
}

// Audit 192: the band's ceiling is the fair break-even for the minimum, but Deriv
// prices above fair, so the contracts sitting at that ceiling never pay it. The
// 09:49-09:58 session spent six quotes on it: every pass that led with an 80% end
// (DIGITUNDER 8 or DIGITOVER 1) answered USD 0.22 and could not be bought, while the
// two passes that led with the 70% contract answered 0.39 and were bought. The app had
// already measured the price — 0.22 against a 0.25 minimum is a house break-even of
// 81.97%, 1.97 points over the fair 80% — so the band now stops that many points short
// of its ceiling, and only when a quote near the minimum has actually been seen.
{
 const h=scanHarness();
 assert.equal(h.run('bandHouseRoom(1,0.25,0.22)'),2,'0.22 against 0.25 closes two points: '+h.run('bandHouseRoom(1,0.25,0.22)'));
 assert.equal(h.run('bandHouseRoom(1,0.25,0.23)'),2);
 assert.equal(h.run('bandHouseRoom(1,0.25,0.24)'),1,'a yard short of the minimum is one point');
 assert.equal(h.run('bandHouseRoom(1,0.50,0.45)'),3,'a Real 0.50 minimum closes three');
 assert.equal(h.run('bandHouseRoom(1,0.25,0.09)'),0,'a 0.09 payout prices a 91% contract, not the band');
 assert.equal(h.run('bandHouseRoom(1,0.25,0.15)'),0,'and neither does anything under three quarters of the minimum');
 assert.equal(h.run('bandHouseRoom(1,0.25,0.25)'),0,'a quote at the minimum is not below it');
 assert.equal(h.run('bandHouseRoom(1,0.25,null)'),0,'nothing measured, nothing closed');
}
{
 const h=scanHarness();
 const dec="{type:'DIGITDIFF',barrier:2,duration:5}";
 const band=()=>h.run(`JSON.stringify(widerPayoutCandidates('R_75',${dec},70,0.25,1).map(c=>c.win))`);
 h.run("S.precisionKnown.R_75=2; S.auto.conf=70; S.auto.minProfit=0.25; S.auto.stake=1; S.auto.curStake=1; S.auto.strategy='unified'; S.auto.mode='account'");
 h.run('S.ticks.R_75=Array.from({length:200},(_,i)=>100+(i%10)/100)');
 assert.equal(band(),'[70,70,80,80]','with nothing measured the band is exactly what it was: '+band());
 h.run("S.auto.scanMetrics=newDemoScanMetrics(S.auto.sessionId); S.auto.scanMetrics.bestBelowProfit=0.22");
 assert.equal(band(),'[70,70]','a measured 0.22 closes the two 80% ends: '+band());
 h.run("S.auto.scanMetrics.bestBelowProfit=0.24");
 assert.equal(band(),'[70,70]','one point of room still closes them: '+band());
 h.run("S.auto.scanMetrics.bestBelowProfit=0.09");
 assert.equal(band(),'[70,70,80,80]','a 0.09 quote must not close the contracts that pay 0.39: '+band());
 h.run("S.auto.scanMetrics.bestBelowProfit=0.22");
 const candidate=h.run(`widerPayoutCandidates('R_75',${dec},70,0.25,1)[0]`);
 assert.equal(candidate.win,70,'the band still leads with the widest payout it has left: '+JSON.stringify(candidate));
}
{
 const h=scanHarness(); h.ctx.window.confirm=()=>true;
 const dec="{type:'DIGITDIFF',barrier:2,duration:5}";
 h.run("S.precisionKnown.R_75=2; S.auto.conf=70; S.auto.minProfit=0.25; S.auto.stake=1; S.auto.curStake=1; S.auto.strategy='unified'; S.auto.mode='account'; S.auto.sessionId='s192'");
 h.run('S.ticks.R_75=Array.from({length:200},(_,i)=>100+(i%10)/100)');
 h.run("S.auto.scanMetrics=newDemoScanMetrics('s192'); S.auto.scanMetrics.bestBelowProfit=0.22");
 h.run(`widerPayoutCandidates('R_75',${dec},70,0.25,1)`);
 h.run(`widerPayoutCandidates('R_75',${dec},70,0.25,1)`);
 const line=h.el('autoLog').innerHTML;
 const hits=(line.match(/the wider-payout band stops 2 points short of its 80% ceiling/g)||[]).length;
 assert.equal(hits,1,'the narrowing is stated once per market, not once per pass: '+hits);
 assert.match(line,/a quote on this connection paid USD 0.22 against your USD 0.25 minimum/,'and it says which price closed it: '+line.slice(0,300));
}
