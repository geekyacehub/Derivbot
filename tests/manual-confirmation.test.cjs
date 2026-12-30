'use strict';
// Read-only transport mocks only; these tests do not contact Deriv or submit live orders.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');

// The quote readout is a card; this reads what the card displays as text.
const renderedText = node => String(node.innerHTML).replace(/<[^>]*>/g, '');
function harness(demo=true){
 const els=new Map(),store=new Map(),sent=[];const el=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',innerHTML:'',checked:false,style:{},children:[],classList:{add(){},remove(){},toggle(){}},appendChild(n){this.children.push(n)}});return els.get(id)};
 const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
 const socket={readyState:1,send(s){sent.push(JSON.parse(s))}};
 const ctx=vm.createContext({console,localStorage,socket,document:{getElementById:el,createElement:()=>({}),addEventListener(){}},window:{confirm:()=>true},setTimeout(){},clearTimeout(){}});
 vm.runInContext(src,ctx);const run=s=>vm.runInContext(s,ctx);
 for(const [id,value] of Object.entries({contractType:'DIGITEVEN',barrier:'5',stake:'1',duration:'5'}))el(id).value=value;
 ctx.demo=demo;run("Date.now=()=>100000; S.connected=true; S.isDemo=demo; S.feed='deriv'; S.activeMarkets=['R_75']; S.ws=socket; S.accountId=demo?'VRTC1':'CR1'; S.currency='USD'; S.balance=100; S.balanceReceivedAt=Date.now(); S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.uncertainOrder=null; S.accountContracts=[];");
 function propose(id='quote'){run('buyContract()');const req=sent.at(-1).req_id;ctx.msg={req_id:req,proposal:{id,ask_price:1,payout:1.9}};return ()=>run('handleManualOrderMessage(msg,socket)');}
 return {el,run,ctx,sent,store,propose};
}
// A repeated response during confirmation must not open a second prompt or buy twice.
for(const demo of [true,false]){
 const h=harness(demo),reply=h.propose();let prompts=0;
 h.ctx.window.confirm=()=>{prompts++;reply();return true};reply();
 assert.equal(prompts,1);assert.equal(h.sent.filter(x=>x.buy).length,1);assert.equal(h.sent.find(x=>x.buy).buy,'quote');assert.equal(h.run('S.manualOrder.phase'),'buy');assert.ok(h.store.get('dbx_uncertain_order'));
}
for(const mutation of ["Date.now=()=>99999; S.balanceReceivedAt=99999", "Date.now=()=>130001; S.balanceReceivedAt=130001", "S.isDemo=false", "S.accountId='OTHER'", "S.activeMarkets=[]", "failManualOrder('cancelled')"]){
 const h=harness(),reply=h.propose();h.ctx.window.confirm=()=>{h.run(mutation);return true};reply();assert.equal(h.sent.filter(x=>x.buy).length,0,mutation);assert.equal(h.store.has('dbx_uncertain_order'),false,mutation);
}
{
 const h=harness(),reply=h.propose();h.ctx.window.confirm=()=>false;reply();assert.equal(h.sent.filter(x=>x.buy).length,0);assert.equal(h.run('S.manualOrder'),null);
}
for(const id of [null,{},'  ']){
 const h=harness(),reply=h.propose(id);reply();assert.equal(h.sent.filter(x=>x.buy).length,0);assert.equal(h.run('S.manualOrder'),null);
}
console.log('Manual confirmation reentrancy and freshness checks passed');
// A fixed 1.00/5.00 cap is a large share of a small account, so the consent
// text says so instead of letting the user discover it after a loss.
{
 const smallRisk='{currency:\'USD\',maxOrderStake:\'1\',dailyLossCap:\'5\',dailyUsed:\'0\',dailyRemaining:\'5\',unit:\'account-currency gross stake at risk\'}';
 const h=harness(false);
 // A 50% cap lets a $1 manual order pass on a $5.29 balance, which is the case
 // where the fixed server caps dwarf the account.
 h.run(`S.balance=5.29; S.risk={dailyLoss:20,maxStakePct:50,maxLossStreak:3,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.connectionMethod='oauth'; S.oauthRisk=${smallRisk};`);
 const reply=h.propose();let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};reply();
 assert.match(prompt,/Small-balance warning/);
 assert.match(prompt,/one routed order of USD 1 is about 18\.9%/);
 assert.match(prompt,/about 94\.5% of the account/);
 assert.equal(h.sent.some(x=>x.buy),false,'the warning alone submits nothing');
 const rich=harness(false);
 rich.run(`S.balance=9847.37; S.connectionMethod='oauth'; S.oauthRisk=${smallRisk};`);
 const richReply=rich.propose();let richPrompt='';rich.ctx.window.confirm=text=>{richPrompt=text;return false};richReply();
 assert.doesNotMatch(richPrompt,/Small-balance warning/,'a balance that dwarfs the caps gets no warning');
}
// The Auto-Trader start confirmation states the same server limits, because it
// is the last consent before a session can buy without further prompts.
{
 // Enough budget left for this 1.00 stake; an exhausted budget is refused
 // before any dialog, which is covered separately below.
 const oauthRisk='{currency:\'USD\',maxOrderStake:\'1\',dailyLossCap:\'5\',dailyUsed:\'2.25\',dailyRemaining:\'2.75\',unit:\'account-currency gross stake at risk\'}';
 const h=harness();
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))h.el(id).value=v;
 h.run(`Date.now=()=>100000; S.connectionMethod='oauth'; S.oauthRisk=${oauthRisk}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};
 h.run('startAutoTrader()');
 assert.match(prompt,/Server-enforced limit: max USD 1 per order/,'the Auto-Trader start dialog shows the server per-order limit');
 assert.match(prompt,/USD 2\.25 of USD 5 gross buy exposure used today \(UTC\), USD 2\.75 remaining/);
 assert.match(prompt,/Server budget today: USD 2\.75 of USD 5\.00 gross buy exposure left — enough for 2 more orders at USD 1\.00/,'the dialog says how many more orders the budget covers');
 assert.match(prompt,/Orders placed outside this service are not counted/);
 assert.equal(h.sent.some(x=>x.buy||x.proposal),false,'declining the start dialog sends no order');
 const legacy=harness();
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))legacy.el(id).value=v;
 legacy.run("Date.now=()=>100000; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;");
 let legacyPrompt='';legacy.ctx.window.confirm=text=>{legacyPrompt=text;return false};
 legacy.run('startAutoTrader()');
 assert.doesNotMatch(legacyPrompt,/Server-enforced limit/,'a legacy token connection keeps its existing wording');
}
// The same small-balance warning appears in the Auto-Trader start dialog.
{
 const smallRisk='{currency:\'USD\',maxOrderStake:\'1\',dailyLossCap:\'5\',dailyUsed:\'0\',dailyRemaining:\'5\',unit:\'account-currency gross stake at risk\'}';
 const h=harness(true);
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))h.el(id).value=v;
 h.run(`S.balance=5.29; S.risk={dailyLoss:20,maxStakePct:50,maxLossStreak:3,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.connectionMethod='oauth'; S.oauthRisk=${smallRisk}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};
 h.run('startAutoTrader()');
 assert.match(prompt,/Small-balance warning/,'the bot start dialog states the account-relative size of the caps');
 assert.match(prompt,/about 94\.5% of the account/);
 assert.equal(h.sent.some(x=>x.buy||x.proposal),false,'declining still sends nothing');
}
// The server budget is a hard daily cap on routed orders. A session must not
// start, or keep asking for quotes, when it cannot cover another order today.
{
 const h=harness(true);
 const risk=JSON.stringify({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:'3.50',dailyRemaining:'1.50',unit:'account-currency gross stake at risk'});
 assert.equal(h.run('oauthBudgetNote(1)'),'','budget copy needs a connected OAuth terminal');
 h.run(`S.connectionMethod='oauth'; S.oauthRisk=${risk};`);
 assert.equal(h.run('oauthBudgetOrders(1).orders'),1);
 const note=h.run('oauthBudgetNote(1)');
 assert.match(note,/USD 1\.50 of USD 5\.00 gross buy exposure left/);
 assert.match(note,/enough for 1 more order at USD 1\.00/);
 assert.match(note,/00:00 UTC/);
 assert.equal(h.run("oauthBudgetOrders(2).orders"),0,'a 2.00 stake no longer fits');
 // A daily cap above the balance is not spendable at once; the note says so.
 h.run(`S.balance=5.29; S.connectionMethod='oauth'; S.oauthRisk={...S.oauthRisk,dailyLossCap:'10',dailyUsed:'0',dailyRemaining:'10'}; renderOAuthTradingStatus()`);
 assert.match(h.el('oauthTradingLimits').textContent,/about 189% of the account, more than the balance itself/);
 assert.match(h.el('oauthTradingLimits').textContent,/one routed order of USD 1 is about 18\.9%/);
 // Spent budget: refuse to start, and do not show a consent dialog for it.
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))h.el(id).value=v;
 h.run(`S.balance=20; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2; S.oauthRisk={...S.oauthRisk,dailyUsed:'5.00',dailyRemaining:'0.00'};`);
 let prompts=0;h.ctx.window.confirm=()=>{prompts++;return true};
 h.run('startAutoTrader()');
 assert.equal(prompts,0,'an exhausted budget never reaches the consent dialog');
 assert.equal(h.run('S.auto.running'),false);
 assert.match(h.el('autoRunStatus').textContent,/daily exposure budget for today \(UTC\) is used up/);
 assert.equal(h.sent.some(x=>x.proposal||x.buy),false);
}
// Mid-session exhaustion stops the bot before it asks for an unusable quote.
{
 const h=harness(true);
 const risk=JSON.stringify({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:'3.00',dailyRemaining:'2.00',unit:'account-currency gross stake at risk'});
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))h.el(id).value=v;
 h.ctx.window.confirm=()=>true;
 h.run(`S.balance=20; S.connectionMethod='oauth'; S.oauthRisk=${risk}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true,'a session with budget left starts');
 h.run("S.oauthRisk={...S.oauthRisk,dailyUsed:'5.00',dailyRemaining:'0.00'}");
 h.run("requestDemoBotOrder({type:'DIGITEVEN'},'R_75')");
 assert.equal(h.run('S.auto.running'),false,'the bot stops instead of quoting');
 assert.equal(h.sent.filter(x=>x.proposal).length,0,'no quote request is sent');
 assert.match(h.el('autoRunStatus').textContent,/daily exposure budget for today \(UTC\) is used up/);
}
// A minimum profit that asks for most of the stake disqualifies nearly every
// contract, so the start dialog states it as a share of the stake.
{
 // A real account: 0.50 is its floor, so the demo-floor correction cannot replace
 // the minimum this block is describing (audit 144).
 const h=harness(false);
 assert.equal(h.run("autoMinimumShareNote({stake:1,minProfit:0.09,currency:'USD'})"),'','a 9% minimum needs no explanation');
 const share=h.run("autoMinimumShareNote({stake:1,minProfit:0.5,currency:'USD'})");
 assert.match(share,/Minimum quoted profit USD 0\.50 is 50% of the USD 1\.00 stake/);
 assert.match(share,/skipped without an order/);
 assert.equal(h.run("autoMinimumShareNote({stake:20,minProfit:0.5,currency:'USD'})"),'','a large stake makes the same minimum easy');
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.5',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))h.el(id).value=v;
 // Saved, so item 140's demo-floor default does not replace the 0.50 this block
 // is about: the dialog has to describe the minimum the user set.
 h.run('saveAutoSettings()');
 h.run(`S.balance=5.29; S.isDemo=false; verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}; S.risk={dailyLoss:20,maxStakePct:50,maxLossStreak:3,timer:0}; localStorage.setItem('dbx_risk',JSON.stringify(S.risk)); S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};
 h.run('startAutoTrader()');
 assert.match(prompt,/Minimum quoted profit USD 0\.50 is 50% of the USD 1\.00 stake/,'the consent states the minimum as a share of the stake');
 assert.match(prompt,/A quote below the minimum pauses that exact contract for 30 seconds, up to 120 seconds after repeats/,'the consent states the short pause after a low quote');
 assert.equal(h.sent.some(x=>x.buy||x.proposal),false);
}
// A score filter above what a payout can reach would skip every quote; the
// consent dialog says so with the user's own numbers.
{
 const h=harness(true);
 for(const c of [{stake:1,minProfit:0.5,conf:70},{stake:1,minProfit:0.5,conf:85}]){
  assert.match(h.run(`autoPayoutFeasibilityNote(${JSON.stringify(c)},'USD')`),/Score filter vs profit floor/,JSON.stringify(c));
 }
 const note=h.run("autoPayoutFeasibilityNote({stake:1,minProfit:0.5,conf:70},'USD')");
 assert.match(note,/only accepts contracts observed winning at least 70% of the time/);
 assert.match(note,/50% of the USD 1\.00 stake/);
 assert.match(note,/above about 65% win rate the payout usually cannot reach it/);
 assert.match(note,/not a forecast/);
 // The levers differ by account type. A demo account may lower the minimum; a Real
 // one cannot go below the 0.50 floor, and Even/Odd at about 1.09 cannot pay 0.50 on
 // a 1.00 stake — telling a Real user to lower the minimum or pick Even/Odd is advice
 // that cannot work (audit 151). Both texts are asserted here.
 assert.match(note,/A lower score filter, a lower minimum or an Even\/Odd-style contract/,'the demo advice names the levers a demo account has');
 assert.doesNotMatch(note,/cannot be set lower/);
 const real=h.run("S.isDemo=false; autoPayoutFeasibilityNote({stake:1,minProfit:0.5,conf:70},'USD')");
 assert.match(real,/A Real account's profit floor is USD 0\.50 and cannot be set lower\b/,'the Real floor is stated as a floor: '+real);
 assert.match(real,/pays at least USD 1\.50 on a USD 1\.00 stake/,'with the payout the floor demands');
 assert.match(real,/Rise\/Fall quote near 1\.95 can pay that/,'and a contract that can reach it');
 assert.match(real,/Even\/Odd at about 1\.09 cannot/,'and the one that cannot');
 assert.doesNotMatch(real,/lower minimum or an Even\/Odd-style contract/,'no lever a Real account does not have');
 // A Real minimum above the floor can still come down, and the sentence says how far.
 const above=h.run("S.isDemo=false; autoPayoutFeasibilityNote({stake:1,minProfit:0.9,conf:80},'USD')");
 assert.match(above,/the minimum can come down at most that far/,'a minimum above the floor is not called fixed: '+above);
 assert.doesNotMatch(above,/cannot be set lower/);
 h.run('S.isDemo=true');
 for(const c of [{stake:1,minProfit:0.5,conf:60},{stake:1,minProfit:0.5,conf:65},{stake:1,minProfit:0.09,conf:70},{stake:2,minProfit:0.5,conf:70},{stake:1,minProfit:0,conf:90}]){
  assert.equal(h.run(`autoPayoutFeasibilityNote(${JSON.stringify(c)},'USD')`),'','no warning for '+JSON.stringify(c));
 }
 // The real dialog prints it for a 70% filter and stays silent at 60%.
 // Real account: the 0.50 floor this warning is about is the real one, and the
 // demo-floor correction would otherwise replace it (audit 144).
 const warn=harness(false);
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'70',autoMinProfit:'0.5',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))warn.el(id).value=v;
 warn.run('saveAutoSettings()');
 warn.run(`S.balance=20; verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 let prompt='';warn.ctx.window.confirm=text=>{prompt=text;return false};
 warn.run('startAutoTrader()');
 assert.match(prompt,/Score filter vs profit floor/,'a 70% filter with a 0.50 floor is stated before consent');
 assert.equal(warn.sent.some(x=>x.buy||x.proposal),false,'declining still sends nothing');
 const quiet=harness(false);
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'2',autoConf:'60',autoMinProfit:'0.5',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))quiet.el(id).value=v;
 quiet.run(`S.balance=20; verifiedRealConnection={ws:socket,accountId:S.accountId,currency:S.currency}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 let quietPrompt='';quiet.ctx.window.confirm=text=>{quietPrompt=text;return false};
 quiet.run('startAutoTrader()');
 assert.doesNotMatch(quietPrompt,/Score filter vs profit floor/,'a reachable filter needs no warning');
 assert.match(quietPrompt,/START AUTOMATED DERIV/);
}
// Two different reasons can leave no usable order; each must be reported as
// itself, not as the other one.
{
 const h=harness(true);
 const risk={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'9.00',dailyRemaining:'1.00',unit:'account-currency gross stake at risk'};
 h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(risk)};`);
 assert.equal(h.run("oauthBudgetOrders(1).reason"),'','a stake that fits has no refusal');
 assert.match(h.run("oauthBudgetRefusal(oauthBudgetOrders(2))"),/USD 2\.00 is above the server's USD 1\.00 per-order limit/);
 assert.doesNotMatch(h.run("oauthBudgetRefusal(oauthBudgetOrders(2))"),/daily exposure budget/,'a stake above the per-order cap is not a spent budget');
 h.run("S.oauthRisk={...S.oauthRisk,dailyUsed:'10.00',dailyRemaining:'0.00'}");
 assert.equal(h.run("oauthBudgetOrders(1).reason"),'budget-exhausted');
 assert.match(h.run("oauthBudgetRefusal(oauthBudgetOrders(1))"),/daily exposure budget for today \(UTC\) is used up/);
 assert.match(h.run("oauthBudgetRefusal(oauthBudgetOrders(1))"),/00:00 UTC/);
}
// A budget that cannot cover the next stake still holds money. Reporting that as
// "used up" contradicts the remainder printed in the same sentence, so the two
// zero-order cases are reported as themselves.
{
 const h=harness(true);
 h.run(`S.connectionMethod='oauth'; S.oauthRisk={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'9.50',dailyRemaining:'0.50',unit:'account-currency gross stake at risk'};`);
 assert.equal(h.run("oauthBudgetOrders(1).orders"),0);
 assert.equal(h.run("oauthBudgetOrders(1).reason"),'budget-below-stake','a partly spent budget is its own reason');
 const partial=h.run("oauthBudgetRefusal(oauthBudgetOrders(1))");
 assert.match(partial,/Only USD 0\.50 is left of the server's USD 10\.00 gross buy exposure for today \(UTC\)/,'the remainder and the cap are both named, remainder first');
 assert.match(partial,/cannot cover the USD 1\.00 stake/);
 assert.match(partial,/00:00 UTC/);
 assert.doesNotMatch(partial,/used up/,'a budget with money left is not called used up');
 assert.doesNotMatch(partial,/of USD 10\.00 left/,'the remainder is not written as a fraction of the cap');
 h.run("S.oauthRisk={...S.oauthRisk,dailyUsed:'10.00',dailyRemaining:'0.00'}");
 assert.equal(h.run("oauthBudgetOrders(1).reason"),'budget-exhausted');
 const spent=h.run("oauthBudgetRefusal(oauthBudgetOrders(1))");
 assert.match(spent,/is used up: USD 0\.00 left of the USD 10\.00 gross buy exposure allowed/,'an exhausted budget reports a zero remainder');
 assert.doesNotMatch(spent,/USD 0\.50/);
 // The boundary is the stake itself: 0.99 short is a refusal, 1.00 exactly is room.
 h.run("S.oauthRisk={...S.oauthRisk,dailyUsed:'9.01',dailyRemaining:'0.99'}");
 assert.equal(h.run("oauthBudgetOrders(1).reason"),'budget-below-stake');
 h.run("S.oauthRisk={...S.oauthRisk,dailyUsed:'9.00',dailyRemaining:'1.00'}");
 assert.equal(h.run("oauthBudgetOrders(1).orders"),1);assert.equal(h.run("oauthBudgetOrders(1).reason"),'');
 // Both zero-order reasons must stay distinct, and neither may name the other's cause.
 const capRefusal=h.run("oauthBudgetRefusal(oauthBudgetOrders(2))");
 assert.match(capRefusal,/above the server's USD 1\.00 per-order limit/);
 assert.doesNotMatch(capRefusal,/gross buy exposure|used up/);
}
// Recovery cannot escalate past the per-order cap; the dialog says so, and a
// bot that somehow reaches such a stake stops with the right reason.
{
 const h=harness(true);
 const risk={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'0',dailyRemaining:'10',unit:'account-currency gross stake at risk'};
 h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(risk)};`);
 assert.match(h.run("autoRecoveryCapNote({stake:1,recovery:'martingale'},'USD')"),/would be above the server's USD 1\.00 per-order limit/);
 assert.match(h.run("autoRecoveryCapNote({stake:1,recovery:'martingale'},'USD')"),/stops after a loss instead of escalating/);
 assert.equal(h.run("autoRecoveryCapNote({stake:1,recovery:'none'},'USD')"),'','a fixed stake has nothing to escalate');
 assert.equal(h.run("autoRecoveryCapNote({stake:0.4,recovery:'martingale'},'USD')"),'','room under the cap needs no warning');
 h.run(`S.oauthRisk={...S.oauthRisk,maxOrderStake:'2'}`);
 assert.equal(h.run("autoRecoveryCapNote({stake:1,recovery:'martingale'},'USD')"),'','a cap of 2.00 covers a doubled stake');
 // The consent dialog prints it for a martingale session at the cap.
 const d=harness(true);
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'4',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'martingale'}))d.el(id).value=v;
 d.run(`S.balance=20; S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(risk)}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 let dp='';d.ctx.window.confirm=text=>{dp=text;return false};
 d.run('startAutoTrader()');
 assert.match(dp,/Recovery vs the server cap/,'the dialog warns that recovery cannot escalate past the cap');
 assert.equal(d.sent.some(x=>x.buy||x.proposal),false);
}
{
 // A live session whose next stake exceeds the cap stops for that reason.
 const h=harness(true);
 const risk={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'0',dailyRemaining:'10',unit:'account-currency gross stake at risk'};
 for(const [id,v] of Object.entries({autoStake:'1',autoMaxTrades:'3',autoTP:'2',autoSL:'4',autoConf:'60',autoMinProfit:'0.09',autoSymbol:'R_75',autoStrategy:'over_under',autoRecovery:'none'}))h.el(id).value=v;
 h.ctx.window.confirm=()=>true;
 h.run(`S.balance=20; S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(risk)}; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;`);
 h.run('startAutoTrader()');
 assert.equal(h.run('S.auto.running'),true);
 h.run('S.auto.curStake=2; requestDemoBotOrder({type:"DIGITEVEN"},"R_75")');
 assert.equal(h.run('S.auto.running'),false,'the bot stops instead of asking for an unroutable stake');
 assert.equal(h.sent.filter(x=>x.proposal).length,0,'no quote is requested');
 assert.match(h.el('autoRunStatus').textContent,/above the server's USD 1\.00 per-order limit/);
 assert.doesNotMatch(h.el('autoRunStatus').textContent,/daily exposure budget/,'the reason is the per-order cap, not the daily budget');
}
// Bot settings survive a reload: the account reopens by itself, and the values
// the user reviewed must come back with it instead of the shipped defaults.
{
 const reviewed={autoStake:'1',autoMinProfit:'0.5',autoConf:'55',autoRecovery:'none',autoMaxTrades:'4',autoTP:'0.53',autoSL:'1.06'};
 const h=harness(false);
 for(const [id,v] of Object.entries(reviewed))h.el(id).value=v;
 assert.equal(h.run('saveAutoSettings()'),true);
 const saved=JSON.parse(h.store.get('dbx_auto_settings'));
 assert.equal(saved.version,1);assert.equal(saved.values.conf,55);assert.equal(saved.values.recovery,'none');
 assert.equal(saved.accountId,'CR1');
 // The visible note is written only at load: rewriting a paragraph above the
 // controls on an edit would shift them between a press and a release.
 assert.equal(h.el('autoSettingsSaved').textContent,'');
 assert.match(h.el('autoSettingsSaved').title,/Saved in this browser just now/);
 // A browser that refuses storage says so instead of pretending it saved.
 const setItem=h.ctx.localStorage.setItem;
 h.ctx.localStorage.setItem=()=>{throw new Error('quota');};
 assert.equal(h.run('saveAutoSettings()'),false);
 assert.match(h.el('autoSettingsSaved').title,/would not store the settings/);
 h.ctx.localStorage.setItem=setItem;
 // A reload: the form returns to the shipped defaults, then the boot restore runs.
 for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.5',autoConf:'70',autoRecovery:'martingale',autoMaxTrades:'15',autoTP:'10',autoSL:'2'}))h.el(id).value=v;
 const keysBefore=new Set(h.store.keys());
 assert.equal(h.run('restoreAutoSettings()'),true,'a saved set is restored');
 assert.match(h.el('autoSettingsSaved').textContent,/Kept in this browser from CR1/,'the note names the account it was saved for');
 assert.equal(h.el('autoConf').value,'55');assert.equal(h.el('autoRecovery').value,'none');
 assert.equal(h.el('autoMaxTrades').value,'4');assert.equal(h.el('autoTP').value,'0.53');assert.equal(h.el('autoSL').value,'1.06');
 assert.equal(h.run('S.auto.running'),false,'restoring never starts a session');
 assert.equal(h.run('readDemoAutoStart()'),null,'restoring never arms an automatic start');
 assert.equal(h.sent.length,0,'restoring sends nothing');
 assert.deepEqual([...h.store.keys()].sort(),[...keysBefore].sort(),'restoring writes nothing else');
 // An edit is remembered without waiting for a start.
 h.el('autoConf').value='45';h.run('saveAutoSettings()');
 assert.equal(JSON.parse(h.store.get('dbx_auto_settings')).values.conf,45);
 // Values the form would not accept are never saved over a good entry.
 const good=h.store.get('dbx_auto_settings');
 for(const bad of [{autoConf:'150'},{autoRecovery:'nonsense'},{autoStake:'0'},{autoMaxTrades:'0'},{autoTP:'-1'},{autoMinProfit:'NaN'}]){
   for(const [id,v] of Object.entries(reviewed))h.el(id).value=v;
   for(const [id,v] of Object.entries(bad))h.el(id).value=v;
   assert.equal(h.run('saveAutoSettings()'),false,JSON.stringify(bad));
   assert.equal(h.store.get('dbx_auto_settings'),good,JSON.stringify(bad));
 }
}
// Damaged or foreign storage is ignored and leaves the form alone.
for(const raw of ['not json','{}','{"version":2,"values":{}}','{"version":1,"values":{"stake":1}}','{"version":1,"values":{"stake":1,"minProfit":0.5,"conf":101,"recovery":"none","maxTrades":4,"tp":0.53,"sl":1.06}}','{"version":1,"values":{"stake":1,"minProfit":0.5,"conf":55,"recovery":"kelly","maxTrades":4,"tp":0.53,"sl":1.06}}']){
 const h=harness(false);
 for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.5',autoConf:'70',autoRecovery:'martingale',autoMaxTrades:'15',autoTP:'10',autoSL:'2'}))h.el(id).value=v;
 h.store.set('dbx_auto_settings',raw);
 assert.equal(h.run('readSavedAutoSettings()'),null,raw);
 assert.equal(h.run('restoreAutoSettings()'),false,raw);
 assert.equal(h.el('autoConf').value,'70','a damaged set never rewrites the form');
 assert.match(h.el('autoSettingsSaved').textContent,/restored after a reload/);
}
// A start attempt records the values it used, even when the dialog is declined.
{
 const h=harness(false);
 for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.5',autoConf:'55',autoRecovery:'none',autoMaxTrades:'4',autoTP:'0.53',autoSL:'1.06',autoSymbol:'R_75',autoStrategy:'over_under'}))h.el(id).value=v;
 // The saved risk settings must still match, or the start is refused before
 // the bot settings are read; keep the harness defaults here.
 h.run("Date.now=()=>100000; S.balance=5.29; S.ticks.R_75=Array(50).fill(100); S.tickTimes.R_75=Date.now(); S.precisionKnown.R_75=2;");
 h.ctx.window.confirm=()=>false;
 h.run('startAutoTrader()');
 const saved=JSON.parse(h.store.get('dbx_auto_settings'));
 assert.equal(saved.values.conf,55,'the reviewed filter survives a declined dialog');
 assert.equal(saved.values.maxTrades,4);
 assert.equal(h.run('S.auto.running'),false);
}
// One confirmed action turns the shipped defaults into a configuration this
// account can actually trade, and lists every change first.
{
 const risk={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'6.00',dailyRemaining:'4.00',unit:'account-currency gross stake at risk'};
 const h=harness(false);
 for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.90',autoConf:'70',autoRecovery:'martingale',autoMaxTrades:'15',autoTP:'10',autoSL:'2'}))h.el(id).value=v;
 h.run(`S.connected=true; S.accountId='ROT92136506'; S.currency='USD'; S.balance=5.29; S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(risk)}; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};`);
 const fit=h.run('autoFitSettings()');
 assert.equal(fit.proposed.stake,1);assert.equal(fit.proposed.minProfit,0.5);
 assert.equal(fit.proposed.conf,60,'the filter drops below the payout limit');
 assert.equal(fit.proposed.recovery,'none','recovery has no room under the per-order cap');
 assert.equal(fit.proposed.maxTrades,4,"today's remaining budget sets the trade count");
 assert.equal(fit.proposed.tp,0.53);assert.equal(fit.proposed.sl,1.06);
 let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};
 h.run('fitAutoSettingsToAccount()');
 assert.match(prompt,/FIT BOT SETTINGS TO ROT92136506 \(REAL\)\?/);
 assert.match(prompt,/server limit USD 1\.00 per order, USD 4\.00 of USD 10\.00 left today/);
 assert.match(prompt,/Score filter: 70% → 60%/);
 assert.match(prompt,/Recovery: martingale → none/);
 assert.match(prompt,/Max trades: 15 → 4 \(today's server budget covers 4\)/);
 assert.match(prompt,/maximum stake is below USD 1\.00 at this balance/);
 assert.doesNotMatch(prompt,/• Stake: /,'an unchanged stake is not listed');
 assert.equal(h.el('autoConf').value,'70','declining writes nothing');
 assert.equal(h.el('autoRecovery').value,'martingale');
 assert.equal(h.sent.length,0,'a settings dialog sends nothing');
 h.ctx.window.confirm=()=>true;
 h.run('fitAutoSettingsToAccount()');
 assert.equal(h.el('autoStake').value,'1');assert.equal(h.el('autoMinProfit').value,'0.5');
 assert.equal(h.el('autoConf').value,'60');assert.equal(h.el('autoRecovery').value,'none');
 assert.equal(h.el('autoMaxTrades').value,'4');assert.equal(h.el('autoTP').value,'0.53');assert.equal(h.el('autoSL').value,'1.06');
 assert.equal(h.sent.length,0,'applying settings sends nothing');
}
// With no daily cap configured the same dialog must not print a day total. It used
// to read "USD 0.00 of USD 0.00 left today", which is the item-147 defect in the
// bot's own settings dialog: a limit that does not exist, described as exhausted
// (audit 150).
{
 const risk={currency:'USD',maxOrderStake:'1',dailyLossCap:'0',dailyUsed:'6.00',dailyRemaining:'0',unit:'account-currency gross stake at risk',budgetLimited:false};
 const h=harness(false);
 for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.90',autoConf:'70',autoRecovery:'martingale',autoMaxTrades:'15',autoTP:'10',autoSL:'2'}))h.el(id).value=v;
 h.run(`S.connected=true; S.accountId='ROT92136506'; S.currency='USD'; S.balance=5.29; S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(risk)}; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};`);
 const fit=h.run('autoFitSettings()');
 assert.equal(fit.budget.unlimited,true,'the fit reads the snapshot as uncapped');
 assert.equal(fit.proposed.maxTrades,10,'with no day budget the trade count falls back to its own default, not to zero');
 let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};
 h.run('fitAutoSettingsToAccount()');
 assert.match(prompt,/server limit USD 1\.00 per order, no daily gross-buy cap on either account mode/,'the dialog states the policy instead of a zero total: '+prompt);
 assert.doesNotMatch(prompt,/of USD 0\.00 left today/,'no day total is printed when there is none');
 assert.doesNotMatch(prompt,/Max trades: 15 → 0/,'an absent budget is not zero trades');
}
// Fitting refuses politely when it cannot help, and does nothing when the
// settings already fit.
{
 const h=harness(false);
 h.run("S.connected=false; S.accountId='';");
 assert.match(h.run('autoFitSettings().error'),/Connect an account first/);
 h.run("S.connected=true; S.accountId='ROT1'; S.currency='USD'; S.balance=0.40;");
 assert.match(h.run('autoFitSettings().error'),/below USD 1\.00/);
 h.run("S.balance=5.29; S.currency='EUR';");
 assert.match(h.run('autoFitSettings().error'),/USD account/);
 h.run("S.currency='USD'; S.auto.running=true;");
 assert.match(h.run('autoFitSettings().error'),/Stop the Auto-Trader/);
 h.run("S.auto.running=false; S.risk={dailyLoss:20,maxStakePct:100,maxLossStreak:3,timer:0};");
 for(const [id,v] of Object.entries({autoStake:'1',autoMinProfit:'0.5',autoConf:'60',autoRecovery:'none',autoMaxTrades:'10',autoTP:'0.53',autoSL:'1.06'}))h.el(id).value=v;
 let prompts=0;h.ctx.window.confirm=()=>{prompts++;return true};
 h.run('fitAutoSettingsToAccount()');
 assert.equal(prompts,0,'nothing to change means no dialog');
 assert.equal(h.el('toast').textContent,'These bot settings already fit this account.');
}
// Staging mode blocks every legacy account-order entry point before requests.
{
 const h=harness();h.run("window.__DERIV_OAUTH_STAGING_MODE=true; buyContract()");
 assert.equal(h.sent.length,0,'staging mode must not request a legacy manual account quote');
 assert.equal(h.run('S.manualOrder'),null);
 h.run('startAutoTrader()');assert.equal(h.sent.length,0,'staging mode must not start legacy automation');assert.equal(h.run('S.auto.running'),false);
 h.run("showView('trade')");assert.equal(h.sent.length,0,'staging mode cannot enter a legacy trading view');
 const direct=harness();direct.run("window.__DERIV_OAUTH_STAGING_MODE=true; globalThis.pendingOrder={phase:'locking',kind:'manual',accountId:S.accountId,currency:S.currency,symbol:'R_75'}; S.manualOrder=pendingOrder; submitCoordinatedBuy(pendingOrder,socket,{id:'blocked-quote'},1,Date.now())");
 assert.equal(direct.sent.some(message=>message.buy),false,'the final legacy send boundary blocks staged orders even when called directly');assert.equal(direct.run('S.manualOrder'),null);
}
// Read-only arithmetic uses the actual quote, and is shown before explicit consent.
{
 const h=harness(),reply=h.propose();h.ctx.msg.proposal.payout=1.63;let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};reply();
 assert.match(renderedText(h.el('proposalBox')),/Ask: USD 1\.00.*Payout: USD 1\.63/);
 for(const text of [prompt,renderedText(h.el('proposalBox'))]){assert.match(text,/approximately USD 0\.63/);assert.match(text,/full loss: USD 1\.00/);assert.match(text,/break-even win rate \(approx\.\): 61\.35%/);assert.match(text,/Assumes full loss or quoted payout/);assert.match(text,/Not a forecast/);}
 assert.equal(h.sent.some(x=>x.buy),false);
}
{
 const h=harness(),reply=h.propose();h.ctx.msg.proposal.payout=0.5;let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};reply();
 assert.match(prompt,/approximately USD -0\.50/);assert.match(prompt,/break-even win rate \(approx\.\): 200\.00%/);assert.equal(h.sent.some(x=>x.buy),false);
 assert.match(h.run("quoteEconomics(1,0,'USD')"),/unavailable/);
 assert.match(h.run("quoteEconomics(1e-8,1,'USD')"),/<0\.01%/);
 assert.match(h.run("quoteEconomics(1,0.999999,'USD')"),/>100%/);
}
// The USD demo bot floors must not disable or change explicit manual account trading.
for(const demo of [true,false]){
 const h=harness(demo);h.el('stake').value='0.35';h.ctx.window.confirm=()=>false;
 h.run('buyContract()');const proposal=h.sent.find(x=>x.proposal);assert.equal(proposal.amount,0.35);
 h.ctx.msg={req_id:proposal.req_id,proposal:{id:'manual-small',ask_price:0.35,payout:0.45}};h.run('handleManualOrderMessage(msg,socket)');
 assert.equal(h.sent.some(x=>x.buy),false,'manual quote still needs explicit consent');assert.match(renderedText(h.el('proposalBox')),/Ask: USD 0\.35/);
}
// Server-enforced OAuth limits are pre-checked so an order the server has
// already ruled out never reaches the buy request.
{
 const oauthRisk=used=>({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(used),dailyRemaining:String(Math.max(0,5-used)),unit:'account-currency gross stake at risk'});
 const h=harness();h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(oauthRisk(0))};`);
 const reply=h.propose();reply();
 assert.equal(h.sent.filter(x=>x.buy).length,1,'an order inside the server limits is still submitted');
 assert.equal(h.run('S.manualOrder.phase'),'buy');
}
{
 const oauthRisk=used=>({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(used),dailyRemaining:String(Math.max(0,5-used)),unit:'account-currency gross stake at risk'});
 const h=harness();h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(oauthRisk(5))};`);
 const reply=h.propose();reply();
 assert.equal(h.sent.filter(x=>x.buy).length,0,'an order above the remaining daily exposure is not requested');
 assert.equal(h.run('S.manualOrder'),null);assert.equal(h.store.has('dbx_uncertain_order'),false);
 assert.match(h.el('connectLog').children.at(-1).textContent,/gross buy exposure the server allows today/);
}
{
 const oauthRisk=used=>({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(used),dailyRemaining:String(Math.max(0,5-used)),unit:'account-currency gross stake at risk'});
 const h=harness();h.el('stake').value='2';h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(oauthRisk(0))};`);
 const reply=h.propose();h.ctx.msg.proposal.ask_price=1.5;reply();
 assert.equal(h.sent.filter(x=>x.buy).length,0,'an order above the per-order limit is not requested');
 assert.equal(h.store.has('dbx_uncertain_order'),false);
 assert.match(h.el('connectLog').children.at(-1).textContent,/per-order limit/);
}
{
 // The limit can change between the safety marker and the send boundary.
 const oauthRisk=used=>({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(used),dailyRemaining:String(Math.max(0,5-used)),unit:'account-currency gross stake at risk'});
 const h=harness();h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(oauthRisk(0))};`);
 const setItem=h.ctx.localStorage.setItem.bind(h.ctx.localStorage);
 h.ctx.localStorage.setItem=(key,value)=>{setItem(key,value);if(key==='dbx_uncertain_order'&&value!=='null')h.run(`S.oauthRisk=${JSON.stringify(oauthRisk(5))};`);};
 const reply=h.propose();reply();
 assert.equal(h.sent.filter(x=>x.buy).length,0,'a server limit change before the send boundary cancels the purchase');
 assert.equal(h.run('S.manualOrder'),null);assert.equal(h.store.get('dbx_uncertain_order'),'null','a pre-send cancellation clears the safety marker');
}
// The manual confirmation states the server's limits at the point of consent,
// and only for a verified OAuth connection.
{
 const oauthRisk=used=>({currency:'USD',maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(used),dailyRemaining:String(Math.max(0,5-used)),unit:'account-currency gross stake at risk'});
 const h=harness();h.run(`S.connectionMethod='oauth'; S.oauthRisk=${JSON.stringify(oauthRisk(4.25))};`);
 const reply=h.propose();let prompt='';h.ctx.window.confirm=text=>{prompt=text;return false};reply();
 assert.match(prompt,/Server-enforced limit: max USD 1 per order/);
 assert.match(prompt,/USD 4\.25 of USD 5 gross buy exposure used today \(UTC\), USD 0\.75 remaining/);
 assert.match(prompt,/Orders placed outside this service are not counted/);
 assert.equal(h.sent.some(x=>x.buy),false,'showing the limit does not submit anything');
 const legacy=harness();const legacyReply=legacy.propose();let legacyPrompt='';legacy.ctx.window.confirm=text=>{legacyPrompt=text;return false};legacyReply();
 assert.doesNotMatch(legacyPrompt,/Server-enforced limit/,'the legacy token connection keeps its existing wording');
}
// The quote readout is a card: every fact keeps its label, and a contract with
// no barrier gets no barrier row instead of the word "undefined".
{
 const h=harness();
 h.run("renderProposal({id:'q1',ask_price:1,payout:1.9},{type:'CALL',symbol:'R_75',dur:5,currency:'USD'})");
 const html=h.el('proposalBox').innerHTML;
 assert.match(html,/class="quote-card"/);
 assert.match(html,/Not an order/,'the card says it is a quote, not a purchase');
 assert.match(html,/Quote ID:/);
 assert.doesNotMatch(html,/Barrier:/,'a barrierless contract has no barrier row');
 assert.doesNotMatch(html,/>undefined<|>NaN</,'no placeholder arithmetic is printed');
 assert.match(renderedText(h.el('proposalBox')),/Deriv quote for CALL on R_75/);
 assert.match(renderedText(h.el('proposalBox')),/Ask: USD 1\.00.*Payout: USD 1\.90/);
 assert.match(renderedText(h.el('proposalBox')),/Net at quoted payout/);
 h.run("renderProposal({id:'q2',ask_price:1,payout:1.9},{type:'DIGITOVER',symbol:'R_75',barrier:3,dur:5,currency:'USD'})");
 assert.match(h.el('proposalBox').innerHTML,/Barrier:/,'a digit contract keeps its barrier row');
 assert.match(renderedText(h.el('proposalBox')),/Barrier: 3/);
 assert.match(renderedText(h.el('proposalBox')),/Duration: 5 ticks/);
}
