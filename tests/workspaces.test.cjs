'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const els=new Map(),sent=[];
function el(id){if(!els.has(id))els.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},classList:{add(){},remove(){},toggle(){}}});return els.get(id)}
const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({console,localStorage:storage,sessionStorage:storage,document:{getElementById:el,addEventListener(){}},window:{},setTimeout(){},clearTimeout(){}});
vm.runInContext(fs.readFileSync('app.js','utf8'),ctx);const run=s=>vm.runInContext(s,ctx);
run("Date.now=()=>100000; S.selected='R_75'; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.ticks.R_75=Array(100).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); renderDigitWorkspace()");
assert.match(el('dwAgreement').textContent,/digit 1/);assert.match(el('dwBubbles').innerHTML,/100\.0%/);
assert.match(el('dwMesh').innerHTML,/>99<\/td>/,'99 observed same-digit transitions');
run("S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%2+1)/100); renderDigitWorkspace()");
assert.match(el('dwAgreement').textContent,/No agreement/,'ties do not claim agreement');
run("S.ticks.R_75=Array(24).fill(100.01); renderDigitWorkspace()");
assert.match(el('dwWindows').innerHTML,/24\/25/);assert.match(el('dwAgreement').textContent,/No agreement/);
run("S.tickTimes.R_75=89999; renderDigitWorkspace()");
assert.equal(el('dwBubbles').innerHTML,'');assert.equal(el('dwMesh').innerHTML,'');assert.match(el('dwStatus').textContent,/Waiting/);
run("S.tickTimes.R_75=Date.now(); delete S.precisionKnown.R_75; renderDigitWorkspace()");assert.equal(el('dwBubbles').innerHTML,'');
run("S.precisionKnown.R_75=2; S.feed='simulation'; renderDigitWorkspace()");assert.equal(el('dwBubbles').innerHTML,'','no simulated data');
run("showView=(v)=>{globalThis.opened=v}; S.feed='deriv'; S.ws={readyState:1,send:x=>globalThis.sent.push(x)}");ctx.sent=sent;
el('bwStrategy').value='custom';el('bwStake').value='1';run("S.builderBlocks=['even']; prepareBotWorkspace()");assert.match(el('bwStatus').textContent,/exactly one/);
run("S.builderBlocks=['even','buy_even']; prepareBotWorkspace()");assert.equal(ctx.opened,'autotrader');assert.equal(el('autoStrategy').value,'custom');assert.equal(el('autoSymbol').value,'R_75');assert.equal(el('autoStake').value,'1');assert.equal(sent.length,0,'preparing must never send an order or quote');
run("S.auto.running=true; globalThis.opened=''; prepareBotWorkspace()");assert.equal(ctx.opened,'');assert.match(el('bwStatus').textContent,/Stop/);
run("S.auto.running=false; readDemoAutoStart=()=>({}); prepareBotWorkspace()");assert.match(el('bwStatus').textContent,/Cancel the armed session/);
const html=fs.readFileSync('index.html','utf8');assert.match(html,/id="view-digit-workspace"/);assert.match(html,/id="view-bot-workspace"/);
console.log('Separate workspaces: observed digits and safe demo strategy preparation passed');
// Configurable windows use bounded options and report actual partial sample sizes.
run("S.feed='deriv'; S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.ticks.R_75=Array(100).fill(100.01)");
el('dwSize1').value='50';el('dwSize2').value='250';el('dwSize3').value='500';run('renderDigitWorkspace()');
assert.match(el('dwWindows').innerHTML,/100\/250 observations/);assert.match(el('dwWindows').innerHTML,/100\/500 observations/);
assert.equal(el('dwFrequencySample').textContent,'Window 3 · 100 of 500 ticks');
assert.equal(el('dwTransitionSample').textContent,'Window 3 · 99 observed transitions');
assert.match(el('dwAgreement').textContent,/No agreement/);
el('dwSize1').value='-200';el('dwSize2').value='999999';el('dwSize3').value='0';run('renderDigitWorkspace()');
assert.match(el('dwWindows').innerHTML,/LAST 25 TICKS/);assert.match(el('dwFrequencySample').textContent,/100 of 100/);
run('S.tickTimes.R_75=89999; renderDigitWorkspace()');assert.equal(el('dwFrequencySample').textContent,'Window 3 observations');assert.equal(el('dwMesh').innerHTML,'');
// Read-only preflight shows carried settings and blockers without initiating requests.
run("readDemoAutoStart=()=>null; S.connected=true; S.isDemo=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.accountId='VRTC1'; S.currency='USD'; S.balance=100; S.balanceReceivedAt=Date.now(); S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0}; S.ws={readyState:1,send:x=>globalThis.sent.push(x)}; S.uncertainOrder=null; S.manualOrder=null; S.accountContracts=[]; S.ticks.R_75=Array(50).fill(100.01); S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.auto.running=false");
for(const [id,value] of Object.entries({bwStrategy:'even_odd',bwStake:'1',autoMaxTrades:'15',autoTP:'1.5',autoSL:'1.5',autoConf:'70',autoMinProfit:'0.5',autoRecovery:'none'}))el(id).value=value;
el('autoGuard').checked=true;run('renderBotWorkspace()');
assert.match(el('bwPreflight').textContent,/max trades 15, take profit 1\.5, stop loss 1\.5/);
assert.match(el('bwPreflight').textContent,/Quote search will be turned off/);
assert.match(el('bwPreflight').textContent,/Basic checks passed/);assert.equal(sent.length,0);
el('bwStake').value='10';run("S.balanceReceivedAt=Date.now()-31000; S.uncertainOrder={trackingDamaged:true}; renderBotWorkspace()");
assert.match(el('bwPreflight').textContent,/Balance is stale/);assert.match(el('bwPreflight').textContent,/uncertain/);assert.match(el('bwPreflight').textContent,/Stake exceeds/);assert.equal(sent.length,0);
el('bwStrategy').value='custom';el('bwStake').value='1';run("S.builderBlocks=['even','buy_even','martingale']; renderBotWorkspace()");
assert.match(el('bwPreflight').textContent,/Recovery: martingale \(builder block\)/);
// Static flow checks reflect actual builder conditions, never inferred outcomes.
run("S.builderBlocks=['even','odd','buy_even']; renderBotFlowCheck()");
assert.match(el('bwFlowCheck').textContent,/contradict/);assert.doesNotMatch(el('bwFlowCheck').textContent,/satisfying the digit conditions/);
run("S.builderBlocks=['digit_over','digit_under','buy_odd']; renderBotFlowCheck()");assert.match(el('bwFlowCheck').textContent,/contradict/);
run("S.builderBlocks=['digit_over','even','buy_under','streak','martingale']; renderBotFlowCheck()");
assert.match(el('bwFlowCheck').textContent,/6, 8/);assert.match(el('bwFlowCheck').textContent,/additional filters/);assert.match(el('bwFlowCheck').textContent,/amplify losses/);
run("S.builderBlocks=['buy_even']; renderBotFlowCheck()");assert.match(el('bwFlowCheck').textContent,/No conditions/);
run("S.builderBlocks=['even','buy_even','buy_odd']; renderBotFlowCheck()");assert.match(el('bwFlowCheck').textContent,/exactly one buy action/);assert.equal(sent.length,0);
// Export only current verified browser observations, clearly separating frequencies and transitions.
el('dwSize1').value='25';el('dwSize2').value='50';el('dwSize3').value='100';
run("Date.now=()=>100000; S.selected='R_75'; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.precisionKnown.R_75=2; S.tickTimes.R_75=99000; S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%2+1)/100); S.token='secret'; S.accountId='PRIVATE'; var snapshotRows=digitWorkspaceSnapshotRows()");
const rows=run('snapshotRows');assert.equal(rows.length,131);
assert.equal(rows[0][0],'record_type');assert.equal(rows[1][2],new Date(100000).toISOString());assert.equal(rows[1][3],new Date(99000).toISOString());
const freq=rows.find(r=>r[0]==='frequency' && r[4]===3 && r[8]===1);assert.deepEqual(Array.from(freq.slice(5)),[100,50,'',1,25,50]);
const trans=rows.find(r=>r[0]==='transition' && r[7]===1 && r[8]===2);assert.equal(trans[9],25);assert.equal(trans[10],'');
assert.equal(JSON.stringify(rows).includes('secret'),false);assert.equal(JSON.stringify(rows).includes('PRIVATE'),false);assert.equal(sent.length,0);
let capturedCsv='',clicked=false;ctx.Blob=class{constructor(parts){capturedCsv=parts.join('')}};ctx.URL={createObjectURL(){return 'blob:local'},revokeObjectURL(){}};ctx.document.createElement=()=>({click(){clicked=true}});
run('exportDigitWorkspace()');assert.equal(clicked,true);assert.match(capturedCsv,/"last_tick_browser_receipt_utc"/);assert.match(capturedCsv,/"transition"/);assert.equal(sent.length,0);
clicked=false;run('S.tickTimes.R_75=89999; exportDigitWorkspace()');assert.equal(clicked,false);assert.match(el('toast').textContent,/recent Deriv tick/);
run("S.tickTimes.R_75=Date.now(); delete S.precisionKnown.R_75; exportDigitWorkspace()");assert.equal(clicked,false);
run("S.precisionKnown.R_75=2; S.ticks.R_75=[]; exportDigitWorkspace()");assert.equal(clicked,false);
// Named drafts are local, reloadable and cannot start trading as a side effect.
ctx.window.confirm=()=>true;
run("Date.now=()=>100000; S.bots=normalizeBots([]); S.auto.running=false; S.selected='R_75'; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.builderBlocks=['even','buy_even']; S.token='private-token'; readDemoAutoStart=()=>null; selectSymbol=sym=>{S.selected=sym}; showView=view=>{globalThis.opened=view}");
el('bwName').value='<My flow>';el('bwStake').value='1.25';run('saveWorkspaceBot()');
assert.match(el('bwSaveStatus').textContent,/No bot was started/);assert.equal(run('S.auto.running'),false);assert.equal(sent.length,0);
let saved=JSON.parse(store.get('dbx_bots'));let custom=saved.find(b=>b.id==='custom-100000');
assert.equal(custom.name,'<My flow>');assert.deepEqual(custom.blocks,['even','buy_even']);assert.equal(custom.symbol,'R_75');assert.equal(custom.stake,1.25);
assert.equal(store.get('dbx_bots').includes('private-token'),false);assert.match(el('botGrid').innerHTML,/&lt;My flow&gt;/);assert.match(el('botGrid').innerHTML,/Edit flow/);
run('saveWorkspaceBot()');assert.equal(run("S.bots.filter(b=>b.strategy==='custom').length"),2);assert.equal(run("S.bots.some(b=>b.id==='custom-100001')"),true,'same-millisecond IDs remain unique');
run("S.builderBlocks=['odd']; editWorkspaceBot('custom-100000')");assert.equal(ctx.opened,'bot-workspace');assert.equal(run('S.builderBlocks.join(",")'),'even,buy_even');assert.equal(el('bwStrategy').value,'custom');assert.equal(el('bwStake').value,'1.25');assert.equal(sent.length,0);
ctx.window.confirm=()=>false;run("S.builderBlocks=['odd']; editWorkspaceBot('custom-100000')");assert.equal(run('S.builderBlocks.join(",")'),'odd','declining replacement preserves current flow');
ctx.window.confirm=()=>true;run("S.builderBlocks=['odd']; readDemoAutoStart=()=>({}); editWorkspaceBot('custom-100000')");assert.equal(run('S.builderBlocks.join(",")'),'odd','armed session cannot be changed by editing');
run("readDemoAutoStart=()=>null; S.activeMarkets=[]");let confirms=0;ctx.window.confirm=()=>++confirms===1;run("editWorkspaceBot('custom-100000')");assert.equal(run('S.builderBlocks.join(",")'),'odd','declining unavailable-market substitution preserves flow');
ctx.window.confirm=()=>true;run("editWorkspaceBot('custom-100000')");assert.match(el('bwStatus').textContent,/Saved market was unavailable/);assert.equal(run('S.builderBlocks.join(",")'),'even,buy_even');
const savedBefore=store.get('dbx_bots');store.set('dbx_bots','[]');run('saveWorkspaceBot()');assert.match(el('bwSaveStatus').textContent,/differ from this tab/);assert.equal(run("S.bots.filter(b=>b.strategy==='custom').length"),2);store.set('dbx_bots',savedBefore);
const originalSet=storage.setItem;storage.setItem=()=>{throw Error('blocked')};run('saveWorkspaceBot()');assert.match(el('bwSaveStatus').textContent,/storage is unavailable/);assert.equal(store.get('dbx_bots'),savedBefore);storage.setItem=originalSet;
ctx.window.confirm=()=>false;run("deleteWorkspaceBot('custom-100000')");assert.equal(run("S.bots.some(b=>b.id==='custom-100000')"),true);
ctx.window.confirm=()=>true;run("deleteWorkspaceBot('custom-100000')");assert.equal(run("S.bots.some(b=>b.id==='custom-100000')"),false);assert.equal(JSON.parse(store.get('dbx_bots')).some(b=>b.id==='custom-100000'),false);assert.equal(sent.length,0);
el('bwName').value='';run('saveWorkspaceBot()');assert.match(el('bwSaveStatus').textContent,/flow name/);
// Library previews inspect saved configuration, not the mutable builder or market outcomes.
// Simulation-only choices are not offered as runnable real-data bots.
assert.match(run('autoStrategyOptions()'),/^<option value="unified">/);
assert.match(run('autoStrategyOptions()'),/value="over_under" hidden/);
assert.doesNotMatch(run('autoStrategyOptions()'),/value="multi_market"/);
run('S.bots=normalizeBots([]); renderBots()');
// Two kinds of card, labelled apart; an empty library says where a flow comes from.
assert.match(el('botGrid').innerHTML,/Saved flows <span>0 in this browser/);
assert.match(el('botGrid').innerHTML,/No saved flows yet/);
assert.match(el('botGrid').innerHTML,/Built-in presets <span>\d+ · shipped with the app/);
assert.ok(el('botGrid').innerHTML.indexOf('Saved flows <span>')<el('botGrid').innerHTML.indexOf('Built-in presets <span>'),'saved flows are listed before presets');
assert.match(el('botGrid').innerHTML,/Open the Bot Builder/);
assert.doesNotMatch(el('botGrid').innerHTML,/Half-Kelly Simulator|Multi-Market Scanner/);
assert.match(el('botGrid').innerHTML,/Over\/Under Sniper/);
run("S.bots=normalizeBots([{id:'custom-55',strategy:'custom',name:'Draft',symbol:'R_75',stake:2.5,blocks:['even','odd','buy_even','martingale']}]); S.builderBlocks=['buy_odd']; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; renderBots()");
assert.match(el('botGrid').innerHTML,/Saved flows <span>1 in this browser/);
assert.doesNotMatch(el('botGrid').innerHTML,/No saved flows yet/);
let preview=el('botGrid').innerHTML;
assert.match(preview,/Review saved flow/);assert.match(preview,/R_75/);assert.match(preview,/2\.5/);assert.match(preview,/IF Digit is Even/);assert.match(preview,/IF Digit is Odd/);assert.match(preview,/contradict each other/);assert.match(preview,/Martingale increases/);assert.doesNotMatch(preview,/THEN Buy ODD/);
assert.match(preview,/Available in current market list/);assert.match(preview,/Session limits and recovery settings are configured separately/);
run("S.activeMarkets=[]; renderBots()");assert.match(el('botGrid').innerHTML,/Not in current market list/);
// The card toggle is a pin: it reorders its section and nothing else.
run("S.bots=normalizeBots([{id:'custom-1',strategy:'custom',name:'Second flow',symbol:'R_75',stake:1,blocks:['even','buy_even']},{id:'custom-2',strategy:'custom',name:'Pinned flow',symbol:'R_75',stake:1,blocks:['odd','buy_odd'],installed:true}]); localStorage.setItem('dbx_bots',JSON.stringify(S.bots)); renderBots()");
assert.ok(el('botGrid').innerHTML.indexOf('Pinned flow')<el('botGrid').innerHTML.indexOf('Second flow'),'a pinned bot leads its section');
assert.match(el('botGrid').innerHTML,/aria-pressed="true"[^>]*>✓ Pinned</);
assert.match(el('botGrid').innerHTML,/aria-pressed="false"[^>]*>Pin</);
run("installBot('custom-1')");
assert.equal(run("S.bots.find(b=>b.id==='custom-1').installed"),true);
assert.match(el('toast').textContent,/pinned first in its section/);
assert.ok(el('botGrid').innerHTML.indexOf('Second flow')<el('botGrid').innerHTML.indexOf('Pinned flow'),'pinning moves the card to the top of its section');

run("S.connected=false; renderBots()");assert.match(el('botGrid').innerHTML,/Market availability not checked/);
assert.match(run("savedFlowPreview({strategy:'custom',symbol:'<bad>',stake:1,blocks:['<img>']})"),/Unsupported block/);
assert.doesNotMatch(run("savedFlowPreview({strategy:'custom',symbol:'<bad>',stake:1,blocks:['<img>']})"),/<img>/);
assert.equal(sent.length,0,'preview must not send requests');assert.equal(run('S.auto.running'),false);
// The original builder shares the safe save path with Bot Workspace.
store.clear();run("S.bots=normalizeBots([]); S.builderBlocks=['even','buy_even']; S.auto.running=false; Date.now=()=>100001");
el('builderName').value='Builder draft';el('builderStake').value='3';el('builderSymbol').value='R_50';run('saveBuilderBot()');
assert.match(el('builderSaveStatus').textContent,/No bot was started/);let builderSaved=JSON.parse(store.get('dbx_bots'));assert.equal(builderSaved[0].symbol,'R_50');assert.equal(builderSaved[0].stake,3);assert.deepEqual(builderSaved[0].blocks,['even','buy_even']);
run('saveBuilderBot()');assert.equal(run("S.bots.filter(b=>b.strategy==='custom').length"),2);assert.equal(run("S.bots.some(b=>b.id==='custom-100002')"),true);
let unchanged=store.get('dbx_bots');el('builderStake').value='-2';run('saveBuilderBot()');assert.match(el('builderSaveStatus').textContent,/stake/);assert.equal(store.get('dbx_bots'),unchanged);
el('builderStake').value='1';el('builderSymbol').value='unknown';run('saveBuilderBot()');assert.match(el('builderSaveStatus').textContent,/valid market/);assert.equal(store.get('dbx_bots'),unchanged);
el('builderSymbol').value='R_75';run("S.builderBlocks=Array(51).fill('even'); saveBuilderBot()");assert.match(el('builderSaveStatus').textContent,/1–50/);assert.equal(store.get('dbx_bots'),unchanged);
run("S.builderBlocks=['bad']; saveBuilderBot()");assert.match(el('builderSaveStatus').textContent,/supported blocks/);assert.equal(store.get('dbx_bots'),unchanged);
run("S.builderBlocks=['even'];");store.set('dbx_bots','[]');run('saveBuilderBot()');assert.match(el('builderSaveStatus').textContent,/differ from this tab/);assert.equal(store.get('dbx_bots'),'[]');store.set('dbx_bots',unchanged);
storage.setItem=()=>{throw Error('blocked')};run('saveBuilderBot()');assert.match(el('builderSaveStatus').textContent,/storage is unavailable/);assert.equal(store.get('dbx_bots'),unchanged);storage.setItem=originalSet;
assert.equal(sent.length,0);assert.equal(run('S.auto.running'),false);
// Every library/builder handoff must leave running and armed sessions untouched.
run("S.bots=normalizeBots([{id:'custom-900',strategy:'custom',name:'Saved',symbol:'R_75',stake:2,blocks:['even','buy_even']}]); S.builderBlocks=['odd','buy_odd']; S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; readDemoAutoStart=()=>null; S.auto.running=true; globalThis.opened=''");
el('autoStrategy').value='even_odd';el('autoSymbol').value='R_50';el('autoStake').value='5';el('autoRecovery').value='dalembert';el('autoQuoteSearch').checked=true;
run("runBot('custom-900'); runBuilderBot()");assert.equal(el('autoStrategy').value,'even_odd');assert.equal(el('autoSymbol').value,'R_50');assert.equal(el('autoStake').value,'5');assert.equal(el('autoRecovery').value,'dalembert');assert.equal(run('S.builderBlocks.join(",")'),'odd,buy_odd');assert.equal(ctx.opened,'');
run("S.auto.running=false; readDemoAutoStart=()=>({}); runBot('custom-900'); runBuilderBot()");assert.equal(el('autoStrategy').value,'even_odd');assert.equal(run('S.builderBlocks.join(",")'),'odd,buy_odd');assert.equal(ctx.opened,'');
run("readDemoAutoStart=()=>null");ctx.window.confirm=()=>false;run("runBot('custom-900')");assert.equal(run('S.builderBlocks.join(",")'),'odd,buy_odd');assert.equal(el('autoStrategy').value,'even_odd');
ctx.window.confirm=()=>true;run("S.activeMarkets=[]; runBot('custom-900')");assert.equal(run('S.builderBlocks.join(",")'),'odd,buy_odd');assert.equal(el('autoSymbol').value,'R_50');
run("S.activeMarkets=['R_75']; runBot('custom-900')");assert.equal(run('S.builderBlocks.join(",")'),'even,buy_even');assert.equal(el('autoStrategy').value,'custom');assert.equal(el('autoSymbol').value,'R_75');assert.equal(el('autoStake').value,'2');assert.equal(el('autoQuoteSearch').checked,false);assert.equal(ctx.opened,'autotrader');assert.match(el('autoRunStatus').textContent,/Review all settings/);
run("S.builderBlocks=['even']; globalThis.opened=''");el('autoStrategy').value='rise_fall';el('builderSymbol').value='R_75';el('builderStake').value='2';run('runBuilderBot()');assert.equal(el('autoStrategy').value,'rise_fall');assert.equal(ctx.opened,'');
run("S.builderBlocks=['even','buy_even']");el('builderStake').value='0';run('runBuilderBot()');assert.equal(el('autoStrategy').value,'rise_fall');
el('builderStake').value='2';el('autoQuoteSearch').checked=true;run('runBuilderBot()');assert.equal(el('autoStrategy').value,'custom');assert.equal(el('autoQuoteSearch').checked,false);assert.equal(ctx.opened,'autotrader');assert.equal(run('S.auto.running'),false);assert.equal(sent.length,0);
// Digit-condition counts are descriptive, fresh-feed-only and never strategy outcomes.
run("S.connected=true; S.feed='deriv'; S.selected='R_75'; S.activeMarkets=['R_75']; S.precisionKnown.R_75=2; S.tickTimes.R_75=Date.now(); S.ticks.R_75=[100.01,100.02,100.06,100.08]; S.builderBlocks=['even','digit_over','buy_odd'];");el('bwObservedSize').value='25';run('renderBotObservedConditions()');
assert.match(el('bwObservedConditions').textContent,/2 of 4 observed ticks \(50\.0%\)/);assert.match(el('bwObservedConditions').textContent,/partial 4\/25/);assert.match(el('bwObservedConditions').textContent,/not a signal count, trade result, win rate or forecast/);
run("S.builderBlocks=['odd','even','buy_even','rsi','streak']; renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/0 of 4/);assert.match(el('bwObservedConditions').textContent,/Streak and RSI filters are not evaluated/);
run("S.builderBlocks=['rsi','buy_even']; renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/Add a digit condition/);
run("S.builderBlocks=['even']; S.tickTimes.R_75=Date.now()-10001; renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/Waiting for a recent/);
run("S.tickTimes.R_75=Date.now(); delete S.precisionKnown.R_75; renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/Waiting for a recent/);
run("S.precisionKnown.R_75=2; S.feed='simulation'; renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/Waiting for a recent/);
run("S.feed='deriv'; S.ticks.R_75=Array.from({length:30},(_,i)=>100+(i<5?1:2)/100); renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/25 of 25 observed ticks \(100\.0%\)/);
run("S.connected=false; renderBotObservedConditions()");assert.match(el('bwObservedConditions').textContent,/Waiting for a recent/);assert.equal(sent.length,0);

// Saved markets survive startup before Deriv discovers dynamic symbols; no fallback is chosen.
store.clear();ctx.window.confirm=()=>true;
run(`S.auto.running=false; readDemoAutoStart=()=>null; S.connected=false; S.feed='simulation'; S.builderBlocks=[]; S.bots=normalizeBots([{id:'custom-400',strategy:'custom',name:'Dynamic',symbol:'frxEURUSD',stake:2,blocks:['even','buy_even']}]);`);
assert.equal(run("S.bots[0].symbol"),'frxEURUSD');assert.equal(run("normalizeBots(S.bots)[0].symbol"),'frxEURUSD');
store.set('dbx_bots',run('JSON.stringify(S.bots)'));const original=store.get('dbx_bots');run('refreshSavedBots()');assert.equal(store.get('dbx_bots'),original);assert.equal(run('S.bots[0].symbol'),'frxEURUSD');
run("S.connected=true; S.feed='deriv'; S.activeMarkets=['R_75']; S.selected='R_75'; globalThis.opened=''; runBot('custom-400')");assert.notEqual(el('autoSymbol').value,'frxEURUSD');assert.equal(ctx.opened,'');
run("SYMBOLS.push({sym:'frxEURUSD',name:'frxEURUSD',short:'frxEURUSD',pip:2,liveOnly:true}); S.activeMarkets.push('frxEURUSD'); runBot('custom-400')");assert.equal(el('autoSymbol').value,'frxEURUSD');assert.equal(ctx.opened,'autotrader');assert.equal(sent.length,0);
// Malformed stored inputs are never turned into a valid default market, stake or flow.
run(`S.bots=normalizeBots([{id:'custom-401',strategy:'custom',name:'Damaged',symbol:'<invalid>',stake:-1,blocks:['even','unknown','buy_even']}]); globalThis.opened=''; renderBots(); runBot('custom-401')`);
assert.equal(run('S.bots[0].symbol'),'');assert.equal(run('S.bots[0].stake'),null);assert.equal(run('S.bots[0].blocks'),null);assert.match(el('botGrid').innerHTML,/Invalid block list/);assert.equal(ctx.opened,'');assert.equal(sent.length,0);

// Builder pseudocode is a draft summary of execution, not a promise to trade on every tick.
run("S.builderBlocks=['buy_over','even','martingale','stop']; renderBuilder()");
assert.match(el('builderCode').textContent,/eligible observed ticks, not every tick/);
assert.match(el('builderCode').textContent,/ALL CONDITIONS:[\s\S]*IF Digit is Even/);
assert.match(el('builderCode').textContent,/THEN Buy OVER \(barrier 5\) · 5-tick contract/);
assert.match(el('builderCode').textContent,/overrides Auto-Trader recovery/);
assert.match(el('builderCode').textContent,/after 3 consecutive losses/);
assert.doesNotMatch(el('builderCode').textContent,/ON EVERY TICK|Base stake: \$/);
assert.match(el('builderFlow').innerHTML,/aria-label="Remove block 1"/);
run("S.builderBlocks=['even','odd','buy_even']; renderBuilder()");assert.match(el('builderFlowCheck').textContent,/contradict each other/);
run("S.builderBlocks=['buy_even']; renderBuilder()");assert.match(el('builderFlowCheck').textContent,/No conditions/);assert.match(el('builderCode').textContent,/None: action can qualify/);
run("S.builderBlocks=['buy_even','buy_odd']; renderBuilder()");assert.match(el('builderCode').textContent,/Choose exactly one buy action/);assert.match(el('builderFlowCheck').textContent,/currently 2/);
assert.equal(sent.length,0);
assert.match(html,/id="builderStake"[^>]*data-csp-input="renderBuilder\(\)"/);
assert.match(html,/id="builderSymbol"[^>]*data-csp-change="renderBuilder\(\)"/);
assert.match(html,/class="block-palette" role="group" aria-label="Strategy builder blocks"/);
// Confirmation must not apply a stale saved flow after state changes in the dialog.
for(const change of [
  "S.auto.running=true", "readDemoAutoStart=()=>({})", "S.accountId='OTHER'", "S.selected='R_50'",
  "S.activeMarkets=[]", "S.bots[0].stake=9", "S.builderBlocks=['digit_over','buy_over']", "$('autoQuoteSearch').checked=false"
]){
 run(`S.auto.running=false; readDemoAutoStart=()=>null; S.connected=true; S.accountId='VRTC1'; S.currency='USD'; S.feed='deriv'; S.ws={readyState:1}; S.selected='R_75'; S.activeMarkets=['R_75']; S.bots=normalizeBots([{id:'custom-901',strategy:'custom',name:'Saved',symbol:'R_75',stake:2,blocks:['even','buy_even']}]); S.builderBlocks=['odd','buy_odd']; globalThis.opened=''`);
 el('autoStrategy').value='even_odd';el('autoQuoteSearch').checked=true;
 ctx.window.confirm=()=>{run(change);return true;};run("runBot('custom-901')");
 assert.notEqual(run('S.builderBlocks.join(",")'),'even,buy_even',change);assert.equal(el('autoStrategy').value,'even_odd',change);assert.equal(ctx.opened,'',change);assert.equal(sent.length,0);
}
// A second confirmation for an unavailable market cannot substitute a newly selected market.
run(`S.auto.running=false; readDemoAutoStart=()=>null; S.connected=true; S.accountId='VRTC1'; S.currency='USD'; S.feed='deriv'; S.ws={readyState:1}; S.selected='R_75'; S.activeMarkets=['R_75']; S.bots=normalizeBots([{id:'custom-902',strategy:'custom',name:'Saved',symbol:'unavailableMarket',stake:2,blocks:['even','buy_even']}]); S.builderBlocks=['odd','buy_odd']; globalThis.opened=''`);
let confirmations=0;ctx.window.confirm=()=>{if(++confirmations===2)run("S.selected='R_50'");return true;};run("editWorkspaceBot('custom-902')");
assert.equal(confirmations,2);assert.equal(run('S.builderBlocks.join(",")'),'odd,buy_odd');assert.equal(ctx.opened,'');assert.equal(sent.length,0);ctx.window.confirm=()=>true;
// Flow descriptions identify the actual streak and simple-RSI filters.
run("S.builderBlocks=['streak','rsi','buy_even']; renderBuilder()");
assert.match(el('builderCode').textContent,/same digit ≥ 3 in a row/);assert.match(el('builderCode').textContent,/simple RSI\(14\) < 30 or > 70/);
assert.match(el('builderFlowCheck').textContent,/same last digit on at least three consecutive observed ticks/);assert.match(el('bwFlowCheck').textContent,/not a win or loss streak/);
assert.match(el('builderFlowCheck').textContent,/strictly below 30 or above 70/);assert.match(el('builderFlowCheck').textContent,/Either extreme permits the selected action/);
assert.match(el('builderFlow').innerHTML,/RSI\(14\) &lt; 30 or &gt; 70/);assert.match(el('bwFlow').innerHTML,/RSI\(14\) &lt; 30 or &gt; 70/);
assert.match(html,/IF same digit ≥ 3 in a row/);assert.match(html,/IF simple RSI\(14\) &lt; 30/);
run("S.feed='deriv'; S.precisionKnown.R_75=2; var three=Array(47).fill(100.02).concat([100.01,100.01,100.01]); var two=Array(48).fill(100.02).concat([100.01,100.01]); var threeStats=digitStats('R_75',three), twoStats=digitStats('R_75',two)");
assert.ok(run("evalBuilder(threeStats,['streak','buy_even'],three)"));assert.equal(run("evalBuilder(twoStats,['streak','buy_even'],two)"),null);
run('var savedBuilderRsi=rsi');
for(const [value,passes] of [[29.9,true],[30,false],[70,false],[70.1,true]]){
 run(`rsi=()=>${value}`);assert.equal(!!run("evalBuilder(threeStats,['rsi','buy_even'],three)"),passes);
}
run('rsi=savedBuilderRsi');assert.equal(sent.length,0);
