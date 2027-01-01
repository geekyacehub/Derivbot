'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');

// The quote readout is a card; this reads what the card displays as text.
const renderedText = node => String(node.innerHTML).replace(/<[^>]*>/g, '');
function harness(){
  const elements=new Map(), sockets=[];
  function el(id){if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(node){this.children.push(node)}});return elements.get(id);}
  const store=new Map(); const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  class WS{constructor(){this.readyState=0;this.sent=[];sockets.push(this)}send(s){this.sent.push(JSON.parse(s))}open(){this.readyState=1;this.onopen()}message(d){this.onmessage({data:JSON.stringify(d)})}close(){this.readyState=3;this.onclose?.({code:1000,reason:''})}}
  const ctx=vm.createContext({console,URL,WebSocket:WS,localStorage,document:{getElementById:el,createElement:()=>({}),addEventListener(){}},window:{confirm:()=>true},setTimeout(){},clearTimeout(){}});
  vm.runInContext(source,ctx); const run=s=>vm.runInContext(s,ctx);
  run("globalThis.actualOnTick=onTick; onTick=()=>{}; SYMBOLS.forEach(s=>{S.ticks[s.sym]=[];S.candles[s.sym]=[]})");
  for(const [id,v] of Object.entries({contractType:'DIGITEVEN',barrier:'5',stake:'1',duration:'5'}))el(id).value=v;
  return {ctx,run,el,sockets};
}
for(const kind of ['new','legacy']){
  const h=harness();h.el('autoSymbol').value='R_75';
  if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
  else h.run("tryConnect('token')");
  const ws=h.sockets[0];ws.open();
  if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
  const discovery=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1);
  assert.ok(discovery,`${kind}: discovery must be requested`);
  assert.equal(ws.sent.filter(x=>x.ticks).length,0);
  h.run('buyContract()'); assert.equal(ws.sent.filter(x=>x.proposal).length,0,'block unverified market');
  ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_50'},{symbol:'R_75'},{symbol:'CRASH500',is_trading_suspended:1},{symbol:'NOT_CONFIGURED'},{symbol:'__proto__'},{symbol:'<img>'}]});
  assert.deepEqual(ws.sent.filter(x=>x.ticks).map(x=>x.ticks),['R_75','R_50']);
  assert.equal(h.run('S.activeMarkets.length'),3);
  assert.equal(h.run("S.activeMarkets.includes('__proto__')"),false);
  assert.equal(h.run("S.activeMarkets.includes('<img>')"),false);
  assert.equal(ws.sent.filter(x=>x.ticks==='NOT_CONFIGURED').length,0,'new markets must be lazy subscribed');
  h.run("subscribeLiveSymbol('NOT_CONFIGURED'); subscribeLiveSymbol('NOT_CONFIGURED')");
  assert.equal(ws.sent.filter(x=>x.ticks==='NOT_CONFIGURED').length,1,'on-demand subscription must not duplicate');
  assert.equal(h.el('autoSymbol').value,'R_75');
  ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_10'}]});
  assert.equal(ws.sent.filter(x=>x.ticks).length,3,'ignore duplicate discovery');
  const r75=ws.sent.find(x=>x.ticks==='R_75');
  h.run('buyContract()');const quote=ws.sent.find(x=>x.proposal);assert.ok(quote);
  ws.message({req_id:r75.req_id,error:{message:'Invalid symbol'}});
  assert.equal(h.run("S.activeMarkets.includes('R_75')"),false);
  assert.equal(h.run('S.manualOrder'),null,'failed subscription cancels pending quote');
  assert.equal(h.run('S.selected'),'R_75','unavailable selection is never replaced silently');
  assert.equal(h.el('symbolSelect').value,'');assert.equal(h.el('autoSymbol').value,'');
  ws.message({req_id:quote.req_id,proposal:{id:'stale',ask_price:1,payout:1.9}});
  assert.equal(ws.sent.filter(x=>x.buy).length,0,'stale quote cannot cause buy');
}
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;
 ws.message({req_id:req,error:{message:'unavailable'}});assert.equal(h.run('S.activeMarkets.length'),0);h.run('buyContract()');assert.equal(ws.sent.filter(x=>x.proposal).length,0);
}
// Discovered on-demand markets have actionable empty cards; selecting subscribes once.
{
 const h=harness(); h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;
 const hostileDisplayName='<img src=x onerror=alert(1)>';
 ws.message({req_id:req,active_symbols:[{underlying_symbol:'R_75',display_name:hostileDisplayName},{underlying_symbol:'frxEURUSD',display_name:hostileDisplayName}]});
 h.el('watchlistGrid').querySelectorAll=()=>[];h.run('renderWatchlist()');
 assert.match(h.el('watchlistGrid').innerHTML,/data-csp-click="selectSymbol\('frxEURUSD'\)"/);
 assert.match(h.el('watchlistGrid').innerHTML,/Select to load ticks/);
 for(const id of ['watchlistGrid','snapshotGrid','tickerTrack']) assert.doesNotMatch(h.el(id).innerHTML,/onerror=alert|<img/,'broker display names are not interpolated into market markup');
 // Even when the dynamic-market card takes its populated branch, its display
 // name is the validated symbol code, not the broker-provided display name.
 h.run("S.ticks.frxEURUSD=Array(50).fill(100.01); S.tickTimes.frxEURUSD=Date.now(); S.precisionKnown.frxEURUSD=2; renderWatchlist(); renderSnapshot(); renderTicker(); renderSignals()");
 for(const id of ['watchlistGrid','snapshotGrid','tickerTrack','signalCards','signalTable','dashSignals']) assert.doesNotMatch(h.el(id).innerHTML,/onerror=alert|<img/,'broker display names remain excluded from rendered market and signal HTML');
 assert.equal(ws.sent.filter(x=>x.ticks==='frxEURUSD').length,0);
 h.run("renderMainChart=renderDigits=renderDigitWorkspace=renderBotWorkspace=updateProposal=updatePriceChip=drawLineChart=()=>{}; selectSymbol('frxEURUSD'); selectSymbol('frxEURUSD')");
 assert.equal(ws.sent.filter(x=>x.ticks==='frxEURUSD').length,1);assert.equal(ws.sent.some(x=>x.buy||x.proposal),false);
}
// The typed market filter survives every re-render: the search box is the
// single source of truth, so a view switch or refresh cannot show unfiltered
// markets underneath a filter the user can still see.
{
 const h=harness();
 h.el('watchlistGrid').querySelectorAll=()=>[];
 h.el('marketSearch').value='boom';
 h.run('renderWatchlist()');
 assert.match(h.el('watchlistGrid').innerHTML,/Boom 1000 Index/);
 assert.doesNotMatch(h.el('watchlistGrid').innerHTML,/Volatility 75/,'the argument-less render honours the box');
 h.run("S.connected=true; S.feed='deriv'; renderWatchlist()");
 assert.doesNotMatch(h.el('watchlistGrid').innerHTML,/Volatility 75/,'a connection-driven re-render keeps the filter');
 h.el('marketSearch').value='';
 h.run('renderWatchlist()');
 assert.match(h.el('watchlistGrid').innerHTML,/Volatility 75/);
 h.el('marketSearch').value='crash';
 h.run('renderWatchlist()');
 assert.match(h.el('watchlistGrid').innerHTML,/Crash 500 Index/);
 assert.doesNotMatch(h.el('watchlistGrid').innerHTML,/Volatility 75/,'a changed box value is honoured on the next render');
 h.run("renderWatchlist('')");
 assert.match(h.el('watchlistGrid').innerHTML,/Volatility 75/,'an explicit empty filter still clears the list');
}
// The connection log keeps a bounded tail instead of growing for a whole session.
{
 const h=harness(),log=h.el('connectLog');
 log.removeChild=function(node){const index=this.children.indexOf(node);if(index>=0)this.children.splice(index,1);};
 h.run("for(let i=0;i<250;i++)logConn('line '+i)");
 assert.equal(log.children.length,200,'older lines are dropped once the log exceeds the cap');
 assert.match(log.children.at(-1).textContent,/line 249/,'the newest line is kept');
}
// Market changes require 11 observed prices and describe ten tick intervals, not a daily return.
{
 const h=harness();h.el('watchlistGrid').querySelectorAll=()=>[];
 h.run("S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.selected='R_75'; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array(10).fill(100); renderWatchlist(); renderSnapshot(); renderTicker(); updatePriceChip()");
 for(const id of ['watchlistGrid','snapshotGrid','tickerTrack','priceChip']){assert.match(h.el(id).innerHTML,/10-tick change unavailable/);assert.doesNotMatch(h.el(id).innerHTML,/0\.00%/);}
 h.run("S.ticks.R_75=[100,...Array(9).fill(100),101]; renderWatchlist(); renderSnapshot(); renderTicker(); updatePriceChip()");
 for(const id of ['watchlistGrid','snapshotGrid','tickerTrack','priceChip'])assert.match(h.el(id).innerHTML,/\+1\.00%.*\/ 10 ticks/);
 h.run("S.ticks.R_75[10]=99; renderWatchlist()");assert.match(h.el('watchlistGrid').innerHTML,/−1\.00%/);
 h.run("S.ticks.R_75[10]=100.001; renderWatchlist()");assert.match(h.el('watchlistGrid').innerHTML,/\+&lt;0\.01%/);
 h.run("S.ticks.R_75[10]=100; renderWatchlist()");assert.match(h.el('watchlistGrid').innerHTML,/>0\.00%/);
 assert.equal(h.run('observedTenTickChange([0,...Array(10).fill(1)])'),null);
}
// Another market's ticks must not revive stale selected-market dashboard metrics.
{
 const h=harness();h.ctx.document.querySelector=()=>null;
 h.run(`Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.feedGeneration=7; S.activeMarkets=['R_75','R_50']; S.selected='R_75'; S.precisionKnown.R_75=2; S.ticks.R_75=Array(50).fill(100.01); S.tickCounts.R_75=50; S.tickTimes.R_75=100000; S.aiLog=[{modelVersion:AI_MODEL_VERSION,feedGeneration:7,source:'deriv',sym:'R_75',createdTick:50,resolved:null,digit:1,conf:20,dist:[10,20,10,10,10,10,10,10,5,5]}]; renderTicker=renderSession=drawLineChart=settleMock=autoTick=()=>{}; aiPredict=()=>null; actualOnTick('R_50')`);
 assert.equal(h.el('heroDigit').textContent,1);assert.match(h.el('heroAI').textContent,/1 \(20\.0%\)/);
 h.run("Date.now=()=>111201; actualOnTick('R_50')");
 for(const id of ['heroDigit','heroEdge','heroParity','heroAI'])assert.equal(h.el(id).textContent,'—');
 h.run("Date.now=()=>112500; S.tickTimes.R_75=Date.now(); S.tickCounts.R_75=51; actualOnTick('R_50')");
 assert.equal(h.el('heroDigit').textContent,1);assert.equal(h.el('heroAI').textContent,'—','prediction from an older tick is not current');
 h.run("S.aiLog[0].createdTick=51; S.aiLog[0].resolved=true; Date.now=()=>114000; actualOnTick('R_50')");assert.equal(h.el('heroAI').textContent,'—','resolved prediction is not current');
}
// Inconsistent precision or unsafe parsed prices cannot feed digit decisions.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;ws.message({req_id:req,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run("Date.now=()=>100000; receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2},S.ws); S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; S.monitor.running=true; S.monitor.symbol='R_75'; digitRecorder.running=true; digitRecorder.symbol='R_75'; globalThis.stops=[]; stopAutoTrader=()=>{stops.push('bot');S.auto.running=false}; stopQuoteMonitor=()=>{stops.push('monitor');S.monitor.running=false}; stopDigitRecorder=()=>{stops.push('recorder');digitRecorder.running=false}; receiveDerivTick({symbol:'R_75',quote:100.015,pip_size:2},S.ws)");
 assert.equal(h.run('S.ticks.R_75.length'),0);assert.equal(h.run('S.precisionKnown.R_75'),undefined);assert.equal(h.run('S.tickTimes.R_75'),undefined);
 assert.deepEqual(Array.from(h.run('stops')).sort(),['bot','monitor','recorder']);assert.equal(ws.sent.some(x=>x.buy),false);
 for(const data of ["{quote:true,pip_size:2}","{quote:1,pip_size:-1}","{quote:9007199254740992,pip_size:0}"]){
   h.run(`receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2},S.ws); receiveDerivTick({symbol:'R_75',...${data}},S.ws)`);
   assert.equal(h.run('S.ticks.R_75.length'),0);assert.equal(h.run('S.precisionKnown.R_75'),undefined);
 }
 h.run("receiveDerivTick({symbol:'R_75',quote:'100.20',pip_size:2},S.ws)");assert.equal(h.run('S.ticks.R_75.length'),1);assert.equal(h.run("lastDigit(S.ticks.R_75[0],'R_75')"),0);
 assert.equal(h.run('reliableDigitQuote(0.000001,6)'),true);assert.equal(h.run('reliableDigitQuote(100.015,2)'),false);
}
// Actual WebSocket tick handlers require an active subscription correlation.
for(const kind of ['new','legacy']){
 const h=harness();
 if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})"); else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'},{symbol:'R_50'},{symbol:'EXTRA'}]});
 const r75=ws.sent.find(x=>x.ticks==='R_75').req_id, r50=ws.sent.find(x=>x.ticks==='R_50').req_id;
 const tick=(symbol,quote=100.01)=>({symbol,quote,pip_size:2});
 ws.message({tick:tick('R_75')});ws.message({req_id:r50,tick:tick('R_75')});ws.message({req_id:r75,echo_req:{ticks:'R_50'},tick:tick('R_75')});
 ws.message({req_id:r75,tick:tick('EXTRA')});assert.equal(h.run('S.ticks.R_75.length'),0);assert.equal(h.run('S.ticks.EXTRA.length'),0);
 ws.message({req_id:r75,subscription:{id:'s75'},echo_req:{ticks:'R_75'},tick:tick('R_75')});
 ws.message({subscription:{id:'s75'},tick:tick('R_75',100.02)});assert.equal(h.run('S.ticks.R_75.length'),2);
 ws.message({req_id:r75,subscription:{id:'different'},tick:tick('R_75')});ws.message({subscription:{id:'s75'},tick:tick('R_50')});ws.message({req_id:r50,subscription:{id:'s75'},tick:tick('R_50')});
 assert.equal(h.run('S.ticks.R_75.length'),2);assert.equal(h.run('S.ticks.R_50.length'),0);
 ws.message({req_id:r50,tick:tick('R_50')});assert.equal(h.run('S.ticks.R_50.length'),1);
 assert.equal(ws.sent.some(x=>x.buy||x.proposal),false);
}
// Privacy-safe connection diagnostics summarize checks without exposing identifiers.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=private-secret',{account_id:'VRTC_PRIVATE',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;ws.message({req_id:req,active_symbols:[{symbol:'R_75'},{symbol:'R_50'}]});
 const r75=ws.sent.find(x=>x.ticks==='R_75').req_id,r50=ws.sent.find(x=>x.ticks==='R_50').req_id;const tick={symbol:'R_75',quote:100.01,pip_size:2};
 ws.message({tick});ws.message({req_id:r50,tick});ws.message({req_id:r75,echo_req:{ticks:'R_50'},tick});ws.message({req_id:r75,subscription:{id:'private-sub'},tick});
 ws.message({req_id:r75,subscription:{id:'different-sub'},tick});ws.message({req_id:r75,subscription:{id:'private-sub'},tick:{...tick,quote:100.015}});
 h.run('renderTickDiagnostics()');const output=h.el('tickDiagnostics').textContent;
 assert.match(output,/correlated messages \(before quote checks\): 2/);assert.match(output,/request mismatch 1/);assert.match(output,/echo mismatch 1/);assert.match(output,/invalid or conflicting subscription 1/);assert.match(output,/missing correlation 1/);assert.match(output,/invalid quote or precision 1/);
 assert.doesNotMatch(output,/VRTC_PRIVATE|private-secret|private-sub|different-sub|token|wss:/);assert.equal(ws.sent.some(x=>x.buy||x.proposal),false);
 ws.close();assert.match(h.el('tickDiagnostics').textContent,/Connect to Deriv/);assert.equal(h.run('S.tickDiagnostics'),null);
}
// Indicator displays retain small calculated values and identify tick-grouped calculations.
{
 const h=harness();h.ctx.document.querySelector=()=>({id:'view-markets'});
 h.el('watchlistGrid').querySelectorAll=()=>[];
 h.run(`Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.selected='R_75'; S.precisionKnown.R_75=5; symByCode('R_75').pip=5; S.tickTimes.R_75=Date.now(); S.ticks.R_75=Array.from({length:40},(_,i)=>1+i/100000); buildCandles('R_75',60); var indicators=Object.fromEntries(computeIndicators('R_75')); renderIndicators()`);
 assert.notEqual(h.run("indicators['SMA 20']"),'1.00');assert.notEqual(h.run("indicators['MACD']"),'0.00');
 assert.notEqual(h.run("indicators['Momentum 10']"),'0.00');assert.notEqual(h.run("indicators['Volatility σ (20 ticks)']"),'0.00');
 assert.match(h.el('indicatorFreshness').textContent,/Recent browser tick/);
 assert.equal(h.run("S.candles.R_75.some(c=>Object.hasOwn(c,'t'))"),false,'tick-grouped candles have no invented timestamps');
 h.run("S.ticks.R_75=Array(20).fill(1.25); indicators=Object.fromEntries(computeIndicators('R_75'))");assert.equal(h.run("indicators['Volatility σ (20 ticks)']"),'0.00');
 h.run("S.ticks.R_75=Array(19).fill(1.25); indicators=Object.fromEntries(computeIndicators('R_75'))");assert.equal(h.run("indicators['Volatility σ (20 ticks)']"),'—');
 h.run('Date.now=()=>110001; renderIndicators()');assert.match(h.el('indicatorFreshness').textContent,/stale/);
 h.run("S.feed='simulation'; renderIndicators()");assert.match(h.el('indicatorFreshness').textContent,/Waiting for Deriv/);
 h.run(`Date.now=()=>120000; S.feed='deriv'; S.tickTimes.R_75=120000; S.ticks.R_75=Array.from({length:50},(_,i)=>1+i/100000); drawLineChart=renderTicker=renderSession=renderWatchlist=renderMainChart=settleMock=autoTick=()=>{}; aiPredict=()=>null; actualOnTick('R_50')`);
 const previous=h.el('indicatorTable').innerHTML;
 h.run(`Date.now=()=>121500; S.tickTimes.R_75=121500; S.ticks.R_75.push(1.01); actualOnTick('R_50')`);
 assert.notEqual(h.el('indicatorTable').innerHTML,previous,'indicator table refreshes while Market Monitor is active');

}
// Empty denominators do not become fake zero-percent frequencies.
{
 const h=harness();h.run(`Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.selected='R_75'; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.ticks.R_75=Array(50).fill(100); drawBars=()=>{}; setupCanvas=()=>({ctx:{clearRect(){},beginPath(){},arc(){},fill(){},fillText(){}},w:400,h:200}); renderDigits()`);
 assert.match(h.el('parityPanel').innerHTML,/Rise \(non-flat moves\)<\/span><b class="up">—/);
 assert.match(h.el('parityPanel').innerHTML,/Fall \(non-flat moves\)<\/span><b class="down">—/);
 assert.match(h.el('transitionMatrix').innerHTML,/<th>0 \(49\)<\/th>/);assert.match(h.el('transitionMatrix').innerHTML,/<th>1 \(0\)<\/th><td class="matrix-value">—<\/td>/);
 h.run(`S.ticks.R_75=[...Array(51).fill(100),...Array.from({length:9},(_,i)=>100+(i+1)/100)]; renderSignals()`);
 assert.match(h.el('signalCards').innerHTML,/9 non-flat moves · 50 unchanged excluded/);
 assert.match(h.el('signalTable').innerHTML,/9 non-flat moves · 50 unchanged excluded/);
 assert.match(h.el('dashSignals').innerHTML,/9 non-flat moves · 50 unchanged excluded/);
}
// Equal-frequency digits are all shown; historic observations are not labelled as a best trade.
{
 const h=harness();h.run(`Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.selected='R_75'; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); drawBars=()=>{}; setupCanvas=()=>({ctx:{clearRect(){},beginPath(){},arc(){},fill(){},fillText(){}},w:400,h:200}); S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%2)/100); renderDigits()`);
 assert.match(h.el('parityPanel').innerHTML,/Most observed match digits<\/span><b>0, 1 · 25\/50 each \(50\.0%\)/);
 assert.match(h.el('parityPanel').innerHTML,/Most observed non-match digits<\/span><b>2, 3, 4, 5, 6, 7, 8, 9 · 50\/50 each \(100\.0%\)/);
 assert.match(h.el('streakPanel').innerHTML,/Least observed digits<\/span><b>2, 3, 4, 5, 6, 7, 8, 9 · 0\/50 each/);
 assert.doesNotMatch(h.el('parityPanel').innerHTML,/Best Matches|Best Differs/);
 h.run(`S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); renderDigits()`);
 assert.match(h.el('streakPanel').innerHTML,/0, 1, 2, 3, 4, 5, 6, 7, 8, 9 · 5\/50 each/);
 h.run(`S.ticks.R_75=[100.01,100.01,100.02]; renderDigits()`);
 assert.match(h.el('parityPanel').innerHTML,/Most observed match digits<\/span><b>1 · 2\/3 \(66\.7%\)/);
 assert.doesNotMatch(h.el('parityPanel').innerHTML,/1 · 2\/3 each/);
}
// Every barrier partitions actual observed digits into over, equal and under.
{
 const h=harness();h.run(`Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.selected='R_75'; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); drawBars=()=>{}; setupCanvas=()=>({ctx:{clearRect(){},beginPath(){},arc(){},fill(){},fillText(){}},w:400,h:200}); S.ticks.R_75=[100.00,100.01,100.01,100.05,100.09]; renderDigits()`);
 const rawTable=h.el('overUnderTable').innerHTML;assert.match(rawTable,/aria-label="Prepare over 1 read-only quote"[^>]*disabled/);
 const table=rawTable.replace(/<button[^>]*>/g,'').replace(/<\/button>/g,'').replace(/<span data-count>(.*?)<\/span>/g,'$1').replace(/<span data-percent>/g,'<span>').replace(/<td data-equal="\d+">/g,'<td>');
 assert.match(table,/<th scope="col">Equal<\/th>/);
 assert.match(table,/<th scope="row">1<\/th><td>2 <span>\(40\.0%\)<\/span><\/td><td>2 <span>\(40\.0%\)<\/span><\/td><td>1 <span>\(20\.0%\)<\/span>/);
 assert.match(table,/<th scope="row">0<\/th><td>4 <span>\(80\.0%\)<\/span><\/td><td>1 <span>\(20\.0%\)<\/span><\/td><td>0 <span>\(0\.0%\)<\/span>/);
 assert.match(table,/<th scope="row">9<\/th><td>0 <span>\(0\.0%\)<\/span><\/td><td>1 <span>\(20\.0%\)<\/span><\/td><td>4 <span>\(80\.0%\)<\/span>/);
 assert.equal((table.match(/scope="row"/g)||[]).length,10);assert.equal(h.sockets.length,0);
 h.run(`S.ticks.R_75=[]; renderDigits()`);assert.match(h.el('overUnderTable').textContent,/Waiting/);
 assert.match(fs.readFileSync('index.html','utf8'),/Equal is neither/);
}
// Current Deriv API schema returns underlying_symbol rather than symbol.
{
 const h=harness(); h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0]; ws.open(); const req=ws.sent.find(x=>x.active_symbols).req_id;
 ws.message({req_id:req,active_symbols:[{underlying_symbol:'R_75',underlying_symbol_name:'Volatility 75 Index',is_trading_suspended:0},{underlying_symbol:'frxEURUSD',is_trading_suspended:0},{underlying_symbol:'R_50',is_trading_suspended:1},{underlying_symbol:'<script>',is_trading_suspended:0}]});
 assert.equal(h.run("S.activeMarkets.includes('R_75')"),true);
 assert.equal(h.run("S.activeMarkets.includes('frxEURUSD')"),true);
 assert.equal(h.run("S.activeMarkets.includes('R_50')"),false);
 assert.equal(h.run("S.activeMarkets.includes('<script>')"),false);
 assert.ok(ws.sent.some(x=>x.ticks==='R_75'));
 h.run("subscribeLiveSymbol('frxEURUSD')");
 assert.ok(ws.sent.some(x=>x.ticks==='frxEURUSD'));
}
// Recheck manual account guards after the user confirms the quote.
for(const change of [
  'S.balance=0.5',
  "S.risk.maxStakePct=0.05;localStorage.setItem('dbx_risk',JSON.stringify(S.risk))",
  "S.activeMarkets=[]",
  "S.currency='EUR'",
  'Date.now=()=>100000',
  "S.manualOrder={phase:'proposal',req:777,symbol:'R_50'}",
]){
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;
 ws.message({req_id:req,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run('Date.now=()=>1000; S.balanceReceivedAt=Date.now(); buyContract()');const quote=ws.sent.find(x=>x.proposal);
 h.ctx.window.confirm=()=>{h.run(change);return true;};
 ws.message({req_id:quote.req_id,proposal:{id:'p',ask_price:1,payout:1.9}});
 assert.equal(ws.sent.some(x=>x.buy),false,`no buy after ${change}`);
 assert.equal(h.run('S.uncertainOrder'),null);
 if(change.includes('S.manualOrder=')) assert.equal(h.run('S.manualOrder.req'),777,'must not clear a different order');
}
// Open positions come from a request-correlated Deriv portfolio snapshot.
for(const kind of ['new','legacy']){
 const h=harness();
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();
 if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const req=ws.sent.find(x=>x.portfolio===1);
 assert.ok(req,`${kind}: portfolio snapshot requested`);
 assert.equal(req.subscribe,undefined,'portfolio is a snapshot, not a fabricated live subscription');
 ws.message({req_id:req.req_id+1,portfolio:{contracts:[{contract_id:55}]}});
 assert.equal(h.run('S.accountPortfolio'),null,'unrelated responses ignored');
 ws.message({req_id:req.req_id,portfolio:{contracts:[{contract_id:55,underlying_symbol:'R_75',contract_type:'DIGITEVEN',buy_price:1,currency:'USD',longcode:'<img src=x onerror=alert(1)>'}]}});
 assert.equal(h.run('S.accountPortfolio.contracts.length'),1);
 assert.equal(h.el('openCount').textContent,'1 in snapshot');
 assert.equal(h.el('openContracts').children.at(-1).textContent.includes('<img'),true,'external descriptions are text nodes, not HTML');
 assert.equal(h.run('S.accountContracts.length'),0,'portfolio data must not fabricate local tracking');
 h.run("S.uncertainOrder={accountId:'VRTC1'}; fetchPortfolio()");
 const second=ws.sent.filter(x=>x.portfolio===1).at(-1);
 ws.message({req_id:second.req_id,portfolio:{contracts:[]}});
 assert.ok(h.run('S.uncertainOrder'),'empty portfolio must not resolve an uncertain buy');
 assert.equal(h.el('openContracts').textContent,'No open positions in the last Deriv snapshot.');
 h.run('fetchPortfolio(); invalidatePortfolio()');
 const stale=ws.sent.filter(x=>x.portfolio===1).at(-1);
 ws.message({req_id:stale.req_id,portfolio:{contracts:[{contract_id:88}]}});
 assert.equal(h.run('S.accountPortfolio'),null,'a snapshot invalidated by an order must not return');
 h.run('fetchPortfolio()'); const malformed=ws.sent.filter(x=>x.portfolio===1).at(-1);
 ws.message({req_id:malformed.req_id,portfolio:{contracts:null}});
 assert.equal(h.run('S.accountPortfolio'),null);
 assert.equal(h.run('S.portfolioStatus'),'unavailable');
}
console.log('Live market discovery and unavailable-symbol handling checks passed');
// A demo bot must not buy if tick freshness or precision expires while waiting for a quote.
for(const change of ["S.tickTimes.R_75=Date.now()-11000", "delete S.precisionKnown.R_75"]){
 const h=harness(); h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0]; ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;
 ws.message({req_id:req,active_symbols:[{underlying_symbol:'R_75'}]});
 for(const [id,value] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'10',autoSL:'10',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'}))h.el(id).value=value;
 h.run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+i%10/100); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader(); autoTick()");
 const quote=ws.sent.find(x=>x.proposal); assert.ok(quote);
 h.run(change); ws.message({req_id:quote.req_id,proposal:{id:'stale-bot',ask_price:1,payout:1.9}});
 assert.equal(ws.sent.some(x=>x.buy),false,change); assert.equal(h.run('S.auto.running'),false);
}
{
 const h=harness(); h.run("S.bots=defaultBots(); runBot('kelly')");
 assert.notEqual(h.el('autoRecovery').value,'none','simulator-only preset must not silently turn into fixed staking');
}
console.log('Demo quote freshness and preset mode checks passed');
// Read-only account statement requests are correlated and never change order state.
for(const kind of ['new','legacy']){
 const h=harness();
 if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open(); if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 h.run("S.uncertainOrder={accountId:'VRTC1'}; S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN'}]; fetchStatement()");
 const req=ws.sent.filter(x=>x.statement===1).at(-1);
 assert.deepEqual({limit:req.limit,offset:req.offset},{limit:100,offset:0});
 ws.message({req_id:req.req_id+1,statement:{transactions:[]}});
 assert.equal(h.run('S.statementStatus'),'loading');
 ws.message({req_id:req.req_id,statement:{transactions:[{action_type:'<img>',amount:-1,contract_id:123,transaction_time:1700000000},{action_type:'sell',amount:1.9,contract_id:123,transaction_time:1700000001}]}});
 assert.equal(h.run('S.accountStatement.transactions.length'),2);
 assert.match(h.el('accountStatement').children.at(-2).textContent,/<img>.*locally tracked OPEN/);
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN','statement does not infer settlement');
 assert.ok(h.run('S.uncertainOrder'),'statement does not clear ambiguity');
 h.run('fetchStatement(); invalidatePortfolio()'); const stale=ws.sent.filter(x=>x.statement===1).at(-1);
 ws.message({req_id:stale.req_id,statement:{transactions:[]}});
 assert.equal(h.run('S.accountStatement'),null,'invalidated snapshot cannot return');
 h.run('fetchStatement()'); const invalid=ws.sent.filter(x=>x.statement===1).at(-1);
 ws.message({req_id:invalid.req_id,statement:{transactions:null}});
 assert.equal(h.run('S.statementStatus'),'unavailable');
 h.run('fetchStatement()'); const old=ws.sent.filter(x=>x.statement===1).at(-1); h.run('disconnectDeriv()');
 ws.message({req_id:old.req_id,statement:{transactions:[]}});
 assert.equal(h.run('S.accountStatement'),null,'disconnect clears statement');
}
console.log('Read-only account statement checks passed');
// History pagination keeps the same cutoff, isolates requests and cannot clear warnings.
{
 const h=harness(); h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0]; ws.open(); h.run('fetchStatement()');
 const first=ws.sent.filter(x=>x.statement===1).at(-1); assert.equal(first.offset,0); assert.ok(Number.isSafeInteger(first.date_to));
 ws.message({req_id:first.req_id,statement:{transactions:Array.from({length:100},(_,i)=>({action_type:'buy',transaction_time:1700000000,amount:-1,contract_id:i+1}))}});
 h.run('pageStatement(1)'); const next=ws.sent.filter(x=>x.statement===1).at(-1);
 assert.equal(next.offset,100); assert.equal(next.date_to,first.date_to);
 ws.message({req_id:next.req_id,statement:{transactions:[{action_type:'sell',amount:2,contract_id:2}]}});
 const n=ws.sent.length; h.run('pageStatement(1)'); assert.equal(ws.sent.length,n,'short page does not suggest more');
 h.run('pageStatement(-1)'); const previous=ws.sent.filter(x=>x.statement===1).at(-1); assert.equal(previous.offset,0); assert.equal(previous.date_to,first.date_to);
}
console.log('Statement pagination checks passed');
// Both manual and demo bot proposals use the current Deriv proposal schema.
for(const kind of ['new','legacy']){
 const h=harness();
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();
 if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1);
 ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.el('contractType').value='DIGITOVER'; h.run('buyContract()'); const manual=ws.sent.filter(x=>x.proposal).at(-1);
 assert.equal(manual.underlying_symbol,'R_75',`${kind} manual`);
 assert.equal(Object.hasOwn(manual,'symbol'),false);
 assert.equal(manual.barrier,'5');
 ws.message({req_id:manual.req_id,error:{message:'No quote'}});
 for(const [id,value] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'10',autoSL:'10',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'}))h.el(id).value=value;
 h.run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%10<9?0.09:0.02)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader(); autoTick()");
 const bot=ws.sent.filter(x=>x.proposal).at(-1);
 assert.notEqual(bot.req_id,manual.req_id);
 assert.equal(bot.underlying_symbol,'R_75',`${kind} bot`);
 assert.equal(Object.hasOwn(bot,'symbol'),false);
 assert.equal(ws.sent.some(x=>x.buy),false,'no purchase merely from requesting a quote');
}
console.log('Current proposal symbol schema checks passed');
// Opt-in demo quote search skips low-profit quotes without buying them.
function searchHarness(){
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const discovery=ws.sent.filter(x=>x.active_symbols).at(-1);
 ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 // A minimum above the demo floor, so item 140 leaves the form alone and a 1.09
 // quote is below it in every scenario below.
 for(const [id,value] of Object.entries({autoStake:'1',autoMaxTrades:'1',autoTP:'10',autoSL:'1',autoConf:'0',autoMinProfit:'0.31',autoRecovery:'none',autoStrategy:'over_under',autoSymbol:'R_75'}))h.el(id).value=value;
 h.el('autoQuoteSearch').checked=true;
 h.run("Date.now=()=>100000; S.balanceReceivedAt=Date.now(); S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%10<9?0.09:0.02)); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader(); autoTick()");
 return {h,ws};
}
{
 const {h,ws}=searchHarness(); const q1=ws.sent.filter(x=>x.proposal).at(-1); assert.ok(q1);
 ws.message({req_id:q1.req_id,proposal:{id:'low',ask_price:1,payout:1.09}});
 const q2=ws.sent.filter(x=>x.proposal).at(-1);
 assert.notEqual(q1.req_id,q2.req_id); assert.equal(ws.sent.filter(x=>x.buy).length,0);
 assert.ok(q1.contract_type!==q2.contract_type || q1.barrier!==q2.barrier,'next quote is a different contract');
 ws.message({req_id:q1.req_id,proposal:{id:'late',ask_price:1,payout:2}});
 assert.equal(ws.sent.filter(x=>x.buy).length,0,'late quote cannot buy');
 ws.message({req_id:q2.req_id,proposal:{id:'qualified',ask_price:1,payout:1.5}});
 assert.equal(ws.sent.filter(x=>x.buy).length,1); assert.equal(ws.sent.filter(x=>x.buy)[0].buy,'qualified');
 assert.ok(h.run('S.uncertainOrder'),'write-ahead marker retained');
}

// The purchase line is the only log record of what was actually bought. A search
// can quote up to eighteen barriers of the same type, so a line without the
// barrier cannot be read back to the contract it bought.
{
 const {h,ws}=searchHarness();
 const quote=ws.sent.filter(x=>x.proposal).at(-1);
 const barrier=/^(DIGITOVER|DIGITUNDER|DIGITMATCH|DIGITDIFF)$/.test(quote.contract_type)?` barrier ${quote.barrier}`:'';
 ws.message({req_id:quote.req_id,proposal:{id:'terms',ask_price:1,payout:1.5}});
 const buy=ws.sent.filter(x=>x.buy).at(-1); assert.equal(buy.buy,'terms');
 ws.message({req_id:buy.req_id,buy:{contract_id:4242}});
 const log=h.el('autoLog').innerHTML;
 assert.match(log,new RegExp(`Demo account BUY R_75 ${quote.contract_type}${barrier} · ${quote.duration} ticks · USD 1\\.00 · contract 4242`),'the purchase line names the contract it bought');
 assert.doesNotMatch(log,/account BUY[^<]*undefined/,'a purchase line never says undefined');
 // The stored contract keeps the terms, so the settlement that follows can name
 // the same contract instead of only its type.
 assert.equal(h.run('S.accountContracts[0].barrier'),Number(quote.barrier),'the stored contract keeps its barrier, including zero');
 assert.equal(h.run('S.accountContracts[0].dur'),quote.duration,'the stored contract keeps its duration');
 ws.message({proposal_open_contract:{contract_id:4242,is_sold:1,profit:.5},subscription:{id:'terms-sub'}});
 const settledLog=h.el('autoLog').innerHTML;
 assert.match(settledLog,new RegExp(`✅ WIN R_75 ${quote.contract_type}${barrier} · ${quote.duration} ticks · contract 4242 — USD \\+0\\.50`),'the settlement names the contract it settled');
 assert.doesNotMatch(settledLog,/WIN[^<]*undefined/,'a settlement never says undefined');
}
// The exclusion panel exists to say why a contract is not being bought, so it
// names each one and its reason instead of only counting them.
{
 const {h}=searchHarness();
 const remember=(order,source)=>h.run(`rememberRejectedDuration(${JSON.stringify({accountId:'VRTC1',currency:'USD',botSessionId:h.run('S.auto.sessionId'),...order})},S.ws,${JSON.stringify(source)})`);
 remember({symbol:'R_75',type:'DIGITOVER',barrier:0,dur:5},'barrier');
 assert.match(h.el('autoDurationBlocks').textContent,/^1 exact contract skipped on this connection: R_75 DIGITOVER barrier 0 · 5 ticks \(barrier rejected\)\./,'one skipped contract is named with its reason');
 remember({symbol:'R_75',type:'DIGITUNDER',barrier:9,dur:5},'offerings');
 remember({symbol:'R_50',type:'DIGITDIFF',barrier:3,dur:5},'unclear');
 const text=h.el('autoDurationBlocks').textContent;
 assert.match(text,/3 exact contracts skipped on this connection: R_75 DIGITOVER barrier 0 · 5 ticks \(barrier rejected\), R_75 DIGITUNDER barrier 9 · 5 ticks \(outside reported ranges\), R_50 DIGITDIFF barrier 3 · 5 ticks \(duration unverified\)\./,'every skipped contract is named with its own reason');
 assert.doesNotMatch(text,/exact contract\(s\)|Latest:|undefined|NaN/,'no count-only line, no repeated latest line, no placeholders');
 for(let b=0;b<7;b++) remember({symbol:'R_75',type:'DIGITOVER',barrier:b+1,dur:5},'rejected');
 assert.match(h.el('autoDurationBlocks').textContent,/10 exact contracts skipped on this connection: .* and 2 more\./,'a long list is cut short, not hidden');
 assert.doesNotMatch(h.el('autoDurationBlocks').textContent,/undefined|NaN/);
}
// A gain and a loss are signed the same way: the currency first, the sign on the
// number, so the two settlement lines can be compared at a glance.
{
 const {h,ws}=searchHarness();
 const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'sign',ask_price:1,payout:1.5}});
 const buy=ws.sent.filter(x=>x.buy).at(-1);
 ws.message({req_id:buy.req_id,buy:{contract_id:6161}});
 ws.message({proposal_open_contract:{contract_id:6161,is_sold:1,profit:-1},subscription:{id:'sign-sub'}});
 const loss=h.el('autoLog').innerHTML;
 assert.match(loss,/❌ LOSS .* — USD -1\.00 · Session P\/L USD -1\.00/,'a loss keeps the sign on the number');
 assert.doesNotMatch(loss,/\+(USD|\$)|(USD|\$) \+-/,'nothing puts the sign before the currency');
 assert.equal(h.run("signedPnl(-0.5,'USD')"),'USD -0.50','a loss signs the number');
 assert.equal(h.run("signedPnl(0.5,'USD')"),'USD +0.50','a gain signs the number the same way');
 assert.equal(h.run("signedPnl(0,'USD')"),'USD 0.00','zero carries no sign');
 assert.equal(h.run("signedPnl(-1234.5,'USD')"),'USD -1,234.50','thousands are grouped with the sign');
 h.run("S.auto.pnl=0.5; S.auto.trades=2; S.auto.wins=1; S.auto.losses=0; renderAutoStats()");
 const stats=h.el('autoStats').innerHTML;
 assert.match(stats,/USD \+0\.50<\/b><span>Total profit\/loss/,'a gain is signed on the number too');
 assert.match(stats,/USD \+0\.50<\/b><span>Average result/,'the average result is signed the same way');
 assert.match(h.run('sessionReportText()'),/session P\/L: USD \+0\.50/,'the report signs a gain the same way');
 assert.doesNotMatch(stats,/\+USD|USD \+-|USD --/,'the panel has one sign position');
 h.run("S.auto.pnl=0; renderAutoStats(); S.auto.trades=0; S.auto.wins=0; S.auto.losses=0");
 assert.match(h.el('autoStats').innerHTML,/USD 0\.00<\/b><span>Total profit\/loss/,'zero carries no sign');
 assert.match(h.run('sessionReportText()'),/session P\/L: USD 0\.00/,'the report agrees on zero');
}
// Quote snapshots are shown in browser time, like every other time in the panel,
// and name the contract in the same terms shape the log uses.
{
 const {h}=searchHarness();
 h.run("recordManualQuoteSnapshot({ws:S.ws,accountId:'VRTC1',currency:'USD',symbol:'R_75',type:'DIGITOVER',barrier:0,dur:5},1,1.6)");
 const rows=h.el('manualQuoteHistoryRows').textContent;
 assert.match(rows,/R_75 DIGITOVER barrier 0 · 5 ticks · ask USD 1\.00 · payout USD 1\.60 · net at payout ≈ USD 0\.60/,'a snapshot names the contract it was for');
 assert.doesNotMatch(rows,/T\d\d:\d\d:\d\d\.\d\d\dZ/,'a snapshot time is browser time, not a UTC ISO stamp');
 assert.doesNotMatch(rows,/undefined|NaN/);
 assert.match(h.el('manualQuoteHistoryStatus').textContent,/1 past snapshot\(s\)/);
}
// A reset zeroes the counters but not the session. The report must say so, or it
// reads as a session that opened no trades beside a list that holds a settled one.
{
 const {h,ws}=searchHarness();
 const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'reset',ask_price:1,payout:1.5}});
 const buy=ws.sent.filter(x=>x.buy).at(-1);
 ws.message({req_id:buy.req_id,buy:{contract_id:7272}});
 ws.message({proposal_open_contract:{contract_id:7272,is_sold:1,profit:.5},subscription:{id:'reset-sub'}});
 h.run("stopAutoTrader('Wait for settlement.')");
 assert.doesNotMatch(h.run('sessionReportText()'),/Counters were reset/,'a session that was not reset says nothing about a reset');
 h.run('resetAutoStats()');
 const report=h.run('sessionReportText()');
 assert.match(report,/Trades opened: 0 · won: 0 · lost: 0 · session P\/L: USD 0\.00/,'the reset zeroes the counters');
 assert.match(report,/Counters were reset at .+ \(browser time\)\. Trades settled before the reset are not counted above; the session's local records and Deriv still list them\./,'the report says its counters were reset');
 assert.match(h.el('autoSessionContractStatus').textContent,/1 local record\(s\): 0 open, 1 settled/,'the settled record the line points at is still listed');
 assert.doesNotMatch(report,/undefined|NaN/,'a reset report carries no placeholders');
}
// A record saved before the terms were stored still settles into a readable line.
{
 const {h,ws}=searchHarness();
 const quote=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:quote.req_id,proposal:{id:'legacy',ask_price:1,payout:1.5}});
 const buy=ws.sent.filter(x=>x.buy).at(-1);
 ws.message({req_id:buy.req_id,buy:{contract_id:5151}});
 h.run("S.accountContracts=S.accountContracts.map(c=>({...c,barrier:undefined,dur:undefined}))");
 ws.message({proposal_open_contract:{contract_id:5151,is_sold:1,profit:0},subscription:{id:'legacy-sub'}});
 const log=h.el('autoLog').innerHTML;
 assert.match(log,/Account contract 5151 \(R_75 DIGIT[A-Z]+\) settled at break-even; verify in Deriv\./,'a break-even settlement names the contract it settled');
 assert.doesNotMatch(log,/undefined|NaN/,'missing stored terms are omitted, not printed');
}
{
 const {h,ws}=searchHarness();
 for(let i=0;i<18;i++){
  const q=ws.sent.filter(x=>x.proposal).at(-1);
  ws.message({req_id:q.req_id,proposal:{id:'low'+i,ask_price:1,payout:1.09}});
 }
 assert.equal(ws.sent.filter(x=>x.proposal).length,18,'bounded search');
 assert.equal(h.run('S.auto.scanMetrics.requests'),18);assert.equal(h.run('S.auto.scanMetrics.below'),18);assert.equal(h.run('S.auto.scanMetrics.meets'),0);
 assert.equal(ws.sent.filter(x=>x.buy).length,0); assert.equal(h.run('S.auto.running'),true);
 assert.equal(h.run('S.manualOrder'),null); h.run('autoTick()'); assert.equal(ws.sent.filter(x=>x.proposal).length,18,'do not repeat without a new tick');
 assert.match(h.el('autoLog').innerHTML,/Quote skipped: R_75 DIGIT[A-Z]+( barrier \d+)? · 5 ticks — approximate potential profit/,'final rejection names the contract it refused');
}
// A candidate beyond the previous six-quote limit can qualify.
{
 const {h,ws}=searchHarness();
 for(let i=0;i<6;i++){
  const q=ws.sent.filter(x=>x.proposal).at(-1);
  ws.message({req_id:q.req_id,proposal:{id:'low-'+i,ask_price:1,payout:1.09}});
 }
 const seventh=ws.sent.filter(x=>x.proposal).at(-1);
 assert.equal(ws.sent.filter(x=>x.proposal).length,7);
 assert.equal(ws.sent.filter(x=>x.buy).length,0);
 ws.message({req_id:seventh.req_id,proposal:{id:'seventh-qualifies',ask_price:1,payout:1.5}});
 assert.equal(ws.sent.filter(x=>x.buy).length,1);
 assert.equal(ws.sent.filter(x=>x.buy)[0].buy,'seventh-qualifies');
}
{
 const {h,ws}=searchHarness(); const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,error:{message:'<script>service refused quote</script>'}});
 assert.equal(ws.sent.filter(x=>x.buy).length,0);
 assert.match(h.el('autoLog').innerHTML,/Quote request for R_\d+ [A-Z]+(?: barrier \d+)?(?: · \d+ ticks)? failed: unclassified broker error\. No purchase was sent/,'a refused quote names the contract and is not reported as an order error');
 assert.doesNotMatch(h.el('autoLog').innerHTML,/Deriv order error/,'no order was sent');assert.doesNotMatch(h.el('autoLog').innerHTML,/service refused quote|script/,'raw broker error text must not be shown');
}
for(const change of ['stopAutoTrader()', 'S.balance=0.5', 'Date.now=()=>110001', "S.accountId='VRTC2'"]){
 const {h,ws}=searchHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 h.run(change); ws.message({req_id:q.req_id,proposal:{id:'low',ask_price:1,payout:1.09}});
 assert.equal(ws.sent.filter(x=>x.proposal).length,1,`${change} cannot request another quote`);
 assert.equal(ws.sent.filter(x=>x.buy).length,0,`${change} cannot buy`);
}
console.log('Bounded opt-in demo quote search checks passed');
// Research monitor uses genuine proposal messages and browser-observed ticks, never buys.
function monitorHarness(kind='new'){
 const h=harness();
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1);
 ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'},{underlying_symbol:'R_50'}]});
 for(const [id,value] of Object.entries({autoStake:'1',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'over_under',autoSymbol:'R_75'}))h.el(id).value=value;
 h.run("Date.now=()=>100000; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); S.candles.R_75=[]; S.tickCounts.R_75=50; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; startQuoteMonitor(); receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:1},S.ws)");
 return {h,ws};
}
for(const kind of ['new','legacy']){
 const {h,ws}=monitorHarness(kind);const q=ws.sent.filter(x=>x.proposal).at(-1);assert.ok(q,kind);
 assert.equal(q.underlying_symbol,'R_75');assert.equal(q.duration,5);
 ws.message({req_id:q.req_id+999,proposal:{id:'other',ask_price:1,payout:2}});
 assert.equal(h.run('S.monitor.observation'),null,'unrelated quote ignored');
 ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.63}});
 assert.equal(h.run('S.monitor.observation.ticks'),0);
 for(let i=0;i<4;i++)h.run(`receiveDerivTick({symbol:'R_75',quote:100.05,pip_size:2,epoch:${i+2}},S.ws)`);
 assert.equal(h.run('S.monitor.records.length'),0,'requires five subsequent ticks');
 h.run("receiveDerivTick({symbol:'R_50',quote:200,pip_size:2,epoch:10},S.ws)");
 assert.equal(h.run('S.monitor.observation.ticks'),4,'other markets do not resolve observation');
 h.run("receiveDerivTick({symbol:'R_75',quote:100.09,pip_size:2,epoch:6},S.ws)");
 assert.equal(h.run('S.monitor.records.length'),1);
 assert.equal(h.run('S.monitor.records[0].digit'),9);
 assert.equal(ws.sent.some(x=>x.buy),false,'monitor must never buy');
 assert.equal(h.run('S.uncertainOrder'),null);
 assert.equal(h.run('S.accountContracts.length'),0,'monitor must not create tracked contracts');
 assert.match(h.el('monitorSummary').textContent,/Not contract results/);
 h.run('stopQuoteMonitor("test stop")');
 const proposals=ws.sent.filter(x=>x.proposal).length;
 h.run("receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:7},S.ws)");
 assert.equal(ws.sent.filter(x=>x.proposal).length,proposals,'stop prevents requests');
}
// Account trading and auto-start cannot run alongside a read-only monitor.
{
 const {h,ws}=monitorHarness();const count=ws.sent.length;
 h.run('buyContract(); startAutoTrader(); armDemoAutoStart()');
 assert.equal(ws.sent.length,count);assert.equal(h.run('S.auto.running'),false);
}
// Incomplete observations cannot become apparently valid results.
for(const interruption of ['precision','gap','disconnect']){
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.63}});
 if(interruption==='precision')h.run("receiveDerivTick({symbol:'R_75',quote:100.2,pip_size:1,epoch:2},S.ws)");
 if(interruption==='gap')h.run("Date.now=()=>111001; receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:2},S.ws)");
 if(interruption==='disconnect')ws.close();
 assert.equal(h.run('S.monitor.running'),false,interruption);
 assert.equal(h.run('S.monitor.records.length'),0);
 assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 h.run('stopQuoteMonitor("test")');ws.message({req_id:q.req_id,proposal:{id:'late',ask_price:1,payout:2}});
 assert.equal(h.run('S.monitor.observation'),null);assert.equal(ws.sent.some(x=>x.buy),false);
}
console.log('Read-only quote monitoring checks passed');
// Monitor quote-search skips below-threshold prices and observes only a qualifying quote.
{
 const {h,ws}=monitorHarness();
 h.run('stopQuoteMonitor("restart");'); h.el('autoQuoteSearch').checked=true; h.run('startQuoteMonitor(); S.tickCounts.R_75++; monitorObservedTick("R_75",100.02)');
 const first=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:first.req_id,proposal:{id:'low',ask_price:1,payout:1.09}});
 const next=ws.sent.filter(x=>x.proposal).at(-1);
 assert.notEqual(next.req_id,first.req_id);assert.equal(ws.sent.some(x=>x.buy),false);
 ws.message({req_id:next.req_id,proposal:{id:'qualifies',ask_price:1,payout:1.63}});
 assert.ok(h.run('S.monitor.observation'));
 for(let i=0;i<5;i++)h.run(`receiveDerivTick({symbol:'R_75',quote:100.04,pip_size:2,epoch:${i+2}},S.ws)`);
 assert.equal(h.run('S.monitor.records.length'),1);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run('stopQuoteMonitor("done"); startQuoteMonitor()');
 assert.equal(h.run('S.monitor.running'),false,'existing session must be exported or cleared');
}
// Quote errors and stale quotes stop rather than creating observations or orders.
for(const problem of ['error','late']){
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 if(problem==='error')ws.message({req_id:q.req_id,error:{message:'quote failed'}});
 else {h.run('Date.now=()=>110001');ws.message({req_id:q.req_id,proposal:{id:'late',ask_price:1,payout:2}});}
 assert.equal(h.run('S.monitor.running'),false);assert.equal(h.run('S.monitor.records.length'),0);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Export labels observations explicitly and contains no hypothetical P/L.
{
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.63}});
 for(let i=0;i<5;i++)h.run(`receiveDerivTick({symbol:'R_75',quote:100.09,pip_size:2,epoch:${i+2}},S.ws)`);
 let exported=''; h.ctx.Blob=class {constructor(chunks){exported=chunks.join('')}};
 h.ctx.URL={createObjectURL:()=> 'blob:test',revokeObjectURL(){}};
 h.ctx.document.createElement=()=>({click(){}});
 h.run('exportQuoteMonitor()');
 assert.match(exported,/Condition met \(not settlement\)/);
 assert.match(exported,/R_75/);assert.doesNotMatch(exported,/profit\/loss|simulated profit/i);
 assert.equal(ws.sent.some(x=>x.buy),false);
}
// Even/Odd monitoring requests parity quotes without a barrier and evaluates only
// the fifth subsequent browser-observed tick, never a purchased contract.
for(const kind of ['new','legacy']) for(const parity of ['even','odd']){
 const {h,ws}=monitorHarness(kind);h.run('stopQuoteMonitor("switch")');
 h.el('autoStrategy').value='even_odd';h.el('autoQuoteSearch').checked=false;
 h.run(`S.ticks.R_75=Array(50).fill(${parity==='even'?'100.02':'100.01'}); S.tickCounts.R_75=100; startQuoteMonitor(); monitorObservedTick('R_75',100.02)`);
 const q=ws.sent.filter(x=>x.proposal).at(-1);
 const expected=parity==='even'?'DIGITEVEN':'DIGITODD';
 assert.equal(q.contract_type,expected,`${kind} ${parity}`);
 assert.equal(Object.hasOwn(q,'barrier'),false,'parity proposals must omit barrier');
 assert.equal(q.underlying_symbol,'R_75');assert.equal(q.duration,5);
 ws.message({req_id:q.req_id,proposal:{id:'parity-quote',ask_price:1,payout:1.9}});
 assert.equal(h.run('S.monitor.observation.barrier'),null);
 // Changing the UI while running must not change the captured strategy or outcome.
 h.el('autoStrategy').value='over_under';
 for(let i=0;i<5;i++)h.run(`receiveDerivTick({symbol:'R_75',quote:${parity==='even'?'100.04':'100.03'},pip_size:2,epoch:${i+2}},S.ws)`);
 assert.equal(h.run('S.monitor.records.length'),1);assert.equal(h.run('S.monitor.records[0].matched'),true);
 assert.equal(h.run('S.monitor.records[0].type'),expected);assert.equal(h.run('S.monitor.records[0].barrier'),null);
 assert.equal(ws.sent.some(x=>x.buy),false);
}
// Opposite parity must not be counted as a match, and a score filter must be respected.
{
 const {h,ws}=monitorHarness();h.run('stopQuoteMonitor("switch")'); h.el('autoStrategy').value='even_odd';
 h.run("S.ticks.R_75=Array(50).fill(100.02); S.tickCounts.R_75=100; startQuoteMonitor(); monitorObservedTick('R_75',100.02)");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'even',ask_price:1,payout:1.9}});
 for(let i=0;i<5;i++)h.run(`receiveDerivTick({symbol:'R_75',quote:100.03,pip_size:2,epoch:${i+2}},S.ws)`);
 assert.equal(h.run('S.monitor.records[0].matched'),false);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=monitorHarness();h.run('stopQuoteMonitor("switch")');h.el('autoStrategy').value='even_odd';h.el('autoConf').value='70';
 h.run("S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%2)/100); S.tickCounts.R_75=100; startQuoteMonitor(); monitorObservedTick('R_75',100.02)");
 assert.equal(ws.sent.filter(x=>x.proposal).length,1,'parity below score filter must not request a new quote');
 assert.equal(h.run('S.monitor.running'),true);
}
{
 const {h,ws}=monitorHarness();h.run('stopQuoteMonitor("switch")');h.el('autoStrategy').value='even_odd';h.el('autoQuoteSearch').checked=true;
 const before=ws.sent.length;h.run('startQuoteMonitor()');
 assert.equal(h.run('S.monitor.running'),false);assert.match(h.el('toast').textContent,/Turn off Over\/Under quote search/);assert.equal(ws.sent.length,before);
}
console.log('Even/Odd read-only monitoring checks passed');
// Correlated reconnect recovery checks known local contracts only; unknown buys stay uncertain.
for(const kind of ['new','legacy']){
 const h=harness();
 h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; S.uncertainOrder={accountId:'VRTC1'}");
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const request=ws.sent.find(x=>x.proposal_open_contract===1 && x.contract_id===123 && x.req_id);
 assert.ok(request,`${kind} reconnect requests a correlated snapshot`);assert.equal(request.subscribe,undefined);
 ws.message({req_id:request.req_id,proposal_open_contract:{contract_id:999,is_sold:1,profit:'10'}});
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN','mismatched ID cannot settle record');
 assert.match(h.el('recoveryStatus').textContent,/mismatched/);
 ws.message({req_id:request.req_id,proposal_open_contract:{contract_id:123,is_sold:1,profit:'10'}});
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN','late response to used ID ignored');
 h.run('refreshTrackedContracts()');const retry=ws.sent.filter(x=>x.proposal_open_contract===1 && x.req_id).at(-1);
 ws.message({req_id:retry.req_id,proposal_open_contract:{contract_id:123,is_sold:1,profit:' '}});
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN','blank profit cannot fabricate a zero settlement');
 h.run('refreshTrackedContracts()');const good=ws.sent.filter(x=>x.proposal_open_contract===1 && x.req_id).at(-1);
 ws.message({req_id:good.req_id,proposal_open_contract:{contract_id:123,is_sold:1,profit:'-1.00'}});
 assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');assert.equal(h.run('S.accountContracts[0].profit'),-1);
 assert.ok(h.run('S.uncertainOrder'),'known contract does not resolve uncertain purchase');
 const after=ws.sent.length;ws.message({req_id:good.req_id,proposal_open_contract:{contract_id:123,is_sold:1,profit:'2'}});
 assert.equal(h.run('S.accountContracts[0].profit'),-1);assert.equal(ws.sent.length,after,'duplicates cannot reapply');
}
// Socket or account changes, broker errors and invalid status must never settle a record.
for(const bad of ['error','missing-status','account-change','disconnect']){
 const h=harness();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const q=ws.sent.find(x=>x.proposal_open_contract===1 && x.req_id);
 if(bad==='account-change')h.run("S.accountId='VRTC2'");
 if(bad==='disconnect')ws.close();
 if(bad==='error')ws.message({req_id:q.req_id,error:{message:'not available'}});
 else ws.message({req_id:q.req_id,proposal_open_contract:{contract_id:123,...(bad==='missing-status'?{}:{is_sold:1}),profit:1}});
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN',bad);
}
console.log('Correlated account recovery checks passed');
// Timeouts and persistence failures do not silently resolve a known open contract.
{
 const h=harness();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const initial=ws.sent.find(x=>x.proposal_open_contract===1 && x.req_id);
 ws.message({req_id:initial.req_id,error:{message:'retry'}});
 const callbacks=[];h.ctx.setTimeout=fn=>callbacks.push(fn);
 h.run('refreshTrackedContracts()');const timed=ws.sent.filter(x=>x.proposal_open_contract===1 && x.req_id).at(-1);
 callbacks.at(-1)();assert.match(h.el('recoveryStatus').textContent,/timed out/);
 ws.message({req_id:timed.req_id,proposal_open_contract:{contract_id:123,is_sold:1,profit:'1'}});
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN','timed-out response cannot resolve');
 h.run('refreshTrackedContracts()');const saving=ws.sent.filter(x=>x.proposal_open_contract===1 && x.req_id).at(-1);
 h.ctx.localStorage.setItem=()=>{throw Error('blocked')};
 ws.message({req_id:saving.req_id,proposal_open_contract:{contract_id:123,is_sold:1,profit:'1'}});
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN');assert.match(h.el('recoveryStatus').textContent,/Could not save/);
}
// Statement page reconciliation is read-only and requires a unique, complete pair.
for(const kind of ['new','legacy']){
 const h=harness();
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'SETTLED',symbol:'R_75',type:'DIGITOVER',currency:'USD',stake:1,profit:0.63,createdAt:1000}]; S.uncertainOrder={accountId:'VRTC1'}; fetchStatement()");
 const req=ws.sent.filter(x=>x.statement===1).at(-1);
 ws.message({req_id:req.req_id,statement:{transactions:[
  {action_type:'buy',transaction_id:1,contract_id:123,amount:-1,transaction_time:100},
  {action_type:'sell',transaction_id:2,reference_id:1,contract_id:123,amount:1.63,transaction_time:110},
  {action_type:'buy',transaction_id:3,contract_id:999,amount:-1,transaction_time:100}
 ]}});
 assert.match(h.el('accountStatement').children.map(x=>x.textContent).join(' '),/matches local stake and P\/L/);
 assert.match(h.el('accountStatement').children.map(x=>x.textContent).join(' '),/not tracked locally/);
 assert.ok(h.run('S.uncertainOrder'));assert.equal(h.run('S.accountContracts[0].profit'),.63);
 h.run('S.accountContracts[0].profit=0.6; renderStatement()');
 assert.match(h.el('accountStatement').children.map(x=>x.textContent).join(' '),/DIFFERENCE/);
}
{
 const h=harness();
 h.run("var snapshot={accountId:'VRTC1',currency:'USD',transactions:[{contractId:'1',action:'buy',amount:-1,time:10,transactionId:'10'},{contractId:'1',action:'sell',amount:1.63,time:11,transactionId:'11'}]}; var local=[{id:'1',accountId:'VRTC1',status:'SETTLED',currency:'USD',stake:1,profit:.63}]");
 assert.equal(h.run('compareStatementPage(snapshot,local)[0].status'),'matches local stake and P/L');
 for(const change of ["snapshot.transactions.pop()", "snapshot.transactions[1].transactionId='10'", "snapshot.transactions[1].amount=null", "snapshot.transactions[1].time=9", "snapshot.transactions.push({...snapshot.transactions[1]})"]){
  h.run(`var backup=JSON.stringify(snapshot); ${change}`);
  assert.equal(h.run('compareStatementPage(snapshot,local)[0].status'),'incomplete or ambiguous page',change);
  h.run('snapshot=JSON.parse(backup)');
 }
 h.run("snapshot.transactions[1].referenceId='10'");assert.equal(h.run('compareStatementPage(snapshot,local)[0].status'),'matches local stake and P/L');
 h.run("snapshot.transactions[1].referenceId='99'");assert.equal(h.run('compareStatementPage(snapshot,local)[0].status'),'incomplete or ambiguous page');
 h.run("snapshot.transactions[1].referenceId=''; snapshot.transactions[1].referenceInvalid=true");assert.equal(h.run('compareStatementPage(snapshot,local)[0].status'),'incomplete or ambiguous page');
 h.run("snapshot.transactions[1].referenceInvalid=false; local.push({...local[0]})");assert.match(h.run('compareStatementPage(snapshot,local)[0].status'),/duplicate local records/);
 h.run('local.pop()');
 h.run("local[0].status='OPEN'");assert.match(h.run('compareStatementPage(snapshot,local)[0].status'),/needs review/);
}
console.log('Read-only statement page comparison checks passed');
// A response from the previous account currency cannot be shown as current data.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();h.run('fetchStatement()');const req=ws.sent.filter(x=>x.statement===1).at(-1);
 h.run("S.currency='EUR'");ws.message({req_id:req.req_id,statement:{transactions:[]}});
 assert.equal(h.run('S.accountStatement'),null);
}

// Preserve and validate broker sell references when mapping response rows.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'SETTLED',currency:'USD',stake:1,profit:.63}]; fetchStatement()");
 const req=ws.sent.filter(x=>x.statement===1).at(-1);
 ws.message({req_id:req.req_id,statement:{transactions:[{action_type:'buy',transaction_id:1,contract_id:123,amount:-1,transaction_time:100},{action_type:'sell',transaction_id:2,reference_id:999,contract_id:123,amount:1.63,transaction_time:110}]}});
 assert.match(h.el('accountStatement').children.map(x=>x.textContent).join(' '),/incomplete or ambiguous page/);
}

// Account snapshot errors are visible but never display arbitrary broker text.
for(const kind of ['portfolio','statement']){
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();
 if(kind==='statement') h.run('fetchStatement()');
 const req=ws.sent.filter(x=>x[kind]===1).at(-1);
 ws.message({req_id:req.req_id,error:{code:'PermissionDenied',message:'secret-token-must-not-display'}});
 const text=h.el(kind==='portfolio'?'openContracts':'accountStatement').textContent;
 assert.match(text,/PermissionDenied/);assert.match(text,new RegExp('Request '+req.req_id));assert.doesNotMatch(text,/secret-token/);
 if(kind==='portfolio') h.run('fetchPortfolio()'); else h.run('fetchStatement()');
 const retry=ws.sent.filter(x=>x[kind]===1).at(-1);
 ws.message({req_id:retry.req_id,error:{code:'secret-token-must-not-display',message:'secret-token-must-not-display'}});
 assert.match(h.el(kind==='portfolio'?'openContracts':'accountStatement').textContent,/unclassified broker error/);
 assert.doesNotMatch(h.el(kind==='portfolio'?'openContracts':'accountStatement').textContent,/secret-token/);
 assert.equal(h.run(kind==='portfolio'?'S.accountPortfolio':'S.accountStatement'),null);
}
// Small account-currency amounts must not be displayed as zero or pass fixed-cent tolerances.
{
 const h=harness();
 assert.equal(h.run('fmtAccountAmount(0.00000001)'),'0.00000001');
 assert.equal(h.run('fmtAccountAmount(-0.00000001)'),'-0.00000001');
 assert.equal(h.run('fmtAccountAmount(1.9)'),'1.90');
 assert.equal(h.run('fmtAccountAmount(null)'),'—');
 h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'BTC',balance:1})");
 const ws=h.sockets[0];ws.open(); const discovery=ws.sent.find(x=>x.active_symbols);
 ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.el('stake').value='0.00000001'; let confirmation='';h.ctx.window.confirm=text=>{confirmation=text;return false};
 h.run('buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'small',ask_price:0.00000001,payout:0.000000019}});
 assert.match(confirmation,/Cost: BTC 0\.00000001; payout: BTC 0\.000000019/);
 assert.match(renderedText(h.el('proposalBox')),/Ask: BTC 0\.00000001/);
 assert.equal(ws.sent.some(x=>x.buy),false);
 h.run("var tinySnapshot={accountId:'VRTC1',currency:'BTC',transactions:[{contractId:'1',action:'buy',amount:-1e-8,time:10,transactionId:'10'},{contractId:'1',action:'sell',amount:0,time:11,transactionId:'11'}]}; var tinyLocal=[{id:'1',accountId:'VRTC1',status:'SETTLED',currency:'BTC',stake:1e-8,profit:0}]");
 assert.match(h.run('compareStatementPage(tinySnapshot,tinyLocal)[0].status'),/DIFFERENCE/,'small loss must not match zero profit');
}
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'BTC',balance:1})");
 const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 for(const [id,value] of Object.entries({autoStake:'0.00000001',autoMaxTrades:'1',autoTP:'0.001',autoSL:'0.001',autoConf:'0',autoMinProfit:'0.000000005',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'}))h.el(id).value=value;
 h.run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+i%10/100); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader(); autoTick()");
 assert.equal(ws.sent.some(x=>x.proposal||x.buy),false,'non-USD demo automation cannot silently treat BTC as USD');
 assert.equal(h.run('S.auto.running'),false);assert.match(h.el('autoRunStatus').textContent,/USD account/);
 assert.ok(h.run('amountTolerance(1e-8,1.1e-8,5e-9)')<1e-9,'small amounts must not use a fixed-cent tolerance');
}
// Account balance validation, read-only refresh, and stale response isolation.
for(const kind of ['new','legacy']){
 const h=harness();
 if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:null})");
 else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:null}});
 assert.equal(h.run('Number.isNaN(S.balance)'),true,kind+' missing balance must not be zero');
 assert.match(h.el('portfolioBox').textContent,/balance.*unavailable/i);
 const stream=ws.sent.find(x=>x.balance===1 && x.subscribe===1);assert.ok(stream?.req_id);
 for(const v of [null,true,'','0x10','not-a-number']){ws.message({req_id:stream.req_id,balance:{balance:v,currency:'USD',loginid:'VRTC1'}});assert.equal(h.run('Number.isNaN(S.balance)'),true,String(v));}
 ws.message({req_id:stream.req_id,balance:{balance:'12.345',currency:'USD',loginid:'VRTC1'}});
 assert.equal(h.run('S.balance'),12.345);assert.match(h.el('portfolioBox').textContent,/12\.345/);assert.match(h.el('portfolioBox').textContent,/may be stale/);
 ws.message({req_id:stream.req_id,balance:{balance:0,currency:'EUR',loginid:'VRTC1'}});assert.equal(h.run('S.balance'),12.345,'mismatched currency ignored');
 ws.message({req_id:stream.req_id,balance:{balance:0,currency:'USD',loginid:'VRTC2'}});assert.equal(h.run('S.balance'),12.345,'mismatched account ignored');
 h.run('refreshAccountBalance()');let req=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);assert.ok(req);assert.equal(req.subscribe,undefined);
 ws.message({req_id:req.req_id,balance:{balance:42,currency:'USD',loginid:'VRTC1'}});assert.equal(h.run('S.balance'),42);
 h.run('refreshAccountBalance()');req=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);
 ws.message({req_id:stream.req_id,balance:{balance:50,currency:'USD',loginid:'VRTC1'}});ws.message({req_id:req.req_id,balance:{balance:49,currency:'USD',loginid:'VRTC1'}});
 assert.equal(h.run('S.balance'),50,'a refresh response must not overwrite a newer subscription update');
 h.run('refreshAccountBalance()');req=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);
 ws.message({req_id:req.req_id,error:{code:'PermissionDenied',message:'secret-do-not-display'}});
 assert.match(h.el('portfolioBox').textContent,/PermissionDenied/);assert.doesNotMatch(h.el('portfolioBox').textContent,/secret-do-not-display/);assert.equal(h.run('S.balance'),50);
 const timers=[];h.ctx.setTimeout=fn=>{timers.push(fn)};h.run('refreshAccountBalance()');req=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);timers.at(-1)();
 assert.match(h.el('portfolioBox').textContent,/timed out/);ws.message({req_id:req.req_id,balance:{balance:999,currency:'USD',loginid:'VRTC1'}});
 assert.equal(h.run('S.balance'),50,'late refresh cannot replace last valid balance');
 const count=ws.sent.filter(x=>x.buy).length;h.run('refreshAccountBalance()');assert.equal(ws.sent.filter(x=>x.buy).length,count,'balance refresh never buys');
}
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',balance:1000})");
 const ws=h.sockets[0];ws.open();const discovery=ws.sent.filter(x=>x.active_symbols).at(-1);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 assert.equal(h.run('S.currency'),'','missing currency must not be invented');
 h.run('buyContract()');assert.equal(ws.sent.some(x=>x.proposal),false,'unknown currency cannot request a trade');
 const stream=ws.sent.find(x=>x.balance===1 && x.subscribe===1);ws.message({req_id:stream.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});assert.equal(h.run('S.currency'),'USD');
}
// Stale account balances are refreshed before account purchases, without replaying buys.
function staleBalanceHarness(){
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run('S.balanceReceivedAt=Date.now()-31000');return {h,ws};
}
{
 const {h,ws}=staleBalanceHarness();h.run('buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'needs-balance',ask_price:1,payout:1.9}});
 const refresh=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);assert.ok(refresh);assert.equal(ws.sent.some(x=>x.buy),false);assert.equal(h.run('S.manualOrder.phase'),'balance');
 ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});
 assert.equal(ws.sent.filter(x=>x.buy).length,1,'a valid recent balance permits the confirmed purchase');
 assert.equal(ws.sent.filter(x=>x.buy)[0].buy,'needs-balance');
}
for(const failure of ['low','error','invalid','timeout','account','expired']){
 const {h,ws}=staleBalanceHarness();const timers=[];h.ctx.setTimeout=(fn,ms)=>{timers.push({fn,ms})};
 h.run('buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'stale',ask_price:1,payout:1.9}});
 const refresh=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);assert.ok(refresh);
 if(failure==='low')ws.message({req_id:refresh.req_id,balance:{balance:.5,currency:'USD',loginid:'VRTC1'}});
 if(failure==='error')ws.message({req_id:refresh.req_id,error:{code:'PermissionDenied',message:'not available'}});
 if(failure==='invalid')ws.message({req_id:refresh.req_id,balance:{balance:null,currency:'USD',loginid:'VRTC1'}});
 if(failure==='timeout'){timers.filter(x=>x.ms===15000).at(-1).fn();ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});}
 if(failure==='account'){h.run("S.accountId='VRTC2'");ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});}
 if(failure==='expired'){h.run('Date.now=()=>131000');ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});}
 assert.equal(ws.sent.some(x=>x.buy),false,failure);assert.equal(h.run('S.manualOrder'),null,failure);assert.equal(h.run('S.uncertainOrder'),null,failure);
}
{
 const {h,ws}=staleBalanceHarness();h.run('refreshAccountBalance(); buyContract()');const refresh=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'reuse-refresh',ask_price:1,payout:1.9}});
 assert.equal(ws.sent.filter(x=>x.balance===1 && x.req_id && !x.subscribe).length,1,'existing refresh is reused');
 ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});
 assert.equal(ws.sent.filter(x=>x.buy).length,1);
}
{
 const {h,ws}=staleBalanceHarness();
 for(const [id,value] of Object.entries({autoStake:'1',autoMaxTrades:'1',autoTP:'10',autoSL:'10',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'}))h.el(id).value=value;
 h.run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+i%10/100); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader(); autoTick()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'bot-refresh',ask_price:1,payout:1.9}});
 const refresh=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);assert.ok(refresh);h.run('stopAutoTrader()');
 ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});
 assert.equal(ws.sent.some(x=>x.buy),false,'stopping while waiting for balance cancels bot purchase');
}
{
 const {h,ws}=staleBalanceHarness();
 for(const [id,value] of Object.entries({autoStake:'1',autoMaxTrades:'1',autoTP:'10',autoSL:'10',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd',autoSymbol:'R_75'}))h.el(id).value=value;
 h.run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+i%10/100); S.tickCounts.R_75=100; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.tickEpochs.R_75=Math.floor(Date.now()/1000); S.tickEpochPresent.R_75=true; startAutoTrader(); autoTick()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'expired-bot',ask_price:1,payout:1.9}});
 const refresh=ws.sent.filter(x=>x.balance===1 && x.req_id).at(-1);h.run('Date.now=()=>110001');
 ws.message({req_id:refresh.req_id,balance:{balance:1000,currency:'USD',loginid:'VRTC1'}});
 assert.equal(ws.sent.some(x=>x.buy),false,'bot quote cannot outlive its 10-second limit while refreshing');assert.equal(h.run('S.auto.running'),false);
}
// Stale markets must not appear as current scanner results or new predictions.
{
 const h=harness();h.ctx.document.querySelector=()=>null; h.run('drawBars=()=>{}; drawLineChart=()=>{}; setupCanvas=()=>({ctx:{clearRect(){},beginPath(){},arc(){},fill(){},fillText(){}},w:400,h:200})');
 h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols);ws.message({req_id:req.req_id,active_symbols:[{underlying_symbol:'R_75'},{underlying_symbol:'R_50'}]});
 h.run("S.ticks.R_75=Array.from({length:60},(_,i)=>100+i%10/100); S.ticks.R_50=S.ticks.R_75.slice(); S.precisionKnown.R_75=2; S.precisionKnown.R_50=2; S.tickCounts.R_75=60; S.tickCounts.R_50=60; S.tickTimes.R_75=100000; S.tickTimes.R_50=89999; aiPredict(false)");
 assert.equal(h.run('computeSignals().some(x=>x.sym===\'R_75\')'),true);
 assert.equal(h.run('computeSignals().some(x=>x.sym===\'R_50\')'),false,'stale other market excluded');
 assert.equal(h.run('S.aiLog[0].resolved'),null);
 h.run('Date.now=()=>110001; refreshMarketFreshness(); renderDigits()');
 assert.equal(h.run('computeSignals().length'),0);assert.match(h.el('feedStatus').textContent,/NO RECENT/);
 assert.match(h.el('digitFreshness').textContent,/historical/);
 assert.equal(h.run('S.aiLog[0].expired'),'Tick feed stale');assert.equal(h.run('aiPredict(true)'),null);
 assert.match(h.el('marketIndicator').innerHTML,/stale/);assert.equal(h.el('heroAI').textContent,'—');
 ws.message({req_id:ws.sent.find(x=>x.ticks==='R_75').req_id,tick:{symbol:'R_75',quote:100.03,pip_size:2,epoch:10}});
 assert.equal(h.run('S.ticks.R_75.length'),1,'ticks across a gap must not be mixed');
 assert.equal(h.run('S.aiLog[0].resolved'),null,'first tick after gap must not score an old prediction');
 assert.equal(h.run('computeSignals().length'),0,'market must warm up again after gap');
}
{
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols);ws.message({req_id:req.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run("S.tickTimes.R_75=89999; S.ticks.R_75=Array(60).fill(100); S.precisionKnown.R_75=2; S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; S.auto.log=[]; receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws)");
 assert.equal(h.run('S.auto.running'),false,'feed interruption stops demo automation');assert.equal(h.run('S.ticks.R_75.length'),1);
}
{
 const h=harness();h.run("S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=4; symByCode('R_75').pip=4; S.candles.R_75=[{o:100.1234,h:100.1239,l:100.1231,c:100.1236}]; drawCandles=()=>{}; computeIndicators=()=>[]; renderMainChart()");
 assert.match(h.el('ohlcInfo').textContent,/O 100\.1234 H 100\.1239 L 100\.1231 C 100\.1236/,'OHLC uses verified market precision');
 h.run("delete S.precisionKnown.R_75; S.candles.R_75=[{o:100.123456,h:100.123456,l:100.123456,c:100.123456}]; renderMainChart()");
 assert.match(h.el('ohlcInfo').textContent,/100\.123456/,'without verified precision, raw parsed price is not rounded to two decimals');
}
{
 const h=harness(); h.ctx.document.querySelector=()=>null;
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75','R_50']; S.tickTimes.R_75=100001; S.tickTimes.R_50=100000; S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; S.auto.log=[]; S.monitor.running=true; S.monitor.symbol='R_75'; S.monitor.records=[]; S.aiLog=[{sym:'R_75',source:'deriv',feedGeneration:S.feedGeneration,resolved:null},{sym:'R_50',source:'deriv',feedGeneration:S.feedGeneration,resolved:null}]; refreshMarketFreshness()");
 assert.equal(h.run('S.auto.running'),false); assert.equal(h.run('S.monitor.running'),false);
 assert.equal(h.run('S.aiLog[0].expired'),'Tick feed stale'); assert.equal(h.run('S.aiLog[1].expired'),undefined,'other fresh symbols remain independent');
}
// Multipliers need their own lifecycle; the tick-form must not submit them or arbitrary types.
{
 const h=harness(); h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0]; ws.open(); const discovery=ws.sent.find(x=>x.active_symbols);
 ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 for(const type of ['MULTUP','MULTDOWN','UNKNOWN','']){
  h.el('contractType').value=type; const before=ws.sent.length; h.run('buyContract()');
  assert.equal(ws.sent.length,before,`${type} must not send a proposal or buy`);
  assert.equal(h.run('S.manualOrder'),null); assert.match(h.el('proposalBox').textContent,/not supported/);
 }
 h.el('contractType').value='DIGITEVEN'; h.run('buyContract()');
 assert.equal(ws.sent.at(-1).contract_type,'DIGITEVEN','supported account quotes remain available');
 const html=fs.readFileSync('index.html','utf8');
 assert.match(html,/<option value="MULTUP" disabled>/); assert.match(html,/<option value="MULTDOWN" disabled>/);
}
// Dashboard and connection balance labels reflect receipt age even without ticks.
{
 const h=harness(); h.ctx.document.querySelector=()=>null;
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=[]; S.balance=200; S.balanceReceivedAt=100000; renderBalanceLabel(); renderSession()");
 assert.match(h.el('connBalance').textContent,/recently received/); assert.match(h.el('sessionStats').innerHTML,/recently received/);
 h.run('Date.now=()=>130001; refreshMarketFreshness()');
 assert.match(h.el('connBalance').textContent,/stale/); assert.match(h.el('sessionStats').innerHTML,/stale/);
}
// Pair comparison requests actual quotes only; scenarios are never purchased.
function pairHarness(kind='new'){
 const h=harness();h.run('Date.now=()=>100000');
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const req=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1);ws.message({req_id:req.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 for(const [k,v] of Object.entries({pairOver:'6',pairUnder:'3',pairStake:'1',pairDuration:'5'}))h.el(k).value=v;
 h.run("S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2"); return {h,ws};
}
for(const kind of ['new','legacy']){
 const {h,ws}=pairHarness(kind);h.run('requestPairQuotes()');
 const quotes=ws.sent.filter(x=>x.proposal===1);assert.equal(quotes.length,2);
 assert.deepEqual(quotes.map(x=>x.contract_type),['DIGITOVER','DIGITUNDER']);assert.deepEqual(quotes.map(x=>x.barrier),['6','3']);
 assert.ok(quotes.every(x=>x.underlying_symbol==='R_75' && x.amount===1 && x.duration===5 && x.duration_unit==='t'));
 ws.message({req_id:quotes[1].req_id,proposal:{id:'under',ask_price:1,payout:3.13}});
 assert.equal(h.el('pairResult').textContent,'','wait for both correlated responses');
 ws.message({req_id:quotes[0].req_id,proposal:{id:'over',ask_price:1,payout:3.13}});
 assert.match(h.el('pairResult').textContent,/Conditional net if both legs settled on the same digit/);
 assert.match(h.el('pairResult').textContent,/Digit 0: USD 1\.13/);assert.match(h.el('pairResult').textContent,/Digit 4: USD -2/);
 assert.equal(ws.sent.some(x=>x.buy),false); assert.equal(h.run('S.manualOrder'),null);
 h.run('Date.now=()=>110001; refreshPairQuote()');assert.equal(h.el('pairResult').textContent,'');assert.match(h.el('pairStatus').textContent,/expired/);
}
{
 const {h,ws}=pairHarness();h.run('requestPairQuotes()');const req=ws.sent.filter(x=>x.proposal===1);
 ws.message({req_id:req[0].req_id,proposal:{id:'x',ask_price:1,payout:3}});
 h.el('pairUnder').value='4';ws.message({req_id:req[1].req_id,proposal:{id:'x',ask_price:1,payout:3}});
 assert.match(h.el('pairStatus').textContent,/context changed/);assert.equal(h.el('pairResult').textContent,'');assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=pairHarness();h.run('requestPairQuotes()');const req=ws.sent.filter(x=>x.proposal===1);
 ws.message({req_id:req[0].req_id,proposal:{id:'x',ask_price:null,payout:3}});assert.match(h.el('pairStatus').textContent,/Invalid pair quote/);
 ws.message({req_id:req[1].req_id,error:{message:'sensitive'}});assert.doesNotMatch(h.el('toast').textContent||'',/sensitive/);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=pairHarness();h.run('S.tickTimes.R_75=89999; requestPairQuotes()');assert.equal(ws.sent.some(x=>x.proposal),false);
 h.run('S.tickTimes.R_75=Date.now(); S.auto.running=true; requestPairQuotes()');assert.equal(ws.sent.some(x=>x.proposal),false);
 h.run('S.auto.running=false; requestPairQuotes(); S.accountId="different"');const req=ws.sent.filter(x=>x.proposal===1);ws.message({req_id:req[0].req_id,proposal:{id:'x',ask_price:1,payout:3}});assert.match(h.el('pairStatus').textContent,/context changed/);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=pairHarness();h.run('requestPairQuotes()');const req=ws.sent.filter(x=>x.proposal===1);
 h.run("S.tickTimes.R_75=89999; receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws)");
 assert.match(h.el('pairStatus').textContent,/interrupted/);
 ws.message({req_id:req[0].req_id,proposal:{id:'late',ask_price:1,payout:3}});assert.equal(h.el('pairResult').textContent,'');assert.equal(ws.sent.some(x=>x.buy),false);
}
// Recorder is opt-in, scoped to accepted ticks and never emits a proposal or buy.
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; S.tickCounts.R_75=0; S.tickTimes.R_75=Date.now(); startDigitRecorder()");
 assert.equal(h.run('digitRecorder.running'),true);
 h.run("Date.now=()=>100001; receiveDerivTick({symbol:'R_75',quote:100.12,pip_size:2,epoch:20},S.ws); receiveDerivTick({symbol:'R_75',quote:100.19,pip_size:2,epoch:19},S.ws)");
 assert.equal(h.run('digitRecorder.records.length'),1,'older broker epoch is rejected before recording');
 assert.equal(h.run('digitRecorder.records[0].digit'),2);assert.equal(h.run('digitRecorder.records[0].receivedAt'),100001);assert.equal(h.run('digitRecorder.records[0].epoch'),20);
 assert.equal(h.run('digitRecorder.running'),false,'out-of-order timestamp stops recording');
 h.run("Date.now=()=>100002; receiveDerivTick({symbol:'R_75',quote:100.13,pip_size:2},S.ws)");
 assert.equal(h.run('digitRecorder.records.length'),1,'a stopped recording cannot bridge a feed interruption');
 assert.equal(ws.sent.some(x=>x.buy || x.proposal),false);
 let csv='',clicked=false;h.ctx.Blob=class{constructor(parts){csv=parts.join('')}};h.ctx.URL={createObjectURL(){return 'blob:local'},revokeObjectURL(){}};h.ctx.document.createElement=()=>({click(){clicked=true}});
 h.run('exportDigitRecorder()');assert.equal(clicked,true);assert.match(csv,/"broker_epoch_seconds_if_provided"/);assert.match(csv,/"100.12"/);assert.doesNotMatch(csv,/VRTC1/);assert.equal(ws.sent.some(x=>x.buy || x.proposal),false);
 h.run('startDigitRecorder()');assert.equal(h.run('digitRecorder.running'),false,'do not overwrite unexported data');
 h.run('clearDigitRecorder()');assert.equal(h.run('digitRecorder.records.length'),0);
}
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; startDigitRecorder(); Date.now=()=>100001; receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); Date.now=()=>110002; receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:2},S.ws)");
 assert.equal(h.run('digitRecorder.running'),false);assert.equal(h.run('digitRecorder.records.length'),1,'first tick after gap is not joined to the recording');assert.match(h.el('digitRecorderStatus').textContent,/interrupted/);
}
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; startDigitRecorder(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); receiveDerivTick({symbol:'R_75',quote:100.012,pip_size:3,epoch:2},S.ws)");
 assert.equal(h.run('digitRecorder.running'),false);assert.equal(h.run('digitRecorder.records.length'),1);assert.match(h.el('digitRecorderStatus').textContent,/precision changed/);
}
{
 const {h,ws}=pairHarness();h.run("startDigitRecorder(); Date.now=()=>110001; refreshDigitRecorder()");assert.equal(h.run('digitRecorder.running'),false);assert.match(h.el('digitRecorderStatus').textContent,/freshness/);
}
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; startDigitRecorder(); digitRecorder.records=Array.from({length:999},()=>({})); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws)");
 assert.equal(h.run('digitRecorder.running'),false);assert.equal(h.run('digitRecorder.records.length'),1000);assert.match(h.el('digitRecorderStatus').textContent,/1,000/);
}
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; startDigitRecorder(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws)");ws.close();
 assert.equal(h.run('digitRecorder.running'),false);assert.equal(h.run('digitRecorder.records.length'),1);assert.match(h.el('digitRecorderStatus').textContent,/Feed changed or disconnected/);
}
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; startDigitRecorder(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); Date.now=()=>99999; receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:2},S.ws)");
 assert.equal(h.run('digitRecorder.running'),false);assert.equal(h.run('digitRecorder.records.length'),1);assert.match(h.el('digitRecorderStatus').textContent,/clock changed/);
 h.ctx.window.confirm=()=>false;h.run('clearDigitRecorder()');assert.equal(h.run('digitRecorder.records.length'),1,'declining clear preserves data');
}
// Portfolio vs local IDs is read-only, account-bound and conservative about invalid evidence.
for(const kind of ['new','legacy']){
 const h=harness();if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const req=ws.sent.find(x=>x.portfolio===1);
 h.run("S.accountContracts=[{accountId:'VRTC1',id:'11',currency:'USD',status:'OPEN'},{accountId:'VRTC1',id:'22',currency:'USD',status:'OPEN'},{accountId:'OTHER',id:'44',currency:'USD',status:'OPEN'}]; S.uncertainOrder={accountId:'VRTC1'}; var originalRecords=JSON.stringify(S.accountContracts)");
 ws.message({req_id:req.req_id,portfolio:{contracts:[{contract_id:11,currency:'USD'},{contract_id:33}]}});
 assert.match(h.el('portfolioComparison').textContent,/Matched IDs: 1/);
 assert.match(h.el('portfolioComparison').textContent,/snapshot, not locally open: 1 \(33\)/);
 assert.match(h.el('portfolioComparison').textContent,/Locally open, not in snapshot: 1 \(22\)/);
 assert.match(h.el('portfolioComparison').textContent,/Currency not supplied for 1/);
 assert.ok(h.run('S.uncertainOrder'));assert.equal(h.run('JSON.stringify(S.accountContracts)'),h.run('originalRecords'));assert.equal(ws.sent.some(x=>x.buy),false);
 h.run("S.uncertainOrder={trackingDamaged:true}; renderPortfolioComparison()");assert.match(h.el('portfolioComparison').textContent,/incomplete/);
 h.run("S.uncertainOrder=null; S.accountContracts.push({accountId:'VRTC1',id:'011',currency:'USD',status:'OPEN'}); renderPortfolioComparison()");assert.match(h.el('portfolioComparison').textContent,/incomplete/,'duplicate normalized IDs are ambiguous');
}
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();
 let req=ws.sent.find(x=>x.portfolio===1);ws.message({req_id:req.req_id,portfolio:{contracts:[{contract_id:11,currency:5}]}});assert.match(h.el('portfolioComparison').textContent,/incomplete/,'invalid supplied currency is not absent');
 h.run('fetchPortfolio()');req=ws.sent.filter(x=>x.portfolio===1).at(-1);ws.message({req_id:req.req_id,portfolio:{contracts:[{contract_id:11},{contract_id:11}]}});assert.match(h.el('portfolioComparison').textContent,/incomplete/,'duplicate broker IDs');
 h.run('fetchPortfolio()');req=ws.sent.filter(x=>x.portfolio===1).at(-1);ws.message({req_id:req.req_id,portfolio:{contracts:[{contract_id:'9007199254740993'}]}});assert.match(h.el('portfolioComparison').textContent,/incomplete/,'unsafe ID');
 h.run('fetchPortfolio()');req=ws.sent.filter(x=>x.portfolio===1).at(-1);h.run("S.currency='EUR'");ws.message({req_id:req.req_id,portfolio:{contracts:[]}});assert.equal(h.run('S.accountPortfolio'),null);assert.match(h.el('portfolioComparison').textContent,/unavailable/);
 assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();let req=ws.sent.find(x=>x.portfolio===1);
 ws.message({req_id:req.req_id,portfolio:{contracts:[{}]}});assert.match(h.el('portfolioComparison').textContent,/incomplete/,'missing broker ID is not a zero-position comparison');
 h.run('fetchPortfolio()');req=ws.sent.filter(x=>x.portfolio===1).at(-1);ws.message({req_id:req.req_id,error:{code:'PermissionDenied'}});assert.match(h.el('portfolioComparison').textContent,/unavailable/,'failed request is not empty positions');
}
// Explicitly loaded adjacent statement pages can compare split transaction pairs without mutating tracking.
for(const kind of ['new','legacy']){
 const h=harness();h.run('Date.now=()=>2000000000000');
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'SETTLED',currency:'USD',stake:1,profit:0.63}]; S.uncertainOrder={accountId:'VRTC1'}; var beforeLedger=JSON.stringify(S.accountContracts); fetchStatement()");
 const first=ws.sent.filter(x=>x.statement===1).at(-1);
 const filler=Array.from({length:99},(_,i)=>({action_type:'deposit',transaction_id:1000+i,amount:1,transaction_time:120}));
 ws.message({req_id:first.req_id,statement:{transactions:[{action_type:'sell',transaction_id:2,reference_id:1,contract_id:123,amount:1.63,transaction_time:110},...filler]}});
 assert.equal(h.run('Object.keys(S.statementPages.pages).length'),1);
 h.run('pageStatement(1)');const second=ws.sent.filter(x=>x.statement===1).at(-1);assert.equal(second.offset,100);assert.equal(second.date_to,first.date_to);
 ws.message({req_id:second.req_id,statement:{transactions:[{action_type:'buy',transaction_id:1,contract_id:123,amount:-1,transaction_time:100}]}});
 assert.equal(h.run('loadedStatementComparison(S.statementPages,S.accountContracts).results[0].status'),'matches local stake and P/L');
 assert.match(h.el('accountStatement').children.map(x=>x.textContent).join(' '),/Loaded-page comparison: 2 pages/);
 assert.ok(h.run('S.uncertainOrder'));assert.equal(h.run('JSON.stringify(S.accountContracts)'),h.run('beforeLedger'));assert.equal(ws.sent.some(x=>x.buy),false);
 // Replace the first page with an overlapping transaction ID: comparisons are withheld.
 h.run('pageStatement(-1)');const previous=ws.sent.filter(x=>x.statement===1).at(-1);
 ws.message({req_id:previous.req_id,statement:{transactions:[{action_type:'sell',transaction_id:1,contract_id:123,amount:1.63,transaction_time:110},...filler]}});
 assert.match(h.run('loadedStatementComparison(S.statementPages,S.accountContracts).error'),/Duplicate transaction IDs/);
 h.run('fetchStatement()');assert.equal(h.run('Object.keys(S.statementPages.pages).length'),0,'load recent starts a new comparison even within the same second');
 const fresh=ws.sent.filter(x=>x.statement===1).at(-1);ws.message({req_id:fresh.req_id,statement:{transactions:[]}});assert.equal(h.run('Object.keys(S.statementPages.pages).length'),1);
 h.run('disconnectDeriv()');assert.equal(h.run('S.statementPages'),null,'disconnect clears account history from memory');
}
{
 const h=harness();h.run("Date.now=()=>2000000000000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();h.run('fetchStatement()');
 for(let page=0;page<6;page++){
  const req=ws.sent.filter(x=>x.statement===1).at(-1);assert.equal(req.offset,page*100);
  ws.message({req_id:req.req_id,statement:{transactions:Array.from({length:100},(_,i)=>({action_type:'deposit',transaction_id:10000+page*100+i,amount:1,transaction_time:100}))}});
  if(page<5)h.run('pageStatement(1)');
 }
 assert.deepEqual(Array.from(h.run('Object.keys(S.statementPages.pages).map(Number).sort((a,b)=>a-b)')),[100,200,300,400,500]);
 assert.equal(h.run('loadedStatementComparison(S.statementPages,S.accountContracts).pages.length'),5);
 h.run("S.statementPages.pages[200].transactions[0].action='buy'; S.statementPages.pages[200].transactions[0].transactionId=''");
 assert.match(h.run('loadedStatementComparison(S.statementPages,S.accountContracts).error'),/missing an ID/);
 assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("var snap={accountId:'VRTC1',currency:'USD',transactions:[{contractId:'1',action:'buy',amount:-1,time:10,transactionId:'10'},{contractId:'1',action:'sell',amount:1.5,time:11,transactionId:'11'}]}; var rec=[{id:'001',accountId:'VRTC1',status:'SETTLED',currency:'USD',stake:1,profit:.5}]");
 assert.equal(h.run('compareStatementPage(snap,rec)[0].status'),'matches local stake and P/L','local IDs normalized');
}
// Monitor summary reports browser observations and per-quote thresholds, not pooled profitability.
{
 const h=harness();h.run("S.monitor.records=[{matched:true,ask:1,payout:1.63,quoteTime:100000,symbol:'R_75',type:'DIGITOVER',barrier:1,score:70,currency:'USD',digit:5},{matched:false,ask:1,payout:2,quoteTime:100001,symbol:'R_75',type:'DIGITOVER',barrier:1,score:70,currency:'USD',digit:1},{matched:true,ask:1,payout:2,quoteTime:100002,symbol:'R_75',type:'DIGITOVER',barrier:1,score:70,currency:'USD',digit:9}]; renderQuoteMonitor()");
 assert.match(h.el('monitorSummary').textContent,/3 browser observations; 2 conditions met \(66\.7%\)/);
 assert.match(h.el('monitorSummary').textContent,/50\.0%–61\.3% \(not a pooled threshold\)/);
 assert.match(h.el('monitorSummary').textContent,/Skipped quotes excluded/);
 assert.match(h.el('monitorSummary').textContent,/Not contract results, P\/L, or a forecast/);
 assert.match(h.el('monitorRows').children.at(-1).textContent,/quoted break-even 61\.3%/);
 h.run("S.monitor.records[0].payout=0; renderQuoteMonitor()");assert.match(h.el('monitorSummary').textContent,/Quote break-even unavailable/);
 h.run("S.monitor.records[0].matched='yes'; renderQuoteMonitor()");assert.match(h.el('monitorSummary').textContent,/summary unavailable/);
}
{
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);h.run('Date.now=()=>99999');
 ws.message({req_id:q.req_id,proposal:{id:'x',ask_price:1,payout:1.63}});
 assert.equal(h.run('S.monitor.running'),false,'backwards clock invalidates quote and market receipt');assert.equal(h.run('S.monitor.records.length'),0);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'x',ask_price:1,payout:1.63}});
 h.run("Date.now=()=>130001; S.tickTimes.R_75=Date.now(); monitorObservedTick('R_75',100.01)");
 assert.equal(h.run('S.monitor.running'),false,'elapsed observation deadline enforced even if timer was delayed');assert.equal(h.run('S.monitor.records.length'),0);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const h=harness();let csv='',clicked=false;h.ctx.Blob=class{constructor(parts){csv=parts.join('')}};h.ctx.URL={createObjectURL(){return 'blob:test'},revokeObjectURL(){}};h.ctx.document.createElement=()=>({click(){clicked=true}});
 h.run("S.token='private-token'; S.accountId='PRIVATE'; S.monitor.records=[{quoteTime:100000,observedTime:105000,symbol:'R_75',type:'DIGITOVER',barrier:1,score:70,currency:'USD',ask:1,payout:1.63,exitPrice:100.01,digit:1,matched:false}]; exportQuoteMonitor()");
 assert.equal(clicked,true);assert.match(csv,/Quoted break-even % \(full-loss model\)/);assert.match(csv,/61\.349/);assert.doesNotMatch(csv,/private-token|PRIVATE/);
}
// A connected account waiting for its first tick is not told to connect.
{
 const h=harness();
 h.run("S.connected=false; S.feed='simulation'; renderMarketEmpty(false)");
 assert.match(h.el('marketEmptyHint').textContent,/Connect your Deriv account/);
 assert.equal(h.el('marketEmptyConnect').hidden,false);
 h.run("S.connected=true; S.feed='deriv'; renderMarketEmpty(false)");
 assert.match(h.el('marketEmptyHint').textContent,/No ticks from this market yet/);
 assert.equal(h.el('marketEmptyConnect').hidden,true,'no connect prompt once connected');
 h.run('renderMarketEmpty(true)');assert.equal(h.el('marketEmpty').hidden,true,'the empty state yields to a tick');
}
// Chronological digit comparison uses only the completed, accepted recording.
{
 const {h,ws}=pairHarness();h.run("S.ticks.R_75=[]; S.candles.R_75=[]; S.tickCounts.R_75=0; startDigitRecorder(); for(let i=0;i<40;i++) receiveDerivTick({symbol:'R_75',quote:i<20?100:100.01,pip_size:2,epoch:i+1},S.ws)");
 assert.match(h.el('digitSplitStatus').textContent,/Stop the recording/);
 h.run("stopDigitRecorder('Stopped by user.')");
 assert.match(h.el('digitSplitStatus').textContent,/first 20 ticks: digit 0 most frequent; next 20: digit 1/);
 assert.match(h.el('digitSplitStatus').textContent,/Distribution difference: 100\.0%/);
 assert.match(h.el('digitSplitTable').innerHTML,/20 \(100\.0%\)/);assert.match(h.el('digitSplitTable').innerHTML,/-100\.0/);
 assert.equal(ws.sent.some(x=>x.proposal || x.buy),false);
 h.run('clearDigitRecorder()');assert.match(h.el('digitSplitStatus').textContent,/0 retained/);assert.equal(h.el('digitSplitTable').innerHTML,'');
}
{
 const h=harness();h.run("var rec=Array.from({length:41},(_,i)=>({digit:i<20?i%2:2})); var split=analyzeDigitRecording(rec)");
 assert.equal(h.run('split.firstN'),20);assert.equal(h.run('split.secondN'),21);assert.equal(h.run('split.firstWinners.join(",")'),'0,1');
 assert.equal(h.run('split.secondWinners.join(",")'),'2');assert.equal(h.run('split.distance'),100);
 h.run("digitRecorder.records=rec; digitRecorder.symbol='R_75'; digitRecorder.running=false; renderDigitRecordingSplit()");assert.match(h.el('digitSplitStatus').textContent,/tie: 0, 1/);
 h.run("rec[0].digit=10; renderDigitRecordingSplit()");assert.match(h.el('digitSplitStatus').textContent,/invalid data/);assert.equal(h.el('digitSplitTable').innerHTML,'');
 assert.equal(h.run('analyzeDigitRecording(Array(39).fill({digit:1}))'),null);
}
// Demo quotes and scan budgets reject backwards clock movement and invalid receipt times.
for(const change of ["Date.now=()=>99999; S.balanceReceivedAt=99999; S.tickTimes.R_75=99999", "S.tickTimes.R_75=100001", "S.manualOrder.createdAt=NaN", "S.manualOrder.scanStartedAt=100001", "S.manualOrder.scanStartedAt=0", "Date.now=()=>110001; S.balanceReceivedAt=110001; S.tickTimes.R_75=110001"]){
 const {h,ws}=searchHarness(),q=ws.sent.filter(x=>x.proposal).at(-1);h.run(change);ws.message({req_id:q.req_id,proposal:{id:'qualified',ask_price:1,payout:1.5}});
 assert.equal(ws.sent.some(x=>x.buy),false,change);assert.equal(h.run('S.auto.running'),false,change);
}
// A clock change after the quote but before the buy lock must also block the buy.
{
 const {h,ws}=searchHarness();let grant;h.ctx.navigator={locks:{request(name,options,callback){grant=()=>callback({name});return new Promise(()=>{});}}};
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'qualified',ask_price:1,payout:1.5}});assert.equal(h.run('S.manualOrder.phase'),'locking');
 h.run("Date.now=()=>99999; S.balanceReceivedAt=99999; S.tickTimes.R_75=99999");grant();
 assert.equal(ws.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),false);
}
{
 const {h,ws}=searchHarness(),q=ws.sent.filter(x=>x.proposal).at(-1);
 h.run("Date.now=()=>110000; S.balanceReceivedAt=110000; S.tickTimes.R_75=110000");ws.message({req_id:q.req_id,proposal:{id:'boundary',ask_price:1,payout:1.5}});
 assert.equal(ws.sent.filter(x=>x.buy).length,1,'exact 10-second boundary remains valid');
}
// Manual quote preview is correlated, account-bound and never buys or grants consent.
for(const kind of ['new','legacy']){
 const h=harness();h.run('Date.now=()=>100000');
 if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.find(x=>x.active_symbols && x.req_id!==2);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 h.run('requestManualQuotePreview()');const q=ws.sent.filter(x=>x.proposal).at(-1);assert.ok(q);assert.equal(q.underlying_symbol,'R_75');assert.equal(q.duration_unit,'t');assert.equal(ws.sent.some(x=>x.buy),false);
 ws.message({req_id:q.req_id,proposal:{id:'preview',ask_price:1,payout:1.63}});
 assert.match(h.el('manualPreviewResult').textContent,/payout USD 1\.63/);assert.match(h.el('manualPreviewResult').textContent,/61\.35%/);assert.match(h.el('manualPreviewStatus').textContent,/No order was placed/);assert.equal(h.run('S.manualOrder'),null);assert.equal(ws.sent.some(x=>x.buy),false);
 h.ctx.window.confirm=()=>false;h.run('buyContract()');const purchase=ws.sent.filter(x=>x.proposal).at(-1);assert.notEqual(q.req_id,purchase.req_id);assert.equal(h.el('manualPreviewResult').textContent,'');
 ws.message({req_id:purchase.req_id,proposal:{id:'separate',ask_price:1,payout:1.7}});assert.equal(ws.sent.some(x=>x.buy),false,'purchase quote still requires approval');
}
{
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols && x.req_id!==2);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 h.run('requestManualQuotePreview(); requestManualQuotePreview()');const qs=ws.sent.filter(x=>x.proposal);ws.message({req_id:qs[0].req_id,proposal:{id:'late',ask_price:1,payout:2}});assert.equal(h.el('manualPreviewResult').textContent,'');
 ws.message({req_id:qs[1].req_id,proposal:{id:'latest',ask_price:1,payout:1.5}});assert.match(h.el('manualPreviewResult').textContent,/1\.50/);
 h.el('barrier').value='';h.run('updateProposal()');assert.equal(h.el('manualPreviewResult').textContent,'');assert.match(h.el('manualPreviewStatus').textContent,/settings changed/);
 h.el('barrier').value='5';h.run('requestManualQuotePreview()');const last=ws.sent.filter(x=>x.proposal).at(-1);h.run('Date.now=()=>116000');ws.message({req_id:last.req_id,proposal:{id:'expired',ask_price:1,payout:1.5}});assert.equal(h.el('manualPreviewResult').textContent,'');assert.match(h.el('manualPreviewStatus').textContent,/expired/);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols && x.req_id!==2);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 h.run('requestManualQuotePreview()');let q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'invalid',ask_price:'',payout:1.5}});assert.match(h.el('manualPreviewStatus').textContent,/Invalid quote/);
 h.run('requestManualQuotePreview()');q=ws.sent.filter(x=>x.proposal).at(-1);h.run("S.currency='EUR'");ws.message({req_id:q.req_id,proposal:{id:'wrong-account',ask_price:1,payout:1.5}});assert.equal(h.el('manualPreviewResult').textContent,'');assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols && x.req_id!==2);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 h.el('barrier').value='';h.run('requestManualQuotePreview()');assert.equal(ws.sent.some(x=>x.proposal),false);assert.match(h.el('manualPreviewStatus').textContent,/barrier/);
 h.el('barrier').value='5';h.run('S.auto.running=true; requestManualQuotePreview()');assert.equal(ws.sent.some(x=>x.proposal),false);assert.match(h.el('manualPreviewStatus').textContent,/Stop automation/);
 h.run('S.auto.running=false; requestManualQuotePreview()');const q=ws.sent.filter(x=>x.proposal).at(-1);h.run('S.monitor.running=true');ws.message({req_id:q.req_id,proposal:{id:'not-current',ask_price:1,payout:1.6}});assert.equal(h.el('manualPreviewResult').textContent,'');assert.equal(ws.sent.some(x=>x.buy),false);
}
// Quote-only preview also remains available on connected real accounts.
{
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'CR1',account_type:'real',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols && x.req_id!==2);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 h.run('requestManualQuotePreview()');const q=ws.sent.filter(x=>x.proposal).at(-1);assert.ok(q);ws.message({req_id:q.req_id,proposal:{id:'real-preview',ask_price:1,payout:1.63}});assert.match(h.el('manualPreviewResult').textContent,/1\.63/);assert.equal(ws.sent.some(x=>x.buy),false);assert.equal(h.run('S.manualOrder'),null);
}
// Quote snapshots are actual received previews, bounded, account-bound and never reusable.
{
 const h=harness();h.ctx.testClock=100000;h.run("Date.now=()=>globalThis.testClock; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols && x.req_id!==2);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 for(let i=0;i<11;i++){
  h.ctx.testClock=100000+i*1000;h.el('contractType').value=i%2?'DIGITOVER':'DIGITUNDER';h.el('barrier').value=String(i%10);h.run('updateProposal(); requestManualQuotePreview()');
  const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'quote-'+i,ask_price:1,payout:1.5+i/100}});
  if(i===10) ws.message({req_id:q.req_id,proposal:{id:'duplicate',ask_price:1,payout:2}});
 }
 assert.match(h.el('manualQuoteHistoryStatus').textContent,/10 past snapshot\(s\).*Not current or tradable/);assert.equal(h.ctx.localStorage.getItem('dbx_uncertain_order'),null);assert.equal(h.run('S.manualOrder'),null);
 const lines=h.el('manualQuoteHistoryRows').textContent.split('\n');assert.equal(lines.length,10);
 assert.match(lines[0],/(12:01:50|00:01:50)/,'the newest snapshot is stamped in browser time');
 assert.doesNotMatch(lines[0],/T\d\d:\d\d:\d\d\.\d\d\dZ/,'a browser-time row carries no UTC ISO stamp');
 assert.match(lines[0],/R_75 DIGITUNDER barrier 0 · 5 ticks/,'the snapshot names the contract, including a zero barrier');
 assert.match(lines[0],/payout USD 1\.60/);assert.match(lines[0],/net at payout ≈ USD 0\.60/);assert.doesNotMatch(lines.join('\n'),/quote-10|duplicate|VRTC1/);assert.doesNotMatch(lines.join('\n'),/(12:01:40|00:01:40)/,'the bounded list dropped the oldest snapshot');
 h.el('stake').value='2';h.run('updateProposal()');assert.equal(h.el('manualQuoteHistoryRows').textContent.split('\n').length,10,'editing settings keeps past snapshots clearly labelled');
 h.run('clearManualQuoteHistory()');assert.equal(h.el('manualQuoteHistoryRows').textContent,'');assert.match(h.el('manualQuoteHistoryStatus').textContent,/No quote snapshots/);
 h.el('stake').value='1';h.run('requestManualQuotePreview()');const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'after-clear',ask_price:1,payout:1.63}});assert.match(h.el('manualQuoteHistoryRows').textContent,/1\.63/);
 h.run("S.currency='EUR'; refreshManualQuotePreview()");assert.equal(h.el('manualQuoteHistoryRows').textContent,'');assert.equal(ws.sent.some(x=>x.buy),false);
}

// Malformed quote types cannot become read-only observation records via Number coercion.
for(const proposal of [
 {id:'x',ask_price:true,payout:2}, {id:'x',ask_price:[1],payout:2},
 {id:'x',ask_price:1,payout:true}, {id:'x',ask_price:1,payout:[2]},
 {id:{value:'x'},ask_price:1,payout:2}, {id:'  ',ask_price:1,payout:2}
]){
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal});
 assert.equal(h.run('S.monitor.running'),false);assert.equal(h.run('S.monitor.observation'),null);assert.equal(h.run('S.monitor.records.length'),0);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=monitorHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'valid',ask_price:'1.00',payout:'1.63'}});
 assert.ok(h.run('S.monitor.observation'));assert.equal(ws.sent.some(x=>x.buy),false);
}

// Order proposals reject coercible nonnumeric JSON before confirmation or purchase.
for(const mode of ['manual','auto']) for(const proposal of [
 {id:'q',ask_price:true,payout:1.95}, {id:'q',ask_price:[1],payout:1.95},
 {id:'q',ask_price:1,payout:true}, {id:'q',ask_price:1,payout:[1.95]},
 {id:'q',ask_price:' ',payout:1.95}, {id:'q',ask_price:1,payout:null}
]){
 const {h,ws}=mode==='auto'?searchHarness():staleBalanceHarness();
 if(mode==='manual')h.run('buyContract()');
 const q=ws.sent.filter(x=>x.proposal).at(-1);assert.ok(q);let confirms=0;h.ctx.window.confirm=()=>{confirms++;return true;};
 ws.message({req_id:q.req_id,proposal});
 assert.equal(ws.sent.some(x=>x.buy),false,mode);assert.equal(confirms,0,mode);assert.equal(h.run('S.manualOrder'),null,mode);
 if(mode==='auto')assert.equal(h.run('S.auto.running'),false);
 assert.equal(h.run('S.uncertainOrder'),null);
}
// Numeric string quotes remain usable for explicit manual approval.
{
 const {h,ws}=staleBalanceHarness();h.run('S.balanceReceivedAt=Date.now(); buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'valid-string',ask_price:'1.00',payout:'1.95'}});
 assert.equal(ws.sent.filter(x=>x.buy).at(-1).buy,'valid-string');
}
// Real-account manual flow remains available with a valid quote and explicit confirmation.
{
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'CRTEST',account_type:'real',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run('buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);let confirmed=0;h.ctx.window.confirm=()=>{confirmed++;return true;};
 ws.message({req_id:q.req_id,proposal:{id:'real-mock',ask_price:'1',payout:'1.95'}});
 assert.equal(confirmed,1);assert.equal(ws.sent.filter(x=>x.buy).at(-1).buy,'real-mock');
}
// Settlement snapshots and streaming updates must use decimal profits and real ID types.
for(const mode of ['stream','recovery']) for(const malformed of [
 {contract_id:123,profit:'0x10'}, {contract_id:123,profit:'0b1'}, {contract_id:123,profit:[1]},
 {contract_id:123,profit:true}, {contract_id:123,profit:' '}, {contract_id:[123],profit:1}
]){
 const h=harness();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const request=ws.sent.find(x=>x.proposal_open_contract===1 && x.req_id);
 assert.ok(request);const payload={proposal_open_contract:{...malformed,is_sold:1}};
 if(mode==='recovery')payload.req_id=request.req_id;
 ws.message(payload);
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN',`${mode}: ${JSON.stringify(malformed)}`);
 assert.equal(h.run('S.auto.wins'),0);assert.equal(h.run('S.auto.losses'),0);
 if(mode==='recovery')assert.match(h.el('recoveryStatus').textContent,/invalid|mismatched/);
}
// Valid decimal strings, including zero and exponent notation, remain accepted.
for(const profit of ['0','-1.00','1e-3']){
 const h=harness();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();ws.message({proposal_open_contract:{contract_id:123,is_sold:1,profit}});
 assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');assert.equal(h.run('S.accountContracts[0].profit'),Number(profit));
}
// Ambiguous buy acknowledgements retain the write-ahead warning and never overwrite history.
for(const mode of ['manual','auto']) for(const id of [[123],{value:123},true,0,'9007199254740992']){
 const {h,ws}=mode==='auto'?searchHarness():staleBalanceHarness();
 if(mode==='manual')h.run('S.balanceReceivedAt=Date.now(); buyContract()');
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.95}});
 const buy=ws.sent.filter(x=>x.buy).at(-1);assert.ok(buy);ws.message({req_id:buy.req_id,buy:{contract_id:id}});
 assert.ok(h.run('S.uncertainOrder'),`${mode} ${JSON.stringify(id)}`);assert.ok(h.ctx.localStorage.getItem('dbx_uncertain_order'));
 assert.equal(h.run('S.accountContracts.length'),0);assert.equal(h.run('S.manualOrder'),null);if(mode==='auto')assert.equal(h.run('S.auto.running'),false);
 assert.equal(ws.sent.filter(x=>x.buy).length,1);
}
for(const mode of ['manual','auto']){
 const {h,ws}=mode==='auto'?searchHarness():staleBalanceHarness();
 h.run("S.accountContracts=[{id:'00123',accountId:'VRTC1',status:'SETTLED',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,profit:0.5,createdAt:1000}]; localStorage.setItem('dbx_account_contracts',JSON.stringify(S.accountContracts))");
 if(mode==='manual')h.run('S.balanceReceivedAt=Date.now(); buyContract()');
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.95}});
 const buy=ws.sent.filter(x=>x.buy).at(-1);assert.ok(buy);const before=h.ctx.localStorage.getItem('dbx_account_contracts');
 ws.message({req_id:buy.req_id,buy:{contract_id:123}});
 assert.equal(h.ctx.localStorage.getItem('dbx_account_contracts'),before);assert.ok(h.run('S.uncertainOrder'));assert.ok(h.ctx.localStorage.getItem('dbx_uncertain_order'));
 assert.equal(h.run('S.manualOrder'),null);if(mode==='auto')assert.equal(h.run('S.auto.running'),false);assert.equal(ws.sent.filter(x=>x.buy).length,1);
}

// Portfolio rows do not infer a missing or malformed currency, and stale contexts cannot display counts.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.portfolio===1);
 ws.message({req_id:req.req_id,portfolio:{contracts:[{contract_id:1,buy_price:1},{contract_id:2,buy_price:2,currency:123},{contract_id:3,buy_price:3,currency:'EUR'}]}});
 const rows=h.el('openContracts').children.slice(-3).map(r=>r.textContent);
 assert.match(rows[0],/Paid currency not supplied 1\.00/);assert.match(rows[1],/Paid currency invalid 2\.00/);assert.match(rows[2],/Paid EUR 3\.00/);
 assert.equal(h.el('openCount').textContent,'3 in snapshot');
 h.run("S.currency='EUR'; renderOpenContracts()");assert.equal(h.el('openCount').textContent,'');assert.match(h.el('openContracts').textContent,/unavailable or out of date/);assert.match(h.el('portfolioBox').textContent,/snapshot unavailable/);
 h.run("S.currency='USD'; S.portfolioStatus='unavailable'; renderOpenContracts()");assert.equal(h.el('openCount').textContent,'');assert.match(h.el('openContracts').textContent,/unavailable or out of date/);
}
// Legacy leading-zero IDs resolve against broker numeric IDs in both recovery and streaming paths.
for(const mode of ['stream','recovery']){
 const h=harness();h.run("S.accountContracts=[{id:'00123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; localStorage.setItem('dbx_account_contracts',JSON.stringify(S.accountContracts)); openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.proposal_open_contract===1 && x.req_id);assert.equal(req.contract_id,123);
 const payload={proposal_open_contract:{contract_id:123,is_sold:1,profit:'0.5'}};if(mode==='recovery')payload.req_id=req.req_id;ws.message(payload);
 assert.equal(h.run('S.accountContracts[0].status'),'SETTLED',mode);assert.equal(h.run('S.accountContracts[0].profit'),0.5);
}
// Persisted equivalent IDs within the same account mean damaged, ambiguous tracking.
{
 const {h,ws}=staleBalanceHarness();h.run("var record={id:'123',accountId:'VRTC1',status:'SETTLED',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,profit:0.5,createdAt:1000}; localStorage.setItem('dbx_account_contracts',JSON.stringify([record,{...record,id:'00123'}])); S.balanceReceivedAt=Date.now()");
 assert.equal(h.run('readAccountState().order.trackingDamaged'),true);h.run('buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.95}});
 assert.equal(ws.sent.some(x=>x.buy),false);assert.equal(h.run('S.uncertainOrder.trackingDamaged'),true);
 assert.equal(JSON.parse(h.ctx.localStorage.getItem('dbx_account_contracts')).length,2,'damaged records are retained for review');
 h.run("localStorage.setItem('dbx_account_contracts',JSON.stringify([record,{...record,id:'00123',accountId:'VRTC2'}]))");assert.equal(h.run('readAccountState().order'),null,'same ID in another account is not a duplicate');
}
// New broker IDs are stored canonically so later numeric updates can match.
{
 const {h,ws}=staleBalanceHarness();h.run('S.balanceReceivedAt=Date.now(); buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'quote',ask_price:1,payout:1.95}});
 const buy=ws.sent.filter(x=>x.buy).at(-1);ws.message({req_id:buy.req_id,buy:{contract_id:'00123'}});assert.equal(h.run('S.accountContracts[0].id'),'123');
 ws.message({proposal_open_contract:{contract_id:123,is_sold:1,profit:0}});assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');
}
// A backwards broker timestamp invalidates the affected observation window and stops dependent activities.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;ws.message({req_id:req,active_symbols:[{underlying_symbol:'R_75'},{underlying_symbol:'R_50'}]});
 const r75=ws.sent.find(x=>x.ticks==='R_75').req_id,r50=ws.sent.find(x=>x.ticks==='R_50').req_id;
 const send=(r,sym,epoch,quote)=>ws.message({req_id:r,tick:{symbol:sym,epoch,quote,pip_size:2}});
 send(r50,'R_50',20,200.01);send(r75,'R_75',20,100.01);
 h.run("S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; S.monitor.running=true; S.monitor.symbol='R_75'; digitRecorder.running=true; digitRecorder.symbol='R_75'; S.aiLog=[{sym:'R_75',source:'deriv',feedGeneration:S.feedGeneration,resolved:null}]; globalThis.stops=[]; stopAutoTrader=()=>{stops.push('bot');S.auto.running=false}; stopQuoteMonitor=()=>{stops.push('monitor');S.monitor.running=false}; stopDigitRecorder=()=>{stops.push('recorder');digitRecorder.running=false}");
 send(r75,'R_75',19,100.02);assert.deepEqual(Array.from(h.run('stops')).sort(),['bot','monitor','recorder']);
 assert.equal(h.run('S.ticks.R_75.length'),0);assert.equal(h.run('S.tickCounts.R_75'),0);assert.equal(h.run('S.tickTimes.R_75'),undefined);assert.equal(h.run('S.aiLog[0].expired'),'Older broker timestamp received');
 assert.equal(h.run('S.ticks.R_50.length'),1);h.run('renderTickDiagnostics()');assert.match(h.el('tickDiagnostics').textContent,/older broker timestamp 1/);assert.equal(ws.sent.some(x=>x.buy),false);
 send(r75,'R_75',21,100.03);send(r75,'R_75',21,100.03);assert.equal(h.run('S.ticks.R_75.length'),2,'equal timestamps are not assumed to be duplicates');
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.run('S.monitor.running'),false);
}
// A correlated contract response cannot settle a tracked order with conflicting broker details.
for(const mode of ['stream','recovery']) for(const extra of [
 {currency:'EUR'},{currency:null},{currency:123},{contract_type:'DIGITODD'},
 {contract_type:''},{underlying_symbol:'R_50'},{underlying_symbol:['R_75']}
]){
 const h=harness();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; localStorage.setItem('dbx_account_contracts',JSON.stringify(S.accountContracts)); openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.proposal_open_contract===1 && x.req_id);const before=h.ctx.localStorage.getItem('dbx_account_contracts');
 const data={proposal_open_contract:{contract_id:123,is_sold:1,profit:'0.5',...extra}};if(mode==='recovery')data.req_id=req.req_id;ws.message(data);
 assert.equal(h.run('S.accountContracts[0].status'),'OPEN',`${mode} ${JSON.stringify(extra)}`);assert.equal(h.ctx.localStorage.getItem('dbx_account_contracts'),before);
 assert.equal(h.run('S.auto.wins'),0);assert.match(h.el('recoveryStatus').textContent,/do not match/);
}
for(const mode of ['stream','recovery']){
 const h=harness();h.run("S.accountContracts=[{id:'123',accountId:'VRTC1',status:'OPEN',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,createdAt:1000}]; openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.proposal_open_contract===1 && x.req_id);const data={proposal_open_contract:{contract_id:123,is_sold:1,profit:'0.5',currency:'USD',contract_type:'DIGITEVEN',underlying_symbol:'R_75',account_id:1234}};if(mode==='recovery')data.req_id=req.req_id;ws.message(data);
 assert.equal(h.run('S.accountContracts[0].status'),'SETTLED');assert.equal(h.run('S.accountContracts[0].profit'),0.5);
}
// Correlated quotes with conflicting echoed terms cannot become a preview, observation or purchase.
function echoedQuoteHarness(mode){
 let h,ws;
 if(mode==='bot')({h,ws}=searchHarness());
 else if(mode==='monitor')({h,ws}=monitorHarness());
 else if(mode==='pair'){({h,ws}=pairHarness());h.run('requestPairQuotes()');}
 else {({h,ws}=staleBalanceHarness());h.run('S.balanceReceivedAt=Date.now()');h.run(mode==='manual'?'buyContract()':'requestManualQuotePreview()');}
 const q=ws.sent.filter(x=>x.proposal===1).at(-1);assert.ok(q);return {h,ws,q};
}
for(const mode of ['manual','bot','monitor','pair','preview']) for(const mutate of [
 e=>({...e,contract_type:'WRONG'}),e=>({...e,underlying_symbol:'WRONG'}),e=>({...e,symbol:'WRONG'}),
 e=>({...e,currency:'EUR'}),e=>({...e,duration:99}),e=>({...e,duration_unit:'m'}),
 e=>({...e,amount:999}),e=>({...e,basis:'payout'}),e=>({...e,req_id:e.req_id+1}),e=>({...e,barrier:'99'}),
 ()=>null,()=>['bad']
]){
 const {h,ws,q}=echoedQuoteHarness(mode);let confirmed=0;h.ctx.window.confirm=()=>{confirmed++;return true;};
 ws.message({req_id:q.req_id,echo_req:mutate(q),proposal:{id:'conflict',ask_price:1,payout:1.95}});
 assert.equal(ws.sent.some(x=>x.buy),false,mode);assert.equal(confirmed,0,mode);
 if(mode==='manual'||mode==='bot'){assert.equal(h.run('S.manualOrder'),null);assert.equal(h.run('S.uncertainOrder'),null);}
 if(mode==='bot')assert.equal(h.run('S.auto.running'),false);
 if(mode==='monitor'){assert.equal(h.run('S.monitor.running'),false);assert.equal(h.run('S.monitor.records.length'),0);}
 if(mode==='pair')assert.match(h.el('pairStatus').textContent,/mismatch/);
 if(mode==='preview')assert.match(h.el('manualPreviewStatus').textContent,/mismatch/);
}
// Matching echoed requests, including numeric strings, remain usable in all paths.
for(const mode of ['manual','bot','monitor','pair','preview']){
 const {h,ws,q}=echoedQuoteHarness(mode);const echo={...q,amount:String(q.amount),duration:String(q.duration)};
 ws.message({req_id:q.req_id,echo_req:echo,proposal:{id:'valid-echo',ask_price:1,payout:1.95}});
 if(mode==='manual'||mode==='bot')assert.equal(ws.sent.filter(x=>x.buy).at(-1).buy,'valid-echo',mode);
 if(mode==='preview')assert.match(h.el('manualPreviewResult').textContent,/payout USD/);
 if(mode==='monitor')assert.ok(h.run('S.monitor.observation'));
 if(mode==='pair')assert.doesNotMatch(h.el('pairStatus').textContent,/mismatch/);
}
// Balance stream updates must correlate to this connection's request or bound subscription.
for(const kind of ['new','legacy']){
 const h=harness();if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const stream=ws.sent.find(x=>x.balance===1 && x.subscribe===1);assert.ok(stream && stream.req_id);
 const balance=(n,id='VRTC1')=>({balance:n,currency:'USD',loginid:id});
 ws.message({balance:balance(1)});ws.message({req_id:stream.req_id+999,balance:balance(2)});ws.message({subscription:{id:'unbound'},balance:balance(3)});assert.equal(h.run('S.balance'),1000);
 ws.message({req_id:stream.req_id,subscription:{id:'bad'},balance:balance('bad')});assert.equal(h.run('S.balanceStream.id'),null,'invalid amount does not bind subscription');
 ws.message({req_id:stream.req_id,subscription:{id:'sub'},balance:{...balance(50),id:'other'}});assert.equal(h.run('S.balanceStream.id'),null,'conflicting IDs are rejected');
 ws.message({req_id:stream.req_id,subscription:{id:'sub'},balance:balance(50)});assert.equal(h.run('S.balance'),50);assert.equal(h.run('S.balanceStream.id'),'sub');
 ws.message({subscription:{id:'other'},balance:balance(60)});ws.message({req_id:stream.req_id+1,subscription:{id:'sub'},balance:balance(61)});ws.message({subscription:{id:'sub'},balance:balance(62,'VRTC2')});assert.equal(h.run('S.balance'),50);
 ws.message({subscription:{id:'sub'},balance:balance(70)});assert.equal(h.run('S.balance'),70);
 ws.message({balance:{...balance(80),id:'sub'}});assert.equal(h.run('S.balance'),80,'balance.id is supported as the subscription identifier');
 ws.message({req_id:stream.req_id,echo_req:{balance:0},balance:balance(90)});assert.equal(h.run('S.balance'),80,'contradictory echoes ignored');
 h.run('refreshAccountBalance()');const refresh=ws.sent.filter(x=>x.balance===1 && !x.subscribe).at(-1);ws.message({req_id:refresh.req_id,balance:balance(75)});assert.equal(h.run('S.balance'),75,'explicit correlated refresh remains available');
 assert.equal(ws.sent.some(x=>x.buy),false);ws.close();assert.equal(h.run('S.balanceStream'),null);
}
// Discovery treats explicit closure, suspension and contradictory duplicate rows conservatively.
for(const reverse of [false,true]){
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols).req_id;
 const rows=[
  {underlying_symbol:'R_75',exchange_is_open:1,is_trading_suspended:0},
  {underlying_symbol:'closed',exchange_is_open:0,is_trading_suspended:0},
  {underlying_symbol:'suspended',exchange_is_open:1,is_trading_suspended:1},
  {underlying_symbol:'dupClosed',exchange_is_open:1,is_trading_suspended:0},{underlying_symbol:'dupClosed',exchange_is_open:0},
  {underlying_symbol:'dupSuspended',is_trading_suspended:0},{underlying_symbol:'dupSuspended',is_trading_suspended:1},
  {underlying_symbol:'left',symbol:'right'},{underlying_symbol:'badFlag',exchange_is_open:'1'},
  {underlying_symbol:'invalidAlias',symbol:'<bad>'},{symbol:'legacy'}
 ];ws.message({req_id:req,active_symbols:reverse?rows.reverse():rows});
 assert.equal(h.run("S.activeMarkets.includes('R_75')"),true);assert.equal(h.run("S.activeMarkets.includes('legacy')"),true,'missing flags are tolerated, not evidence of availability');
 for(const sym of ['closed','suspended','dupClosed','dupSuspended','left','right','badFlag','invalidAlias']){
  assert.equal(h.run(`S.activeMarkets.includes(${JSON.stringify(sym)})`),false,sym);assert.equal(h.run(`subscribeLiveSymbol(${JSON.stringify(sym)})`),false,sym);
 }
 h.run("S.selected='closed'; buyContract()");assert.equal(ws.sent.some(x=>x.buy||x.proposal),false,'closed entry cannot request an account order');
}
// Discovery must not silently substitute another market in trading controls.
{
 const h=harness();h.el('autoSymbol').value='R_75';h.el('builderSymbol').value='R_75';
 for(const [id,value] of Object.entries({autoStake:'1',autoMaxTrades:'1',autoTP:'1',autoSL:'1',autoConf:'0',autoMinProfit:'0.50',autoRecovery:'none',autoStrategy:'even_odd'}))h.el(id).value=value;
 h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols).req_id;
 ws.message({req_id:discovery,active_symbols:[{underlying_symbol:'R_50',exchange_is_open:1,is_trading_suspended:0}]});
 assert.equal(h.run('S.selected'),'R_75');assert.equal(h.el('symbolSelect').value,'');assert.equal(h.el('autoSymbol').value,'');assert.equal(h.el('builderSymbol').value,'');
 assert.match(h.el('autoSymbol').innerHTML,/Select an available market/);assert.match(h.el('autoRunStatus').textContent,/Market unavailable/);assert.match(h.el('builderSaveStatus').textContent,/Market unavailable/);
 h.run('buyContract(); startAutoTrader()');assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);assert.equal(h.run('S.auto.running'),false);
 h.el('autoSymbol').value='R_50';h.run('startAutoTrader()');assert.equal(h.run('S.auto.running'),true,'explicitly selected available demo market can start');assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
}
// Existing available selections are retained across a selector rebuild.
{
 const h=harness();h.el('autoSymbol').value='R_50';h.el('builderSymbol').value='R_75';
 h.run("S.feed='deriv'; S.activeMarkets=['R_75','R_50']; S.selected='R_50'; renderMarketSelectors()");
 assert.equal(h.el('symbolSelect').value,'R_50');assert.equal(h.el('autoSymbol').value,'R_50');assert.equal(h.el('builderSymbol').value,'R_75');
}
// Broker-controlled diagnostics must not expose credentials echoed in messages or close reasons.
for(const kind of ['new','legacy']){
 const h=harness();if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('secret-token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 ws.message({req_id:999999,error:{code:'secret-token',message:'secret-token https://example.invalid/?otp=secret-token'}});
 assert.match(h.el('toast').textContent,/unclassified broker error/);assert.doesNotMatch(h.el('toast').textContent,/secret-token|example/);
 ws.message({req_id:999998,error:{code:'PermissionDenied',message:'secret-token'}});assert.match(h.el('toast').textContent,/PermissionDenied/);
 ws.onclose({code:1000,reason:'secret-token'});
 assert.doesNotMatch(h.el('connectLog').children.map(x=>x.textContent).join('\n'),/secret-token|example/);
}
for(const mode of ['manual','bot','monitor']){
 const {h,ws}=mode==='bot'?searchHarness():mode==='monitor'?monitorHarness():staleBalanceHarness();
 if(mode==='manual')h.run('buyContract()');const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,error:{code:'PermissionDenied',message:'secret-token'}});
 const visible=[h.el('toast').textContent,h.el('autoLog').innerHTML,h.el('monitorStatus').textContent,...h.el('connectLog').children.map(x=>x.textContent)].join('\n');
 assert.doesNotMatch(visible,/secret-token/);assert.match(visible,/PermissionDenied/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Failed or timed-out market discovery can be retried without reconnecting or placing orders.
for(const kind of ['new','legacy']){
 const h=harness(),timers=[];h.ctx.setTimeout=(fn,ms)=>{timers.push({fn,ms});return timers.length};
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const first=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1), timer=timers.find(x=>x.ms===15000);assert.ok(first);assert.ok(timer);
 h.run('retryMarketDiscovery(); buyContract()');assert.equal(ws.sent.filter(x=>x.active_symbols && x.req_id!==2).length,1);assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
 timer.fn();assert.equal(h.run('S.marketRequest'),null);assert.equal(h.run('S.activeMarkets.length'),0);assert.match(h.el('marketDiscoveryStatus').textContent,/timed out/);
 ws.message({req_id:first.req_id,active_symbols:[{underlying_symbol:'R_75'}]});assert.equal(h.run('S.activeMarkets.length'),0,'late response cannot restore availability');
 h.run('retryMarketDiscovery(); retryMarketDiscovery()');const second=ws.sent.filter(x=>x.active_symbols && x.req_id!==2).at(-1);assert.notEqual(second.req_id,first.req_id);assert.equal(ws.sent.filter(x=>x.active_symbols && x.req_id!==2).length,2);
 ws.message({req_id:second.req_id,active_symbols:[{underlying_symbol:'R_75',exchange_is_open:1,is_trading_suspended:0}]});assert.equal(h.run("S.activeMarkets.includes('R_75')"),true);assert.match(h.el('marketDiscoveryStatus').textContent,/1 markets listed/);
 timer.fn();assert.equal(h.run("S.activeMarkets.includes('R_75')"),true,'old timers cannot invalidate a successful retry');
 assert.equal(h.run('S.connected'),true);assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
}
for(const blocker of ["S.auto.running=true","S.monitor.running=true","S.manualOrder={phase:'buy'}","readDemoAutoStart=()=>({})"]){
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const first=ws.sent.find(x=>x.active_symbols);
 ws.message({req_id:first.req_id,error:{code:'RateLimit',message:'private'}});const before=ws.sent.length;h.run(`${blocker}; retryMarketDiscovery()`);
 assert.equal(ws.sent.length,before,blocker);assert.match(h.el('toast').textContent,/Stop the bot/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Sending a retry can fail without changing the connected account or exposing a false market list.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const first=ws.sent.find(x=>x.active_symbols);
 ws.message({req_id:first.req_id,active_symbols:[]});const send=ws.send.bind(ws);ws.send=s=>{if(JSON.parse(s).active_symbols)throw Error('network');send(s)};
 h.run('retryMarketDiscovery()');assert.equal(h.run('S.connected'),true);assert.equal(h.run('S.marketRequest'),null);assert.equal(h.run('S.activeMarkets.length'),0);assert.match(h.el('marketDiscoveryStatus').textContent,/Could not request/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// An explicitly invalid broker epoch must not become an apparently current observation.
for(const epoch of ['null',"'123'",'true','-1','1.5','NaN','Infinity','9007199254740992']){
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run("receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:10},S.ws); S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; S.monitor.running=true; S.monitor.symbol='R_75'; digitRecorder.running=true; digitRecorder.symbol='R_75'; globalThis.stops=[]; stopAutoTrader=()=>{stops.push('bot');S.auto.running=false}; stopQuoteMonitor=()=>{stops.push('monitor');S.monitor.running=false}; stopDigitRecorder=()=>{stops.push('recorder');digitRecorder.running=false}");
 h.run(`receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:${epoch}},S.ws)`);
 assert.equal(h.run('S.ticks.R_75.length'),0,epoch);assert.equal(h.run('S.tickTimes.R_75'),undefined);assert.equal(h.run('S.tickEpochs.R_75'),undefined);assert.equal(h.run('S.tickDiagnostics.invalidTimestamp'),1);assert.deepEqual(Array.from(h.run('stops')).sort(),['bot','monitor','recorder']);
 h.run('renderTickDiagnostics()');assert.match(h.el('tickDiagnostics').textContent,/invalid broker timestamp 1/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Missing epochs are still accepted for compatible feeds, and equal epochs may be distinct ticks.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run("receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:10},S.ws); receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:10},S.ws); receiveDerivTick({symbol:'R_75',quote:100.03,pip_size:2},S.ws)");
 assert.equal(h.run('S.ticks.R_75.length'),3);assert.equal(h.run('S.tickEpochs.R_75'),10);assert.equal(ws.sent.some(x=>x.buy),false);
}
// A displayed observed condition can prepare, but never purchase, a one-tick contract.
for(const [label,type,barrier] of [['RISE','CALL','5'],['FALL','PUT','5'],['EVEN','DIGITEVEN','5'],['ODD','DIGITODD','5'],['OVER 0','DIGITOVER','0'],['UNDER 9','DIGITUNDER','9'],['DIFFERS 8','DIGITDIFF','8']]){
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.ctx.testSignal=label;h.run("S.tickTimes.R_75=Date.now(); computeSignals=()=>[{sym:'R_75',signal:testSignal}]; selectSymbol=sym=>{S.selected=sym}; showView=v=>{globalThis.view=v}; prepareObservedQuote('R_75',testSignal)");
 const q=ws.sent.filter(x=>x.proposal).at(-1);assert.ok(q,label);assert.equal(q.contract_type,type);assert.equal(q.underlying_symbol,'R_75');assert.equal(q.duration,1);assert.equal(q.amount,1);assert.equal(q.barrier,['DIGITOVER','DIGITUNDER','DIGITDIFF'].includes(type)?barrier:undefined);assert.equal(h.run('view'),'trade');assert.match(h.el('observedTradeNotice').textContent,/not a win probability/);assert.equal(ws.sent.some(x=>x.buy),false);
}
for(const block of ['changed','stale','manual','monitor','armed','invalidStake']){
 const h=harness();h.run("Date.now=()=>100000; openNewDerivWS('wss://api.derivws.com/ws?otp=mock',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();const discovery=ws.sent.find(x=>x.active_symbols);ws.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75'}]});
 h.run("S.tickTimes.R_75=Date.now(); computeSignals=()=>[{sym:'R_75',signal:'RISE'}]; selectSymbol=sym=>{S.selected=sym}; showView=()=>{}; renderSignals=()=>{};");
 if(block==='changed')h.run("computeSignals=()=>[{sym:'R_75',signal:'FALL'}]");if(block==='stale')h.run('computeSignals=()=>[]');if(block==='manual')h.run("S.manualOrder={phase:'buy'}");if(block==='monitor')h.run('S.monitor.running=true');if(block==='armed')h.run('readDemoAutoStart=()=>({})');if(block==='invalidStake')h.el('stake').value='';
 h.run("prepareObservedQuote('R_75','RISE')");assert.equal(ws.sent.some(x=>x.proposal||x.buy),false,block);
 if(block==='changed'||block==='stale')assert.match(h.el('toast').textContent,/changed or became stale/);
 if(block==='invalidStake')assert.match(h.el('manualPreviewStatus').textContent,/positive stake/);
}
// Manual confirmation remains responsive to ticks without automatically purchasing.
function liveConfirmHarness(){
 const {h,ws}=staleBalanceHarness(),timers=[];h.ctx.setTimeout=(fn,ms)=>{timers.push({fn,ms});return timers.length};
 const dialog=h.el('tradeConfirmDialog');dialog.open=false;dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false};
 h.run("S.balanceReceivedAt=Date.now(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); buyContract()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'live-confirm',ask_price:1,payout:1.95}});
 return {h,ws,dialog,timers};
}
{
 const {h,ws,dialog}=liveConfirmHarness();assert.equal(dialog.open,true);assert.equal(h.run('S.manualOrder.phase'),'confirm');assert.match(h.el('tradeConfirmTerms').textContent,/Quote cost: USD 1\.00/);assert.match(h.el('tradeConfirmMarket').textContent,/100\.01/);
 h.run("receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:2},S.ws)");assert.match(h.el('tradeConfirmMarket').textContent,/100\.02/);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run('approveLiveTradeConfirmation(); approveLiveTradeConfirmation()');assert.equal(dialog.open,false);assert.equal(ws.sent.filter(x=>x.buy).length,1);assert.equal(ws.sent.filter(x=>x.buy)[0].price,1);
}
{
 const {h,ws,dialog}=liveConfirmHarness();h.run('cancelLiveTradeConfirmation(); approveLiveTradeConfirmation()');assert.equal(dialog.open,false);assert.equal(h.run('S.manualOrder'),null);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws,dialog}=liveConfirmHarness();h.run("Date.now=()=>111001; refreshLiveTradeConfirmation()");assert.match(h.el('tradeConfirmMarket').textContent,/unavailable or stale/);h.run('Date.now=()=>130001; approveLiveTradeConfirmation()');assert.equal(dialog.open,false);assert.equal(ws.sent.some(x=>x.buy),false);assert.match(h.el('toast').textContent,/expired/);
}
{
 const {h,ws,dialog,timers}=liveConfirmHarness();const expiry=timers.find(x=>x.ms===30000);assert.ok(expiry);expiry.fn();assert.equal(dialog.open,false);assert.equal(h.run('S.manualOrder'),null);h.run('approveLiveTradeConfirmation()');assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws,dialog}=liveConfirmHarness();ws.close();assert.equal(dialog.open,false);h.run('approveLiveTradeConfirmation()');assert.equal(ws.sent.some(x=>x.buy),false);
}
// A prepared signal is displayed and updated during confirmation without changing contract terms.
{
 const {h,ws}=staleBalanceHarness();const dialog=h.el('tradeConfirmDialog');dialog.open=false;dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false};
 h.run("S.balanceReceivedAt=Date.now(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); globalThis.signalNow='RISE'; computeSignals=()=>[{sym:'R_75',signal:signalNow,win:90,sample:50,unit:'non-flat moves',flat:2}]; selectSymbol=sym=>{S.selected=sym}; showView=()=>{}; prepareObservedQuote('R_75','RISE'); buyContract()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'observation',ask_price:1,payout:1.95}});
 assert.equal(h.run('S.manualOrder.observedSignal'),'RISE');assert.match(h.el('tradeConfirmCondition').textContent,/Current observed condition: RISE.*Condition unchanged/);assert.equal(h.el('tradeConfirmCondition').hidden,false);
 h.run("signalNow='FALL'; receiveDerivTick({symbol:'R_75',quote:100.02,pip_size:2,epoch:2},S.ws)");assert.match(h.el('tradeConfirmCondition').textContent,/Current observed condition: FALL.*Condition changed; contract terms above have not changed/);assert.match(h.el('tradeConfirmTerms').textContent,/CALL on R_75/);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run('approveLiveTradeConfirmation()');assert.equal(ws.sent.filter(x=>x.buy).length,1);assert.equal(ws.sent.filter(x=>x.buy)[0].buy,'observation');
}
{
 const {h,ws}=staleBalanceHarness();const dialog=h.el('tradeConfirmDialog');dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false};
 h.run("S.balanceReceivedAt=Date.now(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); computeSignals=()=>[{sym:'R_75',signal:'RISE',win:90,sample:50,unit:'non-flat moves',flat:1}]; selectSymbol=sym=>{S.selected=sym}; showView=()=>{}; prepareObservedQuote('R_75','RISE'); $('contractType').value='PUT'; buyContract()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'manual',ask_price:1,payout:1.95}});assert.equal(h.run('S.manualOrder.observedSignal'),null);assert.equal(h.el('tradeConfirmCondition').hidden,true);assert.equal(ws.sent.some(x=>x.buy),false);
}
{
 const {h,ws}=staleBalanceHarness();const dialog=h.el('tradeConfirmDialog');dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false};
 h.run("S.balanceReceivedAt=Date.now(); receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:1},S.ws); globalThis.available=true; computeSignals=()=>available?[{sym:'R_75',signal:'RISE',win:90,sample:50,unit:'non-flat moves',flat:1}]:[]; selectSymbol=sym=>{S.selected=sym}; showView=()=>{}; prepareObservedQuote('R_75','RISE'); buyContract()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'stale-condition',ask_price:1,payout:1.95}});h.run('available=false; refreshLiveTradeConfirmation()');assert.match(h.el('tradeConfirmCondition').textContent,/unavailable or stale/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Barrier buttons only become actionable with a recent account-bound sample.
{
 const {h}=staleBalanceHarness();h.run(`Date.now=()=>100000; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array(50).fill(100.05); drawBars=()=>{}; setupCanvas=()=>({ctx:{clearRect(){},beginPath(){},arc(){},fill(){},fillText(){}},w:400,h:200}); renderDigits()`);
 assert.match(h.el('overUnderTable').innerHTML,/aria-label="Prepare over 5 read-only quote"[^>]* ><span data-count>0<\/span>/);
 h.run('Date.now=()=>110001; renderDigits()');assert.match(h.el('overUnderTable').innerHTML,/aria-label="Prepare over 5 read-only quote"[^>]*disabled/);
}
// Direct barrier actions revalidate the exact market and request only a preview.
for(const [direction,barrier,contract] of [['OVER',5,'DIGITOVER'],['UNDER',4,'DIGITUNDER']]){
 const {h,ws}=staleBalanceHarness();
 h.run("Date.now=()=>100000; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); selectSymbol=sym=>{S.selected=sym}; showView=()=>{};");
 h.ctx.direction=direction;h.ctx.barrier=barrier;h.run("prepareObservedBarrier('R_75',direction,barrier)");
 const q=ws.sent.filter(x=>x.proposal).at(-1);assert.ok(q);assert.equal(q.contract_type,contract);assert.equal(q.barrier,String(barrier));assert.equal(q.duration,1);assert.equal(ws.sent.some(x=>x.buy),false);
 assert.match(h.el('observedTradeNotice').textContent,/not a win probability/);
}
for(const blocker of ['stale','tooFew','wrongSymbol','badBarrier','badDirection','manual','armed']){
 const {h,ws}=staleBalanceHarness();h.run("Date.now=()=>100000; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array(50).fill(100.05); selectSymbol=sym=>{S.selected=sym}; showView=()=>{};");
 if(blocker==='stale')h.run('Date.now=()=>110001');if(blocker==='tooFew')h.run('S.ticks.R_75.pop()');if(blocker==='wrongSymbol')h.run("S.selected='R_50'");if(blocker==='manual')h.run("S.manualOrder={phase:'buy'}");if(blocker==='armed')h.run('readDemoAutoStart=()=>({})');
 h.ctx.barrier=blocker==='badBarrier'?10:5;h.ctx.direction=blocker==='badDirection'?'MATCH':'OVER';h.run("prepareObservedBarrier('R_75',direction,barrier)");
 assert.equal(ws.sent.some(x=>x.proposal||x.buy),false,blocker);
}
// Confirmation updates the chosen condition, not the unrelated scanner leader.
{
 const {h,ws}=staleBalanceHarness(),dialog=h.el('tradeConfirmDialog');dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false};
 h.run("Date.now=()=>100000; S.balanceReceivedAt=Date.now(); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); selectSymbol=sym=>{S.selected=sym}; showView=()=>{}; prepareObservedBarrier('R_75','OVER',5); buyContract()");
 const q=ws.sent.filter(x=>x.proposal).at(-1);ws.message({req_id:q.req_id,proposal:{id:'direct-barrier',ask_price:1,payout:1.95}});
 assert.match(h.el('tradeConfirmCondition').textContent,/Prepared OVER 5: 20\/50 \(40\.0%\).*Current observations: 20\/50/);
 h.run("S.ticks.R_75.push(100.09); refreshLiveTradeConfirmation()");assert.match(h.el('tradeConfirmCondition').textContent,/Current observations: 21\/51 \(41\.2%\)/);assert.match(h.el('tradeConfirmTerms').textContent,/DIGITOVER on R_75/);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run('cancelLiveTradeConfirmation()');assert.equal(ws.sent.some(x=>x.buy),false);
}

// Before confirmation, prepared-barrier context follows real received ticks,
// becomes explicitly stale, and is hidden when contract terms change.
{
 const {h,ws}=staleBalanceHarness();h.run("Date.now=()=>100000; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); selectSymbol=sym=>{S.selected=sym}; showView=()=>{}; prepareObservedBarrier('R_75','OVER',5)");
 assert.equal(h.el('observedTradeCurrent').hidden,false);assert.match(h.el('observedTradeCurrent').textContent,/price: 100\.09.*OVER 5 now: 20\/50/);
 h.run("receiveDerivTick({symbol:'R_75',quote:100.08,pip_size:2},S.ws)");assert.match(h.el('observedTradeCurrent').textContent,/price: 100\.08.*OVER 5 now: 21\/51/);
 h.run('Date.now=()=>110001; refreshObservedTradeCurrent()');assert.match(h.el('observedTradeCurrent').textContent,/unavailable or stale/);
 h.run("$('barrier').value='4'; updateProposal()");assert.equal(h.el('observedTradeCurrent').hidden,true);assert.equal(ws.sent.some(x=>x.buy),false);
}

// Read-only visual scanner uses only fresh, subscribed real markets and never trades.
{
 const h=harness(); h.el('autoSymbol').value='R_75';
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75','R_50','R_10']; S.tickRequests={1:'R_75',2:'R_50'}; S.tickTimes.R_75=100000; S.tickTimes.R_50=89999; S.ticks.R_75=[100,101,101,100]; S.ticks.R_50=[10,11]; renderAutoVisualScanner()");
 assert.equal(h.el('autoScanCoverage').textContent,'1 / 2');
 assert.match(h.el('autoScanRings').innerHTML,/33\.3%/);assert.match(h.el('autoScanSample').textContent,/4 \/ 50 ticks · 3 observed moves/);
 assert.match(h.el('autoScanMarkets').innerHTML,/WAITING \/ STALE/);assert.doesNotMatch(h.el('autoScanMarkets').innerHTML,/Volatility 10/);
 h.run("Date.now=()=>110001; renderAutoVisualScanner()");
 assert.equal(h.el('autoScanCoverage').textContent,'0 / 2');assert.match(h.el('autoScanRings').innerHTML,/No fresh data/);assert.doesNotMatch(h.el('autoScanRings').innerHTML,/33\.3%/);
 h.run("S.connected=false; renderAutoVisualScanner()");assert.equal(h.el('autoScanCoverage').textContent,'0 / 0');assert.match(h.el('autoScanMarkets').innerHTML,/Connect to Deriv/);
}
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();
 const req=ws.sent.find(x=>x.active_symbols);ws.message({req_id:req.req_id,active_symbols:[{symbol:'R_75'},{symbol:'frxEURUSD'}]});
 const before=ws.sent.length;h.run('renderAutoVisualScanner(); renderAutoVisualScanner()');
 assert.equal(ws.sent.length,before,'visual scanner never subscribes or requests quotes');assert.equal(ws.sent.some(x=>x.buy||x.proposal),false);
}

// One observed move is "1 move". The movement rings, their caption and the bars'
// accessible label count the same observations, and a single unchanged tick used
// to render as "1 moves" in all three places.
{
 const h=harness(); h.el('autoSymbol').value='R_75';
 assert.equal(h.run("countLabel(0,'move')"),'0 moves');
 assert.equal(h.run("countLabel(1,'move')"),'1 move');
 assert.equal(h.run("countLabel(2,'move')"),'2 moves');
 assert.equal(h.run("countLabel(1,'observed move')"),'1 observed move');
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.tickRequests={1:'R_75'}; S.tickTimes.R_75=100000; S.ticks.R_75=[100,100]; renderAutoVisualScanner()");
 assert.match(h.el('autoScanRings').innerHTML,/<small>1 move<\/small>/,'one unchanged tick is one move');
 assert.doesNotMatch(h.el('autoScanRings').innerHTML,/1 moves/,'never "1 moves"');
 assert.equal(h.el('autoScanSample').textContent,'2 / 50 ticks · 1 observed move · collecting');
 assert.match(h.el('autoScanMarkets').innerHTML,/aria-label="Up 0 · flat 1 · down 0 · 1 move"/,'the bars count one move once');
 h.run("S.ticks.R_75=[100,101,100]; renderAutoVisualScanner()");
 assert.equal(h.el('autoScanSample').textContent,'3 / 50 ticks · 2 observed moves · collecting');
 assert.equal((h.el('autoScanRings').innerHTML.match(/<small>1 move<\/small>/g)||[]).length,2,'an up move and a down move are each one move');
 assert.doesNotMatch(h.el('autoScanRings').innerHTML+h.el('autoScanSample').textContent+h.el('autoScanMarkets').innerHTML,/\b1 (moves|observed moves)\b/);
}
// Disconnecting must not leave the movement panel claiming live observations:
// the feed reset re-derives the panel, not only the tables.
{
 const h=harness(); h.el('autoSymbol').value='R_75';
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.tickRequests={1:'R_75'}; S.tickTimes.R_75=100000; S.ticks.R_75=[100,101,102,101,100]; renderAutoVisualScanner()");
 assert.equal(h.el('autoScanFeed').textContent,'LIVE OBSERVATIONS');
 assert.equal(h.el('autoScanCoverage').textContent,'1 / 1');
 h.run("renderDigitWorkspace=()=>{}; renderBotObservedConditions=()=>{}; stopDigitRecorder=()=>{}; invalidatePairQuote=()=>{}; invalidateManualQuotePreview=()=>{}; clearManualQuoteHistory=()=>{}; refreshObservedTradeCurrent=()=>{}; S.connected=false; S.feed='simulation'; updateFeedUI()");
 assert.equal(h.el('autoScanFeed').textContent,'WAITING FOR DATA','a disconnected panel stops calling retained ticks live');
 assert.equal(h.el('autoScanCoverage').textContent,'0 / 0');
 assert.match(h.el('autoScanRings').innerHTML,/No fresh data/);
 assert.match(h.el('autoScanMarkets').innerHTML,/Connect to Deriv/);
 assert.equal(h.el('marketEmpty').hidden,false);
 assert.equal(h.el('marketEmptyConnect').hidden,false,'a disconnected empty state offers the connect action');
}

// Selected-market freshness is independent of other live markets; percentages
// are computed from actual consecutive movements, including flat observations.
{
 const h=harness();h.el('autoSymbol').value='R_75';
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75','R_50']; S.tickRequests={1:'R_75',2:'R_50'}; S.tickTimes.R_75=100000; S.tickTimes.R_50=100000; S.ticks.R_75=[100,101,102,103,104,103,102,101,100,99,98,97,96]; S.ticks.R_50=[10,11]; renderAutoVisualScanner()");
 assert.match(h.el('autoScanRings').innerHTML,/33\.3%/);assert.match(h.el('autoScanRings').innerHTML,/66\.7%/);assert.match(h.el('autoScanRings').innerHTML,/0\.0%/);
 assert.match(h.el('autoScanSample').textContent,/13 \/ 50 ticks · 12 observed moves/);
 assert.equal(h.el('autoScanFeed').textContent,'LIVE OBSERVATIONS');
 h.run("S.tickTimes.R_75=89999; renderAutoVisualScanner()");
 assert.equal(h.el('autoScanFeed').textContent,'WAITING FOR DATA');assert.equal(h.el('autoScanCoverage').textContent,'1 / 2');
 assert.doesNotMatch(h.el('autoScanRings').innerHTML,/66\.7%/);
}
// Choosing an Auto-Trader market subscribes to its feed without a quote or buy;
// a running session keeps its frozen market and does not add subscriptions.
{
 const h=harness();h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0];ws.open();const req=ws.sent.find(x=>x.active_symbols);ws.message({req_id:req.req_id,active_symbols:[{symbol:'R_75'},{symbol:'frxEURUSD'},{symbol:'frxGBPUSD'}]});
 h.el('autoSymbol').value='frxEURUSD';h.run('autoTraderMarketChanged(); autoTraderMarketChanged()');
 assert.equal(ws.sent.filter(x=>x.ticks==='frxEURUSD').length,1);assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
 h.el('autoSymbol').value='frxGBPUSD';h.run("S.auto.running=true; S.auto.mode='account'; S.auto.symbol='R_75'; autoTraderMarketChanged()");
 assert.equal(ws.sent.filter(x=>x.ticks==='frxGBPUSD').length,0);assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
}
// The visible digit snapshot uses actual verified data, the actual strategy
// function and score filter; stale values are cleared rather than fabricated.
{
 const h=harness();h.el('autoStrategy').value='over_under';h.el('autoConf').value='95';h.el('autoSymbol').value='R_75';
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.tickRequests={1:'R_75'}; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100); renderAutoVisualScanner()");
 assert.match(h.el('autoDigitSample').textContent,/50 observed ticks/);
 assert.match(h.el('autoDigitChart').innerHTML,/Digit 0: 5 of 50/);assert.match(h.el('autoDigitChart').innerHTML,/Digit 9: 5 of 50/);
 assert.match(h.el('autoDecisionPreview').textContent,/Over 0 · observed score 90\.0% across 50 ticks · below 95% score filter/);
 h.el('autoConf').value='80';h.run('renderAutoVisualScanner()');assert.match(h.el('autoDecisionPreview').textContent,/meets 80% score filter/);
 h.run("S.tickTimes.R_75=89999; renderAutoVisualScanner()");assert.equal(h.el('autoDigitChart').innerHTML,'');assert.match(h.el('autoDecisionPreview').textContent,/Waiting for fresh ticks/);
}
// An alternate quote-search barrier must still meet the score at the final
// buy boundary, even when the broker returns a high enough quoted profit.
{
 const {h,ws}=searchHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 const digit=Number(q.barrier);h.ctx.barrierDigit=digit;
 h.run("S.ticks.R_75=Array(100).fill(100+barrierDigit/100); S.tickCounts.R_75++; S.tickTimes.R_75=Date.now(); S.auto.conf=1");
 ws.message({req_id:q.req_id,proposal:{id:'score-changed',ask_price:1,payout:1.75}});
 assert.equal(ws.sent.some(x=>x.buy),false);assert.equal(h.run('S.auto.running'),true);assert.equal(h.run('S.manualOrder'),null);
 assert.match(h.el('autoRunStatus').textContent,/Quote declined: the selected contract is no longer among the candidates\./,'the refusal names the check that failed');
 assert.doesNotMatch(h.el('autoRunStatus').textContent,/condition or score changed/,'two causes in one sentence said neither');
}
// Read-only offerings checks correlate request, account, market and connection;
// they never issue a quote/buy or influence demo automation.
for(const kind of ['new','legacy']){
 const h=harness();h.el('autoSymbol').value='R_75';
 if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})"); else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.filter(x=>x.active_symbols&&x.req_id!==2).at(-1);
 ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'},{symbol:'R_50'}]});
 h.run('checkContractAvailability();checkContractAvailability()');
 const sent=ws.sent.filter(x=>x.contracts_for);assert.equal(sent.length,1,'only one request while pending');assert.equal(sent[0].contracts_for,'R_75');
 const req=sent[0].req_id, row={underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'};
 ws.message({req_id:req+100,contracts_for:{available:[row]}});assert.match(h.el('autoAvailabilityStatus').textContent,/Checking/);
 ws.message({req_id:req,echo_req:{contracts_for:'R_75',req_id:req},contracts_for:{available:[row]}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/PUT: 1t–10t/);assert.match(h.el('autoAvailabilityStatus').textContent,/Snapshot only/);
 assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
 h.run('checkContractAvailability()');const req2=ws.sent.filter(x=>x.contracts_for).at(-1).req_id;
 h.el('autoSymbol').value='R_50';h.run('autoTraderMarketChanged()');ws.message({req_id:req2,contracts_for:{available:[row]}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/Market changed/,'late response cannot revive stale result');
 h.run('checkContractAvailability()');const req3=ws.sent.filter(x=>x.contracts_for).at(-1).req_id;
 ws.message({req_id:req3,error:{code:'PermissionDenied',message:'private-token'}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/PermissionDenied/);assert.doesNotMatch(h.el('autoAvailabilityStatus').textContent,/private-token/);
 h.run('checkContractAvailability()');const req4=ws.sent.filter(x=>x.contracts_for).at(-1).req_id;
 ws.message({req_id:req4,echo_req:{contracts_for:'R_75',req_id:req4},contracts_for:{available:[]}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/did not match/);
 h.run('checkContractAvailability()');const req5=ws.sent.filter(x=>x.contracts_for).at(-1).req_id;
 ws.message({req_id:req5,contracts_for:{available:[{...row,underlying_symbol:'R_50',min_contract_duration:'<script>'}]}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/duration details were incomplete/);assert.doesNotMatch(h.el('autoAvailabilityStatus').textContent,/script/);
 h.run('checkContractAvailability()');const req6=ws.sent.filter(x=>x.contracts_for).at(-1).req_id;ws.close();
 ws.message({req_id:req6,contracts_for:{available:[]}});assert.match(h.el('autoAvailabilityStatus').textContent,/Disconnected|changed/);
 assert.equal(ws.sent.some(x=>x.proposal||x.buy),false);
}
// After a demo quote rejection, an explicitly requested offerings check targets
// the rejected market, not the unrelated current selector, and never retries.
{
 const {h,ws}=searchHarness();const q=ws.sent.filter(x=>x.proposal).at(-1);
 h.run("S.activeMarkets=['R_75','R_50']");h.el('autoSymbol').value='R_50';
 ws.message({req_id:q.req_id,error:{code:'InvalidContractProposal',message:'sensitive'}});
 assert.equal(h.run('S.auto.running'),false);assert.equal(h.el('autoAvailabilityLast').hidden,false);
 assert.match(h.el('autoAvailabilityLastInfo').textContent,/R_75/);assert.doesNotMatch(h.el('autoAvailabilityLastInfo').textContent,/sensitive/);
 h.run("checkContractAvailability('last')");const request=ws.sent.filter(x=>x.contracts_for).at(-1);assert.equal(request.contracts_for,'R_75');assert.equal(h.el('autoSymbol').value,'R_50');
 ws.message({req_id:request.req_id,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:q.contract_type,expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/R_75/);assert.match(h.el('autoAvailabilityStatus').textContent,/Snapshot only/);
 assert.equal(ws.sent.filter(x=>x.proposal).length,1);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run("checkContractAvailability('last')");const second=ws.sent.filter(x=>x.contracts_for).at(-1);
 ws.close();ws.message({req_id:second.req_id,contracts_for:{available:[]}});
 assert.equal(h.el('autoAvailabilityLast').hidden,true);assert.doesNotMatch(h.el('autoAvailabilityStatus').textContent,/no supported tick/);
}
// The two phases are different events. A refused quote is not an order, and an
// error after a purchase was sent must not claim that nothing was sent (audit 158).
{
 const {h,ws}=searchHarness(); const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,proposal:{id:'ok',ask_price:1,payout:1.75}});
 const buy=ws.sent.filter(x=>x.buy).at(-1); assert.ok(buy,'a qualified quote sends a purchase');
 ws.message({req_id:buy.req_id,error:{code:'PermissionDenied',message:'private'}});
 const text=h.el('autoLog').innerHTML;
 assert.match(text,/Deriv order error on R_\d+ [A-Z]+(?: barrier \d+)?(?: · \d+ ticks)?: PermissionDenied\./,'an error after a purchase keeps the order wording and names the contract to check');
 assert.match(text,/Buy status is unknown\. Check Deriv account history before trading again\./,'and says the outcome cannot be known here');
 assert.doesNotMatch(text,/No purchase was sent/,'nothing claims the purchase was not sent');
 assert.doesNotMatch(text,/private/,'raw broker text stays hidden');
}
// A refused quote tells the owner what to check once: the live stop line repeated
// "Check Deriv" and then pointed at Deriv again for a different reason.
{
 const {h,ws}=searchHarness(); const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,error:{code:'not-a-public-code',message:'private'}});
 const line=h.run('S.auto.log[0]');
 assert.equal((line.match(/check /gi)||[]).length,1,'one instruction, not two: '+line);
 assert.equal((line.match(/in Deriv/g)||[]).length,1,'Deriv is named once: '+line);
 assert.match(line,/The session is stopping/,'and it says the session stopped because of the quote');
}
// The stop must not send the owner to check something the page has already
// checked. The offerings reply for this contract is held on the order and printed
// in the broker card; the stop now agrees with it (audit 160).
{
 const {h,ws}=searchHarness(); const q=ws.sent.filter(x=>x.proposal).at(-1);
 h.run("S.manualOrder.offeringsInfo='tick range included requested duration'");
 ws.message({req_id:q.req_id,error:{code:'not-a-public-code',message:'private'}});
 const line=h.run('S.auto.log[0]');
 assert.match(line,/The offerings check already listed this contract for this tick range, so availability and duration are not what failed/,`the stop does not ask for a check already made: ${line}`);
 assert.doesNotMatch(line,/check contract availability, duration/,'the confirmed check is not requested again');
 assert.match(line,/check the account and the connection in Deriv before restarting/,'it points at what is still unknown');
 assert.equal((line.match(/check the /gi)||[]).length,1,'one instruction, not two');
}
{
 const {h,ws}=searchHarness(); const q=ws.sent.filter(x=>x.proposal).at(-1);
 h.run("S.manualOrder.offeringsInfo='no matching tick type listed'");
 ws.message({req_id:q.req_id,error:{code:'not-a-public-code'}});
 const line=h.run('S.auto.log[0]');
 assert.match(line,/Deriv did not list this contract at the last offerings check/,`a listing that omitted the type is named: ${line}`);
 assert.match(line,/check contract availability, the account and the connection in Deriv/,'and availability stays on the list');
 assert.doesNotMatch(line,/check contract availability, duration/,'duration is not named when the type was never listed');
}
// A failure names the contract it was for, so the stop line, the copied report and
// the broker card agree on which of the markets failed (audit 159).
{
 const {h,ws}=searchHarness(); const q=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:q.req_id,error:{code:'not-a-public-code',message:'private'}});
 const report=h.run('sessionReportText()');
 assert.match(report,/Stop reason: Quote request for R_\d+ [A-Z]+(?: barrier \d+)?(?: · \d+ ticks)? failed: unclassified broker error\./,'the copied report names the contract: '+report.split('Stop reason: ')[1]);
 const card=h.el('autoBrokerEventList').textContent;
 assert.match(card,new RegExp(q.contract_type),'the broker card names the same contract family');
 assert.equal(report.includes('undefined'),false,'no field prints as undefined');
}
// A record without a usable symbol still says which kind of failure it was.
{
 const {h}=searchHarness();
 assert.equal(h.run("brokerFailureTerms({symbol:'',type:''})"),'this contract','nothing is invented about a nameless record');
 assert.match(h.run("brokerFailureTerms({symbol:'R_75',type:'DIGITOVER',barrier:4,dur:5})"),/^R_75 DIGITOVER barrier 4 · 5 ticks$/,'and a named contract is stated in the usual terms');
}
// Rechecking a rejected quote is opt-in and cannot submit, retain or retry a buy.
{
 const {h,ws}=searchHarness();const first=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:first.req_id,error:{code:'InvalidContractProposal',message:'private'}});
 assert.equal(h.el('autoRejectedQuoteProbe').hidden,false);h.run('probeRejectedDemoQuote();probeRejectedDemoQuote()');
 const sent=ws.sent.filter(x=>x.proposal);assert.equal(sent.length,2);const probe=sent[1];
 assert.equal(probe.underlying_symbol,first.underlying_symbol);assert.equal(probe.contract_type,first.contract_type);assert.equal(probe.amount,first.amount);assert.equal(probe.barrier,first.barrier);
 ws.message({req_id:probe.req_id,echo_req:probe,proposal:{id:'never-show-or-buy',ask_price:1,payout:1.75}});
 assert.match(h.el('autoRejectedQuoteStatus').textContent,/approximate profit if won USD 0\.75/);
 assert.match(h.el('autoRejectedQuoteStatus').textContent,/No purchase sent/i);
 assert.doesNotMatch(h.el('autoRejectedQuoteStatus').textContent,/never-show-or-buy/);assert.equal(ws.sent.some(x=>x.buy),false);
 ws.message({req_id:probe.req_id,proposal:{id:'late',ask_price:1,payout:3}});assert.equal(ws.sent.some(x=>x.buy),false);
 h.run('probeRejectedDemoQuote()');const bad=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:bad.req_id,echo_req:{...bad,underlying_symbol:'R_50'},proposal:{id:'bad',ask_price:1,payout:3}});
 assert.match(h.el('autoRejectedQuoteStatus').textContent,/did not match/);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run('probeRejectedDemoQuote()');const rejected=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:rejected.req_id,error:{code:'PermissionDenied',message:'secret-private'}});
 assert.match(h.el('autoRejectedQuoteStatus').textContent,/PermissionDenied/);assert.doesNotMatch(h.el('autoRejectedQuoteStatus').textContent,/secret-private/);
 h.run('S.auto.running=true;probeRejectedDemoQuote()');assert.equal(ws.sent.filter(x=>x.proposal).length,4);assert.match(h.el('autoRejectedQuoteStatus').textContent,/Stop automation/);
 h.run('S.auto.running=false;probeRejectedDemoQuote()');const pending=ws.sent.filter(x=>x.proposal).at(-1);h.run("S.accountId='VRTC2'");
 ws.message({req_id:pending.req_id,proposal:{id:'wrong-account',ask_price:1,payout:3}});assert.match(h.el('autoRejectedQuoteStatus').textContent,/discarded/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Selected-market proposal probe is explicitly initiated, demo-only, read-only,
// and independent of a remembered rejection or an active automation session.
for(const kind of ['new','legacy']){
 const h=harness();h.el('autoSymbol').value='BOOM1000';h.el('autoProbeType').value='PUT';
 if(kind==='new') h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.filter(x=>x.active_symbols&&x.req_id!==2).at(-1);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'BOOM1000'},{symbol:'R_75'}]});
 h.run("probeRejectedDemoQuote('selected');probeRejectedDemoQuote('selected')");const proposals=ws.sent.filter(x=>x.proposal);assert.equal(proposals.length,1);const req=proposals[0];
 assert.equal(req.contract_type,'PUT');assert.equal(req.amount,1);assert.equal(req.duration,5);assert.equal(req.underlying_symbol,'BOOM1000');assert.equal(ws.sent.some(x=>x.buy),false);
 ws.message({req_id:req.req_id,error:{code:'TradingDurationNotAllowed',message:'private-token'}});
 assert.match(h.el('autoRejectedQuoteStatus').textContent,/TradingDurationNotAllowed/);assert.doesNotMatch(h.el('autoRejectedQuoteStatus').textContent,/private-token/);
 h.run("probeRejectedDemoQuote('selected')");const req2=ws.sent.filter(x=>x.proposal).at(-1);
 h.el('autoSymbol').value='R_75';ws.message({req_id:req2.req_id,proposal:{id:'quote-id-secret',ask_price:1,payout:1.75}});
 assert.match(h.el('autoRejectedQuoteStatus').textContent,/discarded/);assert.doesNotMatch(h.el('autoRejectedQuoteStatus').textContent,/quote-id-secret/);assert.equal(ws.sent.some(x=>x.buy),false);
 h.run("S.isDemo=false;probeRejectedDemoQuote('selected')");assert.equal(ws.sent.filter(x=>x.proposal).length,2,'real account cannot probe');
}
{
 const h=harness();assert.equal(h.run("safeBrokerErrorCode({code:'InvalidContractType',message:'private'})"),'InvalidContractType');
 assert.equal(h.run("safeBrokerErrorCode({code:'unknownSecret',message:'private'})"),'unclassified broker error');
}
// Diagnostic comparison only uses explicit tick units. It does not authorize
// trades or claim barrier eligibility, and mixed/ambiguous ranges stay unknown.
{
 const h=harness();h.run("globalThis.target={type:'DIGITUNDER',duration:5};globalThis.row=(a,b)=>({contract_type:'DIGITUNDER',expiry_type:'tick',min_contract_duration:a,max_contract_duration:b})");
 assert.match(h.run("compareRejectedTickDuration([row('1t','10t')],target)"),/within a reported tick range/);
 assert.match(h.run("compareRejectedTickDuration([row('6t','10t')],target)"),/outside the reported tick ranges/);
 assert.match(h.run("compareRejectedTickDuration([row('6t','10t'),row('5','10')],target)"),/Cannot determine/);
 assert.match(h.run("compareRejectedTickDuration([row('1t','10t'),row('5','10')],target)"),/within a reported tick range/);
 assert.match(h.run("compareRejectedTickDuration([row('10t','1t')],target)"),/Cannot determine/);
 assert.match(h.run("compareRejectedTickDuration([row('1m','10m')],target)"),/Cannot determine/);
 assert.match(h.run('compareRejectedTickDuration([],target)'),/No matching/);
}
{
 const {h,ws}=searchHarness();const first=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:first.req_id,error:{code:'TradingDurationNotAllowed'}});
 h.run("checkContractAvailability('last')");const check=ws.sent.filter(x=>x.contracts_for).at(-1);
 ws.message({req_id:check.req_id,contracts_for:{available:[{underlying_symbol:first.underlying_symbol,contract_type:first.contract_type,expiry_type:'tick',min_contract_duration:'6t',max_contract_duration:'10t'}]}});
 assert.match(h.el('autoAvailabilityStatus').textContent,/outside the reported tick ranges/);assert.equal(ws.sent.filter(x=>x.proposal).length,1);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Alternate durations are explicit one-at-a-time demo-only quote probes. They
// never mutate the frozen bot duration or authorize an automated purchase.
{
 const {h,ws}=searchHarness();const first=ws.sent.filter(x=>x.proposal).at(-1);
 ws.message({req_id:first.req_id,error:{code:'TradingDurationNotAllowed'}});
 for(const ticks of ['1','10']){
  h.el('autoProbeDuration').value=ticks;h.run('probeRejectedDemoQuote()');const probe=ws.sent.filter(x=>x.proposal).at(-1);
  assert.equal(probe.duration,Number(ticks));assert.equal(probe.duration_unit,'t');assert.equal(probe.underlying_symbol,first.underlying_symbol);assert.equal(probe.contract_type,first.contract_type);assert.equal(probe.barrier,first.barrier);
  ws.message({req_id:probe.req_id,echo_req:probe,proposal:{id:'read-only-only',ask_price:1,payout:1.75}});
  assert.match(h.el('autoRejectedQuoteStatus').textContent,new RegExp(ticks+' ticks'));assert.match(h.el('autoRejectedQuoteStatus').textContent,/no purchase sent/i);
  assert.equal(ws.sent.some(x=>x.buy),false);
 }
 const count=ws.sent.length;h.el('autoProbeDuration').value='999';h.run('probeRejectedDemoQuote()');assert.equal(ws.sent.length,count,'unsupported duration cannot create a request');
}
// Diagnostic reports time-based and tick ranges separately without conversion,
// and never renders untrusted or malformed limits.
{
 const h=harness();h.run("globalThis.last={type:'CALL'};globalThis.r=(type,expiry,min,max)=>({contract_type:type,expiry_type:expiry,min_contract_duration:min,max_contract_duration:max})");
 const summary=h.run("describeRejectedContractRanges([r('CALL','intraday','1m','1d'),r('CALL','tick','1','10'),r('CALL','daily','<script>','2d'),r('PUT','tick','1t','10t')],last)");
 assert.match(summary,/intraday: 1m–1d/);assert.match(summary,/tick: 1–10/);assert.match(summary,/Units not shown by Deriv are unknown/);assert.match(summary,/omitted/);assert.doesNotMatch(summary,/<script>|PUT/);
 assert.match(h.run("describeRejectedContractRanges([r('PUT','tick','1t','10t')],last)"),/No CALL ranges/);
}
// Demo quote comparison is explicitly started, sequential, correlated and
// no-buy; results are snapshots and do not alter automation or retain IDs.
for(const kind of ['new','legacy']){
 const h=harness();h.el('autoSymbol').value='R_75';
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 const discovery=ws.sent.filter(x=>x.active_symbols&&x.req_id!==2).at(-1);ws.message({req_id:discovery.req_id,active_symbols:[{symbol:'R_75'}]});
 h.el('autoSymbol').value='R_75';h.run('startReadOnlyQuoteComparison();startReadOnlyQuoteComparison()');
 assert.equal(ws.sent.filter(x=>x.proposal).length,1,'one in flight');
 for(let i=0;i<8;i++){
  const q=ws.sent.filter(x=>x.proposal).at(-1);assert.equal(q.amount,1);assert.equal(q.duration,5);assert.equal(q.underlying_symbol,'R_75');
  if(i===1) ws.message({req_id:q.req_id,echo_req:q,error:{code:'TradingDurationNotAllowed',message:'private'}});
  else if(i===2) ws.message({req_id:q.req_id,echo_req:{...q,contract_type:'PUT'},proposal:{id:'bad',ask_price:1,payout:2}});
  else ws.message({req_id:q.req_id,echo_req:q,proposal:{id:'secret-proposal-id',ask_price:1,payout:1.9}});
  assert.equal(ws.sent.filter(x=>x.proposal).length,Math.min(i+2,8));
 }
 assert.match(h.el('autoCompareStatus').textContent,/Comparison complete for R_75/);
 assert.match(h.el('autoCompareRows').textContent,/CALL: cost USD 1\.00.*approximate profit if won USD 0\.9.*break-even 52\.63%/);
 assert.match(h.el('autoCompareRows').textContent,/TradingDurationNotAllowed/);assert.match(h.el('autoCompareRows').textContent,/quote terms or amounts unavailable/);
 assert.doesNotMatch(h.el('autoCompareRows').textContent,/private|secret-proposal-id/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Comparison cannot run on Real or while automation is running; cancelled,
// stale-account and late responses never launch the next request or buy.
{
 const h=harness();h.el('autoSymbol').value='R_75';h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");const ws=h.sockets[0];ws.open();
 const disc=ws.sent.find(x=>x.active_symbols);ws.message({req_id:disc.req_id,active_symbols:[{symbol:'R_75'}]});h.el('autoSymbol').value='R_75';
 h.run('S.isDemo=false;startReadOnlyQuoteComparison()');assert.equal(ws.sent.some(x=>x.proposal),false);
 h.run('S.isDemo=true;S.auto.running=true;startReadOnlyQuoteComparison()');assert.equal(ws.sent.some(x=>x.proposal),false);
 h.run('S.auto.running=false;startReadOnlyQuoteComparison();cancelReadOnlyQuoteComparison()');const q=ws.sent.find(x=>x.proposal);
 ws.message({req_id:q.req_id,echo_req:q,proposal:{id:'late',ask_price:1,payout:2}});assert.equal(ws.sent.filter(x=>x.proposal).length,1);
 h.run('startReadOnlyQuoteComparison()');const q2=ws.sent.filter(x=>x.proposal).at(-1);h.run("S.accountId='different'");ws.message({req_id:q2.req_id,echo_req:q2,proposal:{id:'wrong-account',ask_price:1,payout:2}});
 assert.equal(ws.sent.filter(x=>x.proposal).length,2);assert.match(h.el('autoCompareStatus').textContent,/changed; quote discarded/);assert.equal(ws.sent.some(x=>x.buy),false);
}
// Read-only automatic balance refresh: subscriptions can be quiet while the
// balance is unchanged. Failure backs off and never fabricates freshness.
for(const kind of ['new','legacy']){
 const h=harness();h.run('Date.now=()=>100000');
 if(kind==='new')h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");else h.run("tryConnect('token')");
 const ws=h.sockets[0];ws.open();if(kind==='legacy')ws.message({req_id:3,authorize:{loginid:'VRTC1',is_virtual:1,currency:'USD',balance:1000}});
 h.run('Date.now=()=>124999;refreshStaleBalanceAutomatically()');assert.equal(ws.sent.filter(x=>x.balance===1&&!x.subscribe).length,0);
 h.run('Date.now=()=>125000;refreshStaleBalanceAutomatically();refreshStaleBalanceAutomatically()');let q=ws.sent.filter(x=>x.balance===1&&!x.subscribe).at(-1);assert.ok(q);assert.equal(ws.sent.filter(x=>x.balance===1&&!x.subscribe).length,1);
 ws.message({req_id:q.req_id,balance:{balance:999,currency:'USD',loginid:'VRTC1'}});assert.equal(h.run('S.balanceReceivedAt'),125000);assert.equal(h.run('S.balance'),999);
 h.run('Date.now=()=>150000;refreshStaleBalanceAutomatically()');q=ws.sent.filter(x=>x.balance===1&&!x.subscribe).at(-1);ws.message({req_id:q.req_id,error:{code:'Failure'}});
 assert.equal(h.run('S.balanceReceivedAt'),125000);h.run('Date.now=()=>180001;refreshStaleBalanceAutomatically()');assert.equal(ws.sent.filter(x=>x.balance===1&&!x.subscribe).length,2);
 h.run('Date.now=()=>210000;refreshStaleBalanceAutomatically()');assert.equal(ws.sent.filter(x=>x.balance===1&&!x.subscribe).length,3);assert.equal(ws.sent.some(x=>x.buy),false);
 ws.close();h.run('Date.now=()=>300000;refreshStaleBalanceAutomatically()');assert.equal(ws.sent.filter(x=>x.balance===1&&!x.subscribe).length,3);
}
// The dashboard's canvas has a live text equivalent for recent tick-chart values.
{
 const h=harness();h.run("S.feed='deriv'; S.selected='R_75'; S.precisionKnown.R_75=2; S.ticks.R_75=[100.01,100.04]; updateHeroChartAccessibleText()");
 assert.match(h.el('heroChartSummary').textContent,/Volatility 75 Index tick chart/);
 assert.match(h.el('heroChartSummary').textContent,/2 recent browser-observed ticks/);
 assert.match(h.el('heroChartSummary').textContent,/latest 100\.04/);
 h.run("S.ticks.R_75=[]; updateHeroChartAccessibleText()");assert.match(h.el('heroChartSummary').textContent,/No observed ticks yet/);
}
// A market search with no matches, a connection with no visible markets and the
// pre-session Auto-Trader panel all explain themselves instead of rendering blank.
{
 const h=harness(); h.el('watchlistGrid').querySelectorAll=()=>[];
 h.run("renderWatchlist('zzzz-no-such-market')");
 assert.match(h.el('watchlistGrid').innerHTML,/class="empty-state"/);
 assert.match(h.el('watchlistGrid').innerHTML,/No markets match that search/);
 assert.match(h.el('watchlistGrid').innerHTML,/zzzz-no-such-market/);
 assert.match(h.el('watchlistGrid').innerHTML,/data-csp-click="clearMarketSearch\(\)"/);
 h.el('marketSearch').value='zzzz-no-such-market';
 h.run('clearMarketSearch()');
 assert.equal(h.el('marketSearch').value,'','clear search empties the box');
 assert.match(h.el('watchlistGrid').innerHTML,/sym-card/,'the full list returns after clearing');
 assert.match(h.run("emptyStateMarkup({title:'<img src=x onerror=alert(1)>'})"),/&lt;img src=x onerror=alert\(1\)&gt;/,'empty-state text is escaped');
 h.run("openNewDerivWS('wss://api.derivws.com/ws?otp=demo',{account_id:'VRTC1',account_type:'demo',currency:'USD',balance:1000})");
 const ws=h.sockets[0]; ws.open(); const req=ws.sent.find(x=>x.active_symbols).req_id;
 ws.message({req_id:req,active_symbols:[]});
 h.run('renderWatchlist(); renderSnapshot()');
 assert.match(h.el('watchlistGrid').innerHTML,/No markets are available yet/);
 assert.match(h.el('snapshotGrid').innerHTML,/No markets to show yet/);
 assert.equal(/sym-card/.test(h.el('watchlistGrid').innerHTML),false,'no market cards are invented');
 h.run('renderDemoScanMetrics()');
 assert.match(h.el('autoScanMetrics').innerHTML,/No account session yet/);
 assert.match(h.el('autoScanMetrics').innerHTML,/class="empty-state compact"/);
}
// A retry button on screen before anything has failed promises an action there is
// nothing to take; it appears when discovery fails and goes while one is running.
{
 const h=harness();
 h.run('S.marketRequest=null; S.activeMarkets=[]; marketDiscoveryFailed("Market list request timed out.")');
 assert.equal(h.el('retryDiscoveryBtn').hidden,false,'a failed discovery offers the retry');
 h.run('S.ws={readyState:1,send(){}}; requestMarketDiscovery(S.ws)');
 assert.equal(h.el('retryDiscoveryBtn').hidden,true,'a retry in flight takes the button away');
}
// A toast that announced a connection must not outlive it: the success message
// outlived a fast drop and sat above a page reading DISCONNECTED.
{
 const h=harness();
 h.run("toast('Connected to Deriv — USD 100.00 (Demo)',{connection:true})");
 assert.match(h.el('toast').textContent,/Connected to Deriv/);
 h.run('withdrawConnectionToast("Deriv connection closed — the terminal is disconnected.")');
 assert.match(h.el('toast').textContent,/Deriv connection closed/);
 h.run("toast('Settings imported.'); withdrawConnectionToast('Deriv connection closed — the terminal is disconnected.')");
 assert.equal(h.el('toast').textContent,'Settings imported.','a toast that is not a connection claim is left alone');
}
// Losing the live feed withdraws it through the same reset every close path runs.
{
 const h=harness();
 h.run("renderDigitWorkspace=()=>{}; renderBotObservedConditions=()=>{}; stopDigitRecorder=()=>{}; invalidatePairQuote=()=>{}; invalidateManualQuotePreview=()=>{}; clearManualQuoteHistory=()=>{}; refreshObservedTradeCurrent=()=>{}");
 h.run("S.feed='deriv'; S.simulationState={ticks:{},candles:{},tickCounts:{},tickCount:0,balance:0,currency:'USD',equity:0,precisions:SYMBOLS.map(s=>s.pip)}; toast('Connected to Deriv — USD 100.00 (Demo)',{connection:true}); restoreSimulationFeed()");
 assert.equal(h.run("S.feed"),'simulation');
 assert.match(h.el('toast').textContent,/Deriv connection closed/,'the feed reset withdraws the success message');
}
// The order card must describe the path this session actually uses: a token
// connection talks to Deriv from the browser, a verified terminal goes through
// the server, which is where the caps live.
{
 const h=harness();
 h.run("S.connected=false; S.connectionMethod=''; renderManualOrderScope()");
 assert.match(h.el('manualOrderScope').textContent,/directly from this browser/);
 h.run("S.connected=true; S.connectionMethod='token'; renderManualOrderScope()");
 assert.match(h.el('manualOrderScope').textContent,/directly from this browser/,'a token connection is still browser-direct');
 h.run("S.connected=true; S.connectionMethod='oauth'; renderManualOrderScope()");
 assert.match(h.el('manualOrderScope').textContent,/through the server/);
 assert.doesNotMatch(h.el('manualOrderScope').textContent,/directly from this browser/,'a routed session is not described as browser-direct');
}
// A quiet market is not a dead feed (audit 109).
// The 2026-12-24 session stopped after 653 s with no trade because RDBULL had no
// tick for 11.5 seconds - one of fourteen markets, none of which was being
// bought. A stale market cannot be quoted or bought anyway, so a scan-all demo
// session now loses that market's candidates and keeps the rest, while a dead
// feed (no watched market ticking) and a real-money pending order keep the stop.
function feedHarness(script){
 const h=harness(); h.ctx.document.querySelector=()=>null;
 h.run("Date.now=()=>100000; S.connected=true; S.feed='deriv'; S.isDemo=true; S.activeMarkets=['R_75','R_100','RDBULL','R_50']; S.precisionKnown.R_75=2; S.balanceReceivedAt=100000; S.auto={...S.auto,running:true,mode:'account',confirmedReal:false,scanTrade:true,scanSymbols:['R_75','R_100','RDBULL'],symbol:'R_75',log:[],quietNoted:{},sessionId:'s1',startedAt:100000,scanMetrics:newDemoScanMetrics('s1')};");
 h.run(script); return h;
}
{
 // Two watched markets are ticking and a quote is pending on a third that has gone quiet.
 const h=feedHarness("S.tickTimes.R_75=100000; S.tickTimes.R_100=100000; S.tickTimes.RDBULL=88000; S.tickTimes.R_50=100000; S.manualOrder={kind:'auto',symbol:'RDBULL',phase:'offerings',req:1,createdAt:100000}");
 assert.equal(h.run('autoWatchedMarkets().join()'),'R_75,R_100,RDBULL','the session watches every approved market');
 assert.equal(h.run('autoPendingOrderMarket()'),'RDBULL','the pending quote names its market');
 assert.equal(h.run('autoFeedStopReason()'),'','one quiet market does not end a scan-all session');
 h.run('refreshMarketFreshness()');
 assert.equal(h.run('S.auto.running'),true,'the session keeps scanning');
 assert.match(h.run('S.auto.log[0]'),/RDBULL has no tick in the last 10 seconds; its quote cannot be bought and the session keeps scanning/,'the quiet market is named');
 h.run('refreshMarketFreshness()');
 assert.equal(h.run("S.auto.log.filter(line=>/RDBULL has no tick/.test(line)).length"),1,'one line, not one per refresh');
 h.run('S.auto.quietNoted={}');
 assert.equal(h.run('autoQuietPendingMarket()'),'RDBULL','the quiet market is available to name');
 h.run('S.auto.quietNoted={}');
}
{
 // No watched market ticking: the feed itself is gone, demo or real.
 const h=feedHarness("S.tickTimes.R_75=80000; S.tickTimes.R_100=80000; S.tickTimes.RDBULL=80000; S.tickTimes.R_50=100000");
 assert.match(h.run('autoFeedStopReason()'),/^Market tick feed is stale; check any open contract in Deriv\.$/,'a dead feed still stops the session');
 h.run('refreshMarketFreshness()');
 assert.equal(h.run('S.auto.running'),false,'and the bot is stopped');
 assert.match(h.run('S.auto.stopReason'),/Market tick feed is stale/);
}
{
 // A single-market session has nothing else to scan, so its market going quiet ends it.
 const h=feedHarness("S.auto.scanTrade=false; S.auto.scanSymbols=[]; S.tickTimes.R_75=80000; S.tickTimes.R_100=100000");
 assert.match(h.run('autoFeedStopReason()'),/^Market tick feed is stale/,'a single-market session does not wait on a dead market');
}
{
 // Real money keeps the stricter rule: a pending order's market going quiet stops it.
 const h=feedHarness("S.tickTimes.R_75=100000; S.tickTimes.R_100=100000; S.tickTimes.RDBULL=88000; S.tickTimes.R_50=100000; S.auto.confirmedReal=true; S.manualOrder={kind:'auto',symbol:'RDBULL',phase:'proposal',req:2,createdAt:100000}");
 assert.match(h.run('autoFeedStopReason()'),/^Market tick feed is stale/,'a real session still stops on its pending market');
 h.run("S.manualOrder=null");
 assert.equal(h.run('autoFeedStopReason()'),'','a real session with no pending order is not stopped by another market');
}
{
 // An arrival gap on a scanned market: the demo scan-all session keeps going and
 // says what it dropped; the same gap in a single-market session stops it.
 const h=feedHarness("S.ws={readyState:1,send(){}}; S.tickTimes.R_75=100000; S.tickTimes.R_100=100000; S.tickTimes.RDBULL=89000; S.tickEpochs.RDBULL=890; S.tickEpochPresent.RDBULL=true; S.ticks.RDBULL=Array(60).fill(100); S.manualOrder={kind:'auto',symbol:'RDBULL',phase:'offerings',req:1,createdAt:100000}");
 h.run("receiveDerivTick({symbol:'RDBULL',quote:100.01,pip_size:2,epoch:900},S.ws)");
 assert.equal(h.run('S.auto.running'),true,'an 11-second arrival gap on one scanned market does not stop a scan-all demo session');
 assert.equal(h.run('S.ticks.RDBULL.length'),1,'its history is cleared across the gap, so it cannot be quoted from');
 assert.equal(h.run('S.ticks.R_100.length'),0,'the other markets are untouched');
 const one=feedHarness("S.ws={readyState:1,send(){}}; S.auto.scanTrade=false; S.auto.scanSymbols=[]; S.tickTimes.R_75=89000; S.tickEpochs.R_75=890; S.tickEpochPresent.R_75=true; S.ticks.R_75=Array(60).fill(100)");
 one.run("receiveDerivTick({symbol:'R_75',quote:100.01,pip_size:2,epoch:900},S.ws)");
 assert.equal(one.run('S.auto.running'),false,'a single-market session still stops on its own market');
}
