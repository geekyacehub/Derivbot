'use strict';
// Deterministic mocked checks for the browser-side OAuth terminal adapter.
// No live Deriv connection, OAuth token, OTP URL or purchase is involved.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const MAIN='https://derivbot.geekyacedigitalhub.com';
const TERMINAL='wss://oauth.derivbot.geekyacedigitalhub.com/auth/trading';
const RISK={currency:'USD',maxOrderStake:'1',dailyLossCap:'10',dailyUsed:'0',dailyRemaining:'10',unit:'account-currency gross stake at risk',budgetLimited:false};
function harness(origin=MAIN){
 const elements=new Map(),local=new Map(),tab=new Map(),timers=new Map(),sockets=[],statuses=[];let seq=0;
 const canvasContext={setTransform(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},closePath(){},fill(){},arc(){},fillText(){},measureText(){return {width:10};}};
 const el=id=>{
  if(!elements.has(id))elements.set(id,{id,value:'',textContent:'',innerHTML:'',className:'',checked:false,hidden:false,disabled:false,style:{},children:[],options:[],selectedOptions:[],dataset:{},
   classList:{add(){},remove(){},toggle(){},contains(){return false;}},appendChild(node){this.children.push(node);return node;},replaceChildren(){this.children=[];},addEventListener(){},removeEventListener(){},
   querySelector(){return null;},querySelectorAll(){return [];},getAttribute(name){return name==='height'?'200':null;},setAttribute(){},removeAttribute(){},focus(){},blur(){},showModal(){},close(){},
   getBoundingClientRect(){return {width:600,height:200};},getContext(){return canvasContext;}});
  return elements.get(id);
 };
 const storage=map=>({getItem:key=>map.has(key)?map.get(key):null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)});
 class Socket{
  constructor(url){this.url=url;this.readyState=0;this.sent=[];this.closed=false;sockets.push(this);}
  send(payload){this.sent.push(JSON.parse(payload));}
  open(){this.readyState=1;this.onopen?.();}
  message(payload){this.onmessage?.({data:JSON.stringify(payload)});}
  close(){if(this.closed)return;this.closed=true;this.readyState=3;this.onclose?.({code:1000,reason:''});}
  fail(){if(this.closed)return;this.closed=true;this.readyState=3;this.onclose?.({code:1006,reason:''});}
 }
 const window={confirm:()=>true,scrollTo(){},addEventListener(){},__DERIV_MAIN_OAUTH:{setTerminalStatus:value=>statuses.push(String(value))}};
 const ctx=vm.createContext({
  console,URL,WebSocket:Socket,location:{origin},localStorage:storage(local),sessionStorage:storage(tab),window,
  document:{body:{classList:{add(){},remove(){},toggle(){}}},getElementById:el,createElement:()=>({textContent:'',style:{},classList:{add(){},remove(){}},appendChild(){}}),addEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}},
  setTimeout(fn,ms){const id=++seq;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);},
  setInterval(){return 0;},clearInterval(){},Intl,Date,Math,JSON,Number,Object,Array,Set,Map,Promise,String,Boolean,parseInt,parseFloat,isFinite,isNaN
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8'),ctx,{filename:'app.js'});
 const run=code=>vm.runInContext(code,ctx);
 return {ctx,run,el,statuses,sockets,timers,local,tab,get last(){return sockets.at(-1);}};
}
const selection={accountId:'DEMO1',mode:'demo',currency:'USD'};
const ready=(overrides={})=>({type:'ready',build:overrides.build,account:{accountId:'DEMO1',mode:'demo',currency:'USD',balance:1234.56,...(overrides.account||{})},risk:{...RISK,...(overrides.risk||{})},activeOrder:overrides.activeOrder===undefined?null:overrides.activeOrder});
(async()=>{
 // 1. The page only connects through the server-side socket and never sees a
 //    token, OTP URL or account detail before the verification message.
 {
  const h=harness();
  assert.equal(typeof h.ctx.connectDerivOAuth,'function');
  const pending=h.ctx.connectDerivOAuth(selection);
  assert.equal(h.sockets.length,1,'one server-side terminal socket is opened');
  assert.equal(h.last.url,TERMINAL);
  assert.deepEqual(h.last.sent,[],'the account selection waits for the socket to open');
  assert.equal(h.run('S.connected'),false);
  h.last.open();
  assert.deepEqual(h.last.sent,[{accountId:'DEMO1',mode:'demo'}],'only the validated account selection is sent');
  assert.equal(h.run('S.connected'),false,'no connection status is shown before the server verifies the account');
  assert.equal(h.run('S.balance'),10000,'the simulated balance is not replaced before verification');
  h.last.message(ready());
  assert.equal(await pending,true);
  assert.equal(h.run('S.connected'),true);
  assert.equal(h.run('S.accountId'),'DEMO1');
  assert.equal(h.run("S.currency"),'USD');
  assert.equal(h.run('S.isDemo'),true);
  assert.equal(h.run('S.balance'),1234.56);
  assert.equal(h.run("S.connectionMethod"),'oauth');
  assert.equal(h.run("S.token"),'');
  assert.equal(h.run('window.__DERIV_OAUTH_TERMINAL_CONNECTED'),true);
  assert.equal(h.run('JSON.stringify(S.oauthAccount)'),JSON.stringify(selection));
  assert.equal(h.run('S.oauthRisk.dailyRemaining'),'10','the fixture cap is adopted unchanged');
  assert.match(h.el('oauthTradingLimits').textContent,/at most USD 1 per order/);
  assert.match(h.el('oauthTradingLimits').textContent,/no daily gross-buy cap/,'a demo snapshot is not a spent day');
  assert.match(h.el('oauthTradingLimits').textContent,/on either account mode/,'and that the policy covers real accounts too');
  assert.match(h.statuses.at(-1),/Connected to Demo account DEMO1/);
  // The Auto-Trader panel must not claim browser-only enforcement once the
  // verified terminal is routing orders through the server ledger.
  assert.match(h.el('autoSessionScope').textContent,/through the server-verified terminal/);
  // The limits panel relates the fixed caps to the account it is trading.
  h.run('S.balance=5.29; renderOAuthTradingStatus()');
  assert.match(h.el('oauthTradingLimits').textContent,/Small-balance warning/);
  assert.match(h.el('oauthTradingLimits').textContent,/18\.9%/);
  h.run('S.balance=9847.37; renderOAuthTradingStatus()');
  assert.doesNotMatch(h.el('oauthTradingLimits').textContent,/Small-balance warning/,'a large balance needs no warning');
  assert.match(h.el('autoSessionScope').textContent,/applies no daily gross-buy cap/,'the panel prints the policy the server reported');
  assert.match(h.el('autoSessionScope').textContent,/every routed order at 1\.00/,'the per-order cap is unchanged');
  // The daily cap protects real money, so a demo account is told it has none rather
  // than that the day is spent (audit 148).
  assert.match(h.el('autoSessionScope').textContent,/no daily gross-buy cap/,'the day is not a limit');
  assert.match(h.el('oauthTradingLimits').textContent,/no daily gross-buy cap/,'and the limits panel says the same');
  assert.doesNotMatch(h.el('autoSessionScope').textContent,/directly from this browser/);
  // The one-line sidebar repeats the same limits: no invented day total without a
  // snapshot, no cap claim that contradicts the snapshot (audit 149).
  assert.equal(h.el('connSub').textContent,'Trading through the server-verified Deriv account. Each order is limited to 1.00, with no daily gross-buy cap.');
  h.run(`S.oauthRisk=${JSON.stringify({...RISK,budgetLimited:true})}; renderOAuthTradingStatus(); updateConnUI()`);
  assert.equal(h.el('connSub').textContent,'Trading through the server-verified Deriv account. Each order is limited to 1.00 and gross exposure to 10.00 per UTC day.','an operator-set cap is stated, not hidden');
  assert.match(h.el('autoSessionScope').textContent,/caps routed gross buy exposure at 10\.00 per UTC day/,'the panel follows the same snapshot');
  assert.doesNotMatch(h.el('autoSessionScope').textContent,/applies no daily gross-buy cap/,'the panel does not deny a cap the server reports');
  h.run(`S.oauthRisk=${JSON.stringify(RISK)}; renderOAuthTradingStatus()`);
  h.run('S.oauthRisk=null; renderOAuthTradingStatus(); updateConnUI()');
  assert.equal(h.el('connSub').textContent,'Trading through the server-verified Deriv account. Each order is limited to 1.00.','before a snapshot the sidebar claims no daily total');
  assert.doesNotMatch(h.el('oauthTradingLimits').textContent,/10\.00/,'and the limits panel prints no cap it has not been told');
  // Both account modes are told the same policy and neither is promised a day
  // total it does not have (audit 150: every fix here has to hold for a demo bot
  // and a live-account bot, not just the one the screenshot came from).
  for(const demo of [true,false]){
   h.run(`S.isDemo=${demo}; S.oauthRisk=${JSON.stringify(RISK)}; renderOAuthTradingStatus(); updateConnUI()`);
   const scope=h.el('autoSessionScope').textContent, limits=h.el('oauthTradingLimits').textContent, side=h.el('connSub').textContent, manual=h.el('manualOrderScope').textContent;
   assert.match(scope,/applies no daily gross-buy cap on either account mode/,(demo?'demo':'real')+' bot scope: '+scope);
   assert.match(limits,/no daily gross-buy cap on either account mode/,(demo?'demo':'real')+' limits panel: '+limits);
   assert.equal(side,'Trading through the server-verified Deriv account. Each order is limited to 1.00, with no daily gross-buy cap.',(demo?'demo':'real')+' sidebar');
   assert.match(manual,/applies no daily cap/,(demo?'demo':'real')+' manual order card: '+manual);
   for(const text of [scope,limits,side,manual]) assert.doesNotMatch(text,/0\.00 of|gross exposure to 0/,(demo?'demo':'real')+' copy invents a spent day: '+text);
  }
  // The operator-set cap is stated on a live-account bot too, not only on demo.
  h.run(`S.isDemo=false; S.oauthRisk=${JSON.stringify({...RISK,budgetLimited:true})}; renderOAuthTradingStatus(); updateConnUI()`);
  assert.match(h.el('autoSessionScope').textContent,/caps routed gross buy exposure at 10\.00 per UTC day/);
  assert.equal(h.el('connSub').textContent,'Trading through the server-verified Deriv account. Each order is limited to 1.00 and gross exposure to 10.00 per UTC day.');
  assert.match(h.el('manualOrderScope').textContent,/caps each routed order and the daily gross buy exposure/);
  h.run('S.isDemo=true');
  h.run(`S.oauthRisk=${JSON.stringify(RISK)}; renderOAuthTradingStatus(); updateConnUI()`);
  assert.equal(h.local.get('dbx_isdemo'),'1');
  const serialized=JSON.stringify(h.last.sent)+JSON.stringify(h.statuses);
  assert.doesNotMatch(serialized,/otp|access_token|authorization/i,'no credential or one-time socket URL reaches the page');
 }
 // 1b. The backend names the commit it was built from. The panel repeats it so a stale
 // deploy is visible instead of guessed at, a pasted report proves which backend served
 // the run, and a malformed tag is ignored rather than echoed or allowed to break a
 // verified connection (audit 152).
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open(); h.last.message(ready({build:'abc1234'}));
  assert.equal(await pending,true);
  assert.equal(h.run('S.oauthServerBuild'),'abc1234','the build tag is kept with the verified account');
  assert.match(h.el('oauthTradingLimits').textContent,/Server build abc1234\./,'the panel names the server build');
  h.run("S.auto={...S.auto,sessionId:'s1',mode:'account',startedAt:1700000000000,endedAt:1700000060000}");
  assert.match(h.run('sessionReportText()'),/^Server build: abc1234$/m,'and a pasted report proves which backend served it');
  const bad=harness();
  const badPending=bad.ctx.connectDerivOAuth(selection);
  bad.last.open(); bad.last.message(ready({build:'<script>alert(1)</script>'}));
  assert.equal(await badPending,true,'a malformed build tag does not break a verified connection');
  assert.equal(bad.run('S.oauthServerBuild'),'','and it is not kept');
  assert.doesNotMatch(bad.el('oauthTradingLimits').textContent,/Server build/,'nothing is echoed');
  const silent=harness();
  const silentPending=silent.ctx.connectDerivOAuth(selection);
  silent.last.open(); silent.last.message(ready());
  assert.equal(await silentPending,true);
  assert.equal(silent.run('S.oauthServerBuild'),'','an older backend that reports no build is not invented');
  assert.doesNotMatch(silent.el('oauthTradingLimits').textContent,/Server build/,'and the panel stays quiet');
 }
 // 2. Mismatched or incomplete verification is rejected without adopting data.
 for(const [name,message] of [
  ['another account',ready({account:{accountId:'DEMO2'}})],
  ['another mode',ready({account:{mode:'real'}})],
  ['another currency',ready({account:{currency:'EUR'}})],
  ['a missing balance',ready({account:{balance:undefined}})],
  ['a quoted balance',ready({account:{balance:'100'}})],
  ['a negative balance',ready({account:{balance:-1}})],
  ['missing risk',{...ready(),risk:undefined}],
  ['foreign risk currency',ready({risk:{currency:'EUR'}})],
  ['a malformed limit',ready({risk:{dailyRemaining:'-1'}})],
  ['an unknown blocking state',ready({activeOrder:{state:'accepted',contractId:null}})],
  ['a malformed contract id',ready({activeOrder:{state:'open',contractId:'1e3'}})]
 ]){
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(message);
  assert.equal(await pending,false,name);
  assert.equal(h.run('S.connected'),false,`${name} must not connect`);
  assert.equal(h.run('S.accountId'),'',`${name} must not adopt an account`);
  assert.equal(h.last.closed,true,`${name} closes the unverified socket`);
  assert.equal(h.run('window.__DERIV_OAUTH_TERMINAL_CONNECTED'),false);
 }
 // 3. Invalid selections never open a socket; localhost/preview pages cannot use
 //    the production adapter at all.
 {
  const h=harness();
  for(const bad of [null,{},{accountId:'<script>',mode:'demo',currency:'USD'},{accountId:'DEMO1',mode:'live',currency:'USD'},{accountId:'DEMO1',mode:'demo',currency:'usd'}]){
   assert.equal(await h.ctx.connectDerivOAuth(bad),false,JSON.stringify(bad));
  }
  assert.equal(h.sockets.length,0);
  const offline=harness('http://127.0.0.1:3000');
  assert.equal(await offline.ctx.connectDerivOAuth(selection),false);
  assert.equal(offline.sockets.length,0,'the production terminal socket is never used from a preview origin');
 }
 // 4. Server risk updates replace stale state, including the blocking order.
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);h.last.open();h.last.message(ready());
  assert.equal(await pending,true);
  h.last.message({type:'risk',risk:{...RISK,dailyUsed:'1.5',dailyRemaining:'3.5'},activeOrder:{state:'open',contractId:'4242'}});
  assert.equal(h.run('S.oauthRisk.dailyUsed'),'1.5');
  assert.equal(h.run('S.oauthBlockingOrder.state'),'open');
  assert.match(h.el('oauthTradingLimits').textContent,/USD 1\.5 of routed stake has been bought today/);
  assert.match(h.el('oauthTradingLimits').textContent,/unresolved order is blocking/);
  h.last.message({type:'risk',risk:{...RISK,dailyUsed:'2',dailyRemaining:'3'},activeOrder:null});
  assert.equal(h.run('S.oauthBlockingOrder'),null);
  assert.doesNotMatch(h.el('oauthTradingLimits').textContent,/blocking/);
  assert.equal(h.run('S.connected'),true,'a risk update never changes the verified account');
 }
 // 5. Broker messages on the verified socket reach the terminal market pipeline.
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);h.last.open();h.last.message(ready());
  assert.equal(await pending,true);
  const discovery=h.last.sent.find(message=>message.active_symbols==='brief');
  assert.ok(discovery,'market discovery is requested through the verified socket');
  h.last.message({req_id:discovery.req_id,active_symbols:[{underlying_symbol:'R_75',is_trading_suspended:0,exchange_is_open:1}]});
  const subscription=h.last.sent.find(message=>message.ticks==='R_75'&&message.subscribe===1);
  assert.ok(subscription,'available markets subscribe through the same socket');
  h.last.message({req_id:subscription.req_id,tick:{symbol:'R_75',quote:123.45,pip_size:2,epoch:Math.floor(Date.now()/1000)},subscription:{id:'sub-1'}});
  assert.equal(h.run('S.ticks.R_75.length'),1,'verified socket ticks feed the terminal');
  assert.equal(h.run('S.connected'),true);
 }
 // 6. An unverified close, and an explicit disconnect, clear every account view.
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);h.last.open();h.last.fail();
  assert.equal(await pending,false);
  assert.equal(h.run('S.connected'),false);
  assert.match(h.statuses.at(-1),/closed before the account was verified/);

  const d=harness();
  d.run('initMock()');
  const readyPromise=d.ctx.connectDerivOAuth(selection);d.last.open();d.last.message(ready());
  assert.equal(await readyPromise,true);
  d.run("disconnectDeriv({preserveToken:true})");
  assert.equal(d.run('S.connected'),false);
  assert.equal(d.run('S.oauthRisk'),null);
  assert.equal(d.run('S.connectionMethod'),'');
  assert.equal(d.run('window.__DERIV_OAUTH_TERMINAL_CONNECTED'),false);
  assert.match(d.statuses.at(-1),/Disconnected from the trading terminal/);
  assert.equal(d.last.closed,true);
  assert.equal(d.run('S.balance'),10000,'disconnecting returns to the simulator, not the account balance');
  assert.equal(d.run("S.feed"),'simulation');
  assert.equal(d.run('S.ticks.R_75.length>0'),true,'the simulated feed is preserved for the terminal preview');
 }
 // 7. A server-side risk rejection is reported as such and never forwards a buy.
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);h.last.open();h.last.message(ready());
  assert.equal(await pending,true);
  h.run("S.manualOrder={phase:'proposal',req:77,symbol:'R_75',accountId:'DEMO1',currency:'USD',type:'DIGITOVER',barrier:'5',stake:1,dur:5}");
  h.last.message({req_id:77,error:{code:'RiskLimitExceeded'}});
  assert.equal(h.run('S.manualOrder'),null,'a rejected order does not stay pending');
  const logs=h.el('connectLog').children.map(line=>line.textContent).join('\n');
  assert.match(logs,/server risk limit rejected this order/);
  assert.match(logs,/1\.00 account-currency units/);
  assert.equal(h.last.sent.some(message=>message.buy),false,'no purchase request is sent after a risk rejection');

  h.run("S.manualOrder={phase:'proposal',req:78,symbol:'R_75',accountId:'DEMO1',currency:'USD',type:'DIGITOVER',barrier:'5',stake:1,dur:5}");
  h.last.message({req_id:78,error:{code:'RequestRejected'}});
  const rejected=h.el('connectLog').children.map(line=>line.textContent).join('\n');
  assert.match(rejected,/terminal rejected this request before any purchase was sent/);
  assert.doesNotMatch(rejected,/unclassified broker error/);
 }
 // 8. Switching account mode requires a fresh server-verified account selection.
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);h.last.open();h.last.message(ready());
  assert.equal(await pending,true);
  h.run("switchAccountMode('real')");
  assert.equal(h.run('S.connected'),false);
  assert.equal(h.run('S.isDemo'),false);
  assert.match(h.statuses.at(-1),/Select an active Real account/);
  assert.equal(h.sockets.length,1,'switching mode does not silently reuse the demo account socket');
 }
 // 9. Disconnecting while verification is pending settles the attempt cleanly.
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();
  assert.equal(h.run('window.__DERIV_OAUTH_TERMINAL_CONNECTING'),true);
  h.run("disconnectDeriv({preserveToken:true})");
  assert.equal(await pending,false);
  assert.equal(h.run('window.__DERIV_OAUTH_TERMINAL_CONNECTING'),false);
  assert.equal(h.run('window.__DERIV_OAUTH_TERMINAL_CONNECTED'),false);
  assert.equal(h.run('S.connected'),false);
 }
 // 10. An established connection that drops without the user asking reopens by
 //     itself, at most three times, and never places an order.
 const settle=async()=>{for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve));};
 const drain=async(h,limit)=>{for(const [id,timer] of [...h.timers]){if(timer.ms<=limit){h.timers.delete(id);timer.fn();}}await settle();};
 {
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(ready());assert.equal(await pending,true);
  const proposals=h.sockets.flatMap(socket=>socket.sent).filter(message=>message.proposal||message.buy);
  h.last.fail();await settle();
  assert.equal(h.run('S.connected'),false,'a dropped socket is not treated as connected');
  assert.match(h.statuses.at(-1),/Reconnecting to Demo account DEMO1 automatically — attempt 1 of 3/);
  await drain(h,2000);
  assert.equal(h.sockets.length,2,'the first attempt opens a fresh socket without a click');
  h.last.open();h.last.message(ready());await settle();
  assert.equal(h.run('S.connected'),true);
  assert.equal(h.run("S.accountId"),'DEMO1','the same account is restored');
  assert.match(h.statuses.at(-1),/Reconnected automatically to Demo account DEMO1/);
  assert.equal(h.run('S.auto.running'),false,'recovery never restarts a bot session');
  assert.deepEqual(h.sockets.flatMap(socket=>socket.sent).filter(message=>message.proposal||message.buy),proposals,'recovery places no order');
 }
 {
  // Three failures end the recovery with an instruction instead of a loop.
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(ready());assert.equal(await pending,true);
  h.last.fail();await settle();
  for(const [delay,attempt] of [[2000,1],[5000,2],[10000,3]]){
   await drain(h,delay);
   assert.match(h.statuses.at(-1),new RegExp(`attempt ${attempt} of 3`),`attempt ${attempt} announces itself`);
   h.last.fail();await settle();
  }
  assert.equal(h.sockets.length,4,'exactly three recovery attempts follow the original socket');
  assert.match(h.statuses.at(-1),/could not be restored automatically after 3 attempts/);
  assert.match(h.statuses.at(-1),/sign in again/);
  const afterGiveUp=h.sockets.length;
  await drain(h,60_000);
  assert.equal(h.sockets.length,afterGiveUp,'no further attempt is scheduled once recovery gives up');
 }
 {
  // A deliberate disconnect cancels a pending recovery.
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(ready());assert.equal(await pending,true);
  h.last.fail();await settle();
  h.run("disconnectDeriv({preserveToken:true})");
  await drain(h,2000);
  assert.equal(h.sockets.length,1,'a user disconnect is not undone by the recovery timer');
 }
 {
  // A deliberate reconnect cancels the pending recovery instead of racing it.
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(ready());assert.equal(await pending,true);
  h.last.fail();await settle();
  const manual=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(ready());assert.equal(await manual,true);
  await drain(h,2000);
  assert.equal(h.sockets.length,2,'the manual connection is the only new socket');
  assert.equal(h.run('S.connected'),true);
 }
 {
  // A Real account recovers the same way, and switching away stops recovery.
  const realSelection={accountId:'CR1',mode:'real',currency:'USD'};
  const h=harness();
  const pending=h.ctx.connectDerivOAuth(realSelection);
  h.last.open();h.last.message(ready({account:{accountId:'CR1',mode:'real',currency:'USD'}}));assert.equal(await pending,true);
  h.last.fail();await settle();
  assert.match(h.statuses.at(-1),/Reconnecting to Real account CR1 automatically/);
  h.run("switchAccountMode('demo')");
  await drain(h,2000);
  assert.equal(h.sockets.length,1,'switching account mode cancels the pending recovery');
 }
 // 11. Without a verified terminal the panel keeps its browser-local wording;
 //     disconnecting restores it, so the claim always matches the connection.
 {
  const h=harness();
  h.run('updateConnUI()');
  assert.match(h.el('autoSessionScope').textContent,/directly from this browser/);
  assert.match(h.el('autoSessionScope').textContent,/browser-local/);
  const pending=h.ctx.connectDerivOAuth(selection);
  h.last.open();h.last.message(ready());assert.equal(await pending,true);
  assert.doesNotMatch(h.el('autoSessionScope').textContent,/browser-local/);
  h.run("disconnectDeriv({preserveToken:true})");
  assert.match(h.el('autoSessionScope').textContent,/directly from this browser/,'disconnecting restores the browser-local wording');
 }
 console.log('OAuth terminal browser adapter checks passed (mock socket only)');
})().catch(error=>{console.error(error);process.exitCode=1});
