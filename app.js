/* DerivBot Pro X — 100% FREE for personal use. No paid plans, no paywalls.
   TraderScheme × Expert Analysis × ProCortex combined ×10.
   Live Deriv WebSocket API; production displays real observations only. */
'use strict';
// Production UI accepts Deriv data only. Simulator code remains for isolated tests.
const REAL_DATA_ONLY=true;
// Rewritten by scripts/build-site.sh with this checkout's commit, its date and its
// audit-item count. The page carries the same stamp in its <meta> tag, so a page
// served beside a stale script can be detected instead of trusted.
let BUILD_STAMP='';
// Also rewritten by scripts/build-site.sh: the first 16 hex characters of the
// script with this line blanked out, so the file can name itself instead of only
// naming the commit it was built from. A build from an uncommitted tree carries
// the same commit stamp as a clean one, so the stamp alone cannot tell two
// different files apart; this can.
let BUILD_HASH='';

/* ================= SYMBOLS ================= */
const SYMBOLS = [
  {sym:'R_75', name:'Volatility 75 Index', short:'V75', vol:0.0012, base:1450, pip:2},
  {sym:'R_100', name:'Volatility 100 Index', short:'V100', vol:0.0015, base:1850, pip:2},
  {sym:'R_25', name:'Volatility 25 Index', short:'V25', vol:0.0009, base:2600, pip:2},
  {sym:'R_50', name:'Volatility 50 Index', short:'V50', vol:0.0010, base:320, pip:3},
  {sym:'R_10', name:'Volatility 10 Index', short:'V10', vol:0.0006, base:680, pip:3},
  {sym:'BOOM1000', name:'Boom 1000 Index', short:'B1000', vol:0.0018, base:12500, pip:2, spike:0.004},
  {sym:'CRASH500', name:'Crash 500 Index', short:'C500', vol:0.0018, base:9800, pip:2, spike:-0.004},
  {sym:'BOOM300N', name:'Boom 300 Index', short:'B300', vol:0.0016, base:2400, pip:2, spike:0.005},
  {sym:'CRASH300N', name:'Crash 300 Index', short:'C300', vol:0.0016, base:2200, pip:2, spike:-0.005},
  {sym:'JD100', name:'Jump 100 Index', short:'J100', vol:0.0014, base:14500, pip:2},
  {sym:'STPRNG', name:'Step Index', short:'STEP', vol:0.0008, base:5200, pip:2},
  {sym:'RDBULL', name:'Bull Market Index', short:'BULL', vol:0.0011, base:2100, pip:2},
  {sym:'RDBEAR', name:'Bear Market Index', short:'BEAR', vol:0.0011, base:1900, pip:2},
  {sym:'1HZ75V', name:'Volatility 75 (1s) Index', short:'V75-1s', vol:0.0012, base:1450, pip:2},
  {sym:'1HZ100V', name:'Volatility 100 (1s) Index', short:'V100-1s', vol:0.0015, base:1850, pip:2},
];
const BASE_SYMBOL_COUNT=SYMBOLS.length;
const symByCode = c => SYMBOLS.find(s=>s.sym===c) || SYMBOLS[0];

/* ================= STATE ================= */
function readLocalValue(key){ try{return localStorage.getItem(key);}catch(e){return null;} }
function readLocalJSON(key,fallback){ try{ const value=localStorage.getItem(key); return value?JSON.parse(value):fallback; }catch(e){ return fallback; } }
// Damaged account tracking must not silently erase the duplicate-order warning.
function readAccountState(){
  try{
    const rawOrder=localStorage.getItem('dbx_uncertain_order');
    const rawContracts=localStorage.getItem('dbx_account_contracts');
    const order=rawOrder?JSON.parse(rawOrder):null;
    const contracts=rawContracts?JSON.parse(rawContracts):[];
    const validText=v=>typeof v==='string' && v.length>0 && v.length<=200;
    const validOrder=o=>o && typeof o==='object' && !Array.isArray(o) && validText(o.accountId) && validText(o.symbol) && validText(o.type) && validText(o.currency) && typeof o.stake==='number' && Number.isFinite(o.stake) && o.stake>0 && Number.isFinite(o.createdAt);
    const validContract=c=>c && typeof c==='object' && !Array.isArray(c) && safeContractId(c.id) && validText(c.accountId) && validText(c.symbol) && validText(c.type) && validText(c.currency) && typeof c.stake==='number' && Number.isFinite(c.stake) && c.stake>0 && Number.isFinite(c.createdAt) && (c.status==='OPEN' || (c.status==='SETTLED' && typeof c.profit==='number' && Number.isFinite(c.profit)));
    if ((order!==null && !validOrder(order)) || !Array.isArray(contracts) || contracts.some(c=>!validContract(c)) || new Set(contracts.map(c=>JSON.stringify([c.accountId,Number(c.id)]))).size!==contracts.length) throw Error('invalid account tracking');
    return {order,contracts};
  }catch(e){ return {order:{trackingDamaged:true},contracts:[]}; }
}
const DEFAULT_RISK_SETTINGS=Object.freeze({dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0});
function validRiskSettings(r){
  return !!r && Number.isFinite(r.dailyLoss) && r.dailyLoss>0 && Number.isFinite(r.maxStakePct) && r.maxStakePct>0 && r.maxStakePct<=100 && Number.isInteger(r.maxLossStreak) && r.maxLossStreak>0 && Number.isFinite(r.timer) && r.timer>=0;
}
function canonicalRiskSettings(value){
  if(!value || typeof value!=='object' || Array.isArray(value)) return null;
  const risk={dailyLoss:value.dailyLoss,maxStakePct:value.maxStakePct,maxLossStreak:value.maxLossStreak,timer:value.timer};
  return validRiskSettings(risk)?risk:null;
}
function sameRiskSettings(a,b){
  return validRiskSettings(a) && validRiskSettings(b) && ['dailyLoss','maxStakePct','maxLossStreak','timer'].every(key=>a[key]===b[key]);
}
function readStoredRiskSettings(){
  try{
    const raw=localStorage.getItem('dbx_risk');
    if(raw===null) return {ok:true,risk:{...DEFAULT_RISK_SETTINGS}};
    const risk=canonicalRiskSettings(JSON.parse(raw));
    return risk?{ok:true,risk}:{ok:false,risk:{}};
  }catch(e){return {ok:false,risk:{}};}
}
function readRisk(){
  const saved=readStoredRiskSettings();
  return saved.ok?saved.risk:{};
}
function readArray(key){ const value=readLocalJSON(key,[]); return Array.isArray(value)?value:[]; }
function readJournal(){
  return readArray('dbx_journal').filter(j=>j && typeof j==='object' && !Array.isArray(j) && ['stake','entry','exit','profit'].every(k=>typeof j[k]==='number' && Number.isFinite(j[k]))).slice(0,200);
}
const savedAccountState=readAccountState();
const S = {
  connected:false, ws:null, token:'', connectionMethod:'', oauthAccount:null, oauthRisk:null, oauthBlockingOrder:null, oauthServerBuild:'', appId:'1089', balance:10000, currency:'USD', isDemo:true, accountName:'Demo',
  selected:'R_75', tf:60, chartType:'candles',
  ticks:{}, tickCounts:{}, tickTimes:{}, tickEpochs:{}, tickEpochPresent:{}, precisionKnown:{}, activeMarkets:null, marketRequest:null, tickRequests:{}, tickSubscriptions:new Map(), tickCorrelationWarned:false, tickDiagnostics:null, candles:{}, history:{}, feed:'simulation', feedGeneration:0, simulationState:null, // per symbol arrays
  openContracts:[], journal: readJournal(),
  bots: readLocalJSON('dbx_bots',null),
  builderBlocks:[],
  auto:{running:false, strategy:'over_under', symbol:'R_75', stake:1, tp:10, sl:10, conf:55, recovery:'martingale', trades:0, wins:0, losses:0, pnl:0, curStake:1, lossStreak:0, log:[]},
  aiLog: readLocalJSON('dbx_ai',[]),
  risk: readRisk(),
  simDaily:readLocalJSON('dbx_sim_daily',null),
  alerts:[], tickCount:0, startTime:Date.now(), equity:[10000],
  lastProposal:null, manualOrder:null, orderSeq:10000, accountId:'', balanceReceivedAt:null, balanceRevision:0, balanceRequest:null, balanceStream:null, balanceSeen:new Set(), balanceStatus:'not requested', balanceDiagnostic:'',
  monitor:{running:false,sessionId:0,pending:null,observation:null,records:[],lastTick:-1,status:'Not monitoring.'},
  uncertainOrder:savedAccountState.order, accountContracts:savedAccountState.contracts, portfolioRequest:null, accountPortfolio:null, portfolioStatus:'not requested', portfolioDiagnostic:'', statementRequest:null, statementTimeout:null, accountStatement:null, statementPages:null, tradeHistoryScan:null, statementStatus:'not requested', statementDiagnostic:'', recoveryRequests:{}, recoverySeen:new Set(), recoveryStatus:'Not checked.', copyResults:{},
};
const $ = id => document.getElementById(id);
// Dynamic visual magnitudes map to stylesheet classes instead of inline styles.
function percentClass(value){
  const numeric=Number(value);
  const percent=Number.isFinite(numeric)?Math.max(0,Math.min(100,numeric)):0;
  return `percent-${Math.round(percent)}`;
}
function pnlClass(value){ return Number(value)>=0?'value-positive':'value-negative'; }
// Declarative data attributes replace executable inline event-handler attributes.
// The parser below accepts only these named UI actions and a small literal grammar;
// it never evaluates arbitrary source text.
const CSP_ACTION_DATA_KEYS=new Set(['sym']);
const CSP_ACTION_NAMES=new Set([
  'acknowledgeUncertainOrder','addBlock','aiPredict','allowOneDollarStake','approveLiveTradeConfirmation','armDemoAutoStart','autoTraderMarketChanged','buyContract','cancelLiveTradeConfirmation','cancelReadOnlyQuoteComparison','changeChartType','changeTF','checkContractAvailability','clearAlerts','clearAutoBrokerEvents','clearMarketSearch','copySessionReport','fitAutoSettingsToAccount','applyTradingSettings','clearAutoLog','clearBuilder','clearDigitRecorder','clearManualQuoteHistory','clearQuoteMonitor','connectDeriv','deleteWorkspaceBot','disarmDemoAutoStart','disconnectDeriv','dismissStartGuide','editWorkspaceBot','enterDemoMode','exportAllAutoContractHistory','exportAllDerivTradeHistory','exportAutoSessionContracts','exportBotSettings','exportCurrentAutoContractHistory','exportDigitRecorder','exportDigitWorkspace','exportLocalAutoHistory','exportQuoteMonitor','exportTradeStatementPage','fetchPortfolio','fetchStatement','importBotSettings','installBot','invalidatePairQuote','listLocalAutoSessions','loadAllDerivTradeHistory','loadTradeHistoryDate','loginWithToken','moveTradeHistoryResults','pageStatement','prepareBotWorkspace','prepareObservedBarrier','prepareObservedQuote','probeRejectedDemoQuote','refreshAccountBalance','refreshSavedBots','refreshTrackedContracts','removeBlock','renderAutoVisualScanner','renderBotObservedConditions','renderBotWorkspace','renderBuilder','renderDigitWorkspace','renderLocalAutoHistory','renderSignals','renderWatchlist','requestManualQuotePreview','requestPairQuotes','resetAutoStats','retryMarketDiscovery','runBot','runBuilderBot','saveBuilderBot','saveRisk','saveWorkspaceBot','scanSignals','selectSymbol','showView','startDigitRecorder','startQuoteMonitor','startReadOnlyQuoteComparison','startDerivOAuth','stopAllDerivTradeHistory','stopDigitRecorder','stopQuoteMonitor','switchAccountMode','toggleAlerts','toggleAutoTrader','topConnectAction','updateProposal','updateTabReconnect'
]);
function splitCspActionParts(source,separator){
  const parts=[];let start=0,quote='',escaped=false,depth=0;
  for(let i=0;i<source.length;i++){
    const ch=source[i];
    if(quote){if(escaped){escaped=false;continue;}if(ch==='\\'){escaped=true;continue;}if(ch===quote)quote='';continue;}
    if(ch==='\''||ch==='"'){quote=ch;continue;}
    if(ch==='('){depth++;continue;}
    if(ch===')'){if(--depth<0)throw new Error('unbalanced action');continue;}
    if(ch===separator&&depth===0){parts.push(source.slice(start,i).trim());start=i+1;}
  }
  if(quote||depth!==0||escaped)throw new Error('malformed action');
  parts.push(source.slice(start).trim());return parts;
}
function parseCspStringLiteral(token){
  const quote=token[0];if(token.length<2||(quote!=='\''&&quote!=='"')||token.at(-1)!==quote)throw new Error('invalid string');
  let result='';
  for(let i=1;i<token.length-1;i++){
    const ch=token[i];if(ch===quote)throw new Error('unescaped quote');if(ch!== '\\'){result+=ch;continue;}
    const next=token[++i];if(next===undefined)throw new Error('invalid escape');
    const escapes={"\\":"\\","'":"'",'"':'"',n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v',0:'\0'};
    if(Object.prototype.hasOwnProperty.call(escapes,next)){result+=escapes[next];continue;}
    if(next==='x'||next==='u'){
      const length=next==='x'?2:4,hex=token.slice(i+1,i+1+length);
      if(!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(hex))throw new Error('invalid unicode escape');
      result+=String.fromCharCode(parseInt(hex,16));i+=length;continue;
    }
    throw new Error('unsupported escape');
  }
  return result;
}
function parseCspActionArgument(token,element){
  if(token==='this')return element;
  if(token==='this.value')return element.value;
  if(token==='this.checked')return Boolean(element.checked);
  const dataset=token.match(/^this\.dataset\.([A-Za-z][A-Za-z0-9_]*)$/);
  if(dataset && CSP_ACTION_DATA_KEYS.has(dataset[1]))return element.dataset?.[dataset[1]]??'';
  if(token==='true')return true;if(token==='false')return false;if(token==='null')return null;
  if(/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)){const value=Number(token);if(Number.isFinite(value))return value;}
  if(token[0]==='\''||token[0]==='"')return parseCspStringLiteral(token);
  throw new Error('unsupported argument');
}
function dispatchCspAction(source,element,event){
  if(typeof source!=='string'||source.length>4096||!element)return false;
  try{
    const statements=splitCspActionParts(source,';');
    if(!statements.length||statements.length>8||statements.some(statement=>!statement))return false;
    const calls=statements.map(statement=>{
      const match=statement.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*\((.*)\)$/s);
      if(!match||!CSP_ACTION_NAMES.has(match[1]))throw new Error('unknown action');
      const name=match[1],action=window[name];if(typeof action!=='function')throw new Error('unavailable action');
      const raw=match[2].trim(),args=raw?splitCspActionParts(raw,',').map(part=>parseCspActionArgument(part,element)):[];
      if(args.length>8)throw new Error('too many arguments');
      return {action,args};
    });
    for(const call of calls)call.action.apply(element,call.args);
    return true;
  }catch(error){console.error('Ignored invalid declarative UI action.');return false;}
}
function closestCspActionElement(event,attribute){
  const target=event.target?.nodeType===1?event.target:event.target?.parentElement;
  return target?.closest?.(`[${attribute}]`)||null;
}
function installCspActionHandlers(){
  for(const [type,attribute] of [['click','data-csp-click'],['change','data-csp-change'],['input','data-csp-input']]){
    document.addEventListener(type,event=>{const element=closestCspActionElement(event,attribute);if(element)dispatchCspAction(element.getAttribute(attribute),element,event);});
  }
  document.addEventListener('click',event=>{
    const element=closestCspActionElement(event,'data-csp-toggle-parent');if(!element)return;
    const name=element.getAttribute('data-csp-toggle-parent');
    if(/^[A-Za-z_-][A-Za-z0-9_-]{0,63}$/.test(name||''))element.parentElement?.classList.toggle(name);
  });
  $('tradeConfirmDialog')?.addEventListener?.('cancel',event=>{event.preventDefault();cancelLiveTradeConfirmation();});
}
// app.js is loaded after the static document, so these listeners can be attached now.
installCspActionHandlers();
const DERIV_STATEMENT_LIMIT=100, DERIV_STATEMENT_MAX_OFFSET=1_000_000;
const TRADE_HISTORY_BATCH_PAGES=100, TRADE_HISTORY_MAX_PAGES=1000, TRADE_HISTORY_PAGE_DELAY_MS=250, TRADE_HISTORY_DISPLAY_PAGE_SIZE=100;
const fmt = (n,d=2)=> Number(n||0).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtPrice = (n,pip=2)=> Number(n||0).toLocaleString('en-US',{minimumFractionDigits:pip,maximumFractionDigits:pip});
// Do not round account quotes or balances to cents; preserve the parsed number.
function fmtAccountAmount(value){
  if(value===null || value===undefined || (typeof value==='string' && !value.trim())) return '—';
  const n=Number(value); if(!Number.isFinite(n)) return '—';
  if(Math.abs(n)<1e21 && Number(n.toFixed(2))===n) return fmt(n);
  const text=String(n), match=text.match(/^(-?)(\d)(?:\.(\d+))?e-(\d+)$/);
  if(match && Number(match[4])<=20) return match[1]+'0.'+'0'.repeat(Number(match[4])-1)+match[2]+(match[3]||'');
  return text;
}
// Calculated aggregates use floating point; display them as approximate, not exact broker amounts.
function fmtApproxAmount(value){ return Number.isFinite(value)?fmtAccountAmount(Number(value.toPrecision(12))):'—'; }
// A computed amount is money: two decimals, rounded, never the float the
// arithmetic produced. A quote worth 0.09 was printed as 0.09000000000000008.
function fmtCents(value){ const n=Number(value); if(!Number.isFinite(n)) return '—'; return fmtAccountAmount(Math.round(n*100)/100); }
// One signed amount for every session P/L line: currency first, sign on the number.
// A gain read "+USD 0.50" and a loss "USD -1.00" in the same sentence, and an
// average gain read "USD 0.50" with no sign at all; the sign now always sits with
// the number, which is the form the rest of the interface already uses for losses.
function signedPnl(value,currency,format=fmtApproxAmount){
  const n=Number(value); if(!Number.isFinite(n)) return '—';
  return `${currency} ${n>0?'+':n<0?'-':''}${format(Math.abs(n))}`;
}
// Percentages of a balance are approximate comparisons, so one decimal is the
// honest precision. Without this, 1 of 5.29 prints as 18.90359168241966%.
function fmtPercent(value){ return Number.isFinite(value)?String(Number(value.toFixed(1))):'—'; }
// A sentence that prints a gap and the two rates it was measured between has to
// add up. Rounded apart, 71.94% and 63.87% print as 71.9% and 63.9% — eight points —
// while their exact gap of 8.07 prints as "8.1", and the reader who subtracts the
// two numbers in front of them gets a different answer (audit 188). Take the gap
// from the printed rates: it is the only value the reader can check.
function fmtPointsBetween(highPercent,lowPercent){
  const high=Number(highPercent), low=Number(lowPercent);
  if(!Number.isFinite(high) || !Number.isFinite(low)) return '—';
  return fmtPercent(Number(high.toFixed(1))-Number(low.toFixed(1)));
}
// Times shown to the user are browser time, the same clock the log and the report
// use. Raw ISO stamps are for exports, whose column headers say UTC.
function browserStamp(milliseconds){
  // null is a missing time, not midnight on 1 January 1970: Number(null) is 0.
  if(milliseconds===null || milliseconds===undefined || milliseconds==='') return 'Time unavailable';
  const ms=Number(milliseconds);
  return Number.isFinite(ms) && ms>=0 && ms<=8640000000000000?new Date(ms).toLocaleString():'Time unavailable';
}
// A count and its noun: one of anything is singular. "1 moves" is the shape a
// count pasted into a fixed label leaves behind.
function countLabel(count,singular,plural){
  const n=Number(count);
  if(!Number.isFinite(n)) return singular;
  return `${n} ${n===1?singular:plural||singular+'s'}`;
}
// Relative rounding allowance scales with the operands, never a fixed currency amount.
function amountTolerance(...values){ return Number.EPSILON*8*Math.max(Number.MIN_VALUE,...values.map(Math.abs)); }
// One rule for which decimal place a market is read and shown at: the precision
// the broker verified, falling back to the table only before verification. A
// readout at the table's two places showed a different last digit from the one
// the bot traded, so the number on screen was not the number behind the trade.
const displayPips = sym => {
  const known=S.precisionKnown?.[sym];
  return Number.isInteger(known) && known>=0 && known<=8 ? known : symByCode(sym).pip;
};
const displayMarketPrice = (n,sym)=> S.feed==='deriv' && S.precisionKnown[sym]===undefined ? String(n) : fmtPrice(n,displayPips(sym));
// The digit a market prices is the last decimal place the broker quotes, not the
// place this app's table once assumed. Reading a 4-decimal market at 2 places can
// make every tick end in the same digit: uniform digits then look like a
// 100%-supported match and a 0%-supported over, because the digit never moved.
// The verified pip_size wins whenever it is known; the table is the fallback for
// markets whose precision has not been verified yet.
const lastDigit = (p, sym=S.selected) => Math.abs(Math.round(Number(p) * 10 ** displayPips(sym))) % 10;
const rand = (a,b)=> a+Math.random()*(b-a);
let _toastTimer=null,_toastConnectionClaim=false;
function toast(msg,options={}){ const t=$('toast'); if(!t) return; clearTimeout(_toastTimer); t.textContent=msg; t.classList.add('show'); _toastConnectionClaim=options.connection===true; _toastTimer=setTimeout(()=>{ t.classList.remove('show'); _toastConnectionClaim=false; },3200); }
// A toast that announced a live connection must not outlive it: a socket that
// drops inside the three-second window used to leave "Connected to Deriv — USD
// 8,443.23 (Demo)" on screen above a page that reads DISCONNECTED.
function withdrawConnectionToast(replacement){
  if(!_toastConnectionClaim) return;
  const t=$('toast'); _toastConnectionClaim=false; clearTimeout(_toastTimer); if(!t) return;
  t.textContent=replacement; t.classList.add('show');
  _toastTimer=setTimeout(()=>t.classList.remove('show'),3200);
}
function logConn(msg){
  const el=$('connectLog'); if(!el) return;
  const line=document.createElement('div'); line.textContent=`${new Date().toLocaleTimeString()} — ${msg}`; el.appendChild(line);
  // Keep the newest 200 lines; a multi-hour bot session otherwise grows this list forever.
  while(el.children && el.children.length>200) el.removeChild(el.children[0]);
}

/* ================= MOCK FEED (works with zero setup) ================= */
function initMock(){
  SYMBOLS.forEach(s=>{
    if(S.ticks[s.sym]) return;
    let price = s.base;
    S.ticks[s.sym]=[]; S.candles[s.sym]=[];
    for(let i=0;i<600;i++){ price = nextPrice(s,price); S.ticks[s.sym].push(price); }
    buildCandles(s.sym, 60);
  });
}
function nextPrice(s, prev){
  let drift = rand(-1,1)*s.vol;
  if(s.spike && Math.random()<0.008) drift += s.spike*rand(2,5);
  // mean reversion to keep prices sane
  drift += (s.base - prev)/s.base * 0.002;
  return Math.max(prev*(1+drift), 0.0001);
}
function buildCandles(sym, tf){
  const ticks = S.ticks[sym]||[]; const out=[]; const per = tf===60?10: tf===300?30: tf===900?60: tf===3600?120:300;
  for(let i=0;i<ticks.length;i+=per){
    const slice=ticks.slice(i,i+per); if(!slice.length) continue;
    out.push({o:slice[0],h:Math.max(...slice),l:Math.min(...slice),c:slice[slice.length-1]});
  }
  S.candles[sym]=out;
}
function mockTick(){
  if(S.feed!=='simulation') return;
  SYMBOLS.forEach(s=>{
    const arr=S.ticks[s.sym]; const prev=arr[arr.length-1];
    const p=nextPrice(s,prev); arr.push(p); if(arr.length>1500) arr.shift();
    S.tickCount++; S.tickCounts[s.sym]=(S.tickCounts[s.sym]||0)+1;
    resolveAI(s.sym,p);
    // update last candle
    const c=S.candles[s.sym]; if(c.length){ const last=c[c.length-1]; last.c=p; last.h=Math.max(last.h,p); last.l=Math.min(last.l,p); }
    if(Math.random()<0.08) buildCandles(s.sym,S.tf);
  });
  onTick(S.selected);
}

// Keep simulated and Deriv observations in separate buffers. A missing live tick
// stays missing; never substitute synthetic data into a connected view.
function activateLiveFeed(ws){
  clearRejectedDemoDurations();
  clearRejectedDemoQuote();
  clearContractAvailability('Connection changed. Run a new check.');
  if(S.feed!=='deriv'){
    expirePendingPredictions('Feed changed');
    S.simulationState={ticks:S.ticks,candles:S.candles,tickCounts:S.tickCounts,tickCount:S.tickCount,balance:S.balance,currency:S.currency,equity:S.equity,precisions:SYMBOLS.map(s=>s.pip)};
    S.ticks={}; S.candles={}; S.tickCounts={}; S.tickTimes={}; S.tickEpochs={}; S.tickEpochPresent={}; S.precisionKnown={}; S.tickCount=0;
    SYMBOLS.forEach(s=>{ S.ticks[s.sym]=[]; S.candles[s.sym]=[]; });
    S.feed='deriv'; S.feedGeneration++;
  }
  updateFeedUI();
  if(REAL_DATA_ONLY){
    S.activeMarkets=null; S.tickRequests={}; S.tickSubscriptions=new Map(); S.tickCorrelationWarned=false; S.tickDiagnostics=newTickDiagnostics();
    requestMarketDiscovery(ws);
  }else SYMBOLS.forEach(s=>{ try{ws.send(JSON.stringify({ticks:s.sym,subscribe:1}));}catch(e){ logConn(`Unable to subscribe to ${s.sym}.`); } });
}
function restoreSimulationFeed(){
  clearRejectedDemoDurations();
  if(S.feed!=='deriv') return;
  withdrawConnectionToast('Deriv connection closed — the terminal is disconnected.');
  expirePendingPredictions('Feed changed');
  const saved=S.simulationState;
  S.ticks=saved.ticks; S.candles=saved.candles; S.tickCounts=saved.tickCounts;
  S.tickCount=saved.tickCount; S.balance=saved.balance; S.currency=saved.currency; S.equity=saved.equity;
  SYMBOLS.splice(BASE_SYMBOL_COUNT);
  SYMBOLS.forEach((s,i)=>{s.pip=saved.precisions[i];});
  if(!SYMBOLS.some(s=>s.sym===S.selected)) S.selected=SYMBOLS[0].sym;
  S.simulationState=null; S.feed='simulation'; S.feedGeneration++; S.activeMarkets=null; S.marketRequest=null; S.tickRequests={}; S.tickSubscriptions=new Map(); S.tickCorrelationWarned=false; S.tickDiagnostics=null; renderTickDiagnostics();
  if($('marketDiscoveryStatus')) $('marketDiscoveryStatus').textContent='Connect to Deriv to load the market list.';
  if($('retryDiscoveryBtn')) $('retryDiscoveryBtn').hidden=true;
  if(REAL_DATA_ONLY) renderMarketSelectors();
  updateFeedUI();
}
function marketDiscoveryFailed(message){
  S.marketRequest=null; S.activeMarkets=[]; renderMarketSelectors();
  if($('marketDiscoveryStatus')) $('marketDiscoveryStatus').textContent=message+' Account orders remain blocked; retry or check Deriv.';
  if($('retryDiscoveryBtn')) $('retryDiscoveryBtn').hidden=false;
  if($('feedStatus')) $('feedStatus').textContent='DATA: MARKET DISCOVERY UNAVAILABLE';
  logConn(message+' Retry market discovery or check Deriv.');
}
function requestMarketDiscovery(ws){
  const req=++S.orderSeq; S.marketRequest=req;
  if($('marketDiscoveryStatus')) $('marketDiscoveryStatus').textContent='Requesting market list; availability is not yet verified.';
  if($('retryDiscoveryBtn')) $('retryDiscoveryBtn').hidden=true;
  try{ws.send(JSON.stringify({active_symbols:'brief',req_id:req}));}
  catch(e){marketDiscoveryFailed('Could not request the market list.');return;}
  setTimeout(()=>{if(S.ws===ws && S.feed==='deriv' && S.marketRequest===req) marketDiscoveryFailed('Market list request timed out.');},15000);
}
function retryMarketDiscovery(){
  const ws=S.ws;
  if(!S.connected || S.feed!=='deriv' || !ws || ws.readyState!==1) return toast('Connect to Deriv before retrying market discovery.');
  if(S.marketRequest!==null) return toast('Market discovery is already in progress.');
  if(Array.isArray(S.activeMarkets) && S.activeMarkets.length) return toast('Market list already loaded. Reconnect to request a fresh list.');
  if(S.auto.running || S.monitor.running || S.manualOrder || readDemoAutoStart()) return toast('Stop the bot and monitor, cancel auto-start and finish any pending order before retrying.');
  requestMarketDiscovery(ws);
}
// Offer active Deriv symbols. Additional markets subscribe on selection.
function renderMarketSelectors(){
  const supported=S.feed==='deriv' && Array.isArray(S.activeMarkets)?SYMBOLS.filter(s=>S.activeMarkets.includes(s.sym)):SYMBOLS;
  const options='<option value="" disabled>Select an available market</option>'+supported.map(s=>`<option value="${htmlEscape(s.sym)}">${htmlEscape(s.name)} (${htmlEscape(s.sym)})</option>`).join('');
  for(const id of ['symbolSelect','builderSymbol','autoSymbol']){
    const el=$(id); if(!el) continue;
    const old=id==='symbolSelect'?S.selected:el.value;
    el.innerHTML=options;
    el.value=supported.some(s=>s.sym===old)?old:'';
    if(old && !el.value && S.feed==='deriv' && Array.isArray(S.activeMarkets)){
      if(id==='autoSymbol') setAutoRunStatus('Market unavailable. Choose an available market before starting or arming.');
      if(id==='builderSymbol' && $('builderSaveStatus')) $('builderSaveStatus').textContent='Market unavailable. Choose an available market before saving or reviewing.';
    }
  }
}
function subscribeLiveSymbol(sym){
  if(!REAL_DATA_ONLY || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || !Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(sym)) return false;
  if(Object.values(S.tickRequests).includes(sym)) return true;
  const req=++S.orderSeq; S.tickRequests[req]=sym;
  try{ S.ws.send(JSON.stringify({ticks:sym,subscribe:1,req_id:req})); return true; }
  catch(e){ delete S.tickRequests[req]; logConn(`Unable to subscribe to ${sym}.`); return false; }
}
// An explicitly closed, suspended or contradictory market entry must not be
// upgraded to available by another duplicate row. Missing flags remain unknown.
function availableMarketCodes(rows){
  const states=new Map();
  const validCode=code=>typeof code==='string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code) && !Object.hasOwn(Object.prototype,code);
  for(const row of rows){
    if(!row || typeof row!=='object' || Array.isArray(row)) continue;
    const names=[row.underlying_symbol,row.symbol].filter(validCode);
    if(!names.length) continue;
    const badAlias=(row.underlying_symbol!==undefined && !validCode(row.underlying_symbol)) || (row.symbol!==undefined && !validCode(row.symbol)) || (names.length===2 && names[0]!==names[1]);
    const suspended=row.is_trading_suspended, open=row.exchange_is_open;
    const invalidSuspended=suspended!==undefined && ![0,1,true,false].includes(suspended);
    const invalidOpen=open!==undefined && ![0,1,true,false].includes(open);
    const blocked=badAlias || invalidSuspended || invalidOpen || suspended===1 || suspended===true || open===0 || open===false;
    for(const code of new Set(names)) states.set(code,!!states.get(code) || blocked);
  }
  return new Set([...states].filter(([,blocked])=>!blocked).map(([code])=>code));
}
function handleMarketDiscovery(d,ws){
  if(!REAL_DATA_ONLY || ws!==S.ws || S.feed!=='deriv') return false;
  if(S.marketRequest!==null && d.req_id===S.marketRequest){
    S.marketRequest=null;
    if(d.error || !Array.isArray(d.active_symbols)){
      marketDiscoveryFailed('Unable to verify the market list.');
      return true;
    }
    // Current and legacy field names are supported; missing status is not proof of tradability.
    const available=availableMarketCodes(d.active_symbols);
    // Avoid interpolating untrusted display names in existing HTML templates.
    for(const sym of available){
      if(!SYMBOLS.some(s=>s.sym===sym)){
        SYMBOLS.push({sym,name:sym,short:sym,pip:2,liveOnly:true});
        S.ticks[sym]=[]; S.candles[sym]=[];
      }
    }
    S.activeMarkets=SYMBOLS.filter(s=>available.has(s.sym)).map(s=>s.sym);
    renderMarketSelectors();
    if(!S.activeMarkets.length){ marketDiscoveryFailed('No usable markets were found in the response.'); return true; }
    if($('marketDiscoveryStatus')) $('marketDiscoveryStatus').textContent=`${S.activeMarkets.length} markets listed. Status can change; a listing does not guarantee a quote.`;
    // Bound initial subscription load; all other symbols are available on demand.
    S.activeMarkets.filter(sym=>SYMBOLS.find(s=>s.sym===sym && !s.liveOnly)).forEach(sym=>subscribeLiveSymbol(sym));
    subscribeLiveSymbol(S.selected);
    renderMarketSelectors();
    prepareDemoAutoStartMarket();
    logConn(`Deriv listed ${S.activeMarkets.length} markets without an explicit closed or suspended status. Contract availability still requires a broker quote; additional markets load ticks when selected.`);
    return true;
  }
  const symbol=S.tickRequests[d.req_id];
  if(symbol && d.error){
    delete S.tickRequests[d.req_id]; S.tickSubscriptions.delete(symbol); S.activeMarkets=S.activeMarkets.filter(s=>s!==symbol);
    if(digitRecorder.running && digitRecorder.symbol===symbol) stopDigitRecorder('Market subscription failed; recording ended.');
    if(S.monitor.running && S.monitor.symbol===symbol) stopQuoteMonitor('Market subscription failed; observation incomplete.');
    if(S.manualOrder && ['proposal','confirm','balance','locking'].includes(S.manualOrder.phase) && S.manualOrder.symbol===symbol) failManualOrder('Market subscription failed; no purchase sent.');
    if(S.auto.running && S.auto.mode==='account' && botTracksMarket(symbol)){ autoLog(`Market ${symbol} is unavailable; stopping the bot.`, 'warn'); stopAutoTrader(`Market ${symbol} is unavailable.`); }
    recordAutoScanReset(symbol,'subscription');
    S.ticks[symbol]=[]; S.candles[symbol]=[]; delete S.precisionKnown[symbol]; delete S.tickTimes[symbol]; delete S.tickEpochs[symbol]; delete S.tickEpochPresent[symbol];
    renderMarketSelectors(); updatePriceChip(); renderDigitWorkspace();
    logConn(`Deriv rejected the ${symbol} tick subscription. That market is unavailable in this session.`);
    return true;
  }
  return false;
}
// Aggregate categories only; no account IDs, request IDs, subscription IDs, URLs or token data.
function newTickDiagnostics(){ return {correlated:0,unrequested:0,request:0,echo:0,subscription:0,missing:0,invalidQuote:0,invalidTimestamp:0,outOfOrder:0}; }
function countTickDiagnostic(category){
  const counts=S.tickDiagnostics;
  if(counts && Object.hasOwn(counts,category)) counts[category]=Math.min(1000000,counts[category]+1);
}
function renderTickDiagnostics(){
  const out=$('tickDiagnostics'); if(!out) return;
  const c=S.tickDiagnostics;
  if(!S.connected || S.feed!=='deriv' || !c){out.textContent='Connect to Deriv to see tick diagnostics for this connection.'; return;}
  const n=value=>value>=1000000?'1,000,000+':String(value);
  out.textContent=`This connection · correlated messages (before quote checks): ${n(c.correlated)}. Ignored: unrequested market ${n(c.unrequested)}, request mismatch ${n(c.request)}, echo mismatch ${n(c.echo)}, invalid or conflicting subscription ${n(c.subscription)}, missing correlation ${n(c.missing)}, invalid quote or precision ${n(c.invalidQuote)}, invalid broker timestamp ${n(c.invalidTimestamp)}, older broker timestamp ${n(c.outOfOrder)}. Counts reset on reconnect; they do not prove feed completeness. No account or subscription IDs are shown.`;
}
// Bind tick responses to a request sent on this socket; never use a conflicting
// request, symbol, echo or subscription ID as a market observation.
function handleTickMessage(d,ws){
  if(ws!==S.ws || !d.tick) return;
  if(!REAL_DATA_ONLY){receiveDerivTick(d.tick,ws); return;}
  const sym=d.tick.symbol, reqProvided=d.req_id!==undefined && d.req_id!==null;
  const requested=typeof sym==='string' && Object.values(S.tickRequests).includes(sym);
  const reqMatches=reqProvided && Number.isSafeInteger(d.req_id) && S.tickRequests[d.req_id]===sym;
  const echoValid=!d.echo_req || d.echo_req.ticks===undefined || d.echo_req.ticks===sym;
  const subPresent=d.subscription!==undefined && d.subscription!==null;
  const sub=subPresent && d.subscription && typeof d.subscription.id==='string' && d.subscription.id.length>0 && d.subscription.id.length<=256?d.subscription.id:null;
  const existing=S.tickSubscriptions.get(sym);
  const subConflict=sub && (existing && existing!==sub || [...S.tickSubscriptions].some(([other,id])=>other!==sym && id===sub));
  const knownSubscription=sub && existing===sub;
  const rejected=!requested?'unrequested':!echoValid?'echo':reqProvided && !reqMatches?'request':(subPresent && !sub) || subConflict?'subscription':!reqMatches && !knownSubscription?'missing':null;
  if(rejected){
    countTickDiagnostic(rejected);
    if(!S.tickCorrelationWarned){S.tickCorrelationWarned=true; logConn('Ignored an uncorrelated tick response. If market data does not arrive, reconnect and check Deriv.');}
    return;
  }
  countTickDiagnostic('correlated');
  if(sub && !existing) S.tickSubscriptions.set(sym,sub);
  receiveDerivTick(d.tick,ws);
}
function updateFeedUI(){
  stopDigitRecorder('Feed changed or disconnected; recording ended.');
  invalidatePairQuote('Feed changed; request new quotes.');
  invalidateManualQuotePreview('Connection changed; request another quote.');
  clearManualQuoteHistory();
  refreshObservedTradeCurrent();
  if($('feedStatus')) $('feedStatus').textContent=S.feed==='deriv'?'DATA: DERIV LIVE (awaiting subscribed ticks)':(REAL_DATA_ONLY?'DATA: DISCONNECTED':'DATA: SIMULATED');
  if($('priceChip')) $('priceChip').textContent='Waiting for price…';
  if(REAL_DATA_ONLY && S.feed!=='deriv' && $('sessionStats')) $('sessionStats').textContent='Connect to Deriv to see your account balance.';
  if($('heroDigit')) $('heroDigit').textContent='—';
  renderMarketEmpty(false);
  if($('marketIndicator')){ $('marketIndicator').classList.remove('has-ticks'); $('marketIndicator').innerHTML='<i></i> Awaiting feed'; }
  ['snapshotGrid','watchlistGrid','tickerTrack','indicatorStrip','indicatorTable','lastDigits','dashSignals','signalCards','signalTable'].forEach(id=>{ if($(id)) $(id).innerHTML=''; });
  renderDigitWorkspace(); renderBotObservedConditions();
  ['mainChart','heroChart'].forEach(id=>{ const cv=$(id); if(cv && cv.getContext){ const ctx=cv.getContext('2d'); if(ctx) ctx.clearRect(0,0,cv.width,cv.height); } });
  // The movement panel is derived from the feed too: without this it keeps the
  // last rings, coverage and "LIVE OBSERVATIONS" chip through a disconnect.
  try{ renderAutoVisualScanner(); }catch(e){ /* Visual refresh only. */ }
}
const MARKET_FRESH_MS=10000;
// Copy in the interface quotes these numbers; the copy-constants test keeps the
// two in step, so a change here cannot leave a stale claim on screen.
const AUTO_SCAN_TICKS=50, BALANCE_MAX_AGE_MS=30000;
const LOCAL_SETTLED_CONTRACT_LIMIT=200, PREVIEW_HISTORY_LIMIT=10;
function marketHasRecentTick(sym){
  if(!REAL_DATA_ONLY) return true;
  const last=S.tickTimes[sym], age=Date.now()-last;
  return S.connected && S.feed==='deriv' && Array.isArray(S.activeMarkets) && S.activeMarkets.includes(sym) && Number.isFinite(last) && Number.isFinite(age) && age>=0 && age<=MARKET_FRESH_MS;
}
// Read-only Deriv time sample. Bounds include the full round trip and one
// second timestamp granularity; no local clock offset is blindly subtracted.
let brokerClockSample=null, brokerClockPending=null;
function brokerMonotonicNow(){ return typeof performance!=='undefined' && typeof performance.now==='function'?performance.now():NaN; }
function requestBrokerClock(){
  if(!REAL_DATA_ONLY || !S.connected || !S.ws || S.ws.readyState!==1) return;
  const now=brokerMonotonicNow(), wall=Date.now(), ws=S.ws;
  if(!Number.isFinite(now) || !Number.isFinite(wall)) return;
  if(brokerClockSample && brokerClockSample.ws===ws && now>=brokerClockSample.received && now-brokerClockSample.received<10000) return;
  if(brokerClockPending && brokerClockPending.ws===ws && now>=brokerClockPending.sent && now-brokerClockPending.sent<5000) return;
  const pending={req:++S.orderSeq,ws,sent:now,wall};brokerClockPending=pending;
  try{ws.send(JSON.stringify({time:1,req_id:pending.req}));}catch(e){brokerClockPending=null;}
}
function handleBrokerClockMessage(d,ws){
  const p=brokerClockPending;
  if(!p || ws!==p.ws || ws!==S.ws || d.req_id!==p.req) return false;
  brokerClockPending=null; const now=brokerMonotonicNow(), wall=Date.now(), rtt=now-p.sent, wallElapsed=wall-p.wall;
  if(d.error || !Number.isSafeInteger(d.time) || d.time<=0 || !Number.isFinite(rtt) || rtt<0 || rtt>2000 || !Number.isFinite(wallElapsed) || Math.abs(wallElapsed-rtt)>1000){brokerClockSample=null;return true;}
  brokerClockSample={ws,sent:p.sent,received:now,wall,server:d.time};
  return true;
}
function brokerClockBounds(){
  const c=brokerClockSample, now=brokerMonotonicNow(), wall=Date.now();
  if(!c || c.ws!==S.ws || !S.connected || !Number.isFinite(now) || !Number.isFinite(wall)) return null;
  const elapsed=now-c.received, wallElapsed=wall-c.wall;
  if(elapsed<0 || elapsed>30000 || !Number.isFinite(wallElapsed) || Math.abs(wallElapsed-elapsed)>1000) return null;
  return {lower:c.server*1000+elapsed, upper:c.server*1000+1000+(now-c.sent)};
}
// Auto-trading needs both a recent browser receipt and a recent broker event.
// Compare against conservative broker time bounds when available; otherwise use
// device time. Missing or unverifiable timestamps pause automation, not manual trading.
function autoMarketTickCurrent(sym){
  if(!REAL_DATA_ONLY) return marketHasRecentTick(sym);
  const epoch=S.tickEpochs[sym], now=Date.now();
  if(S.tickEpochPresent[sym]!==true || !marketHasRecentTick(sym) || !Number.isSafeInteger(epoch) || epoch<0 || !Number.isFinite(now)) return false;
  const bounds=brokerClockBounds();
  if(brokerClockSample?.ws===S.ws && !bounds) return false;
  if(bounds) return bounds.upper-epoch*1000<=MARKET_FRESH_MS && bounds.lower-epoch*1000>=-2000;
  const age=now-epoch*1000;
  return Number.isFinite(age) && age>=-2000 && age<=MARKET_FRESH_MS;
}
// Reasons are local diagnostics, not evidence of where a delay occurred.
function autoBrokerTimeDiagnostic(symbols){
  const counts={missing:0,old:0,future:0}, ages=[];
  for(const sym of symbols){
    const epoch=S.tickEpochs[sym], now=Date.now();
    if(S.tickEpochPresent[sym]!==true || !Number.isSafeInteger(epoch) || epoch<0 || !Number.isFinite(now)){counts.missing++;continue;}
    const age=now-epoch*1000; if(!Number.isFinite(age)){counts.missing++;continue;}
    if(age>MARKET_FRESH_MS){counts.old++;ages.push(age);} else if(age< -2000){counts.future++;ages.push(age);}
  }
  const pieces=[];
  if(counts.missing) pieces.push(`${counts.missing} missing timestamp`);
  if(counts.old) pieces.push(`${counts.old} broker time over 10s behind device`);
  if(counts.future) pieces.push(`${counts.future} broker time over 2s ahead of device`);
  const sample=ages.length?` Example device minus broker time: ${(ages[0]/1000).toFixed(1)}s.`:'';
  return pieces.length?` ${pieces.join('; ')}.${sample} Waiting for a verified broker clock or current ticks; timing alone cannot identify the cause.`:'';
}
function refreshFeedStatus(){
  const status=$('feedStatus'); if(!status || S.feed!=='deriv' || !Array.isArray(S.activeMarkets) || !S.activeMarkets.length) return;
  status.textContent=!Number.isFinite(S.tickTimes[S.selected])?'DATA: WAITING FOR SELECTED MARKET':marketHasRecentTick(S.selected)?'DATA: DERIV LIVE':'DATA: NO RECENT SELECTED TICK';
}
// The page already measures its own timer-callback delay and socket callback
// timing for a tick-arrival gap. A stop for a stale feed reported neither, so a
// browser that stalled for eleven seconds and a market that went quiet read the
// same: "the cause is unknown". Both stop incidents now carry what was measured.
// A failure here must never delay the stop, so every call is guarded.
function feedTimingNote(){
  const parts=[];
  try{
    const hb=feedHeartbeatEvidence();
    if(Number.isFinite(hb) && hb>0) parts.push(`browser timer callbacks were delayed ${(hb/1000).toFixed(1)} seconds at the last check`);
  }catch(e){ /* Diagnostics must never affect the stop. */ }
  try{
    const t=feedTimingSnapshot();
    if(t){
      if(Number.isFinite(t.longGap) && t.longGap>0) parts.push(`a socket callback gap of ${(t.longGap/1000).toFixed(1)} seconds ended within the last 5 seconds`);
      if(Number.isFinite(t.slow) && t.slow>0) parts.push(`a completed socket handler took ${(t.slow/1000).toFixed(2)} seconds in the last 30 seconds`);
    }
  }catch(e){ /* Diagnostics must never affect the stop. */ }
  if(!parts.length) return '';
  return ` Local timing: ${parts.join('; ')}. That is a browser-side symptom, not a measurement of what the broker sent, and it does not identify the cause.`;
}
// Local timing is diagnostic only: it cannot identify the cause of a gap or
// prove that every broker tick arrived. Never use it to restart a bot.
function recordAutoFeedInterruption(sym,phase,oldEpoch=null,newEpoch=null){
  const now=Date.now(), last=S.tickTimes[sym], elapsed=Number.isFinite(now)&&Number.isFinite(last)?now-last:null;
  const age=elapsed===null?'unknown':elapsed<0?'browser clock moved backwards':`${(elapsed/1000).toFixed(1)} seconds`;
  const visibility=typeof document!=='undefined' && ['visible','hidden'].includes(document.visibilityState)?document.visibilityState:'unknown';
  const socket=S.ws?.readyState===1?'open':'not open';
  let broker='Broker timestamp gap unavailable.';
  if(Number.isSafeInteger(oldEpoch) && Number.isSafeInteger(newEpoch) && newEpoch>=oldEpoch) broker=`Broker timestamp difference: ${newEpoch-oldEpoch} seconds.`;
  const panel=$('autoFeedIncident'),out=$('autoFeedIncidentText');
  if(!panel || !out) return;
  panel.hidden=false;
  out.textContent=`${sym} · ${phase==='arrival'?'gap detected when a new tick arrived':'no recent tick at the last check'} · browser receipt gap: ${age} (limit ${(MARKET_FRESH_MS/1000).toFixed(0)} seconds). Tab: ${visibility}; socket: ${socket}. ${broker}${feedTimingNote()} The cause is unknown. The bot stopped; it will not restart automatically. Check Deriv for any submitted or open contracts.`;
}
// The stop above is a claim about every watched market, so its incident says how
// many were watched, how many were fresh and which ticked most recently. Naming
// the first watched market (as this did) attributed a fourteen-market stop to
// whichever symbol happened to be listed first, with that one's gap.
function recordAutoFeedStopIncident(){
  const watched=autoWatchedMarkets(), now=Date.now();
  const rows=watched.map(sym=>({sym,age:Number.isFinite(S.tickTimes[sym])&&Number.isFinite(now)?now-S.tickTimes[sym]:null}));
  const fresh=rows.filter(r=>marketHasRecentTick(r.sym)).length;
  const recent=rows.filter(r=>r.age!==null && r.age>=0).sort((a,b)=>a.age-b.age)[0]||null;
  const panel=$('autoFeedIncident'),out=$('autoFeedIncidentText');
  if(!panel || !out) return;
  const visibility=typeof document!=='undefined' && ['visible','hidden'].includes(document.visibilityState)?document.visibilityState:'unknown';
  const socket=S.ws?.readyState===1?'open':'not open';
  const counts=`${fresh} of ${countedNoun(watched.length,'watched market','watched markets')} had a tick in the last ${(MARKET_FRESH_MS/1000).toFixed(0)} seconds`;
  const newest=recent?`; the most recent was ${recent.sym}, ${(recent.age/1000).toFixed(1)} seconds ago`:`; none of them has a recorded tick`;
  panel.hidden=false;
  out.textContent=`${counts}${newest}. Tab: ${visibility}; socket: ${socket}. Broker timestamp gap unavailable.${feedTimingNote()} The cause is unknown. The bot stopped; it will not restart automatically. Check Deriv for any submitted or open contracts.`;
}
// Diagnostic timer only: a delayed callback can indicate browser scheduling or
// main-thread load, but cannot identify its cause. Never influences trading.
let feedHeartbeatLast=null, feedHeartbeatDelay=null, feedHeartbeatObserved=null;
// Fail closed for real-money automation if browser scheduling has stalled.
// This cannot locate the cause or prevent interruptions, and cannot cancel a
// purchase already sent; incoming settlement messages must still be processed.
function stopRealBotOnSchedulerGap(now){
  if(!S.auto.running || S.auto.mode!=='account' || S.auto.confirmedReal!==true || !Number.isFinite(now) || !Number.isFinite(feedHeartbeatLast)) return;
  const gap=now-feedHeartbeatLast;
  if(gap<0 || gap>MARKET_FRESH_MS){
    const reason=gap<0?'Browser monotonic clock changed.':'Browser timer callbacks were delayed over 10 seconds; the cause is unknown.';
    autoLog(`${reason} Stopping Real Auto-Trader; check Deriv for submitted or open contracts.`,'warn');
    stopAutoTrader(reason+' Check Deriv for submitted or open contracts.');
  }
}
function feedHeartbeat(){
  const now=brokerMonotonicNow(); if(!Number.isFinite(now)) return;
  stopRealBotOnSchedulerGap(now);
  if(Number.isFinite(feedHeartbeatLast) && now>=feedHeartbeatLast){
    const gap=now-feedHeartbeatLast;
    if(gap>2500){feedHeartbeatDelay=gap;feedHeartbeatObserved=now;}
  }
  feedHeartbeatLast=now;
}
function feedHeartbeatEvidence(){
  const now=brokerMonotonicNow(); if(!Number.isFinite(now) || !Number.isFinite(feedHeartbeatLast) || now<feedHeartbeatLast) return null;
  const since=now-feedHeartbeatLast;
  const recent=Number.isFinite(feedHeartbeatObserved) && now>=feedHeartbeatObserved && now-feedHeartbeatObserved<=30000?feedHeartbeatDelay:0;
  return Math.max(since,recent)>2500?Math.max(since,recent):null;
}
// Measures browser WebSocket callback timing, not packet arrival or broker latency.
// State is in-memory, bound to the current socket, and never affects trading.
let feedMessageTiming=null;
function instrumentFeedMessages(ws,handler){
  return ev=>{
    if(S.ws!==ws) return;
    const start=brokerMonotonicNow();
    stopRealBotOnSchedulerGap(start);
    if(!feedMessageTiming || feedMessageTiming.ws!==ws) feedMessageTiming={ws,last:null,gap:null,slow:null,slowAt:null,longGap:null,longGapAt:null};
    const timing=feedMessageTiming;
    timing.gap=Number.isFinite(start) && Number.isFinite(timing.last) && start>=timing.last?start-timing.last:null;
    if(Number.isFinite(timing.gap) && timing.gap>2500){timing.longGap=timing.gap;timing.longGapAt=start;}
    timing.last=Number.isFinite(start)?start:null;
    try{return handler(ev);}finally{
      const end=brokerMonotonicNow(), duration=end-start;
      if(Number.isFinite(duration) && duration>=100 && Number.isFinite(end)){timing.slow=duration;timing.slowAt=end;}
    }
  };
}
function feedTimingSnapshot(){
  const now=brokerMonotonicNow(), t=feedMessageTiming;
  const same=t && t.ws===S.ws && Number.isFinite(now) && Number.isFinite(t.last) && now>=t.last;
  const recentSlow=same && Number.isFinite(t.slowAt) && now>=t.slowAt && now-t.slowAt<=30000?t.slow:null;
  const longGap=same && Number.isFinite(t.longGapAt) && now>=t.longGapAt && now-t.longGapAt<=5000?t.longGap:null;
  const p=brokerClockPending, c=brokerClockSample;
  const pending=p && p.ws===S.ws && Number.isFinite(now) && now>=p.sent?now-p.sent:null;
  const rtt=c && c.ws===S.ws && Number.isFinite(now) && now>=c.received && now-c.received<=30000?c.received-c.sent:null;
  return {messageGap:same && Number.isFinite(t.gap)?t.gap:null,longGap,slow:recentSlow,pending,rtt:Number.isFinite(rtt)&&rtt>=0?rtt:null};
}
// Bounded, session-only feed reset diagnostics. A reset protects against mixing
// disconnected or incompatible samples; it is not evidence of the cause.
function recordAutoScanReset(sym,category,oldEpoch=null,newEpoch=null){
  if(!S.auto.running || S.auto.mode!=='account' || !S.auto.scanTrade || !S.auto.scanSymbols?.includes(sym)) return;
  const reasons={gap:'Tick arrival gap or clock change',invalidQuote:'Invalid quote or precision',invalidTimestamp:'Invalid broker timestamp',outOfOrder:'Older broker timestamp',precision:'Precision changed',subscription:'Market subscription rejected'};
  if(!Object.hasOwn(reasons,category) || !SYMBOLS.some(s=>s.sym===sym)) return;
  const at=Date.now(), last=S.tickTimes[sym], age=Number.isFinite(last)&&Number.isFinite(at)?at-last:null;
  if(!Number.isFinite(at) || at<0 || at>8640000000000000) return;
  const visibility=typeof document!=='undefined' && ['visible','hidden'].includes(document.visibilityState)?document.visibilityState:'unknown';
  const brokerGap=Number.isSafeInteger(oldEpoch) && Number.isSafeInteger(newEpoch) && oldEpoch>=0 && newEpoch>=oldEpoch ? newEpoch-oldEpoch : null;
  const heartbeat=category==='gap'?feedHeartbeatEvidence():null;
  const timing=category==='gap'?feedTimingSnapshot():null;
  const entry={sym,reason:reasons[category],at,age:age!==null && Number.isFinite(age)?age:null,visibility,brokerGap,heartbeat,timing};
  if(!Array.isArray(S.auto.scanResets)) S.auto.scanResets=[];
  S.auto.scanResets.unshift(entry);S.auto.scanResets=S.auto.scanResets.slice(0,12);
  renderAutoScanResets();
}
function renderAutoScanResets(){
  const out=$('autoScanResetDetails');if(!out) return;
  const entries=Array.isArray(S.auto.scanResets)?S.auto.scanResets:[];
  out.textContent=entries.length?entries.map(e=>`${new Date(e.at).toLocaleTimeString()} · ${e.sym} · ${e.reason} · ${e.age===null?'previous arrival unavailable':e.age<0?'browser clock moved backwards':`last arrival ${(e.age/1000).toFixed(1)} seconds earlier`} · tab ${e.visibility}${e.brokerGap==null?' · broker interval unavailable':` · broker timestamps ${e.brokerGap} seconds apart`}${Number.isFinite(e.heartbeat)?` · timer callback gap ${(e.heartbeat/1000).toFixed(1)} seconds (cause unknown)`:''}${e.timing?` · prior socket callback ${Number.isFinite(e.timing.messageGap)?(e.timing.messageGap/1000).toFixed(1)+'s earlier':'unavailable'} · ${Number.isFinite(e.timing.longGap)?'recent socket callback gap '+(e.timing.longGap/1000).toFixed(1)+'s (ended within 5s)':'no socket callback gap >2.5s retained in last 5s (or timing unavailable)'} · ${Number.isFinite(e.timing.slow)?'recent completed socket handler '+(e.timing.slow/1000).toFixed(2)+'s':'no completed socket handler ≥0.1s observed in last 30s (or timing unavailable)'} · ${Number.isFinite(e.timing.pending)?'clock request pending '+(e.timing.pending/1000).toFixed(1)+'s':Number.isFinite(e.timing.rtt)?'last accepted clock round trip '+(e.timing.rtt/1000).toFixed(2)+'s':'clock timing unavailable'} · callback timing is not network arrival; cause unknown`:''}`).join('\n'):'No market sample resets recorded in this session.';
}
function refreshMarketFreshness(){
  refreshFeedStatus();
  refreshStaleBalanceAutomatically();
  refreshLiveTradeConfirmation();
  refreshObservedTradeCurrent();
  refreshPairQuote();
  refreshManualQuotePreview();
  refreshDigitRecorder();
  refreshArmedDemoStatus();
  renderTickDiagnostics();
  if(S.connected){ renderBalanceLabel(); renderSession(); }
  if(!REAL_DATA_ONLY || S.feed!=='deriv') return;
  for(const sym of Object.keys(S.tickTimes)) if(!marketHasRecentTick(sym)) expireSymbolPredictions(sym,'Tick feed stale');
  if(S.auto.running && S.auto.mode==='account'){
    const feedStop=autoFeedStopReason();
    if(feedStop){
      const pendingMarket=autoPendingOrderMarket();
      if(pendingMarket) recordAutoFeedInterruption(pendingMarket,'stale');
      else recordAutoFeedStopIncident();
      autoLog(feedStop,'warn'); stopAutoTrader(feedStop);
    }else{
      const floorStop=autoFloorStopReason();
      if(floorStop){ autoLog(floorStop,'warn'); stopAutoTrader(floorStop); return; }
      const priceStop=autoPriceGateStopReason();
      if(priceStop){ autoLog(priceStop,'warn'); stopAutoTrader(priceStop); return; }
      const evidenceStop=autoEvidenceStopReason();
      if(evidenceStop){ autoLog(evidenceStop,'warn'); stopAutoTrader(evidenceStop); return; }
      const quiet=autoQuietPendingMarket();
      if(quiet) autoLog(`${quiet} has no tick in the last ${(MARKET_FRESH_MS/1000).toFixed(0)} seconds; its quote cannot be bought and the session keeps scanning the markets that are still ticking.`,'warn');
    }
  }
  if(S.monitor.running && !marketHasRecentTick(S.monitor.symbol)) stopQuoteMonitor('Tick feed stale; observation incomplete.');
  updatePriceChip(); if(!marketHasRecentTick(S.selected)) ['heroDigit','heroEdge','heroParity','heroAI'].forEach(id=>{ if($(id)) $(id).textContent='—'; }); renderSignals(); renderTicker();
  const active=document.querySelector('.view.active')?.id;
  if(active==='view-dashboard') renderSnapshot();
  if(active==='view-markets'){renderWatchlist(); renderMainChart(); renderIndicators();}
  if(active==='view-digits') renderDigits();
  if(active==='view-digit-workspace') renderDigitWorkspace();
  if(active==='view-bot-workspace') renderBotWorkspace();
  if(active==='view-autotrader') renderAutoVisualScanner();
}
// A parsed number must fit its advertised precision and safe integer scaling.
// This cannot recover decimal digits already lost during JSON parsing.
function reliableDigitQuote(quote,precision){
  if(typeof quote!=='number' || !Number.isFinite(quote) || quote<=0 || !Number.isInteger(precision) || precision<0 || precision>10) return false;
  const scaled=quote*10**precision;
  return Number.isSafeInteger(Math.round(scaled)) && Number(quote.toFixed(precision))===quote;
}
function invalidateDigitFeed(sym,reason='Tick precision or quote is invalid',category='invalidQuote'){
  recordAutoScanReset(sym,category);
  countTickDiagnostic(category);
  if(digitRecorder.running && digitRecorder.symbol===sym) stopDigitRecorder(`${reason}; recording ended.`);
  if(pairQuote?.symbol===sym) invalidatePairQuote(`${reason}; request new quotes.`);
  if(S.monitor.running && S.monitor.symbol===sym) stopQuoteMonitor(`${reason}; observation incomplete.`);
  if(S.auto.running && S.auto.mode==='account' && botTracksMarket(sym)){autoLog(`${reason}; stopping bot. Check any open contract in Deriv.`,'warn'); stopAutoTrader(`${reason}; check any open contract in Deriv.`);}
  expireSymbolPredictions(sym,reason);
  S.ticks[sym]=[]; S.candles[sym]=[]; S.tickCounts[sym]=0;
  if(S.auto.scanCounts) delete S.auto.scanCounts[sym];
  if(S.auto.scanEvaluations) delete S.auto.scanEvaluations[sym];
  delete S.precisionKnown[sym]; delete S.tickTimes[sym]; delete S.tickEpochs[sym]; delete S.tickEpochPresent[sym];
  refreshLiveTradeConfirmation();
  if(sym===S.selected){
    ['heroDigit','heroEdge','heroParity','heroAI'].forEach(id=>{if($(id)) $(id).textContent='—';});
    updatePriceChip(); refreshFeedStatus();
  }
  logConn(`${reason}; observation history reset. Waiting for verified data.`);
}
// Clear history on either side of a real feed gap. Never merge observations
// across it, and stop active consumers before accepting new data.
function botTracksMarket(sym){ return S.auto.scanTrade ? S.manualOrder?.kind==='auto' && S.manualOrder.symbol===sym : S.auto.symbol===sym; }
// The markets this session actually watches. In scan-all mode that is up to
// fourteen, and a few of them (RDBULL, RDBEAR, JD100) can be quiet for a while
// without the socket failing, so a gap in one is not a gap in the feed.
function autoWatchedMarkets(){
  if(!S.auto || !S.auto.running) return [];
  const listed=S.auto.scanTrade ? (Array.isArray(S.auto.scanSymbols)?S.auto.scanSymbols:[]) : [];
  const one=typeof S.auto.symbol==='string' && S.auto.symbol ? [S.auto.symbol] : [];
  return [...new Set([...listed,...one].filter(sym=>typeof sym==='string' && sym))];
}
// The market a pending auto order is quoting: the only market whose answer this
// tab is waiting for.
function autoPendingOrderMarket(){
  const order=S.manualOrder;
  return order && order.kind==='auto' && typeof order.symbol==='string' ? order.symbol : '';
}
// '' means keep scanning; a sentence means the feed itself is gone. A gap in one
// watched market used to end the whole session (2026-12-24: RDBULL silent for
// 11.5 s stopped a fourteen-market demo session after 653 s with no trade in it),
// although a stale market cannot be quoted or bought anyway - requestDemoBotOrder
// and submitCoordinatedBuy both check that market's own freshness. The session
// now stops when no watched market has a fresh tick, and real money keeps the
// stricter rule that a pending order's market going stale stops the session.
// A session whose every answered quote paid less than its minimum is not waiting
// for an opportunity: it is waiting for a price this payout cannot pay. Once its
// own counters prove that, it stops and names the setting the next start will
// change, instead of repeating the same refusal for an hour. The evidence is kept
// in the tab, so pressing Start again is all it takes (audit 137).
function autoFloorStopReason(){
  if(!S.auto.running || S.auto.mode!=='account' || S.manualOrder || S.uncertainOrder) return '';
  const m=S.auto.scanMetrics;
  if(!m) return '';
  const requests=Number(m.requests)||0, below=Number(m.below)||0, meets=Number(m.meets)||0, best=Number(m.bestBelowProfit);
  if(requests<5 || below<5 || meets>0 || !Number.isFinite(best) || best<=0) return '';
  const currency=S.auto.currency||'USD', measuredFloor=autoProfitFloor(), minimum=Number(S.auto.minProfit);
  // The floor this sentence may promise is the four-wins target on demo, not the
  // absolute 0.09 allowance: a start that lowered the minimum to 0.09 would undo
  // the choice this stop is about (audit 162).
  const floor=S.isDemo===true?Math.max(measuredFloor,DEMO_RECOVERY_WIN_PROFIT):measuredFloor;
  if(!Number.isFinite(minimum)) return '';
  // Below the floor this account type may not cross, no setting exists to promise:
  // stopping is the whole answer, and item 133's sentence is the reason.
  // On demo the floor is a recovery target the bot holds itself to, not a wall the
  // account cannot cross, so the wall sentence must not claim 0.09 is unbuyable —
  // it is a value the owner may still type (audit 162).
  if(best<floor-1e-9)
    return S.isDemo===true
      ? `Every one of the ${countedNoun(below.toLocaleString(),'quote','quotes')} answered paid less than the ${currency} ${fmtAccountAmount(minimum)} minimum — the largest paid ${currency} ${fmtCents(best)}, which is below the ${currency} ${fmtAccountAmount(floor)} the bot will not go under on its own. A ${currency} ${fmtCents(best)} win is a choice you can still make yourself in Bot settings, but it takes about ${Math.ceil(DEMO_MIN_USD_STAKE/Math.max(best,0.01))} of them to undo one ${currency} ${fmtAccountAmount(DEMO_MIN_USD_STAKE)} loss, so the session was stopped; no order was sent.`
      : `Every one of the ${countedNoun(below.toLocaleString(),'quote','quotes')} answered paid less than the ${currency} ${fmtAccountAmount(minimum)} minimum — the largest paid ${currency} ${fmtCents(best)}, which is below the ${currency} ${fmtAccountAmount(floor)} floor this account type may not buy under. No price here can be bought, so the session was stopped; no order was sent.`;
  if(minimum<=floor+1e-9) return '';
  const proposed=Math.max(Math.floor(best*100)/100,floor);
  const recovery=proposed>Math.floor(best*100)/100+1e-9;
  return `Every one of the ${countedNoun(below.toLocaleString(),'quote','quotes')} answered paid less than the ${currency} ${fmtAccountAmount(minimum)} minimum — the largest paid ${currency} ${fmtCents(best)}. No price this market offers can pay that minimum, so the session was stopped; press Start and it will set the minimum to ${currency} ${fmtAccountAmount(proposed)}, which these quotes ${recovery?'cannot all meet — it is the four-wins minimum, and a win that size needs about '+Math.ceil(DEMO_MIN_USD_STAKE/Math.max(Math.floor(best*100)/100,0.01))+' of the smaller ones':'can meet'}. No order was sent.`;
}
// A session can also meet the price and still buy nothing: every quote clears the
// minimum, then the price gate refuses it because the ticks support a lower win
// rate than the payout needs. Item 137's stop never sees that session — its quotes
// are not below the minimum, they are refused on evidence — so it repeats the same
// refusal pass after pass. This is the second wall, and it stops on its own
// counters once five quotes have proved it, naming the margin that clears the gap
// or, when the gap is wider than the 20-point cap, the window that would.
function autoPriceGateStopReason(){
  if(!S.auto.running || S.auto.mode!=='account' || S.manualOrder || S.uncertainOrder) return '';
  const e=priceGateStopEvidence();
  if(!e) return '';
  const currency=S.auto.currency||'USD', stake=Number(S.auto.stake), minimum=Number(S.auto.minProfit);
  if(!(stake>0) || !Number.isFinite(minimum)) return '';
  const needed=marginForGap(e.gap);
  if(!Number.isFinite(needed) || needed<1) return '';
  const margin=edgeMarginPoints(S.auto.edgeMargin);
  const met=`Every one of the ${countedNoun(e.meets.toLocaleString(),'quote','quotes')} that met the ${currency} ${fmtAccountAmount(minimum)} minimum was refused on price — the worst of them, ${e.terms||'the contract quoted'}, supported ${fmtPercent(e.have)}% at 95% confidence against the ${fmtPercent(e.need)}% break-even that quote needed, a gap of ${Math.round(e.gap*10)/10} points.`;
  if(needed>20){
    const bar=e.need-20;
    // A longer window cannot lift a rate that is already under the line: the 95%
    // floor never exceeds the observed rate, so the contract is the wall here.
    if(e.rate>0 && e.rate<=bar+1e-9)
      return `${met} The most this tab accepts is a 20-point margin, and even that needs the ticks behind the quote to win more than ${fmtPercent(bar)}%; they won ${fmtPercent(e.rate)}%, so no margin and no longer window lifts it. Only a contract whose held ticks win more often moves that line. The session was stopped; no order was sent.`;
    const window=priceGateWindowNeed(e.rate,e.need);
    const text=window===null
      ? `no window length reaches a ${fmtPercent(bar)}% bar at the ${e.rate>0?fmtPercent(e.rate)+'%':'measured'} rate these ticks won`
      : `at the ${fmtPercent(e.rate)}% rate these ticks won, a window of about ${countedNoun(window.toLocaleString(),'tick','ticks')} would bring the gap inside a 20-point margin${e.sample>0?`, and this session judged ${e.sample.toLocaleString()}`:''}`;
    return `${met} The most this tab accepts is a 20-point margin, so no margin setting covers it; ${text}. The session was stopped; no order was sent. Buying this far below break-even would lose more than the win pays.`;
  }
  if(needed<=margin) return '';
  const payout=stake+minimum;
  return `${met} The session is running with a ${margin}-point margin; press Start and it will set ${countedNoun(needed,'point','points')}, which this quote clears at a declared cost of about ${currency} ${fmtCents(needed/100*payout)} per settled trade on a ${currency} ${fmtAccountAmount(payout)} payout. Betting below break-even loses on average — that cost is the concession, not an edge. The session was stopped so it stops re-quoting a price the gate will keep refusing; no order was sent.`;
}
// The last wall: a filter the ticks cannot clear stops every candidate before a
// quote is requested, so neither quote-based stop can see the session. This one
// stops it and names the answer in the same breath — the filter the evidence does
// support when a margin could then buy the quote, or the rate no filter can make
// pay when it could not.
function autoEvidenceStopReason(){
  if(!S.auto.running || S.auto.mode!=='account' || S.manualOrder || S.uncertainOrder) return '';
  const e=evidenceStopEvidence();
  if(!e) return '';
  const currency=S.auto.currency||'USD', stake=Number(S.auto.stake), minimum=Number(S.auto.minProfit), filter=Number(S.auto.conf);
  if(!(stake>0) || !Number.isFinite(minimum) || !Number.isFinite(filter)) return '';
  const breakEven=stake/(stake+minimum)*100, capBar=breakEven-20;
  const terms=e.terms||'the closest contract';
  const evidenceLine=`None of the ${countedNoun(e.checks.toLocaleString(),'contract check','contract checks')} this session made cleared your ${fmtPercent(filter)}% score filter — ${terms} held ${fmtPercent(e.have)}% at 95% confidence once ${countedNoun(e.tests.toLocaleString(),'check','checks')} were counted${e.sample>0?` on ${countedNoun(e.sample.toLocaleString(),'tick','ticks')}`:''}, and the filter needs ${fmtPercent(e.need)}%.`;
  if(e.have<=capBar+1e-9){
    // The bound at this sample is under the margin. That is only hopeless if the
    // observed rate is too: the bound climbs toward that rate with every tick.
    const reachable=e.rate>capBar+1e-9?ticksForBound(e.rate,capBar,e.tests):null;
    if(!reachable)
      return `${evidenceLine} This payout's break-even is ${fmtPercent(breakEven)}% and even the 20-point margin this app allows needs the ticks above ${fmtPercent(capBar)}%${e.rate>0?`; the ticks themselves won ${fmtPercent(e.rate)}% of the time, and a longer sample converges on that rate rather than above it`:', so no filter and no margin makes them pay it'}. The session was stopped rather than re-checking the same contracts; no order was sent. A contract whose held ticks win more often, or a payout that pays more per stake, is what changes that.`;
    const now=Date.now(), ext=S.auto.evidenceExtension;
    if(!ext || ext.sessionId!==S.auto.sessionId){
      S.auto.evidenceExtension={sessionId:S.auto.sessionId,startedAt:now,until:now+EVIDENCE_COLLECT_MS,target:reachable};
      autoLog(`Collecting ticks instead of stopping: ${terms} wins ${fmtPercent(e.rate)}% of the time, ${fmtPercent(e.have)}% once counted at 95% confidence on ${countedNoun(e.sample.toLocaleString(),'tick','ticks')}. The 20-point margin needs ${fmtPercent(capBar)}%, which about ${countedNoun(reachable.toLocaleString(),'tick','ticks')} would certify. The session collects until ${new Date(now+EVIDENCE_COLLECT_MS).toLocaleTimeString()} and stops then if the bound has not cleared; no order is sent while it collects.`,'info');
      return '';
    }
    if(now<ext.until && e.sample<ext.target) return '';
    return `${evidenceLine} The ticks win ${fmtPercent(e.rate)}% of the time, and about ${countedNoun(reachable.toLocaleString(),'tick','ticks')} would certify ${fmtPercent(capBar)}% this payout's 20-point margin needs — this session reached ${e.sample.toLocaleString()} and the bound is still ${fmtPercent(e.have)}%. It was stopped rather than re-checking the same contracts; no order was sent. Press Start to collect again, or run a market whose ticks win more often.`;
  }
  const target=Math.floor(e.have);
  if(!(target>=1) || target>=filter) return '';
  return `${evidenceLine} The session was stopped rather than re-checking the same contracts; press Start and it will set the filter to ${fmtPercent(target)}%, which that evidence supports. The price gate still decides every purchase — a lower filter asks for quotes, it does not buy them, and a lower score is not an edge. No order was sent.`;
}
function autoFeedStopReason(){
  const watched=autoWatchedMarkets();
  if(!watched.length) return '';
  if(!watched.some(sym=>marketHasRecentTick(sym))) return 'Market tick feed is stale; check any open contract in Deriv.';
  if(S.auto.confirmedReal!==true) return '';
  const pending=autoPendingOrderMarket();
  if(pending && Number.isFinite(S.tickTimes[pending]) && !marketHasRecentTick(pending)) return 'Market tick feed is stale; check any open contract in Deriv.';
  return '';
}
// A pending quote on a market that has gone quiet: refused by the order's own
// freshness check, named once so the quiet is not mistaken for a stall.
function autoQuietPendingMarket(){
  const pending=autoPendingOrderMarket();
  if(!pending || !Number.isFinite(S.tickTimes[pending]) || marketHasRecentTick(pending)) return '';
  const seen=S.auto.quietNoted && typeof S.auto.quietNoted==='object' ? S.auto.quietNoted : {};
  const now=Date.now();
  if(Number.isFinite(seen[pending]) && Number.isFinite(now) && now-seen[pending]<60000) return '';
  S.auto.quietNoted={...seen,[pending]:now};
  return pending;
}
function handleTickFeedGap(sym,oldEpoch=null,newEpoch=null){
  recordAutoScanReset(sym,'gap',oldEpoch,newEpoch);
  if(digitRecorder.running && digitRecorder.symbol===sym) stopDigitRecorder('Tick feed interrupted or clock changed; recording ended.');
  if(pairQuote?.symbol===sym) invalidatePairQuote('Tick feed interrupted; request new quotes.');
  expireSymbolPredictions(sym,'Tick feed interrupted');
  if(S.monitor.running && S.monitor.symbol===sym) stopQuoteMonitor('Tick feed interrupted; observation incomplete.');
  // A single-market session has nothing else to scan, so a gap on its market ends
  // it; a scan-all session loses one market's candidates and keeps the rest.
  if(S.auto.running && S.auto.mode==='account' && botTracksMarket(sym) && (!S.auto.scanTrade || S.auto.confirmedReal===true)){recordAutoFeedInterruption(sym,'arrival',oldEpoch,newEpoch);autoLog('Market tick feed interrupted; check any open contract in Deriv.','warn'); stopAutoTrader('Market tick feed interrupted; check any open contract in Deriv.');}
  S.ticks[sym]=[]; S.candles[sym]=[];
  if(S.auto.scanCounts) delete S.auto.scanCounts[sym];
  if(S.auto.scanEvaluations) delete S.auto.scanEvaluations[sym];
  delete S.tickTimes[sym];
}
function receiveDerivTick(tick,ws){
  if(ws!==S.ws || S.feed!=='deriv' || !tick || !SYMBOLS.some(s=>s.sym===tick.symbol) || (REAL_DATA_ONLY && (!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(tick.symbol)))) return;
  const sym=tick.symbol, meta=SYMBOLS.find(s=>s.sym===sym);
  const numeric=typeof tick.quote==='number' || (typeof tick.quote==='string' && /^[+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(tick.quote.trim()));
  const quote=numeric?Number(tick.quote):NaN;
  const hasPrecision=tick.pip_size!==undefined && tick.pip_size!==null;
  const validPrecision=Number.isInteger(tick.pip_size) && tick.pip_size>=0 && tick.pip_size<=10;
  const precision=hasPrecision?tick.pip_size:S.precisionKnown[sym];
  if(!Number.isFinite(quote) || quote<=0 || (hasPrecision && !validPrecision) || (precision!==undefined && !reliableDigitQuote(quote,precision))){if(REAL_DATA_ONLY) invalidateDigitFeed(sym); return;}
  // The broker schema permits an absent epoch, but an explicitly malformed value
  // must not bypass ordering checks and count as a fresh observation.
  if(tick.epoch!==undefined && (!Number.isSafeInteger(tick.epoch) || tick.epoch<0)){
    if(REAL_DATA_ONLY) invalidateDigitFeed(sym,'Invalid broker timestamp received','invalidTimestamp');
    return;
  }
  const epoch=tick.epoch===undefined?null:tick.epoch, previousEpoch=S.tickEpochs[sym];
  if(epoch!==null && Number.isFinite(S.tickEpochs[sym]) && epoch<S.tickEpochs[sym]){ if(REAL_DATA_ONLY) invalidateDigitFeed(sym,'Older broker timestamp received','outOfOrder'); return; }
  // Never let an earlier timestamp verify a later tick with no epoch.
  S.tickEpochPresent[sym]=epoch!==null;
  if(epoch!==null) S.tickEpochs[sym]=epoch;
  if(Number.isInteger(tick.pip_size) && tick.pip_size>=0 && tick.pip_size<=10){
    const previous=S.precisionKnown[sym];
    if(previous!==undefined && previous!==tick.pip_size){
      recordAutoScanReset(sym,'precision');
      if(digitRecorder.running && digitRecorder.symbol===sym) stopDigitRecorder('Market precision changed; recording ended.');
      if(pairQuote?.symbol===sym) invalidatePairQuote('Market precision changed; request new quotes.');
      expirePendingPredictions('Deriv precision changed');
      if(S.monitor.running && S.monitor.symbol===sym) stopQuoteMonitor('Market precision changed; observation incomplete.');
      if(S.auto.running && S.auto.mode==='account' && botTracksMarket(sym)){ autoLog('Deriv precision changed; check any submitted or open contract in Deriv.','warn'); stopAutoTrader('Deriv precision changed; check any submitted or open contract in Deriv.'); }
      S.ticks[sym]=[]; S.candles[sym]=[]; S.tickCounts[sym]=0;
      if(S.auto.scanCounts) delete S.auto.scanCounts[sym];
      if(S.auto.scanEvaluations) delete S.auto.scanEvaluations[sym];
    }
    // Do not mix observations collected before precision was verified into digit analysis.
    if(previous===undefined && S.ticks[sym].length){ S.ticks[sym]=[]; S.candles[sym]=[]; S.tickCounts[sym]=0; }
    meta.pip=tick.pip_size; S.precisionKnown[sym]=tick.pip_size;
  }
  const previousTick=S.tickTimes[sym], gap=Number.isFinite(previousTick)?Date.now()-previousTick:0;
  if(Number.isFinite(previousTick) && (gap>MARKET_FRESH_MS || gap<0)){
    handleTickFeedGap(sym,previousEpoch,epoch);
  }
  S.ticks[sym].push(quote); if(S.ticks[sym].length>1500) S.ticks[sym].shift();
  S.tickCount++; S.tickCounts[sym]=(S.tickCounts[sym]||0)+1; S.tickTimes[sym]=Date.now();
  recordDigitTick(sym,quote,epoch,ws);
  if(sym===S.selected) refreshFeedStatus();
  if(liveTradeConfirmation?.order.symbol===sym) refreshLiveTradeConfirmation();
  if(observedTradeIntent?.symbol===sym) refreshObservedTradeCurrent();
  resolveAI(sym,quote);
  buildCandles(sym,S.tf); monitorObservedTick(sym,quote); maybeStartArmedDemo(sym); onTick(sym);
  if(!S.auto.running) { try{ renderAutoFixOffer(); }catch(e){ /* A hint must never affect the feed. */ } }
}

/* ================= DERIV WEBSOCKET ================= */
const DERIV_ENDPOINTS=[
  'wss://ws.derivws.com/websockets/v3',
  'wss://blue.derivws.com/websockets/v3',
  'wss://frontend.derivws.com/websockets/v3',
  'wss://ws.binaryws.com/websockets/v3'
];
function isVerifiedDemoAccount(account){
  if(!account) return false;
  const v=account.is_virtual, type=account.account_type;
  if(type && type!=='demo') return false;
  if(v!==undefined && v!==null && v!==1 && v!==true) return false;
  return v===1 || v===true || (type==='demo' && (v===undefined || v===null));
}
// Capture broker metadata separately from the selected UI mode. An absent or
// conflicting flag is never evidence that an account is real.
function isVerifiedRealAccount(a){
  if(!a) return false;
  const v=a.is_virtual, t=a.account_type;
  return (!t || t==='real') && (v===0 || v===false || (t==='real' && (v===undefined || v===null)));
}
let verifiedRealConnection=null;
function autoAccountValid(){
  if(!S.connected || !S.auto.running || S.auto.mode!=='account' || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || S.accountId!==S.auto.accountId || S.currency!==S.auto.currency) return false;
  if(S.auto.confirmedReal) return !S.isDemo && verifiedRealConnection?.ws===S.ws && verifiedRealConnection.accountId===S.accountId && verifiedRealConnection.currency===S.currency && S.auto.confirmedWs===S.ws;
  return S.isDemo===true && S.auto.confirmedWs===S.ws;
}
function isTrustedDerivSocketURL(value){
  try{ const url=new URL(value); return url.protocol==='wss:' && !url.username && !url.password && !url.port && (url.hostname==='derivws.com' || url.hostname.endsWith('.derivws.com')); }catch(e){ return false; }
}
// Legacy WebSocket IDs remain numeric. This syntax check does not verify provider registration.
function validAppIdFormat(value){
  if(typeof value!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value) || !/[A-Za-z1-9]/.test(value)) return false;
  return !/^[0-9]+$/.test(value) || validDerivAppId(value);
}
function validDerivAppId(value){ return typeof value==='string' && /^[0-9]{1,20}$/.test(value) && /[1-9]/.test(value); }
// One host, one derivation: the terminal origin below is the only place this
// deployment's OAuth host is written, and the callback the Connect page prints is
// built from it rather than typed again.
function derivOAuthRedirectURI(){
  return OAUTH_TERMINAL_ORIGIN+'/auth/callback';
}
function startDerivOAuth(){
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return toast('Use the separate demo-only staging connection panel.');
  const mainOAuth=window.__DERIV_MAIN_OAUTH;
  if(mainOAuth&&typeof mainOAuth.start==='function') return mainOAuth.start();
  showView('connect');
  return toast('Secure Deriv sign-in is unavailable. Refresh the page and try again.');
}
/* ---- OAuth terminal connection ------------------------------------------
   The backend performs account discovery, OTP bootstrap, broker balance
   verification and risk accounting. This page receives only the verified
   account summary, so no OAuth token or one-time socket URL reaches it. */
const OAUTH_TERMINAL_ORIGIN='https://oauth.derivbot.geekyacedigitalhub.com';
const OAUTH_TERMINAL_SOCKET='wss://oauth.derivbot.geekyacedigitalhub.com/auth/trading';
const OAUTH_TERMINAL_PAGE_ORIGIN='https://derivbot.geekyacedigitalhub.com';
const OAUTH_TERMINAL_ACCOUNT_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const OAUTH_TERMINAL_CURRENCY_CODE=/^[A-Z0-9]{2,12}$/;
const OAUTH_TERMINAL_AMOUNT=/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,8})?$/;
const OAUTH_TERMINAL_CONTRACT_ID=/^[1-9][0-9]{0,19}$/;
const OAUTH_BLOCKING_ORDER_STATES=new Set(['prepared','submitting','uncertain','open']);
const OAUTH_TERMINAL_TIMEOUT_MS=30000;
function oauthTerminalAvailable(){
  try{ return typeof location==='object' && !!location && location.origin===OAUTH_TERMINAL_PAGE_ORIGIN && window.__DERIV_OAUTH_STAGING_MODE!==true; }
  catch(e){ return false; }
}
function oauthTerminalStatus(text){
  try{ const api=window.__DERIV_MAIN_OAUTH; if(api && typeof api.setTerminalStatus==='function') api.setTerminalStatus(String(text).slice(0,480)); }catch(e){}
}
function clearOAuthTerminalState(){
  S.connectionMethod=''; S.oauthAccount=null; S.oauthRisk=null; S.oauthBlockingOrder=null; S.oauthServerBuild='';
  try{ window.__DERIV_OAUTH_TERMINAL_CONNECTED=false; window.__DERIV_OAUTH_TERMINAL_CONNECTING=false; }catch(e){}
}
// Only fixed, validated fields are accepted; broker text is never displayed.
function validOAuthRisk(risk){
  return !!risk && typeof risk==='object' && !Array.isArray(risk) &&
    typeof risk.currency==='string' && OAUTH_TERMINAL_CURRENCY_CODE.test(risk.currency) &&
    [risk.maxOrderStake,risk.dailyLossCap,risk.dailyUsed,risk.dailyRemaining].every(value=>typeof value==='string' && OAUTH_TERMINAL_AMOUNT.test(value)) &&
    (risk.budgetLimited===undefined || typeof risk.budgetLimited==='boolean') &&
    typeof risk.unit==='string' && risk.unit.length>0 && risk.unit.length<=80;
}
function validOAuthActiveOrder(order){
  if(order===null||order===undefined) return true;
  if(typeof order!=='object' || Array.isArray(order) || !OAUTH_BLOCKING_ORDER_STATES.has(order.state)) return false;
  return order.contractId===null || order.contractId===undefined || (typeof order.contractId==='string' && OAUTH_TERMINAL_CONTRACT_ID.test(order.contractId));
}
// Pre-flight copy for the server's OAuth limits. The server remains
// authoritative; this only stops an order that is already certain to be
// rejected, before a purchase request is written or sent.
// Whether the server's daily gross-buy cap applies to this connection. The cap is an
// operator setting, off by default, so the ledger reports budgetLimited:false on both
// account modes and the page must not turn that into "the day is spent" — that is what
// stopped the 03:00 demo session at ten orders and told the user a limit had been
// reached (audit 147/148), and what item 149 extended to Real accounts. A page with no
// snapshot yet is treated as limited, the conservative reading for a refusal.
function oauthDailyCapEnforced(){
  return !(S.connectionMethod==='oauth' && validOAuthRisk(S.oauthRisk) && S.oauthRisk.budgetLimited===false);
}
function oauthLimitMessage(amount){
  if(S.connectionMethod!=='oauth' || !validOAuthRisk(S.oauthRisk)) return '';
  const value=Number(amount), risk=S.oauthRisk;
  const max=Number(risk.maxOrderStake), remaining=Number(risk.dailyRemaining);
  if(!Number.isFinite(value) || value<=0 || !Number.isFinite(max) || !Number.isFinite(remaining)) return '';
  const tolerance=amountTolerance(value,max,remaining);
  if(value>max+tolerance) return `This order's ${risk.currency} ${fmtApproxAmount(value)} is above the server's ${risk.currency} ${risk.maxOrderStake} per-order limit; no purchase was sent.`;
  if(oauthDailyCapEnforced() && value>remaining+tolerance) return `This order's ${risk.currency} ${fmtApproxAmount(value)} is above the ${risk.currency} ${risk.dailyRemaining} of gross buy exposure the server allows today (UTC); no purchase was sent.`;
  return '';
}
// Shown inside the manual and Auto-Trader confirmations so the server's limits
// are visible at the moment of consent.
function oauthLimitNote(){
  if(S.connectionMethod!=='oauth' || !validOAuthRisk(S.oauthRisk)) return '';
  const risk=S.oauthRisk;
  if(!oauthDailyCapEnforced())
    return `\nServer-enforced limit: max ${risk.currency} ${risk.maxOrderStake} per order. The server applies no daily gross-buy cap to this connection, on either account mode: ${risk.currency} ${risk.dailyUsed} of routed stake has been bought today, and every order is still recorded in the server's ledger before it is sent. Orders placed outside this service are not counted.`;
  return `\nServer-enforced limit: max ${risk.currency} ${risk.maxOrderStake} per order; ${risk.currency} ${risk.dailyUsed} of ${risk.currency} ${risk.dailyLossCap} gross buy exposure used today (UTC), ${risk.currency} ${risk.dailyRemaining} remaining. Orders placed outside this service are not counted.`;
}
// The caps live on the server. Print whatever the server last reported so the
// page cannot drift from the enforced numbers. Before any snapshot exists the
// only number this page can honestly state is the per-order ceiling: the daily
// cap is an operator setting that is off by default (audit 149), so inventing a
// day total here would put a limit on screen the server does not apply.
function oauthCapCopy(){
  const risk=validOAuthRisk(S.oauthRisk)?S.oauthRisk:null;
  return {order:risk?fmtAccountAmount(risk.maxOrderStake):'1.00', day:risk?fmtAccountAmount(risk.dailyLossCap):'',
    dailyLimit:risk?oauthDailyCapEnforced():false};
}
// How many more routed orders today's server budget covers at a given stake.
// The budget is gross buy exposure per UTC day, so it caps the number of orders,
// not their outcome; it resets when the UTC day changes.
function oauthBudgetOrders(stake){
  if(S.connectionMethod!=='oauth' || !validOAuthRisk(S.oauthRisk)) return null;
  const value=Number(stake), risk=S.oauthRisk;
  const remaining=Number(risk.dailyRemaining), max=Number(risk.maxOrderStake);
  if(!Number.isFinite(value) || value<=0 || !Number.isFinite(remaining) || !Number.isFinite(max)) return null;
  // A stake above the per-order ceiling can never be routed, so it has no room
  // no matter what the daily budget holds. The two zero cases are different
  // problems and must not be reported as the same one.
  if(value>max+amountTolerance(value,max)) return {orders:0,reason:'stake-above-cap',remaining,stake:value,risk};
  // No daily cap on this account: only the per-order ceiling can refuse it.
  if(!oauthDailyCapEnforced()) return {orders:null,unlimited:true,reason:'',remaining,stake:value,risk};
  // A budget that cannot cover this stake is not the same as one with nothing
  // left in it: the first still has money the user can see, so saying it is
  // "used up" next to a positive remainder contradicts itself.
  if(remaining<=amountTolerance(remaining,value)) return {orders:0,reason:'budget-exhausted',remaining,stake:value,risk};
  if(remaining<value-amountTolerance(remaining,value)) return {orders:0,reason:'budget-below-stake',remaining,stake:value,risk};
  return {orders:Math.floor(remaining/value+amountTolerance(remaining,value)),reason:'',remaining,stake:value,risk};
}
function oauthBudgetRefusal(budget){
  if(!budget || budget.unlimited===true || budget.orders>0) return '';
  if(budget.reason==='stake-above-cap') return `The next stake of ${budget.risk.currency} ${fmtAccountAmount(budget.stake)} is above the server's ${budget.risk.currency} ${fmtAccountAmount(budget.risk.maxOrderStake)} per-order limit, so it cannot be routed; no order is sent.`;
  if(budget.reason==='budget-below-stake') return `Only ${budget.risk.currency} ${fmtAccountAmount(budget.remaining)} is left of the server's ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyLossCap)} gross buy exposure for today (UTC), which cannot cover the ${budget.risk.currency} ${fmtAccountAmount(budget.stake)} stake, so no order is sent. The budget resets at 00:00 UTC.`;
  return `The server's daily exposure budget for today (UTC) is used up: ${budget.risk.currency} ${fmtAccountAmount(budget.remaining)} left of the ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyLossCap)} gross buy exposure allowed. No order can be routed until 00:00 UTC.`;
}
function oauthBudgetNote(stake){
  const budget=oauthBudgetOrders(stake);
  if(!budget) return '';
  if(budget.unlimited===true)
    return `\nNO DAILY BUY-EXPOSURE CAP\nThe server applies no daily gross-buy cap to this connection, on either account mode: only the ${budget.risk.currency} ${fmtAccountAmount(budget.risk.maxOrderStake)} per-order limit applies, and ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyUsed)} of routed stake has been bought today. Every order is still recorded in the server's durable ledger before it is sent, and this session's own maximum loss, its two-losses-in-a-row rule and your Stop are the only things that end it early. On a Real account that means the losses this session allows are the limit, not a daily budget. Cancel keeps this session from starting.`;
  const risk=budget.risk, orders=budget.orders;
  const room=orders===0
    ? 'no further ordered stake is available today'
    : `enough for ${orders} more order${orders===1?'':'s'} at ${risk.currency} ${fmtAccountAmount(budget.stake)}`;
  return `\nServer budget today: ${risk.currency} ${fmtAccountAmount(risk.dailyRemaining)} of ${risk.currency} ${fmtAccountAmount(risk.dailyLossCap)} gross buy exposure left — ${room}. The budget resets at 00:00 UTC and counts orders routed through this service only.`;
}
// The Auto-Trader panel must not claim browser-only enforcement while the
// verified terminal routes every order through the server's durable ledger.
function renderAutoSessionScope(){
  const el=$('autoSessionScope'); if(!el) return;
  const oauth=S.connected && S.connectionMethod==='oauth';
  const caps=oauthCapCopy();
  el.textContent=oauth
    ? `Connected Demo and Real sessions send Deriv quote and buy requests through the server-verified terminal. The server caps every routed order at ${caps.order} in a durable ledger, ${caps.dailyLimit?`and this deployment also caps routed gross buy exposure at ${caps.day} per UTC day`:`and applies no daily gross-buy cap on either account mode${S.isDemo===true?' (this is a demo account)':''}`}, and refuses an order it cannot record. Starting the bot explicitly authorizes automatic buys for that session; Real mode can lose actual funds. Those caps cover orders routed through this service only: they are not net profit or loss, they cannot see trades placed elsewhere on the account, and there is no account-wide limit. Verify orders and open contracts in Deriv.`
    : "Connected Demo and Real sessions send Deriv quote and buy requests directly from this browser. Starting the bot explicitly authorizes automatic buys for that session; Real mode can lose actual funds. Risk checks and same-origin coordination, where available, are browser-local—not server-enforced or account-wide. Verify orders and open contracts in Deriv.";
}
// The server's caps are fixed amounts, so on a small balance they are a large
// share of the account. Say it in the same sentence as the caps instead of
// leaving the user to work out that the daily cap dwarfs a small account.
function smallBalanceExposureNote(){
  if(!S.connected || S.connectionMethod!=='oauth' || !validOAuthRisk(S.oauthRisk)) return '';
  const balance=Number(S.balance), risk=S.oauthRisk;
  const order=Number(risk.maxOrderStake), day=Number(risk.dailyLossCap);
  if(!Number.isFinite(balance) || balance<=0 || !Number.isFinite(order) || !Number.isFinite(day) || order<=0 || day<=0) return '';
  const orderShare=order/balance*100, dayShare=day/balance*100;
  if(!oauthDailyCapEnforced()){
    if(orderShare<5) return '';
    return ` Small-balance warning: at the last received ${risk.currency} ${fmtAccountAmount(balance)} balance, one routed order of ${risk.currency} ${risk.maxOrderStake} is about ${fmtPercent(orderShare)}% of the account. The server applies no daily cap.`;
  }
  if(orderShare<5 && dayShare<50) return '';
  // A daily cap larger than the balance can only be reached if earlier trades pay
  // out, so say that instead of implying the whole cap is spendable now.
  const dayText=dayShare>100?`about ${fmtPercent(dayShare)}% of the account, more than the balance itself`:`about ${fmtPercent(dayShare)}% of the account`;
  return ` Small-balance warning: at the last received ${risk.currency} ${fmtAccountAmount(balance)} balance, one routed order of ${risk.currency} ${risk.maxOrderStake} is about ${fmtPercent(orderShare)}%, and a full day at the ${risk.currency} ${risk.dailyLossCap} cap is ${dayText}.`;
}
// The order card described one connection method whichever one was live: a token
// connection talks to Deriv straight from the browser, but a verified terminal
// routes every proposal and purchase through the server, which is where the caps
// are enforced. Say which path this session actually uses.
function renderManualOrderScope(){
  const el=$('manualOrderScope'); if(!el) return;
  const routed=S.connected && S.connectionMethod==='oauth';
  el.textContent=routed
    ? `This verified terminal sends proposal and purchase requests through the server, which caps each routed order${oauthCapCopy().dailyLimit?' and the daily gross buy exposure':' and applies no daily cap'}. A fresh quote and explicit confirmation are required; Real-account trades can lose the full stake. If the last balance is over ${BALANCE_MAX_AGE_MS/1000} seconds old, the app refreshes it before buying. Trades placed elsewhere are outside ${oauthCapCopy().dailyLimit?'that budget':'those caps'}.`
    : 'The static app sends proposal and purchase requests directly from this browser to Deriv. A fresh quote and explicit confirmation are required; Real-account trades can lose the full stake. If the last balance is over 30 seconds old, the app refreshes it before buying. Browser-local checks do not cover other devices or total account activity.';
}
function renderOAuthTradingStatus(){
  renderAutoSessionScope();
  renderManualOrderScope();
  const el=$('oauthTradingLimits'); if(!el) return;
  if(!S.connected || S.connectionMethod!=='oauth'){
    const caps=oauthCapCopy(); el.textContent=`Each OAuth order is limited to ${caps.order} account-currency units${caps.dailyLimit?`, and this deployment also caps routed gross buy exposure at ${caps.day} per UTC day`:''}. The server reports usage only after it verifies a connected account.`;
    return;
  }
  const risk=S.oauthRisk;
  if(!validOAuthRisk(risk)){
    el.textContent='Server-enforced order limits are unavailable for this connection; the server may reject purchases.';
    return;
  }
  const blocking=S.oauthBlockingOrder?' An unresolved order is blocking new purchases; check Deriv and reconnect after it is settled.':'';
  const buildText=S.oauthServerBuild?` Server build ${S.oauthServerBuild}.`:'';
  el.textContent=oauthDailyCapEnforced()
    ? `Server-enforced limits for ${S.accountId}: at most ${risk.currency} ${risk.maxOrderStake} per order; ${risk.currency} ${risk.dailyUsed} of ${risk.dailyLossCap} gross buy exposure used today (UTC); ${risk.currency} ${risk.dailyRemaining} remaining. Only orders routed through this service are counted.${buildText}${smallBalanceExposureNote()}${blocking}`
    : `Server-enforced limits for ${S.accountId}: at most ${risk.currency} ${risk.maxOrderStake} per order. The server applies no daily gross-buy cap on either account mode; ${risk.currency} ${risk.dailyUsed} of routed stake has been bought today. Only orders routed through this service are counted.${buildText}${smallBalanceExposureNote()}${blocking}`;
}
function applyOAuthTerminalStatus(message){
  if(!message || typeof message!=='object' || Array.isArray(message)) return false;
  if(!validOAuthRisk(message.risk) || message.risk.currency!==S.currency) return false;
  if(message.activeOrder!==undefined && !validOAuthActiveOrder(message.activeOrder)) return false;
  // The backend names the commit it was built from so a stale deploy is visible
  // instead of guessed at. A malformed or absent tag is ignored rather than trusted
  // or echoed, and never stops a verified connection from being used (audit 152).
  if(message.build!==undefined) S.oauthServerBuild=/^[a-f0-9]{7,40}$/.test(String(message.build))?String(message.build):'';
  S.oauthRisk=message.risk;
  if(message.activeOrder!==undefined) S.oauthBlockingOrder=message.activeOrder||null;
  renderOAuthTradingStatus();
  return true;
}
function handleOAuthTerminalMessage(d,ws){
  if(ws!==S.ws || !d || typeof d!=='object' || Array.isArray(d)) return;
  if(d.type==='ready' || d.type==='risk'){ applyOAuthTerminalStatus(d); return; }
  const clockHandled=handleBrokerClockMessage(d,ws);
  const marketHandled=handleMarketDiscovery(d,ws);
  const availabilityHandled=handleContractAvailability(d,ws);
  const autoOfferingsHandled=handleAutoOfferingsMessage(d,ws);
  const rejectedProbeHandled=handleRejectedQuoteProbe(d,ws);
  const quoteComparisonHandled=handleReadOnlyQuoteComparison(d,ws);
  const portfolioHandled=handlePortfolioMessage(d,ws);
  const statementHandled=handleStatementMessage(d,ws);
  const monitorHandled=handleQuoteMonitorMessage(d,ws);
  const pairHandled=handlePairQuoteMessage(d,ws);
  const previewHandled=handleManualQuotePreviewMessage(d,ws);
  const recoveryHandled=handleRecoveryMessage(d,ws);
  const balanceHandled=handleBalanceMessage(d,ws);
  if(d.tick) handleTickMessage(d,ws);
  // An error correlated with our own pending order is already explained by the
  // order handler; do not add a second, less specific message.
  const orderError=!!(d.error && S.manualOrder && d.req_id===S.manualOrder.req);
  handleManualOrderMessage(d,ws);
  if(!recoveryHandled) handleAccountContractMessage(d,ws);
  if(d.error && !orderError && !clockHandled && !autoOfferingsHandled && !rejectedProbeHandled && !quoteComparisonHandled && !availabilityHandled && !marketHandled && !portfolioHandled && !statementHandled && !monitorHandled && !pairHandled && !previewHandled && !recoveryHandled && !balanceHandled){ logConn('Deriv error: '+safeBrokerErrorCode(d.error)+'. Check Deriv.'); toast('Deriv error: '+safeBrokerErrorCode(d.error)+'.'); }
}
function acceptOAuthTerminalReady(message,selection){
  const account=message?.account;
  if(!account || typeof account!=='object' || Array.isArray(account)) return null;
  const {accountId,mode,currency,balance}=account;
  if(accountId!==selection.accountId || mode!==selection.mode) return null;
  if(typeof currency!=='string' || !OAUTH_TERMINAL_CURRENCY_CODE.test(currency) || currency!==selection.currency) return null;
  if(typeof balance!=='number' || !Number.isFinite(balance) || balance<0) return null;
  if(!validOAuthRisk(message.risk) || message.risk.currency!==currency) return null;
  if(!validOAuthActiveOrder(message.activeOrder)) return null;
  // The backend's build tag travels with the verified account so the panel can name
  // the server build. Only a hex commit is kept; anything else is ignored (audit 152).
  const build=/^[a-f0-9]{7,40}$/.test(String(message.build??''))?String(message.build):'';
  return {accountId,mode,currency,balance,risk:message.risk,activeOrder:message.activeOrder||null,build};
}
function activateOAuthTerminal(ws,ready){
  // Activate the live feed first so the saved simulation snapshot keeps the
  // simulated balance, exactly as the legacy connection path does.
  activateLiveFeed(ws);
  S.connected=true;
  S.balance=ready.balance; S.balanceReceivedAt=Date.now();
  S.currency=ready.currency; S.isDemo=ready.mode==='demo';
  S.accountId=ready.accountId; S.accountName=ready.accountId;
  S.connectionMethod='oauth'; S.token='';
  S.oauthAccount={accountId:ready.accountId,mode:ready.mode,currency:ready.currency};
  S.oauthRisk=ready.risk; S.oauthBlockingOrder=ready.activeOrder; S.oauthServerBuild=ready.build||'';
  verifiedRealConnection=ready.mode==='real'?{ws,accountId:ready.accountId,currency:ready.currency}:null;
  try{localStorage.setItem('dbx_isdemo',S.isDemo?'1':'0');}catch(e){}
  clearBalanceRequest(); clearTimeout(_connTimer);
  setConnecting(false);
  try{ window.__DERIV_OAUTH_TERMINAL_CONNECTED=true; window.__DERIV_OAUTH_TERMINAL_CONNECTING=false; }catch(e){}
  updateConnUI(); resumeAccountTracking(ws); renderOAuthTradingStatus();
  logConn(`✅ OAuth ${ready.mode==='demo'?'demo':'real'} account ${ready.accountId} verified by the server. Balance: ${ready.currency} ${fmtAccountAmount(ready.balance)}.`);
  toast(`Connected to Deriv — ${ready.currency} ${fmtAccountAmount(ready.balance)}${ready.mode==='demo'?' (Demo)':' (Real)'}`,{connection:true});
  oauthTerminalStatus(`Connected to ${ready.mode==='demo'?'Demo':'Real'} account ${ready.accountId} (${ready.currency} ${fmtAccountAmount(ready.balance)}). Manual orders and Auto-Trader use this verified connection; the server enforces its limits.`);
}
// Automatic recovery for an established OAuth terminal that drops without the
// user asking (network change, sleep, backend deploy). Bounded: at most three
// attempts, then a plain instruction. It reopens only the connection — never a
// bot session, and never an order.
const OAUTH_RECONNECT_DELAYS=[2000,5000,10000];
let _oauthReconnectToken=0,_oauthReconnectInFlight=false;
function cancelOAuthReconnect(){ _oauthReconnectToken++; }
// Signing out of the secure session must also stop any pending recovery.
try{ window.cancelOAuthReconnect=cancelOAuthReconnect; }catch(e){}
function scheduleOAuthReconnect(account){
  if(!account || typeof account.accountId!=='string' || !['demo','real'].includes(account.mode)) return;
  const label=account.mode==='demo'?'Demo':'Real';
  const token=++_oauthReconnectToken;
  let attempt=0;
  const step=()=>{
    if(token!==_oauthReconnectToken) return;
    if(S.connected || _connecting) return;
    if(attempt>=OAUTH_RECONNECT_DELAYS.length){
      const message=`The secure terminal connection to ${label} account ${account.accountId} dropped and could not be restored automatically after ${OAUTH_RECONNECT_DELAYS.length} attempts. Use Connect selected account; if the secure session expired, sign in again.`;
      logConn(message); oauthTerminalStatus(message); return;
    }
    const delay=OAUTH_RECONNECT_DELAYS[attempt]; attempt++;
    const starting=`The secure terminal connection closed. Reconnecting to ${label} account ${account.accountId} automatically — attempt ${attempt} of ${OAUTH_RECONNECT_DELAYS.length}…`;
    logConn(starting); oauthTerminalStatus(starting);
    setTimeout(async()=>{
      if(token!==_oauthReconnectToken || S.connected || _connecting) return;
      let ok=false;
      _oauthReconnectInFlight=true;
      try{ ok=await connectDerivOAuth({...account}); }catch(e){ ok=false; }
      finally{ _oauthReconnectInFlight=false; }
      if(token!==_oauthReconnectToken) return;
      if(ok){
        const done=`Reconnected automatically to ${label} account ${account.accountId}.`;
        logConn(`✅ ${done}`); oauthTerminalStatus(done); return;
      }
      step();
    },delay);
  };
  step();
}
// Resolves true only after the server has verified the selected account and
// returned its broker balance. Any mismatch closes the socket without adopting
// account data.
function connectDerivOAuth(selection){
  // A deliberate connection attempt supersedes any pending automatic recovery.
  if(!_oauthReconnectInFlight) cancelOAuthReconnect();
  return new Promise(resolve=>{
    if(!oauthTerminalAvailable()){ oauthTerminalStatus('Secure Deriv sign-in is unavailable on this page.'); return resolve(false); }
    const s=selection && typeof selection==='object' ? selection : null;
    if(!s || typeof s.accountId!=='string' || !OAUTH_TERMINAL_ACCOUNT_ID.test(s.accountId) || !['demo','real'].includes(s.mode) || typeof s.currency!=='string' || !OAUTH_TERMINAL_CURRENCY_CODE.test(s.currency)){
      oauthTerminalStatus('Select an active Demo or Real account before connecting.'); return resolve(false);
    }
    if(S.connected && S.connectionMethod==='oauth' && S.oauthAccount?.accountId===s.accountId && S.oauthAccount?.mode===s.mode && S.ws?.readyState===1){
      oauthTerminalStatus(`Already connected to ${s.accountId}.`); return resolve(true);
    }
    if(S.openContracts.length){ oauthTerminalStatus('Wait for simulated contracts to settle before connecting.'); return resolve(false); }
    if(_connecting){ oauthTerminalStatus('A terminal connection attempt is already in progress.'); return resolve(false); }
    if(S.connected || S.ws) disconnectDeriv({preserveToken:true});
    if(S.auto.running) stopAutoTrader('Account connection changed.');
    const generation=++_connectionGeneration;
    let settled=false, ws;
    const settle=value=>{ if(settled) return false; settled=true; clearTimeout(timer); clearTimeout(_connTimer); setConnecting(false); try{window.__DERIV_OAUTH_TERMINAL_CONNECTING=false;}catch(e){} resolve(value===true); return true; };
    const abandon=(reason,mismatch=false)=>{
      if(settled) return;
      const wasOAuth=S.connectionMethod==='oauth';
      if(mismatch || wasOAuth){ S.connectionMethod=''; }
      try{ ws&&ws.close(); }catch(e){}
      if(S.ws===ws) S.ws=null;
      if(mismatch){
        try{ window.__DERIV_OAUTH_TERMINAL_CONNECTED=false; }catch(e){}
        S.accountId=''; S.connected=false;
      }
      settle(false);
      logConn(reason); toast(reason); oauthTerminalStatus(reason);
    };
    const timer=setTimeout(()=>abandon('The secure terminal connection timed out. No account details were accepted.'),OAUTH_TERMINAL_TIMEOUT_MS);
    try{ ws=new WebSocket(OAUTH_TERMINAL_SOCKET); }
    catch(e){ abandon('A secure terminal connection could not be opened in this browser. No account details were accepted.'); return; }
    if(!ws || typeof ws.send!=='function'){ abandon('A secure terminal connection could not be opened in this browser. No account details were accepted.'); return; }
    S.ws=ws; setConnecting(true);
    try{ window.__DERIV_OAUTH_TERMINAL_CONNECTING=true; window.__DERIV_OAUTH_TERMINAL_CONNECTED=false; }catch(e){}
    _connTimer=setTimeout(()=>{ if(!settled && S.ws===ws && ws.readyState!==1){ abandon('The secure terminal connection did not open. No account details were accepted.'); } },15000);
    ws.onopen=()=>{
      if(generation!==_connectionGeneration || S.ws!==ws) return;
      clearTimeout(_connTimer);
      try{ ws.send(JSON.stringify({accountId:s.accountId,mode:s.mode})); }
      catch(e){ abandon('The secure terminal selection could not be sent. No account details were accepted.'); }
    };
    ws.onmessage=event=>{
      if(generation!==_connectionGeneration || S.ws!==ws) return;
      let d; try{ d=JSON.parse(event.data); }catch(e){ return; }
      if(d && typeof d==='object' && !Array.isArray(d) && d.type==='ready'){
        if(settled) return;
        const ready=acceptOAuthTerminalReady(d,s);
        if(!ready){ abandon('The server did not confirm the selected Demo or Real account. No account details were accepted.',true); return; }
        settle(true);
        activateOAuthTerminal(ws,ready);
        return;
      }
      if(d && typeof d==='object' && !Array.isArray(d) && d.type==='risk'){ applyOAuthTerminalStatus(d); return; }
      if(!S.connected || S.connectionMethod!=='oauth') return;
      handleOAuthTerminalMessage(d,ws);
    };
    ws.onclose=ev=>{
      if(generation!==_connectionGeneration){ if(!settled) settle(false); return; }
      const pending=!settled;
      if(S.ws!==ws){ if(pending) settle(false); return; }
      clearTimeout(_connTimer);
      const wasOAuth=S.connectionMethod==='oauth';
      const previousAccount=wasOAuth&&S.oauthAccount?{...S.oauthAccount}:null;
      S.ws=null;
      if(pending){ abandon('The secure terminal connection closed before the account was verified. No account was connected.',true); return; }
      if(S.auto.running && S.auto.mode==='account') stopAutoTrader('Deriv connection closed.');
      stopQuoteMonitor('Connection closed; observation incomplete.');
      failManualOrder('Connection closed; check your Deriv account before placing another order.');
      S.connected=false; S.accountId=''; clearBalanceRequest(); S.balanceReceivedAt=null; clearRecoveryRequests(); invalidatePortfolio();
      if(wasOAuth) clearOAuthTerminalState();
      restoreSimulationFeed(); updateConnUI(); renderAccountTracking();
      logConn(`Secure terminal closed (code ${Number.isInteger(ev?.code)?ev.code:'unknown'}).`);
      if(previousAccount) scheduleOAuthReconnect(previousAccount);
      else oauthTerminalStatus('The secure terminal connection closed. Reconnect the selected account to trade.');
    };
    ws.onerror=()=>{ if(generation===_connectionGeneration) logConn('Secure terminal connection error.'); };
  });
}
function derivURL(ep){ return `${ep||DERIV_ENDPOINTS[0]}?app_id=${encodeURIComponent(S.appId||'1089')}`; }
// Optional reconnect survives reload in this tab, not an explicit disconnect.
// Session storage is readable by scripts/extensions with access to this origin.
const SESSION_TOKEN_KEY='dbx_tab_connection';
function clearTabConnection(){ try{sessionStorage.removeItem(SESSION_TOKEN_KEY); return true;}catch(e){return false;} }
function saveTabConnection(){
  if(S.connectionMethod==='oauth'){clearTabConnection();return;}
  if(!$('rememberTab') || !$('rememberTab').checked){ clearTabConnection(); return; }
  if(!S.connected || !S.token) return;
  try{ sessionStorage.setItem(SESSION_TOKEN_KEY,JSON.stringify({token:S.token,isDemo:S.isDemo})); }
  catch(e){ $('rememberTab').checked=false; toast('Tab storage is unavailable; reconnect after refresh.'); }
}
function restoreTabConnection(){
  try{
    const raw=sessionStorage.getItem(SESSION_TOKEN_KEY); if(!raw) return;
    const saved=JSON.parse(raw);
    if(!saved || typeof saved.token!=='string' || !saved.token || typeof saved.isDemo!=='boolean'){ clearTabConnection(); return; }
    if(S.token){ clearTabConnection(); return; } // OAuth callback takes precedence.
    S.token=saved.token; S.isDemo=saved.isDemo;
    if($('rememberTab')) $('rememberTab').checked=true;
    return true;
  }catch(e){ clearTabConnection(); }
}
function updateTabReconnect(){
  if(!$('rememberTab').checked){
    if(!clearTabConnection()){ $('rememberTab').checked=true; return toast('Could not clear tab storage. Close this tab or clear site data.'); }
    const stopAttempt=!!_reconnectExpected && !S.connected && (!!S.ws || _connecting);
    cancelReconnect(); if(stopAttempt) disconnectDeriv({preserveToken:true}); return;
  }
  if(S.connected) saveTabConnection();
}
let _epIdx=0, _connTimer=null, _connectionGeneration=0, _connecting=false, _restAbort=null;
let _reconnectTimer=null, _reconnectAttempts=0, _reconnectExpected=null, _autoStartBlocked=false;
function cancelReconnect(){
  clearTimeout(_reconnectTimer); _reconnectTimer=null; _reconnectAttempts=0; _reconnectExpected=null;
}
function scheduleReconnect(){
  if(!_reconnectExpected || !$('rememberTab')?.checked || !S.token || S.connected || _reconnectTimer) return;
  if(_reconnectAttempts>=3){ logConn('Automatic reconnect stopped after three attempts. Reconnect manually.'); cancelReconnect(); return; }
  const delay=1000*2**_reconnectAttempts, generation=_connectionGeneration;
  _reconnectAttempts++;
  logConn(`Automatic reconnect attempt ${_reconnectAttempts} of 3 scheduled. Bot and monitor remain stopped.`);
  _reconnectTimer=setTimeout(()=>{
    _reconnectTimer=null;
    if(generation!==_connectionGeneration || !$('rememberTab')?.checked || !S.token || !_reconnectExpected || S.connected) return;
    connectDeriv(true).catch(()=>{setConnecting(false); scheduleReconnect();});
  },delay);
}
function rememberDisconnect(){
  if(S.connected && S.accountId && S.currency && $('rememberTab')?.checked && S.token)
    _reconnectExpected={accountId:S.accountId,currency:S.currency,isDemo:S.isDemo};
  if(!disarmDemoAutoStart(false)){ _autoStartBlocked=true; logConn('Could not cancel automatic demo start. Close this tab or clear site data.'); }
}
function reconnectAccountMatches(id,currency,isDemo){
  return !_reconnectExpected || (String(id||'')===_reconnectExpected.accountId && currency===_reconnectExpected.currency && isDemo===_reconnectExpected.isDemo);
}
function reconnectSucceeded(){ cancelReconnect(); }

function setConnecting(value){
  _connecting=value;
  const button=$('connectBtn');
  if(button){ button.disabled=value; button.textContent=value?'Connecting…':'Connect & authorize'; }
}
async function fetchDerivWithTimeout(url,options={}){
  const requestOptions={cache:'no-store',redirect:'error',...options,referrerPolicy:'no-referrer'};
  if(typeof AbortController==='undefined') return fetch(url,requestOptions);
  const controller=new AbortController(); _restAbort=controller;
  let timedOut=false;
  const timeout=setTimeout(()=>{timedOut=true; controller.abort();},12000);
  try{ return await fetch(url,{...requestOptions,signal:controller.signal}); }
  catch(e){ if(timedOut){const err=new Error('request timed out');err.name='TimeoutError';throw err;} throw e; }
  finally{clearTimeout(timeout); if(_restAbort===controller) _restAbort=null;}
}
async function connectDeriv(isReconnect=false){
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return toast('Legacy Deriv trading connections are disabled in staging mode.');
  if(!isReconnect) cancelReconnect();
  if(_connecting) return toast('Connection attempt already in progress.');
  if(S.openContracts.length) return toast('Wait for simulated contracts to settle before connecting.');
  const appId = isReconnect?S.appId:($('appIdInput').value.trim()||'1089');
  if(!validAppIdFormat(appId) || (/^[0-9]+$/.test(appId) && !validDerivAppId(appId))) return toast('Enter a valid Deriv App ID using letters, numbers, hyphens or underscores. Do not enter a token here.');
  if(S.ws) disconnectDeriv({preserveToken:true});
  if(S.auto.running) stopAutoTrader();
  const generation=++_connectionGeneration;
  const token = isReconnect?S.token:($('tokenInput').value.trim()||S.token);
  if(!token){ setConnecting(false); return toast('Enter an API token to connect.'); }
  setConnecting(true);
  if(S.token && token!==S.token) clearTabConnection();
  S.appId=appId; S.token=token; $('tokenInput').value='';
  try{localStorage.setItem('dbx_appid',appId); localStorage.removeItem('dbx_token');}catch(e){}
  _epIdx=0;
  // Try new Deriv API (api.derivws.com) first
  if(token){
    logConn('Connecting to Deriv API…');
    try{
      const headers={'Authorization':`Bearer ${token}`,'Content-Type':'application/json'};
      if(appId && appId!=='1089') headers['Deriv-App-ID']=appId;
      const accRes=await fetchDerivWithTimeout('https://api.derivws.com/trading/v1/options/accounts',{headers});
      if(generation!==_connectionGeneration) return;
      if(accRes.ok){
        const accData=await accRes.json();
        if(generation!==_connectionGeneration) return;
        const list=accData.data||accData.accounts||accData||[];
        if(Array.isArray(list) && list.length>0){
          logConn(`Accounts from Deriv: ${list.map(a=>`${a.account_id||a.id||a.loginid}(${a.account_type||(a.is_virtual?'demo':'real')})`).join(', ')}`);
          const target=list.find(a=>{ const matchesMode=S.isDemo?isVerifiedDemoAccount(a):((a.account_type==='real'||a.is_virtual===0||a.is_virtual===false) && a.account_type!=='demo' && a.is_virtual!==1 && a.is_virtual!==true); return matchesMode && (!_reconnectExpected || (String(a.account_id||a.id||a.loginid||'')===_reconnectExpected.accountId && a.currency===_reconnectExpected.currency)); });
          if(!target){ logConn('No account matching the selected Demo/Real mode was returned.'); toast('No account matches the selected mode.'); setConnecting(false); cancelReconnect(); return; }
          const accId=target.account_id||target.id||target.loginid;
          if(!accId){ logConn('Selected account has no usable ID.'); setConnecting(false); cancelReconnect(); return; }
          logConn(`✅ Found account ${accId}. Requesting WebSocket OTP…`);
          const otpRes=await fetchDerivWithTimeout(`https://api.derivws.com/trading/v1/options/accounts/${encodeURIComponent(accId)}/otp`,{method:'POST',headers});
          if(generation!==_connectionGeneration) return;
          if(otpRes.ok){
            const otpData=await otpRes.json();
            if(generation!==_connectionGeneration) return;
            const wsUrl=otpData.url||(otpData.data&&otpData.data.url)||`wss://api.derivws.com/trading/v1/options/ws/${S.isDemo?'demo':'real'}?otp=${otpData.otp||(otpData.data&&otpData.data.otp)}`;
            if(!isTrustedDerivSocketURL(wsUrl)) throw new Error('Deriv returned an untrusted WebSocket URL');
            openNewDerivWS(wsUrl, target);
            return;
          }else{
            logConn(`Deriv OTP request returned HTTP ${otpRes.status || 'error'}.`);
            if(otpRes.status===401 || otpRes.status===403) logConn('REST authorization was rejected; trying legacy WebSocket authorization for compatibility. If it also fails, check the API token and its permissions.');
          }
        }else logConn('Deriv returned no accounts.');
      }else{
        logConn(`Deriv account request returned HTTP ${accRes.status || 'error'}.`);
        if(accRes.status===401 || accRes.status===403) logConn('REST authorization was rejected; trying legacy WebSocket authorization for compatibility. If it also fails, check the API token and its permissions.');
      }
    }catch(e){ if(generation!==_connectionGeneration) return; logConn(e.name==='TimeoutError'?'Deriv REST request timed out.':'Deriv REST request failed (network, browser policy, or invalid response).'); }
  }
  if(generation!==_connectionGeneration) return;
  // A newer alphanumeric REST ID is not interchangeable with a legacy WebSocket
  // ID; never send it or its token to the legacy authorization flow.
  if(!validDerivAppId(appId)){
    logConn('REST connection failed. New-format App IDs do not use the legacy fallback; check application type and token permissions with Deriv.');
    setConnecting(false); cancelReconnect(); return;
  }
  logConn('Trying the legacy WebSocket.');
  tryConnect(token);
}
function openNewDerivWS(wsUrl, acc){
  if(!isTrustedDerivSocketURL(wsUrl)) throw new Error('Untrusted Deriv WebSocket URL');
  try{ if(S.ws) S.ws.close(); }catch(e){}
  const ws=new WebSocket(wsUrl); S.ws=ws;
  clearTimeout(_connTimer); _connTimer=setTimeout(()=>{if(S.ws===ws && ws.readyState===0){logConn('WebSocket connection timed out.'); ws.close();}},10000);
  ws.onopen=()=>{
    if(S.ws!==ws) return;
    clearTimeout(_connTimer);
    if(!reconnectAccountMatches(acc.account_id||acc.loginid||acc.id,acc.currency,isVerifiedDemoAccount(acc))){ logConn('Reconnect account changed; reconnect manually.'); cancelReconnect(); ws.close(); return; }
    reconnectSucceeded(); activateLiveFeed(ws);
    setConnecting(false); S.connected=true; S.balance=parseAccountBalance(acc.balance); S.balanceReceivedAt=Number.isFinite(S.balance)?Date.now():null; S.currency=validAccountCurrency(acc.currency)?acc.currency:''; clearBalanceRequest();
    S.isDemo=isVerifiedDemoAccount(acc); S.accountId=String(acc.account_id||acc.loginid||acc.id||''); verifiedRealConnection=isVerifiedRealAccount(acc)?{ws,accountId:S.accountId,currency:S.currency}:null; S.accountName=S.accountId||'Deriv';
    updateConnUI(); resumeAccountTracking(ws); saveTabConnection();
    logConn(`✅ Connected & Authorized! Balance: ${S.currency} ${fmtAccountAmount(S.balance)} (${S.isDemo?'Demo':'Real'})`);
    toast(`Connected to Deriv — ${S.currency} ${fmtAccountAmount(S.balance)}`,{connection:true});
    subscribeAccountBalance(ws);
    fetchPortfolio(false);
  };
  ws.onmessage=instrumentFeedMessages(ws,(ev)=>{
    if(S.ws!==ws) return;
    let d; try{d=JSON.parse(ev.data);}catch(e){return;}
    const clockHandled=handleBrokerClockMessage(d,ws);
    const marketHandled=handleMarketDiscovery(d,ws);
    const availabilityHandled=handleContractAvailability(d,ws);
    const autoOfferingsHandled=handleAutoOfferingsMessage(d,ws);
    const rejectedProbeHandled=handleRejectedQuoteProbe(d,ws);
    const quoteComparisonHandled=handleReadOnlyQuoteComparison(d,ws);
    const portfolioHandled=handlePortfolioMessage(d,ws);
    const statementHandled=handleStatementMessage(d,ws);
    const monitorHandled=handleQuoteMonitorMessage(d,ws);
    const pairHandled=handlePairQuoteMessage(d,ws);
    const previewHandled=handleManualQuotePreviewMessage(d,ws);
    const recoveryHandled=handleRecoveryMessage(d,ws);
    const balanceHandled=handleBalanceMessage(d,ws);
    if(d.tick) handleTickMessage(d,ws);
    handleManualOrderMessage(d, ws);
    if(!recoveryHandled) handleAccountContractMessage(d,ws);
    // Account settlement is not yet reconciled into simulator statistics.
    if(d.error && !clockHandled && !autoOfferingsHandled && !rejectedProbeHandled && !quoteComparisonHandled && !availabilityHandled && !marketHandled && !portfolioHandled && !statementHandled && !monitorHandled && !pairHandled && !previewHandled && !recoveryHandled && !balanceHandled){ logConn('Deriv error: '+safeBrokerErrorCode(d.error)+'. Check Deriv.'); toast('Deriv error: '+safeBrokerErrorCode(d.error)+'.'); }
  });
  ws.onclose=(ev)=>{ if(S.ws!==ws) return; clearTimeout(_connTimer); rememberDisconnect(); if(S.auto.running && S.auto.mode==='account') stopAutoTrader('Deriv connection closed.'); stopQuoteMonitor('Connection closed; observation incomplete.'); failManualOrder('Connection closed; check your Deriv account before placing another order.'); logConn(`WebSocket closed (code ${Number.isInteger(ev.code)?ev.code:'unknown'}).`); S.connected=false; setConnecting(false); S.accountId=''; S.ws=null; clearBalanceRequest(); S.balanceReceivedAt=null; clearRecoveryRequests(); invalidatePortfolio(); restoreSimulationFeed(); updateConnUI(); renderAccountTracking(); scheduleReconnect(); };
  ws.onerror=()=>{ logConn('WebSocket error.'); };
}
function tryConnect(token){
  try{ if(S.ws) S.ws.close(); }catch(e){}
  clearTimeout(_connTimer);
  const ep=DERIV_ENDPOINTS[_epIdx];
  logConn(`Connecting to Deriv WebSocket API (endpoint ${_epIdx+1} of ${DERIV_ENDPOINTS.length})…`);
  let authorized=false,terminalFailureMessage='';
  let ws; try{ ws=new WebSocket(derivURL(ep)); }catch(e){ setConnecting(false); logConn('⚠️ WebSocket could not be created in this browser.'); scheduleReconnect(); return; }
  S.ws=ws;
  _connTimer=setTimeout(()=>{ if(ws.readyState===0){ logConn('⏱️ Connection timed out — trying next endpoint…'); try{ws.close();}catch(e){} } }, 10000);
  ws.onopen=()=>{
    clearTimeout(_connTimer);
    if(S.ws!==ws) return;
    logConn('✅ WebSocket open.');
    ws.send(JSON.stringify({active_symbols:'brief', req_id:2}));
    if(token){ ws.send(JSON.stringify({authorize:token, req_id:3})); logConn('Authorizing token…'); _connTimer=setTimeout(()=>{if(S.ws===ws && !authorized){logConn('Authorization timed out.'); ws.close();}},10000); }
    else logConn('No token supplied. Paste a token to connect.');
  };
  ws.onmessage=instrumentFeedMessages(ws,(ev)=>{
    if(S.ws!==ws) return;
    let d; try{d=JSON.parse(ev.data);}catch(e){return;}
    const clockHandled=handleBrokerClockMessage(d,ws);
    const marketHandled=handleMarketDiscovery(d,ws);
    const availabilityHandled=handleContractAvailability(d,ws);
    const autoOfferingsHandled=handleAutoOfferingsMessage(d,ws);
    const rejectedProbeHandled=handleRejectedQuoteProbe(d,ws);
    const quoteComparisonHandled=handleReadOnlyQuoteComparison(d,ws);
    const portfolioHandled=handlePortfolioMessage(d,ws);
    const statementHandled=handleStatementMessage(d,ws);
    const monitorHandled=handleQuoteMonitorMessage(d,ws);
    const pairHandled=handlePairQuoteMessage(d,ws);
    const previewHandled=handleManualQuotePreviewMessage(d,ws);
    const recoveryHandled=handleRecoveryMessage(d,ws);
    const balanceHandled=handleBalanceMessage(d,ws);
    if(d.tick) handleTickMessage(d,ws);
    if(d.active_symbols && marketHandled){ logConn(`Received ${d.active_symbols.length} market entries from Deriv.`); }
    if(d.authorize && d.req_id===3 && !authorized){ if(!reconnectAccountMatches(d.authorize.loginid,d.authorize.currency,isVerifiedDemoAccount(d.authorize))){terminalFailureMessage='Reconnect account changed; reconnect manually. No other endpoint will be tried.';logConn(terminalFailureMessage);cancelReconnect();ws.close();return;} clearTimeout(_connTimer); reconnectSucceeded(); authorized=true; activateLiveFeed(ws); setConnecting(false); S.connected=true; S.balance=parseAccountBalance(d.authorize.balance); S.balanceReceivedAt=Number.isFinite(S.balance)?Date.now():null; S.currency=validAccountCurrency(d.authorize.currency)?d.authorize.currency:''; clearBalanceRequest(); S.isDemo=isVerifiedDemoAccount(d.authorize); S.accountId=String(d.authorize.loginid||''); verifiedRealConnection=isVerifiedRealAccount(d.authorize)?{ws,accountId:S.accountId,currency:S.currency}:null; S.accountName=S.accountId||'Deriv'; updateConnUI(); resumeAccountTracking(ws); saveTabConnection(); subscribeAccountBalance(ws); logConn(`✅ Authorized! Balance: ${S.currency} ${fmtAccountAmount(S.balance)} (${S.isDemo?'Demo':'Real'} account)`); toast('Connected to Deriv — balance '+fmtAccountAmount(S.balance)); fetchPortfolio(); }
    if(d.error && !clockHandled && !autoOfferingsHandled && !rejectedProbeHandled && !quoteComparisonHandled && !availabilityHandled && !marketHandled && !portfolioHandled && !statementHandled && !monitorHandled && !pairHandled && !previewHandled && !recoveryHandled && !balanceHandled){ logConn('Deriv error: '+safeBrokerErrorCode(d.error)+'. Check Deriv.'); toast('Deriv error: '+safeBrokerErrorCode(d.error)+'.'); if(d.req_id===3 && !authorized){ terminalFailureMessage='Legacy WebSocket authorization was rejected. Check the API token and its permissions; no further endpoints will be tried.';cancelReconnect();ws.close();return; } }
    handleManualOrderMessage(d, ws);
    if(!recoveryHandled) handleAccountContractMessage(d,ws);
    if(d.history){ /* journal sync */ }
    if(d.contract){ /* open contract update */ }
  });
  ws.onclose=(ev)=>{
    if(S.ws!==ws) return;
    const wasConnected=S.connected; rememberDisconnect();
    if(S.auto.running && S.auto.mode==='account') stopAutoTrader('Deriv connection closed.');
    stopQuoteMonitor('Connection closed; observation incomplete.');
    failManualOrder('Connection closed; check your Deriv account before placing another order.');
    clearTimeout(_connTimer);
    logConn(`WebSocket closed (code ${Number.isInteger(ev.code)?ev.code:'unknown'}).`);
    const fallbackPending=!S.connected && !terminalFailureMessage && _epIdx < DERIV_ENDPOINTS.length-1;
    if(fallbackPending){ const failedEndpoint=_epIdx+1;_epIdx++;logConn(`Legacy WebSocket endpoint ${failedEndpoint} closed; trying endpoint ${_epIdx+1} of ${DERIV_ENDPOINTS.length}…`);const generation=_connectionGeneration;setTimeout(()=>{if(generation===_connectionGeneration)tryConnect(token);},800); }
    else if(!S.connected){ setConnecting(false); logConn(terminalFailureMessage||`Could not connect after all ${DERIV_ENDPOINTS.length} legacy WebSocket endpoints. Check browser/network WebSocket access, App ID and token permissions, then retry.`); }
    S.connected=false; S.accountId=''; S.ws=null; clearBalanceRequest(); S.balanceReceivedAt=null; clearRecoveryRequests(); invalidatePortfolio(); restoreSimulationFeed(); updateConnUI(); renderAccountTracking();
    if(wasConnected || !fallbackPending) scheduleReconnect();
  };
  ws.onerror=()=>{ logConn('WebSocket error — check app_id / network.'); };
}
function disconnectDeriv(options={}){ cancelOAuthReconnect(); const wasOAuth=S.connectionMethod==='oauth'||!!S.oauthAccount; verifiedRealConnection=null; cancelReconnect(); stopQuoteMonitor('Disconnected; observation incomplete.'); const autoCleared=disarmDemoAutoStart(false); let storageCleared=true; ++_connectionGeneration; setConnecting(false); if(_restAbort){_restAbort.abort(); _restAbort=null;} clearTimeout(_connTimer); if(S.auto.running) stopAutoTrader('Account disconnected.'); const ws=S.ws; S.ws=null; try{ws&&ws.close();}catch(e){} failManualOrder('Disconnected; verify any pending order in Deriv.'); S.connected=false; S.accountId=''; clearBalanceRequest(); S.balanceReceivedAt=null; clearRecoveryRequests(); invalidatePortfolio(); if(!options.preserveToken){ storageCleared=clearTabConnection(); if($('rememberTab')) $('rememberTab').checked=false; S.token=''; if($('tokenInput')) $('tokenInput').value=''; if($('gateTokenInput')) $('gateTokenInput').value=''; try{localStorage.removeItem('dbx_token');}catch(e){} } try{window.__DERIV_OAUTH_TERMINAL_CONNECTING=false;}catch(e){}
  if(wasOAuth) clearOAuthTerminalState(); restoreSimulationFeed(); updateConnUI(); renderAccountTracking(); renderOAuthTradingStatus(); logConn('Disconnected.'); if(wasOAuth) oauthTerminalStatus('Disconnected from the trading terminal. The secure Deriv session is still active; reconnect an account to trade.'); toast(storageCleared && autoCleared?'Disconnected from Deriv':'Disconnected; could not clear tab storage. Close the tab or clear site data.'); }
function switchAccountMode(mode){
  cancelReconnect(); cancelOAuthReconnect();
  const wasOAuth=S.connectionMethod==='oauth';
  if(S.connected || S.ws || _connecting) disconnectDeriv({preserveToken:true});
  if(S.isDemo!==(mode==='demo')) clearTabConnection();
  S.isDemo=(mode==='demo');
  try{localStorage.setItem('dbx_isdemo', S.isDemo?'1':'0');}catch(e){toast('Account mode will not be saved in this browser.');}
  if($('btnDemoAcc')) $('btnDemoAcc').className='btn '+(S.isDemo?'btn-outline':'btn-ghost')+' btn-sm';
  if($('btnRealAcc')) $('btnRealAcc').className='btn '+(!S.isDemo?'btn-red':'btn-ghost')+' btn-sm';
  if(wasOAuth){
    // A server-verified OAuth socket is bound to one account and mode. Connecting
    // another account always starts from the verified account list.
    showView('connect');
    updateConnUI();
    toast(`Choose an active ${mode==='demo'?'Demo':'Real'} account and connect it to the terminal.`);
    oauthTerminalStatus(`Select an active ${mode==='demo'?'Demo':'Real'} account, then use Connect selected account.`);
    return;
  }
  if(S.token){
    connectDeriv();
  }else if(mode==='real'){
    showView('connect');
    toast('Paste your Deriv API token to connect your Real account');
  }else{
    updateConnUI();
  }
}
// Balance data is account-bound. Missing/invalid amounts are never coerced to zero.
function parseAccountBalance(value){
  if(typeof value!=='number' && (typeof value!=='string' || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))) return NaN;
  const n=Number(value); return Number.isFinite(n)?n:NaN;
}
function validAccountCurrency(value){ return typeof value==='string' && value.trim()===value && value.length>0 && value.length<=20; }
let lastAutomaticBalanceAttempt=null;
function clearBalanceRequest(){ lastAutomaticBalanceAttempt=null; S.balanceRequest=null; S.balanceStream=null; S.balanceSeen=new Set(); S.balanceStatus='not requested'; S.balanceDiagnostic=''; }
function subscribeAccountBalance(ws){
  if(!S.connected || ws!==S.ws || ws.readyState!==1 || !S.accountId) return;
  const req=++S.orderSeq; S.balanceStream={req,ws,id:null};
  try{ws.send(JSON.stringify({balance:1,subscribe:1,req_id:req}));}
  catch(e){S.balanceStream=null; logConn('Balance subscription unavailable; use Refresh balance.');}
}
// The balance stream normally reports changes, not periodic heartbeats. Refresh
// an aging snapshot read-only, with bounded retries; never extend freshness on
// an error, and leave an existing request available to the pre-buy check.
function refreshStaleBalanceAutomatically(){
  const now=Date.now(), age=now-S.balanceReceivedAt;
  if(!S.connected || S.feed!=='deriv' || !S.accountId || !S.ws || S.ws.readyState!==1 || S.balanceRequest || S.balanceSeen.size>=1000) return;
  if(S.balanceReceivedAt!==null && Number.isFinite(age) && age>=0 && age<25000) return;
  if(lastAutomaticBalanceAttempt!==null && now>=lastAutomaticBalanceAttempt && now-lastAutomaticBalanceAttempt<60000) return;
  lastAutomaticBalanceAttempt=now;
  refreshAccountBalance();
}
// A stream update needs the original request ID or a subscription ID bound to it.
function balanceStreamCorrelation(d,ws){
  const stream=S.balanceStream;
  if(!stream || stream.ws!==ws || ws!==S.ws) return null;
  const provided=d.req_id!==undefined && d.req_id!==null;
  if(provided && d.req_id!==stream.req) return null;
  const sub=d.subscription, value=d.balance;
  const ids=[];
  if(sub!==undefined && sub!==null){if(!sub || typeof sub!=='object' || Array.isArray(sub) || typeof sub.id!=='string' || !sub.id.trim() || sub.id.length>256) return null;ids.push(sub.id);}
  if(value && value.id!==undefined && value.id!==null){if(typeof value.id!=='string' || !value.id.trim() || value.id.length>256) return null;ids.push(value.id);}
  if(ids.some(id=>id!==ids[0]) || (stream.id && ids.some(id=>id!==stream.id))) return null;
  if(!provided && (!stream.id || !ids.length || ids[0]!==stream.id)) return null;
  if(d.echo_req!==undefined){const e=d.echo_req;if(!e || typeof e!=='object' || Array.isArray(e) || (e.balance!==undefined && e.balance!==1) || (e.subscribe!==undefined && e.subscribe!==1) || (e.req_id!==undefined && e.req_id!==stream.req)) return null;}
  return {stream,id:ids[0]||null};
}
function finishBalanceWait(pending,success){
  const callback=pending && pending.onComplete; if(pending) pending.onComplete=null;
  if(typeof callback==='function') callback(success);
}
function refreshAccountBalance(onComplete){
  const callback=typeof onComplete==='function'?onComplete:null, ws=S.ws;
  if(!S.connected || !S.accountId || !ws || ws.readyState!==1){if(callback) callback(false); else toast('Connect to Deriv before refreshing the balance.'); return;}
  if(S.balanceRequest){
    if(callback && !S.balanceRequest.onComplete) S.balanceRequest.onComplete=callback;
    else if(callback) callback(false); else toast('Balance request already in progress.');
    return;
  }
  if(S.balanceSeen.size>=1000){if(callback) callback(false); else toast('Reconnect before requesting another balance.'); return;}
  const req=++S.orderSeq, pending={req,ws,accountId:S.accountId,currency:S.currency,revision:S.balanceRevision,onComplete:callback};
  S.balanceRequest=pending; S.balanceSeen.add(req); S.balanceStatus='loading'; S.balanceDiagnostic=''; renderPortfolio();
  try{ws.send(JSON.stringify({balance:1,req_id:req}));}
  catch(e){S.balanceRequest=null; S.balanceStatus='unavailable'; S.balanceDiagnostic=`Request ${req}: could not send.`; renderPortfolio(); finishBalanceWait(pending,false); return;}
  setTimeout(()=>{if(S.balanceRequest===pending){S.balanceRequest=null; S.balanceStatus='unavailable'; S.balanceDiagnostic=`Request ${req}: timed out.`; renderPortfolio(); finishBalanceWait(pending,false);}},15000);
}
function handleBalanceMessage(d,ws){
  if(ws!==S.ws) return false;
  const pending=S.balanceRequest, tracked=S.balanceSeen.has(d.req_id);
  if(tracked && (!pending || pending.req!==d.req_id || pending.ws!==ws)) return true;
  const stream=!tracked?balanceStreamCorrelation(d,ws):null;
  if(!d.balance && !(tracked && d.error) && !(stream && d.error)) return false;
  if(!S.connected || !S.accountId) return tracked || !!stream;
  if(!tracked && !stream){if(d.balance) logConn('Ignored an uncorrelated balance update; refresh balance or check Deriv.'); return !!d.balance;}
  if(stream && d.error){S.balanceStream=null; logConn('Balance subscription failed; use Refresh balance.'); return true;}
  if(tracked){
    S.balanceRequest=null;
    if(S.accountId!==pending.accountId || S.currency!==pending.currency){S.balanceStatus='unavailable'; S.balanceDiagnostic='Account or currency changed.'; renderPortfolio(); finishBalanceWait(pending,false); return true;}
  }
  const value=d.balance, amount=value && parseAccountBalance(value.balance);
  const identityValid=value && ['loginid','account_id'].every(k=>value[k]==null || (typeof value[k]==='string' && value[k]===S.accountId));
  const currencyValid=value && (value.currency==null || (validAccountCurrency(value.currency) && (!S.currency || value.currency===S.currency)));
  if(d.error || !value || !Number.isFinite(amount) || !identityValid || !currencyValid){
    if(tracked){S.balanceStatus='unavailable'; S.balanceDiagnostic=d.error?snapshotError(d.error,pending.req):`Request ${pending.req}: invalid or mismatched response.`; renderPortfolio(); finishBalanceWait(pending,false);}
    else logConn('Ignored invalid or mismatched account balance update; check Deriv.');
    return true;
  }
  if(stream && stream.id && !stream.stream.id) stream.stream.id=stream.id;
  if(tracked && S.balanceRevision!==pending.revision){S.balanceStatus='loaded'; S.balanceDiagnostic='A newer balance update was already received.'; renderPortfolio(); finishBalanceWait(pending,true); return true;}
  if(!S.currency && value.currency) S.currency=value.currency;
  S.balance=amount; S.balanceReceivedAt=Date.now(); S.balanceRevision++; lastAutomaticBalanceAttempt=null;
  if(tracked){S.balanceStatus='loaded'; S.balanceDiagnostic='';}
  updateConnUI(); if($('sessionStats')) renderSession();
  if(tracked) finishBalanceWait(pending,true);
  return true;
}
// Snapshot is read-only and is never used to clear uncertain orders or infer settlement.
function invalidatePortfolio(){ cancelReadOnlyQuoteComparison('Account tracking changed; comparison stopped. No purchase sent.'); if($('autoCompareRows')) $('autoCompareRows').textContent=''; if($('autoCompareStatus')) $('autoCompareStatus').textContent='Account changed or disconnected. Compare again for current quotes.'; clearRejectedDemoQuote(); clearContractAvailability('Account tracking changed. Run a new check.'); S.portfolioRequest=null; S.accountPortfolio=null; S.portfolioStatus='not requested'; S.portfolioDiagnostic=''; if(S.statementTimeout!==null){clearTimeout(S.statementTimeout);S.statementTimeout=null;} if(S.tradeHistoryScan?.timer!==null && S.tradeHistoryScan?.timer!==undefined) clearTimeout(S.tradeHistoryScan.timer); S.tradeHistoryScan=null; S.statementRequest=null; S.accountStatement=null; S.statementPages=null; S.statementStatus='not requested'; S.statementDiagnostic=''; if($('openContracts')) renderOpenContracts(); renderStatement(); }
// Never display arbitrary broker error text or credentials in snapshot diagnostics.
function safeBrokerErrorCode(error){
  // Explicit public error codes only; broker messages, arguments, and unknown
  // codes can contain sensitive data and must not be rendered or logged.
  // Public code names from Deriv's trading-bot error catalogue; no broker
  // message, parameters, or unrecognised code is ever shown.
  const known=[
    'AuthorizationRequired','PermissionDenied','InvalidToken','InputValidationFailed','RateLimit',
    'InternalServerError','InvalidContractProposal','DurationValidationFailed','AmountValidationFailed','BarrierNotAllowed',
    'BarrierNotInRange','BarrierOutOfRange','CannotValidateContract','ContractExpiryNotAllowed','DigitOutOfRange',
    'GeneralError','InsufficientBalance','IncorrectStakeDecimals','UnrecognisedRequest','DisconnectError',
    'RequestFailed','ProposalsNotReady','SelectedProposalNotExist','ContractBuyValidationError','InvalidOfferings',
    'InvalidSellContractProposal','NotInitialized','CallError','WrongResponse','GetProposalFailure',
    'PositiveIntegerExpected','OptionError','LoginError','CandleExpected','CandleListExpected',
    'CustomLimitsReached','AlreadySubscribed','MaxTradesReached','MaxLossReached','AccountBalanceExceedsLimit',
    'AlreadyExpired','BarrierValidationError','BetExpired','CancelIsBetter','CannotCancelContract',
    'ClientContractProfitLimitExceeded','ClientUnderlyingVolumeLimitReached','ClientUnwelcome','ClientVolumeLimitReached','CompanyWideLimitExceeded',
    'ContractAlreadySold','ContractAlreadyStarted','ContractNotFound','ContractUpdateDisabled','ContractUpdateFailure',
    'ContractUpdateNotAllowed','ContractUpdateTooFrequent','CrossMarketIntraday','DailyProfitLimitExceeded','DailyTurnoverLimitExceeded',
    'DealCancellationBlackout','DealCancellationExpired','DealCancellationNotAvailable','DealCancellationNotBought','DuplicateExpiry',
    'EitherStopLossOrCancel','EitherTakeProfitOrCancel','EntryTickMissing','FutureStartTime','GrowthRateOutOfRange',
    'IncorrectBarrierOffsetDecimals','IncorrectPayoutDecimals','IntegerBarrierRequired','IntegerSelectedTickRequired','InvalidAmount',
    'InvalidBarrier','InvalidBarrierDifferentType','InvalidBarrierDouble','InvalidBarrierForSpot','InvalidBarrierMixedBarrier',
    'InvalidBarrierPredefined','InvalidBarrierRange','InvalidBarrierSingle','InvalidBarrierUndef','InvalidContractType',
    'InvalidDatePricing','InvalidDealCancellation','InvalidExpiry','InvalidExpiryTime','InvalidHighBarrier',
    'InvalidHighLowBarrierRange','InvalidInput','InvalidInputAsset','InvalidLowBarrierRange','InvalidMinStake',
    'InvalidNonBinaryPrice','InvalidPayoutCurrency','InvalidPayoutPerPoint','InvalidPrice','InvalidRequest',
    'InvalidStake','InvalidtoBuy','InvalidStakeMoreThanPrice','InvalidStartEnd','InvalidStopOut',
    'InvalidStyle','InvalidSymbol','InvalidTickExpiry','InvalidUpdateArgument','InvalidUpdateValue',
    'InvalidVolatility','LimitOrderAmountTooHigh','LimitOrderAmountTooLow','LimitOrderIncorrectDecimal','MarketIsClosed',
    'MaxAggregateOpenStakeExceeded','MissingBasisSpot','MissingConfig','MissingContractId','MissingEither',
    'MissingMarketData','MissingRequiredContractConfig','MissingRequiredContractParams','MissingRequiredDigit','MissingRequiredSelectedTick',
    'MissingSpotMarketData','MissingTickMarketData','MissingVanillaFinancialConfig','MissingVolatilityMarketData','MultiplierOutOfRange',
    'MultiplierRangeDisabled','NeedAbsoluteBarrier','NegativeContractBarrier','NegativeTakeProfit','NoBusiness',
    'NoBusinessMultiplier','NoCurrencySet','NoOpenPosition','NoReturn','NonDeterminedBarriers',
    'NotDefaultCurrency','OfferingsInvalidSymbol','OfferingsSymbolRequired','OldMarketData','OpenPositionLimit',
    'OpenPositionLimitExceeded','OpenPositionPayoutLimit','OrderUpdateNotAllowed','OutdatedVolatilityData','PastExpiryTime',
    'PastStartTime','PayoutLimitExceeded','PayoutLimits','PriceMoved','ProductSpecificTurnoverLimitExceeded',
    'PromoCodeLimitExceeded','RateLimitExceeded','RefundBuyForMissingData','ResaleNotOffered','ResaleNotOfferedHolidays',
    'ResalePathDependentNotAllowed','ResetBarrierError','ResetFixedExpiryError','RoundingExceedPermittedEpsilon','SameBarriersNotAllowed',
    'SameExpiryStartTime','SameStartSellTime','SameTradingDayExpiry','SelectedTickNumberLimits','SellAtEntryTick',
    'SellFailureDueToUpdate','SellPriceLowerThanStake','SpecificOpenPositionLimitExceeded','StakeLimitExceeded','StakeLimits',
    'StakeTooLow','Suspendedlogin','SymbolMissingInBetMarketTable','SingleTickNumberLimits','TicksNumberLimits',
    'TooManyHolidays','TradeTemporarilyUnavailable','TradingConfigError','TradingDayEndExpiry','TradingDayExpiry',
    'TradingDisabled','TradingDurationNotAllowed','TradingHoursExpiry','TradingNotAvailable','TradingSuspendedSpecificHours',
    'TransactionTimeTooOld','TransactionTimeTooYoung','UpdateStopLossNotAllowed','UpdateTakeProfitNotAllowed','WaitForContractSettlement',
    'WrongAmountTypeOne','WrongAmountTypeTwo','ZeroAbsoluteBarrier'
  ];
  return error && known.includes(error.code)?error.code:'unclassified broker error';
}
function snapshotError(error,req){
  return `Request ${req}: ${safeBrokerErrorCode(error)}. Check permissions and Deriv; do not share credentials.`;
}
function fetchPortfolio(manual=true){
  const ws=S.ws;
  if(!S.connected || !S.accountId || !ws || ws.readyState!==1){ if(manual) toast('Connect to Deriv before refreshing open positions.'); return; }
  if(S.portfolioRequest){ if(manual) toast('Portfolio request already in progress.'); return; }
  const req=++S.orderSeq, accountId=S.accountId;
  S.portfolioRequest={req,accountId,currency:S.currency,ws}; S.accountPortfolio=null; S.portfolioStatus='loading'; S.portfolioDiagnostic=''; renderOpenContracts();
  try{ws.send(JSON.stringify({portfolio:1,req_id:req}));}
  catch(e){ S.portfolioRequest=null; S.accountPortfolio=null; S.portfolioStatus='unavailable'; S.portfolioDiagnostic=`Request ${req}: could not send.`; renderOpenContracts(); logConn('Could not request open positions.'); return; }
  setTimeout(()=>{
    if(S.portfolioRequest && S.portfolioRequest.req===req && S.portfolioRequest.ws===ws){
      S.portfolioRequest=null; S.accountPortfolio=null; S.portfolioStatus='unavailable'; S.portfolioDiagnostic=`Request ${req}: timed out.`; renderOpenContracts(); logConn('Open positions request timed out; check Deriv.');
    }
  },15000);
}
function handlePortfolioMessage(d,ws){
  const pending=S.portfolioRequest;
  if(!pending || pending.ws!==ws || ws!==S.ws || d.req_id!==pending.req || !S.connected || S.accountId!==pending.accountId) return false;
  if(!d.error && !d.portfolio) return false;
  S.portfolioRequest=null;
  if(S.currency!==pending.currency){S.accountPortfolio=null; S.portfolioStatus='unavailable'; S.portfolioDiagnostic=`Request ${pending.req}: account currency changed.`; renderOpenContracts(); return true;}
  if(d.error || !d.portfolio || !Array.isArray(d.portfolio.contracts) || d.portfolio.contracts.length>1000 || d.portfolio.contracts.some(c=>!c || typeof c!=='object' || Array.isArray(c))){
    S.accountPortfolio=null; S.portfolioStatus='unavailable'; S.portfolioDiagnostic=d.error?snapshotError(d.error,pending.req):`Request ${pending.req}: invalid response.`; renderOpenContracts(); logConn('Could not read open positions from Deriv; check Deriv.'); return true;
  }
  // Copy only display fields; external text is always rendered as textContent.
  const contracts=d.portfolio.contracts.map(c=>({
    id:safeContractId(c.contract_id)?String(c.contract_id):'',
    type:typeof c.contract_type==='string'?c.contract_type.slice(0,80):'',
    symbol:typeof c.underlying_symbol==='string'?c.underlying_symbol.slice(0,80):'',
    description:typeof c.longcode==='string'?c.longcode.slice(0,300):'',
    currency:typeof c.currency==='string'?c.currency.slice(0,20):'',
    currencyInvalid:c.currency!=null && !validAccountCurrency(c.currency),
    buyPrice:typeof c.buy_price==='number' && Number.isFinite(c.buy_price) && c.buy_price>=0?c.buy_price:null
  }));
  S.accountPortfolio={accountId:pending.accountId,currency:pending.currency,contracts,receivedAt:Date.now()}; S.portfolioStatus='loaded'; renderOpenContracts();
  return true;
}
// Compare IDs only. A portfolio snapshot is neither a ledger nor proof of settlement.
function compareOpenPositionIds(snapshot,records,accountId,currency,trackingDamaged=false){
  if(!snapshot || snapshot.accountId!==accountId || !validAccountCurrency(currency) || snapshot.currency!==currency || !Array.isArray(snapshot.contracts) || !Array.isArray(records) || trackingDamaged) return null;
  if(records.some(r=>!r || typeof r!=='object' || typeof r.accountId!=='string' || !r.accountId)) return null;
  const local=records.filter(r=>r.accountId===accountId);
  if(local.some(r=>!['OPEN','SETTLED'].includes(r.status) || !safeContractId(r.id) || r.currency!==currency)) return null;
  if(snapshot.contracts.some(c=>!c || !safeContractId(c.id) || c.currencyInvalid || (c.currency && c.currency!==currency))) return null;
  const normalize=id=>String(Number(id));
  const brokerIds=snapshot.contracts.map(c=>normalize(c.id));
  const localIds=local.filter(r=>r.status==='OPEN').map(r=>normalize(r.id));
  if(new Set(brokerIds).size!==brokerIds.length || new Set(local.map(r=>normalize(r.id))).size!==local.length) return null;
  const broker=new Set(brokerIds), tracked=new Set(localIds);
  return {both:brokerIds.filter(id=>tracked.has(id)),snapshotOnly:brokerIds.filter(id=>!tracked.has(id)),localOnly:localIds.filter(id=>!broker.has(id)),missingCurrency:snapshot.contracts.filter(c=>!c.currency).length};
}
function renderPortfolioComparison(){
  const out=$('portfolioComparison'); if(!out) return;
  const snapshot=S.accountPortfolio;
  if(!S.connected || !S.accountId){out.textContent='Connect and refresh open positions to compare.'; return;}
  if(!snapshot || S.portfolioStatus!=='loaded' || snapshot.accountId!==S.accountId){out.textContent='Comparison unavailable. Refresh open positions; an unavailable snapshot is not zero positions.'; return;}
  const result=compareOpenPositionIds(snapshot,S.accountContracts,S.accountId,S.currency,!!S.uncertainOrder?.trackingDamaged);
  const time=new Date(snapshot.receivedAt);
  if(!result || !Number.isFinite(time.getTime())){out.textContent='Comparison incomplete: account, currency, contract IDs or local tracking cannot be verified. Check Deriv.'; return;}
  const ids=list=>list.length?list.slice(0,20).join(', ')+(list.length>20?` and ${list.length-20} more`:''):'none';
  out.textContent=`Snapshot received ${time.toLocaleString()} (browser time). Matched IDs: ${result.both.length}. In snapshot, not locally open: ${result.snapshotOnly.length} (${ids(result.snapshotOnly)}). Locally open, not in snapshot: ${result.localOnly.length} (${ids(result.localOnly)}).${result.missingCurrency?` Currency not supplied for ${countedNoun(result.missingCurrency,'snapshot record','snapshot records')}.`:''} This is an ID comparison only; it does not prove settlement, completeness or resolve unknown purchases. Verify in Deriv.`;
}
// Statement snapshots are read-only evidence, never automatic settlement or order acknowledgement.
function compareStatementPage(snapshot,records){
  const grouped=new Map(), transactionCounts=new Map();
  for(const row of snapshot.transactions) if(row.transactionId) transactionCounts.set(row.transactionId,(transactionCounts.get(row.transactionId)||0)+1);
  for(const row of snapshot.transactions){
    if(!row.contractId || !['buy','sell'].includes(row.action)) continue;
    if(!grouped.has(row.contractId)) grouped.set(row.contractId,[]);
    grouped.get(row.contractId).push(row);
  }
  const results=[];
  for(const [id,rows] of grouped){
    const locals=records.filter(r=>r && r.accountId===snapshot.accountId && safeContractId(r.id) && String(Number(r.id))===id);
    if(!locals.length){results.push({id,status:'not tracked locally'}); continue;}
    if(locals.length!==1){results.push({id,status:'duplicate local records need review'}); continue;}
    const local=locals[0];
    const buys=rows.filter(r=>r.action==='buy'), sells=rows.filter(r=>r.action==='sell');
    if(buys.length!==1 || sells.length!==1 || !buys[0].transactionId || !sells[0].transactionId || buys[0].transactionId===sells[0].transactionId || transactionCounts.get(buys[0].transactionId)!==1 || transactionCounts.get(sells[0].transactionId)!==1 || buys[0].amount===null || buys[0].amount>=0 || sells[0].amount===null || sells[0].amount<0 || buys[0].time===null || sells[0].time===null || sells[0].time<buys[0].time || sells[0].referenceInvalid || (sells[0].referenceId && sells[0].referenceId!==buys[0].transactionId)){results.push({id,status:'incomplete or ambiguous page'});continue;}
    if(local.status!=='SETTLED' || !Number.isFinite(local.stake) || !Number.isFinite(local.profit) || local.currency!==snapshot.currency){results.push({id,status:'local status or currency needs review'});continue;}
    const statementProfit=buys[0].amount+sells[0].amount;
    const same=Math.abs(-buys[0].amount-local.stake)<=amountTolerance(buys[0].amount,local.stake) && Math.abs(statementProfit-local.profit)<=amountTolerance(buys[0].amount,sells[0].amount,local.profit);
    results.push({id,status:same?'matches local stake and P/L':'DIFFERENCE: verify in Deriv'});
  }
  return results;
}
// Bounded, explicitly loaded pages are compared without mutating the local ledger.
function loadedStatementComparison(cache,records,trackingDamaged=false,minPages=2){
  if(!cache || typeof cache.accountId!=='string' || !cache.accountId || !validAccountCurrency(cache.currency) || trackingDamaged || !Array.isArray(records) || !cache.pages) return {error:'Local tracking or loaded pages are unavailable.'};
  const pages=Object.values(cache.pages).sort((a,b)=>a.offset-b.offset);
  if(pages.length<minPages) return {error:minPages===1?'Load a statement page first.':'Load an adjacent page to compare across pages.'};
  if(pages.length>5 || pages.some((page,i)=>page.accountId!==cache.accountId || page.currency!==cache.currency || page.dateTo!==cache.dateTo || !Number.isSafeInteger(page.offset) || page.offset<0 || page.offset%100!==0 || !Array.isArray(page.transactions) || page.transactions.length>100 || (i && page.offset!==pages[i-1].offset+100) || (i<pages.length-1 && page.transactions.length!==100))) return {error:'Loaded pages are not contiguous or complete enough to compare.'};
  const transactions=pages.flatMap(page=>page.transactions), seen=new Set();
  for(const row of transactions){
    if(!row || !row.transactionId || (['buy','sell'].includes(row.action) && !row.contractId)) return {error:'A transaction is missing an ID; comparison is incomplete.'};
    if(row.transactionId){if(seen.has(row.transactionId)) return {error:'Duplicate transaction IDs across loaded pages; pages may have shifted.'}; seen.add(row.transactionId);}
  }
  const snapshot={accountId:cache.accountId,currency:cache.currency,transactions};
  return {pages,results:compareStatementPage(snapshot,records)};
}
// Only use a loaded statement bound to the currently verified account.
function currentTradeStatementPage(){
  const page=S.accountStatement;
  if(!S.accountId || !S.currency || !autoHistoryAccountValid(S.accountId,S.currency) || S.statementStatus!=='loaded' || !page || page.accountId!==S.accountId || page.currency!==S.currency || !Array.isArray(page.transactions)) return null;
  return page;
}
function exportTradeStatementPage(){
  const page=currentTradeStatementPage();
  if(!page) return toast('Connect the same verified account and load a statement page first.');
  const transactions=page.transactions.filter(t=>t && ['buy','sell'].includes(String(t.action).toLowerCase()));
  if(!transactions.length) return toast('No buy or sell transactions on this page.');
  const rows=[['Account mode','Transaction time UTC','Action','Currency','Amount','Contract ID','Transaction ID','Coverage'],...transactions.map(t=>[
    S.isDemo?'Demo':'Real',t.time===null?'':new Date(t.time*1000).toISOString(),t.action,S.currency,t.amount===null?'':t.amount,t.contractId||'',t.transactionId||'','One loaded statement page; not complete history'
  ])];
  let url;
  try{
    const csv=rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
    const a=document.createElement('a');url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.href=url;a.download='derivbot-deriv-transactions-page.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Exported this statement page. Check Deriv for complete history.');
  }catch(e){if(url) URL.revokeObjectURL(url);toast('Could not export this page.');}
}
function activeTradeHistoryScan(){
  const scan=S.tradeHistoryScan;
  if(!scan || scan.accountId!==S.accountId || scan.currency!==S.currency || scan.ws!==S.ws || !autoHistoryAccountValid(S.accountId,S.currency) || !Array.isArray(scan.transactions)) return null;
  return scan;
}
function tradeHistoryScanStatusText(scan){
  if(!scan) return 'Load all available Deriv history for this verified account. This uses read-only statement requests; no trade is sent.';
  const counts=`${countedNoun(scan.scannedRows.toLocaleString(),'statement record','statement records')} scanned across ${countedNoun(scan.pages.toLocaleString(),'page','pages')}; ${countedNoun(scan.transactions.length.toLocaleString(),'buy/sell transaction','buy/sell transactions')}.`;
  const through=new Date(scan.dateTo*1000).toISOString().slice(0,10);
  if(scan.status==='loading') return `Loading ${scan.mode.toUpperCase()} history through ${through} UTC. ${counts} You can stop the scan at any time.`;
  if(scan.status==='complete') return `Reached the end of the statement pages Deriv returned through ${through} UTC. ${counts} ${scan.message?scan.message+' ':''}Broker retention and lifetime completeness are not independently verified; results stay in this tab until it is closed or reloaded.`;
  if(scan.status==='paused') return `Paused after ${TRADE_HISTORY_BATCH_PAGES} pages in this batch. ${counts} More history may be available; continue to load older pages.`;
  if(scan.status==='stopped') return `Stopped by you. ${counts} ${scan.canResume?'Continue to resume from the next page.':'The scan cannot continue past the local safety limit.'}`;
  if(scan.status==='partial') return `Partial history. ${counts} ${scan.message||'The scan ended before reaching the available end of the statement.'}${scan.canResume?' Continue to resume from the next page.':''}`;
  return `History scan status unavailable. ${counts}`;
}
// Read-only, account-scoped browser records plus unmatched broker transactions.
// Absence of a local match does not imply a manual trade or an app trade.
function renderTradeHistory(){
  const status=$('tradeHistoryStatus'), manual=$('tradeHistoryManual'), automated=$('tradeHistoryAuto'), unknown=$('tradeHistoryUnknown'), broker=$('tradeHistoryBroker'), allBroker=$('tradeHistoryAllBroker'), pageStatus=$('tradeHistoryPageStatus'), scanStatus=$('tradeHistoryScanStatus');
  if(!status || !manual || !automated || !unknown || !broker || !allBroker || !pageStatus) return;
  manual.textContent=automated.textContent=unknown.textContent=broker.textContent=allBroker.textContent=pageStatus.textContent='';
  const accountAvailable=!!S.accountId && !!S.currency && autoHistoryAccountValid(S.accountId,S.currency);
  const scan=activeTradeHistoryScan(), scanLoading=scan?.status==='loading';
  const loadAll=$('tradeHistoryLoadAll'), stopAll=$('tradeHistoryStopAll'), exportAll=$('tradeHistoryExportAll');
  const resultControls=$('tradeHistoryResultsControls'), resultNewer=$('tradeHistoryResultsNewer'), resultOlder=$('tradeHistoryResultsOlder');
  if(scanStatus) scanStatus.textContent=tradeHistoryScanStatusText(scan);
  if(loadAll){loadAll.disabled=!accountAvailable||scanLoading||!!S.statementRequest;loadAll.textContent=scanLoading?'Loading history…':scan?.canResume?'Continue older history':scan?.status==='complete'?'Reload all available history':scan?.status==='partial'?'Restart history scan':'Load all available history';}
  if(stopAll){stopAll.hidden=!scanLoading;stopAll.disabled=!scanLoading;}
  if(exportAll) exportAll.disabled=!accountAvailable||!scan?.transactions.length;
  if(resultControls) resultControls.hidden=!scan;
  const maximumDisplayOffset=scan?Math.max(0,Math.ceil(scan.transactions.length/TRADE_HISTORY_DISPLAY_PAGE_SIZE-1)*TRADE_HISTORY_DISPLAY_PAGE_SIZE):0;
  const displayedOffset=scan?Math.min(scan.viewOffset||0,maximumDisplayOffset):0;
  if(resultNewer) resultNewer.disabled=!scan||displayedOffset===0;
  if(resultOlder) resultOlder.disabled=!scan||displayedOffset+TRADE_HISTORY_DISPLAY_PAGE_SIZE>=scan.transactions.length;
  const loadPage=$('tradeHistoryLoadPage'), newerPage=$('tradeHistoryNewerPage'), olderPage=$('tradeHistoryOlderPage');
  if(loadPage) loadPage.disabled=!accountAvailable||scanLoading||!!S.statementRequest;
  const snapshot=currentTradeStatementPage();
  if(newerPage) newerPage.disabled=!snapshot||scanLoading||!!S.statementRequest||snapshot.offset<=0;
  if(olderPage) olderPage.disabled=!snapshot||scanLoading||!!S.statementRequest||snapshot.transactions.length<DERIV_STATEMENT_LIMIT||snapshot.offset>=DERIV_STATEMENT_MAX_OFFSET;
  if(!accountAvailable){status.textContent='Connect a verified Demo or Real account to see its history.';return;}
  const trackingOk=Array.isArray(S.accountContracts) && !S.uncertainOrder?.trackingDamaged;
  const records=trackingOk?S.accountContracts.filter(c=>c && c.accountId===S.accountId):[];
  const valid=c=>safeContractId(c.id) && c.currency===S.currency && typeof c.symbol==='string' && c.symbol.length>0 && typeof c.type==='string' && c.type.length>0 && Number.isFinite(c.stake) && c.stake>0 && Number.isFinite(c.createdAt) && c.createdAt>=0 && c.createdAt<=8640000000000000 && (c.status==='OPEN'||c.status==='SETTLED');
  const counts=new Map();
  for(const c of records) if(safeContractId(c.id)){const id=String(Number(c.id));counts.set(id,(counts.get(id)||0)+1);}
  const matched=new Set(records.filter(c=>valid(c) && counts.get(String(Number(c.id)))===1).map(c=>String(Number(c.id))));
  const groups={manual:[],auto:[],unknown:[]};let skipped=0;
  for(const c of records){
    if(!valid(c)){skipped++;continue;}
    const unique=counts.get(String(Number(c.id)))===1;
    const category=unique && c.botSessionId===null?'manual':unique && typeof c.botSessionId==='string' && c.botSessionId.length>0?'auto':'unknown';
    const pnl=c.status==='SETTLED' && Number.isFinite(c.profit)?` · reported P/L ${S.currency} ${fmtAccountAmount(c.profit)}`:'';
    groups[category].push({time:c.createdAt,text:`${new Date(c.createdAt).toLocaleString()} · ${c.type.slice(0,60)} ${c.symbol.slice(0,60)} · ID ${String(Number(c.id))} · stake ${S.currency} ${fmtAccountAmount(c.stake)} · ${c.status}${pnl}`});
  }
  const show=items=>items.length?items.sort((a,b)=>b.time-a.time).map(x=>x.text).join('\n'):'No records in this category on this device.';
  manual.textContent=show(groups.manual);automated.textContent=show(groups.auto);unknown.textContent=show(groups.unknown);
  const describe=t=>`${t.time===null?'Time unavailable':new Date(t.time*1000).toLocaleString()} · ${String(t.action).toLowerCase()} · ${t.amount===null?'amount unavailable':S.currency+' '+fmtAccountAmount(t.amount)}${t.contractId?' · contract '+t.contractId:''}${t.transactionId?' · transaction '+t.transactionId:''}`;
  const sourceRows=scan?scan.transactions:snapshot?snapshot.transactions.filter(t=>t && ['buy','sell'].includes(String(t.action).toLowerCase())):[];
  const offset=scan?displayedOffset:0, visible=scan?sourceRows.slice(offset,offset+TRADE_HISTORY_DISPLAY_PAGE_SIZE):sourceRows;
  const unmatched=visible.filter(t=>!t.contractId || !matched.has(t.contractId));
  if(scan){
    const end=offset+visible.length;
    pageStatus.textContent=sourceRows.length?`All-history scan · showing buy/sell transactions ${offset+1}–${end} of ${sourceRows.length.toLocaleString()} loaded.`:`All-history scan · no buy/sell transactions in ${countedNoun(scan.scannedRows.toLocaleString(),'statement record','statement records')} scanned.`;
    allBroker.textContent=visible.length?visible.map(describe).join('\n'):'No buy/sell transactions in the scanned statement pages.';
    broker.textContent=unmatched.length?unmatched.map(describe).join('\n'):'No unmatched buy/sell transactions on this displayed history page.';
  }else if(snapshot){
    pageStatus.textContent=`${S.isDemo?'DEMO':'REAL'} · Page offset ${snapshot.offset} · ${countedNoun(sourceRows.length,'buy/sell transaction','buy/sell transactions')}. This page may be incomplete.`;
    allBroker.textContent=sourceRows.length?sourceRows.map(describe).join('\n'):'No buy/sell transactions on this loaded page.';
    broker.textContent=unmatched.length?unmatched.map(describe).join('\n'):'No unmatched buy/sell transactions on this loaded page.';
  }else {
    pageStatus.textContent=S.statementStatus==='loading'?'Loading Deriv transactions…':S.statementStatus==='unavailable'?'Statement unavailable. Check Deriv and try again.':'Load a Deriv transaction page.';
    broker.textContent=allBroker.textContent=S.statementStatus==='loading'?'Loading Deriv transactions…':S.statementStatus==='unavailable'?'Statement unavailable. Check Deriv and try again.':'Load a Deriv transaction page to see activity.';
  }
  status.textContent=`${S.isDemo?'DEMO':'REAL'} account · ${S.currency} · ${countedNoun(records.length,'local record','local records')} on this device.${trackingOk?'':' Local tracking is unavailable or damaged.'}${skipped?' '+countedNoun(skipped,'invalid or different-currency record','invalid or different-currency records')+' omitted.':''}${S.uncertainOrder && !S.uncertainOrder.trackingDamaged?' An order may be uncertain; check Deriv.':''} Local history can be incomplete; check Deriv for the authoritative account history.`;
}
function renderStatement(){
  renderLocalAutoHistory(); renderTradeHistory();
  const target=$('accountStatement'); if(!target) return;
  const snapshot=S.accountStatement;
  if(S.statementStatus==='loading'){target.textContent='Loading recent transactions…'; return;}
  if(S.statementStatus==='unavailable' && S.connected){target.textContent='Statement unavailable. '+S.statementDiagnostic+' Check Deriv for complete history.'; return;}
  if(!snapshot || !S.connected || snapshot.accountId!==S.accountId || snapshot.currency!==S.currency){target.textContent='No recent statement loaded. Check Deriv for complete account history.'; return;}
  target.textContent='';
  const summary=document.createElement('div');
  summary.textContent=`Page starting at transaction ${snapshot.offset+1}; ${snapshot.transactions.length} received at ${new Date(snapshot.receivedAt).toLocaleTimeString()}. This is a limited snapshot, not complete history.`;
  target.appendChild(summary);
  const comparisons=compareStatementPage(snapshot,Array.isArray(S.accountContracts)?S.accountContracts:[]);
  const review=document.createElement('div'); review.textContent=`Page-only comparison: ${countedNoun(comparisons.length,'contract','contracts')}. Pairs split across pages or other activity cannot be verified here. No records or warnings are changed.`; target.appendChild(review);
  for(const item of comparisons){const row=document.createElement('div'); row.className='contract'; row.textContent=`Contract ${item.id} · ${item.status}`; target.appendChild(row);}
  const cache=S.statementPages;
  if(cache && cache.accountId===S.accountId && cache.currency===S.currency && cache.dateTo===snapshot.dateTo && Object.keys(cache.pages).length>=2){
    const combined=loadedStatementComparison(cache,S.accountContracts,!!S.uncertainOrder?.trackingDamaged);
    const cross=document.createElement('div'); cross.className='statement-cross-page';
    cross.textContent=combined.error?'Loaded-page comparison unavailable: '+combined.error:`Loaded-page comparison: ${combined.pages.length} pages, ${countedNoun(combined.results.length,'contract','contracts')}. Pages were received separately and can shift; amount matches without sell references do not prove linkage. This is not complete history or settlement verification.`;
    target.appendChild(cross);
    if(!combined.error){
      for(const item of combined.results.slice(0,50)){const row=document.createElement('div'); row.className='contract'; row.textContent=`Loaded pages · contract ${item.id} · ${item.status.replace('ambiguous page','ambiguous loaded pages')}`; target.appendChild(row);}
      if(combined.results.length>50){const more=document.createElement('div'); more.textContent=`${combined.results.length-50} more contract comparisons not shown.`; target.appendChild(more);}
    }
  }
  for(const t of snapshot.transactions){
    const local=t.contractId && (S.accountContracts||[]).find(c=>c.accountId===snapshot.accountId && safeContractId(c.id) && String(Number(c.id))===t.contractId);
    const row=document.createElement('div'); row.className='contract';
    const when=t.time===null?'Time unavailable':new Date(t.time*1000).toLocaleString();
    const amount=t.amount===null?'amount unavailable':`${S.currency} ${fmtAccountAmount(t.amount)}`;
    row.textContent=`${when} · ${t.action} · ${amount}${t.contractId?' · contract '+t.contractId:''}${local?' · locally tracked '+local.status:''}`;
    target.appendChild(row);
  }
}
// User-selected cutoffs are UTC calendar dates, not browser-local midnight.
function tradeHistoryCutoff(value,allowBlank=false){
  const now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(now)||now<1||now>9999999999) return {error:'Current UTC time is unavailable.'};
  if(value===''&&allowBlank) return {dateTo:now};
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return {error:'Choose a valid UTC date.'};
  const milliseconds=Date.parse(`${value}T00:00:00.000Z`);
  if(!Number.isSafeInteger(milliseconds)||new Date(milliseconds).toISOString().slice(0,10)!==value) return {error:'Choose a valid UTC date.'};
  const today=new Date(now*1000).toISOString().slice(0,10);
  if(value>today) return {error:'Choose a date on or before today (UTC).'};
  const dateTo=value===today?now:Math.floor(milliseconds/1000)+86399;
  if(!Number.isSafeInteger(dateTo)||dateTo<1||dateTo>now) return {error:'Date is outside the supported range.'};
  return {dateTo};
}
function loadTradeHistoryDate(){
  const result=tradeHistoryCutoff($('tradeHistoryDate')?.value,false);
  if(result.error) return toast(result.error);
  fetchStatement(0,result.dateTo,false);
}
function finishTradeHistoryScan(scan,status,message='',canResume=false){
  if(!scan||S.tradeHistoryScan!==scan) return false;
  if(scan.timer!==null){clearTimeout(scan.timer);scan.timer=null;}
  scan.status=status;scan.message=message;scan.canResume=!!canResume;scan.finishedAt=Date.now();
  renderTradeHistory();return true;
}
function scheduleTradeHistoryNextPage(scan){
  if(!scan||S.tradeHistoryScan!==scan||scan.status!=='loading') return;
  scan.timer=setTimeout(()=>{
    scan.timer=null;
    if(S.tradeHistoryScan!==scan||scan.status!=='loading') return;
    if(S.ws!==scan.ws||!S.connected||S.accountId!==scan.accountId||S.currency!==scan.currency||!autoHistoryAccountValid(scan.accountId,scan.currency)){
      finishTradeHistoryScan(scan,'partial','The account connection changed; the scan was stopped.',false);return;
    }
    const started=fetchStatement(scan.nextOffset,scan.dateTo,true,scan.id);
    if(!started&&scan.status==='loading') finishTradeHistoryScan(scan,'partial','The next statement page could not be requested.',true);
  },TRADE_HISTORY_PAGE_DELAY_MS);
}
function loadAllDerivTradeHistory(){
  if(!S.connected||!S.accountId||!S.currency||!autoHistoryAccountValid(S.accountId,S.currency)) return toast('Connect the verified Demo or Real account whose history you want to load.');
  if(S.statementRequest) return toast('Wait for the current statement request to finish.');
  const cutoff=tradeHistoryCutoff($('tradeHistoryDate')?.value||'',true);
  if(cutoff.error) return toast(cutoff.error);
  const previous=S.tradeHistoryScan;
  const sameScan=previous&&previous.accountId===S.accountId&&previous.currency===S.currency&&previous.mode===(S.isDemo?'demo':'real')&&previous.ws===S.ws&&previous.dateTo===cutoff.dateTo;
  let scan;
  if(sameScan&&previous.canResume&&previous.pages<TRADE_HISTORY_MAX_PAGES&&previous.nextOffset<=DERIV_STATEMENT_MAX_OFFSET){
    scan=previous;scan.status='loading';scan.message='';scan.canResume=false;scan.batchPages=0;
  }else{
    if(previous?.timer!==null&&previous?.timer!==undefined) clearTimeout(previous.timer);
    scan={id:++S.orderSeq,accountId:S.accountId,currency:S.currency,mode:S.isDemo?'demo':'real',ws:S.ws,dateTo:cutoff.dateTo,nextOffset:0,pages:0,batchPages:0,scannedRows:0,transactions:[],seenTransactionIds:new Set(),duplicateIds:0,missingTransactionIds:0,viewOffset:0,status:'loading',canResume:false,message:'',timer:null,finishedAt:null};
    S.tradeHistoryScan=scan;
  }
  renderTradeHistory();
  const started=fetchStatement(scan.nextOffset,scan.dateTo,scan.nextOffset>0,scan.id);
  if(!started&&scan.status==='loading') finishTradeHistoryScan(scan,'partial','The first statement page could not be requested.',true);
}
function stopAllDerivTradeHistory(){
  const scan=activeTradeHistoryScan();
  if(!scan||scan.status!=='loading') return;
  if(scan.timer!==null){clearTimeout(scan.timer);scan.timer=null;}
  if(S.statementRequest?.scanId===scan.id){
    if(S.statementTimeout!==null){clearTimeout(S.statementTimeout);S.statementTimeout=null;}
    S.statementRequest=null;S.statementStatus=S.accountStatement?'loaded':'not requested';S.statementDiagnostic='';
  }
  finishTradeHistoryScan(scan,'stopped','Stopped by you; no further pages will be requested.',scan.pages<TRADE_HISTORY_MAX_PAGES&&scan.nextOffset<=DERIV_STATEMENT_MAX_OFFSET);
  renderStatement();
}
function moveTradeHistoryResults(direction){
  const scan=activeTradeHistoryScan();
  if(!scan||![-1,1].includes(direction)) return;
  const max=Math.max(0,Math.ceil(scan.transactions.length/TRADE_HISTORY_DISPLAY_PAGE_SIZE-1)*TRADE_HISTORY_DISPLAY_PAGE_SIZE);
  scan.viewOffset=Math.max(0,Math.min(max,(scan.viewOffset||0)+direction*TRADE_HISTORY_DISPLAY_PAGE_SIZE));
  renderTradeHistory();
}
function exportAllDerivTradeHistory(){
  const scan=activeTradeHistoryScan();
  if(!scan||!scan.transactions.length) return toast('Load at least one Deriv buy/sell transaction first.');
  const coverage=`${scan.status==='complete'?'Reached the end of the statement pages Deriv returned; lifetime completeness is not independently verified':`Partial scan (${scan.scannedRows} statement records checked; verify older pages in Deriv)`}${scan.missingTransactionIds?`; ${countedNoun(scan.missingTransactionIds,'buy/sell transaction','buy/sell transactions')} lacked IDs`:''}`;
  const rows=[['Account mode','Transaction time UTC','Action','Currency','Amount','Contract ID','Transaction ID','Coverage'],...scan.transactions.map(t=>[
    scan.mode==='demo'?'Demo':'Real',t.time===null?'':new Date(t.time*1000).toISOString(),String(t.action).toLowerCase(),scan.currency,t.amount===null?'':t.amount,t.contractId||'',t.transactionId||'',coverage
  ])];
  let url;
  try{
    const csv=rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
    const a=document.createElement('a');url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.href=url;a.download='derivbot-deriv-trade-history.csv';a.rel='noopener';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Exported loaded Deriv buy/sell history. Check the CSV coverage column and verify in Deriv.');
  }catch(e){if(url) URL.revokeObjectURL(url);toast('Could not export loaded trade history.');}
}
function fetchStatement(offset=0,dateTo=Math.floor(Date.now()/1000),append=false,scanId=null){
  const ws=S.ws,scan=scanId===null?null:S.tradeHistoryScan;
  const refuse=message=>{if(scan&&scan.id===scanId&&scan.status==='loading') finishTradeHistoryScan(scan,'partial',message,true);else toast(message);return false;};
  if(!Number.isSafeInteger(offset)||offset<0||offset>DERIV_STATEMENT_MAX_OFFSET||!Number.isSafeInteger(dateTo)||dateTo<1||dateTo>9999999999) return refuse('Invalid statement page.');
  if(!S.connected||!S.accountId||!ws||ws.readyState!==1) return refuse('Connect to Deriv before requesting account history.');
  if(scanId!==null&&(!scan||scan.id!==scanId||scan.status!=='loading'||scan.ws!==ws||scan.accountId!==S.accountId||scan.currency!==S.currency||scan.dateTo!==dateTo)) return false;
  if(S.tradeHistoryScan?.status==='loading'&&scanId!==S.tradeHistoryScan.id) return refuse('Stop the all-history scan before loading a single statement page.');
  if(S.statementRequest) return refuse('Statement request already in progress.');
  if(append){
    const current=S.accountStatement,cache=S.statementPages;
    const cacheMatches=!!current&&!!cache&&current.accountId===S.accountId&&current.currency===S.currency&&current.dateTo===dateTo&&cache.accountId===S.accountId&&cache.currency===S.currency&&cache.dateTo===dateTo;
    const adjacent=cacheMatches&&Math.abs(offset-current.offset)===DERIV_STATEMENT_LIMIT;
    if(scanId===null&&!adjacent) return refuse('Load an adjacent statement page from the current snapshot.');
    if(scanId!==null&&(!cacheMatches||!adjacent)) S.statementPages={accountId:S.accountId,currency:S.currency,dateTo,pages:{}};
  }else S.statementPages={accountId:S.accountId,currency:S.currency,dateTo,pages:{}};
  if(scanId===null) S.tradeHistoryScan=null;
  const req=++S.orderSeq,accountId=S.accountId;
  const pending={req,accountId,currency:S.currency,ws,offset,dateTo,scanId};
  S.statementRequest=pending;S.accountStatement=null;S.statementStatus='loading';S.statementDiagnostic='';renderStatement();
  try{ws.send(JSON.stringify({statement:1,limit:DERIV_STATEMENT_LIMIT,offset,date_to:dateTo,req_id:req}));}
  catch(e){
    S.statementRequest=null;S.statementStatus='unavailable';S.statementDiagnostic=`Request ${req}: could not send.`;
    if(S.statementTimeout!==null){clearTimeout(S.statementTimeout);S.statementTimeout=null;}
    if(scan) finishTradeHistoryScan(scan,'partial','A statement page could not be sent.',true);
    renderStatement();if(!scan) toast('Could not request account statement.');return false;
  }
  if(S.statementTimeout!==null) clearTimeout(S.statementTimeout);
  S.statementTimeout=setTimeout(()=>{
    if(S.statementRequest===pending){
      S.statementRequest=null;S.statementTimeout=null;S.statementStatus='unavailable';S.statementDiagnostic=`Request ${req}: timed out.`;
      if(scan&&S.tradeHistoryScan===scan) finishTradeHistoryScan(scan,'partial','A statement page timed out.',true);
      renderStatement();logConn('Statement request timed out; check Deriv.');
    }
  },15000);
  return true;
}
function pageStatement(direction){
  const snapshot=S.accountStatement;
  if(S.tradeHistoryScan?.status==='loading') return toast('Stop the all-history scan before changing statement pages.');
  if(!snapshot||snapshot.accountId!==S.accountId||snapshot.currency!==S.currency||![-1,1].includes(direction)) return;
  if(direction===1&&snapshot.transactions.length<DERIV_STATEMENT_LIMIT) return toast('No further page is indicated.');
  const offset=snapshot.offset+direction*DERIV_STATEMENT_LIMIT;
  if(offset<0) return;
  fetchStatement(offset,snapshot.dateTo,true);
}
function handleStatementMessage(d,ws){
  const pending=S.statementRequest;
  if(!pending||pending.ws!==ws||ws!==S.ws||d.req_id!==pending.req||!S.connected||S.accountId!==pending.accountId||S.currency!==pending.currency) return false;
  if(!d.error&&!d.statement) return false;
  const scan=pending.scanId===null?null:S.tradeHistoryScan;
  if(pending.scanId!==null&&(!scan||scan.id!==pending.scanId||scan.status!=='loading')) return false;
  S.statementRequest=null;
  if(S.statementTimeout!==null){clearTimeout(S.statementTimeout);S.statementTimeout=null;}
  const rows=d.statement&&d.statement.transactions;
  if(d.error||!Array.isArray(rows)||rows.length>DERIV_STATEMENT_LIMIT||rows.some(t=>!t||typeof t!=='object'||Array.isArray(t))){
    S.accountStatement=null;S.statementStatus='unavailable';S.statementDiagnostic=d.error?snapshotError(d.error,pending.req):`Request ${pending.req}: invalid response.`;
    if(scan) finishTradeHistoryScan(scan,'partial',d.error?'Deriv did not return a statement page.':'Deriv returned an invalid statement page.',true);
    renderStatement();logConn('Could not read account statement; check Deriv.');return true;
  }
  const transactions=rows.map(t=>({action:typeof t.action_type==='string'?t.action_type.slice(0,40):'unknown',amount:typeof t.amount==='number'&&Number.isFinite(t.amount)?t.amount:null,time:Number.isSafeInteger(t.transaction_time)&&t.transaction_time>=0&&t.transaction_time<=9999999999?t.transaction_time:null,contractId:safeContractId(t.contract_id)?String(Number(t.contract_id)):'',transactionId:safeContractId(t.transaction_id)?String(Number(t.transaction_id)):'',referenceId:safeContractId(t.reference_id)?String(Number(t.reference_id)):'',referenceInvalid:t.reference_id!=null&&!safeContractId(t.reference_id)}));
  S.accountStatement={accountId:pending.accountId,currency:pending.currency,receivedAt:Date.now(),offset:pending.offset,dateTo:pending.dateTo,transactions};
  const cache=S.statementPages;
  if(cache&&cache.accountId===pending.accountId&&cache.currency===pending.currency&&cache.dateTo===pending.dateTo){
    if(!Object.hasOwn(cache.pages,pending.offset)&&Object.keys(cache.pages).length>=5){
      const farthest=Object.keys(cache.pages).map(Number).sort((a,b)=>Math.abs(b-pending.offset)-Math.abs(a-pending.offset))[0];delete cache.pages[farthest];
    }
    cache.pages[pending.offset]=S.accountStatement;
  }
  let duplicateFound=false;
  if(scan){
    scan.pages++;scan.batchPages++;scan.scannedRows+=rows.length;scan.nextOffset=pending.offset+DERIV_STATEMENT_LIMIT;
    for(const transaction of transactions){
      const id=transaction.transactionId,isTrade=['buy','sell'].includes(String(transaction.action).toLowerCase());
      if(id){if(scan.seenTransactionIds.has(id)){scan.duplicateIds++;duplicateFound=true;continue;}scan.seenTransactionIds.add(id);}
      else if(isTrade) scan.missingTransactionIds++;
      if(isTrade) scan.transactions.push(transaction);
    }
    scan.viewOffset=Math.min(scan.viewOffset,Math.max(0,Math.ceil(scan.transactions.length/TRADE_HISTORY_DISPLAY_PAGE_SIZE-1)*TRADE_HISTORY_DISPLAY_PAGE_SIZE));
  }
  S.statementStatus='loaded';renderStatement();
  if(scan){
    if(duplicateFound){finishTradeHistoryScan(scan,'partial','Duplicate transaction IDs appeared while paging; pages may have shifted, so the scan stopped.',false);}
    else if(rows.length<DERIV_STATEMENT_LIMIT){
      const warning=scan.missingTransactionIds?`${countedNoun(scan.missingTransactionIds,'buy/sell transaction','buy/sell transactions')} lacked an ID; confirm them in Deriv.`:'';
      finishTradeHistoryScan(scan,'complete',warning,false);
    }else if(scan.pages>=TRADE_HISTORY_MAX_PAGES||pending.offset>=DERIV_STATEMENT_MAX_OFFSET){
      finishTradeHistoryScan(scan,'partial',`The ${TRADE_HISTORY_MAX_PAGES.toLocaleString()}-page local safety cap was reached; older activity may remain.`,false);
    }else if(scan.batchPages>=TRADE_HISTORY_BATCH_PAGES){
      finishTradeHistoryScan(scan,'paused','Batch page limit reached; continue to load the next batch.',true);
    }else scheduleTradeHistoryNextPage(scan);
  }
  return true;
}
function renderBalanceLabel(){
  if($('autoAccountMode')) $('autoAccountMode').textContent=S.connected?(S.isDemo?'DEMO ACCOUNT':verifiedRealConnection?.ws===S.ws?'REAL ACCOUNT':'ACCOUNT UNVERIFIED'):'DISCONNECTED';
  renderAutoStatusNote();
  $('connBalance').textContent = REAL_DATA_ONLY && !S.connected?'Account balance unavailable':`${S.currency||'Currency unavailable'} ${Number.isFinite(S.balance)?fmtAccountAmount(S.balance):'—'} · ${S.connected ? (S.isDemo?'Demo':'Real') : 'Simulated'} account${S.connected ? (Number.isFinite(S.balance) && balanceIsRecent()?' · recently received':' · stale or unavailable') : ''}`;
}
function topConnectAction(){
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return showView('connect');
  if(S.connected) return showView('connect');
  startDerivOAuth();
}
// The BOT STATUS note used to read "Connected account" in every state, beside a
// chip that could say DISCONNECTED. It now names the funds the bot would move,
// and says that a start on a real-data build has no account to move them from.
function renderAutoStatusNote(){
  const note=$('autoStatusNote'); if(!note) return;
  note.textContent=!S.connected?(REAL_DATA_ONLY?'Start blocked':'No account'):(S.isDemo?'Demo funds only':'Real funds at risk');
}
function updateConnUI(){
  renderAutoSessionScope();
  $('connDot').className='dot'+(S.connected?' live':'');
  $('connLabel').textContent = S.connected ? `Connected · ${S.accountName}` : (REAL_DATA_ONLY?'Disconnected':'Demo Mode');
  $('connBadge').textContent = S.connected ? (S.isDemo?'DEMO':'REAL') : (REAL_DATA_ONLY?'OFFLINE':'DEMO');
  renderBalanceLabel();
  renderOAuthTradingStatus();
  if($('sideLoginBtn')) $('sideLoginBtn').hidden = S.connected;
  const capCopy=oauthCapCopy();
  // The sidebar repeats the limits in one line, so it must follow the same
  // snapshot: a day total only when the server reports one, nothing invented
  // before a snapshot arrives (audit 149).
  const connCaps = !validOAuthRisk(S.oauthRisk) ? `Each order is limited to ${capCopy.order}.`
    : capCopy.dailyLimit ? `Each order is limited to ${capCopy.order} and gross exposure to ${capCopy.day} per UTC day.`
    : `Each order is limited to ${capCopy.order}, with no daily gross-buy cap.`;
  $('connSub').textContent = S.connected ? (S.connectionMethod==='oauth'?`Trading through the server-verified Deriv account. ${connCaps}`:'Trading through your Deriv account via official API.') : 'Connect a Deriv account to receive market data and trade.';
  $('topConnectBtn').textContent = S.connected ? '✓ Connected' : 'Sign in with Deriv';
  $('tradeModeBadge').textContent = S.connected ? (S.isDemo?'DEMO ACCOUNT':'REAL ACCOUNT') : (REAL_DATA_ONLY?'DISCONNECTED':'DEMO / MOCK');
  if($('buyBtn')) $('buyBtn').textContent=S.connected?'REQUEST DERIV QUOTE':(REAL_DATA_ONLY?'CONNECT TO REQUEST QUOTE':'BUY SIMULATED CONTRACT');
  if($('proposalBox') && $('contractType') && $('stake') && $('duration') && $('barrier')) updateProposal();
  if($('portfolioBox')) renderPortfolio();
}
function settleRealContract(id){ /* Deriv will send contract updates; journal via history */ }

/* ================= CHART HELPERS ================= */
function setupCanvas(cv){ const r=cv.getBoundingClientRect(); const dpr=window.devicePixelRatio||1; cv.width=(r.width||600)*dpr; cv.height=(+cv.getAttribute('height')||200)*dpr; const ctx=cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0); return {ctx,w:r.width||600,h:+cv.getAttribute('height')||200}; }
function drawLineChart(cv, data, color='#00d09c'){
  if(!cv) return; if(!data.length){ const ctx=cv.getContext?.('2d'); if(ctx) ctx.clearRect(0,0,cv.width,cv.height); return; } const {ctx,w,h}=setupCanvas(cv);
  const min=Math.min(...data), max=Math.max(...data), pad=(max-min)*0.1||1;
  ctx.clearRect(0,0,w,h); ctx.strokeStyle='#16233a'; ctx.lineWidth=1;
  for(let i=1;i<4;i++){ ctx.beginPath(); ctx.moveTo(0,h*i/4); ctx.lineTo(w,h*i/4); ctx.stroke(); }
  ctx.beginPath(); data.forEach((v,i)=>{ const x=data.length===1?w/2:i/(data.length-1)*w, y=h-((v-min+pad)/(max-min+2*pad))*h; i?ctx.lineTo(x,y):ctx.moveTo(x,y); });
  ctx.strokeStyle=color; ctx.lineWidth=2; ctx.stroke();
  ctx.lineTo(w,h); ctx.lineTo(0,h); ctx.closePath(); ctx.fillStyle=color+'22'; ctx.fill();
}
function drawCandles(cv, candles, type='candles'){
  if(!cv) return; if(!candles.length){ const ctx=cv.getContext?.('2d'); if(ctx) ctx.clearRect(0,0,cv.width,cv.height); return; } const {ctx,w,h}=setupCanvas(cv);
  const slice=candles.slice(-80);
  const min=Math.min(...slice.map(c=>c.l)), max=Math.max(...slice.map(c=>c.h)), pad=(max-min)*0.08||1;
  const Y=v=> h-((v-min+pad)/(max-min+2*pad))*h;
  ctx.clearRect(0,0,w,h); ctx.strokeStyle='#16233a';
  for(let i=1;i<5;i++){ ctx.beginPath(); ctx.moveTo(0,h*i/5); ctx.lineTo(w,h*i/5); ctx.stroke(); }
  if(type==='line'||type==='area'){
    ctx.beginPath(); slice.forEach((c,i)=>{ const x=slice.length===1?w/2:i/(slice.length-1)*w; i?ctx.lineTo(x,Y(c.c)):ctx.moveTo(x,Y(c.c)); });
    ctx.strokeStyle='#2e9bff'; ctx.lineWidth=2; ctx.stroke();
    if(type==='area'){ ctx.lineTo(w,h); ctx.lineTo(0,h); ctx.closePath(); ctx.fillStyle='rgba(46,155,255,.15)'; ctx.fill(); }
    return;
  }
  const bw=w/slice.length;
  slice.forEach((c,i)=>{
    const x=i*bw+bw*0.2, up=c.c>=c.o, col=up?'#00d09c':'#ff444f';
    ctx.strokeStyle=col; ctx.beginPath(); ctx.moveTo(x+bw*0.3,Y(c.h)); ctx.lineTo(x+bw*0.3,Y(c.l)); ctx.stroke();
    ctx.fillStyle=col; const y1=Y(Math.max(c.o,c.c)), y2=Y(Math.min(c.o,c.c)); ctx.fillRect(x,y1,bw*0.6,Math.max(y2-y1,1));
  });
}
function drawBars(cv, labels, values, colors){
  if(!cv) return; const {ctx,w,h}=setupCanvas(cv); ctx.clearRect(0,0,w,h);
  if(!Array.isArray(values) || !values.length || !values.every(v=>typeof v==='number' && Number.isFinite(v) && v>=0)) return;
  const max=Math.max(...values,1), bw=w/values.length, base=h-22, plotHeight=Math.max(0,h-46);
  values.forEach((v,i)=>{
    const bh=(v/max)*plotHeight, x=i*bw+bw/2;
    ctx.fillStyle=colors?colors[i]:'#2e9bff'; ctx.fillRect(i*bw+2,base-bh,Math.max(1,bw-4),bh);
    ctx.fillStyle='#8aa0b8'; ctx.font='10px JetBrains Mono'; ctx.textAlign='center'; ctx.fillText(String(labels[i]),x,h-5);
    // Values remain visible in the adjacent legend on narrow charts.
    if(bw>=34){ ctx.fillStyle='#e8eef7'; ctx.font='10px JetBrains Mono'; ctx.fillText(`${v.toFixed(1)}%`,x,Math.max(11,base-bh-5)); }
  });
}
function drawSpark(cv, data){
  if(!cv||data.length<2) return; const {ctx,w,h}=setupCanvas(cv); ctx.clearRect(0,0,w,h);
  const min=Math.min(...data),max=Math.max(...data); ctx.beginPath();
  data.forEach((v,i)=>{ const x=data.length===1?w/2:i/(data.length-1)*w, y=h-((v-min)/((max-min)||1))*h; i?ctx.lineTo(x,y):ctx.moveTo(x,y); });
  ctx.strokeStyle=data[data.length-1]>=data[0]?'#00d09c':'#ff444f'; ctx.lineWidth=1.5; ctx.stroke();
}

/* ================= INDICATORS (50+ computed) ================= */
function sma(arr,n){ if(arr.length<n) return null; return arr.slice(-n).reduce((a,b)=>a+b,0)/n; }
function ema(arr,n){ if(arr.length<n) return null; const k=2/(n+1); let e=arr[0]; for(let i=1;i<arr.length;i++) e=arr[i]*k+e*(1-k); return e; }
function rsi(arr,period=14){ if(arr.length<period+1) return null; let g=0,l=0; for(let i=arr.length-period;i<arr.length;i++){ const d=arr[i]-arr[i-1]; if(d>0)g+=d; else l-=d; } if(l===0) return g===0?50:100; const rs=(g/period)/(l/period); return 100-100/(1+rs); }
function macd(arr){
  if(arr.length<34) return null;
  const values=[]; let e12=arr[0],e26=arr[0];
  for(let i=1;i<arr.length;i++){
    e12+=(arr[i]-e12)*(2/13); e26+=(arr[i]-e26)*(2/27);
    if(i>=25) values.push(e12-e26);
  }
  if(values.length<9) return null;
  let signal=values.slice(0,9).reduce((a,b)=>a+b,0)/9;
  for(let i=9;i<values.length;i++) signal+=(values[i]-signal)*(2/10);
  const line=values[values.length-1]; return {macd:line,signal,hist:line-signal};
}
function bollinger(arr,n=20){ const m=sma(arr,n); if(m==null) return null; const v=arr.slice(-n).reduce((a,b)=>a+(b-m)**2,0)/n; const sd=Math.sqrt(v); return {upper:m+2*sd,mid:m,lower:m-2*sd}; }
function stochastic(candles,n=14){ if(candles.length<n) return null; const s=candles.slice(-n); const hh=Math.max(...s.map(c=>c.h)), ll=Math.min(...s.map(c=>c.l)); return hh===ll?50:(s[s.length-1].c-ll)/(hh-ll)*100; }
function atr(candles,n=14){ if(candles.length<=n) return null; let sum=0; for(let i=candles.length-n;i<candles.length;i++){ const c=candles[i],p=candles[i-1]; sum+=Math.max(c.h-c.l,Math.abs(c.h-p.c),Math.abs(c.l-p.c)); } return sum/n; }
// Computed values are approximate, not broker-published indicator values.
function computeIndicators(sym){
  const ticks=S.ticks[sym]||[], candles=S.candles[sym]||[];
  const last=ticks[ticks.length-1], mean20=sma(ticks,20), mean50=sma(ticks,50), mean30=sma(ticks,30);
  const e12=ema(ticks,12), e26=ema(ticks,26), relative=rsi(ticks);
  const bb=bollinger(ticks), m=macd(ticks), st=stochastic(candles), a=atr(candles);
  const show=value=>value==null?'—':fmtApproxAmount(value);
  return [
    ['Price',last==null?'—':(S.feed==='deriv' && S.precisionKnown[sym]===undefined?String(last):fmtPrice(last,displayPips(sym)))],
    ['SMA 20',show(mean20)],['SMA 50',show(mean50)],['EMA 12',show(e12)],['EMA 26',show(e26)],
    ['RSI 14 (simple)',relative!=null?relative.toFixed(1):'—'],['MACD',show(m?.macd)],['MACD Signal',show(m?.signal)],
    ['Bollinger Upper',show(bb?.upper)],['Bollinger Lower',show(bb?.lower)],
    ['Stochastic %K (groups)',st!=null?st.toFixed(1):'—'],['ATR 14 (groups)',show(a)],
    ['SMA 30',show(mean30)],['Momentum 10',show(ticks.length>10?last-ticks[ticks.length-11]:null)],
    ['Volatility σ (20 ticks)',show(ticks.length>=20?Math.sqrt(ticks.slice(-20).reduce((sum,value)=>sum+(value-mean20)**2,0)/20):null)],
    ['Trend', mean20==null?'—':last>mean20?'Above SMA 20':last<mean20?'Below SMA 20':'At SMA 20'],
  ];
}

/* ================= DIGIT ANALYSIS ================= */
function digitStats(sym, ticks=S.ticks[sym]||[]){
  if(REAL_DATA_ONLY && (S.feed!=='deriv' || S.precisionKnown[sym]===undefined)) ticks=[];
  const digits=ticks.map(p=>lastDigit(p,sym));
  const n=digits.length; const divisor=n||1;
  const freq=Array(10).fill(0); digits.forEach(d=>freq[d]++);
  const even=digits.filter(d=>d%2===0).length, odd=n-even;
  const over={}, under={};
  // Compute the same strict digit comparisons from the existing histogram.
  // Invalid digits are excluded from comparisons exactly as before.
  const validCount=freq.reduce((sum,count)=>sum+count,0);
  let less=0;
  for(let b=0;b<10;b++){under[b]=less/divisor*100;less+=freq[b];over[b]=(validCount-less)/divisor*100;}
  const match={}; for(let b=0;b<10;b++) match[b]=freq[b]/divisor*100;
  // rise/fall
  let rise=0,fall=0; for(let i=1;i<ticks.length;i++){ if(ticks[i]>ticks[i-1])rise++; else if(ticks[i]<ticks[i-1])fall++; }
  // transitions
  const trans=Array.from({length:10},()=>Array(10).fill(0));
  for(let i=1;i<digits.length;i++) trans[digits[i-1]][digits[i]]++;
  const transPct=trans.map(row=>{ const s=row.reduce((a,b)=>a+b,0)||1; return row.map(v=>v/s*100); });
  // streaks & gaps
  const streaks={}; let cur=digits[digits.length-1], cnt=1;
  for(let i=digits.length-2;i>=0;i--){ if(digits[i]===cur) cnt++; else break; }
  streaks[cur]=cnt;
  const gaps=Array(10).fill(0); const lastSeen=Array(10).fill(-1);
  digits.forEach((d,i)=>{ lastSeen[d]=i; });
  for(let d=0;d<10;d++) gaps[d]= lastSeen[d]===-1? n : n-1-lastSeen[d];
  return {digits,freq,movements:rise+fall,flat:Math.max(0,ticks.length-1-rise-fall),evenPct:even/divisor*100,oddPct:odd/divisor*100,over,under,match,risePct:rise/((rise+fall)||1)*100,fallPct:fall/((rise+fall)||1)*100,riseAllPct:rise/(Math.max(1,ticks.length-1))*100,fallAllPct:fall/(Math.max(1,ticks.length-1))*100,trans,transPct,gaps,streaks,n};
}
// Visual, read-only movement scanner. Only accepted, fresh Deriv observations
// are used; rendering never subscribes, requests quotes, or submits orders.
function autoScanSnapshot(sym){
  if(S.feed!=='deriv' || !marketHasRecentTick(sym)) return null;
  const ticks=(S.ticks[sym]||[]).slice(-AUTO_SCAN_TICKS);
  let up=0,down=0,flat=0;
  for(let i=1;i<ticks.length;i++){
    if(ticks[i]>ticks[i-1]) up++; else if(ticks[i]<ticks[i-1]) down++; else flat++;
  }
  const moves=up+flat+down;
  return {n:ticks.length,moves,up,flat,down,upPct:moves?up/moves*100:0,flatPct:moves?flat/moves*100:0,downPct:moves?down/moves*100:0};
}
// A bounded, in-memory diagnostic is separate from the scrolling session log
// and duration-skip safety state. Never retain arbitrary broker messages.
let recentAutoBrokerEvents=[];
function renderAutoBrokerEvents(){
  const panel=$('autoBrokerEvents'), out=$('autoBrokerEventList');
  if(!panel || !out) return;
  panel.hidden=recentAutoBrokerEvents.length===0;
  out.textContent=recentAutoBrokerEvents.map(e=>{
    const time=new Date(e.at).toLocaleTimeString();
    return `${time} · ${e.mode} · ${e.phase} · ${e.symbol} ${e.type}${e.barrier} · ${e.duration} ticks\n${e.code}${e.detail?' · '+e.detail:''} · ${e.outcome}${e.offeringsInfo?'\nOfferings check: '+e.offeringsInfo:''}`;
  }).join('\n\n');
}
function clearAutoBrokerEvents(){recentAutoBrokerEvents=[];renderAutoBrokerEvents();}
// Only fixed public field/subcode labels are displayed; never arbitrary broker text.
function safeBrokerValidationDetail(error){
  if(error?.code!=='ContractBuyValidationError') return '';
  const parts=[];
  if(error.subcode==='InvalidBarrier') parts.push('InvalidBarrier');
  const field=error.details?.field;
  if(['barrier','duration','amount','currency','contract_type','multiplier'].includes(field)) parts.push('field: '+field);
  return parts.join(' · ');
}
function recordAutoBrokerError(order,error){
  if(!order || order.kind!=='auto' || !['offerings','proposal','buy'].includes(order.phase)) return;
  const key=rejectedDurationKey(order.symbol,order.type,order.barrier,order.dur);
  const digits=['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(order.type);
  const at=Date.now(); if(!Number.isFinite(at)) return;
  recentAutoBrokerEvents.unshift({at,mode:S.isDemo?'DEMO':'REAL',phase:order.phase==='offerings'?'Duration check':order.phase==='proposal'?'Quote':'Buy',symbol:key?order.symbol:'Unknown market',type:key?order.type:'Unknown contract',barrier:key && digits?' '+order.barrier:'',duration:key?String(order.dur):'?',code:safeBrokerErrorCode(error),detail:safeBrokerValidationDetail(error),offeringsInfo:typeof order.offeringsInfo==='string' && ['tick range included requested duration','tick range unclear','no matching tick type listed','empty or incomplete listing'].includes(order.offeringsInfo)?order.offeringsInfo:'',outcome:order.phase==='buy'?'Purchase status unknown; check Deriv.':'No purchase sent for this request.'});
  if(recentAutoBrokerEvents.length>10) recentAutoBrokerEvents.length=10;
  renderAutoBrokerEvents();
}
// Only an exact correlated pre-buy rejection or offerings exclusion is remembered. This is
// a conservative per-connection skip, not a capability prediction or a retry.
let rejectedDemoDurations=[];
// Deriv can report that a tick contract type is not listed for a market at all,
// not only for one duration. Remembering that market/type pair stops the scanner
// from asking the same impossible question at every barrier and duration of that
// market — the failure the live session showed on two markets — without claiming
// the market itself is unavailable. Scoped to this connection; reconnect clears.
let unlistedContractTypes=[];
function clearRejectedDemoDurations(){
  rejectedDemoDurations=[];
  unlistedContractTypes=[];
  const el=$('autoDurationBlocks'); if(el) el.textContent='No contract exclusions remembered for this connection.';
}
function contractTypeKey(symbol,type){
  if(!/^[A-Za-z0-9_]{2,30}$/.test(symbol||'') || !['CALL','PUT','DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF','DIGITEVEN','DIGITODD'].includes(type)) return null;
  return JSON.stringify([symbol,type]);
}
function contractTypeUnlisted(symbol,type){
  const key=contractTypeKey(symbol,type);
  return !!key && unlistedContractTypes.some(x=>x.ws===S.ws && x.accountId===S.accountId && x.currency===S.currency && x.key===key);
}
// The tick contract types this bot can ask a market for. A `contracts_for` listing is
// the market's own catalogue, so a listing that names none of them at all says the whole
// set is unlisted there — not only the one type the pass happened to ask about. The 6:39
// session spent three passes on JD100 (DIGITOVER 1, then DIGITUNDER 7, then DIGITDIFF 8)
// to learn what the first listing already said, and BOOM300N the same (audit 183). Every
// one of them cost a request and a promise that item 179 then had to withdraw.
const TICK_CONTRACT_TYPES=['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF','DIGITEVEN','DIGITODD'];
function rememberUnlistedCatalogue(order,rows){
  if(!order || !autoAccountValid() || !Array.isArray(rows) || !rows.length) return [];
  const present=new Set(rows.filter(r=>r && r.underlying_symbol===order.symbol && typeof r.contract_type==='string').map(r=>r.contract_type));
  if(!present.size) return [];
  // Only when the catalogue names no tick type at all: a market that lists some of them
  // is learned one type at a time, exactly as before, so a filtered listing cannot make
  // this claim for the ones it happens to omit.
  if(TICK_CONTRACT_TYPES.some(type=>present.has(type))) return [];
  const added=[];
  for(const type of TICK_CONTRACT_TYPES){
    if(!rememberUnlistedContractType({...order,type},S.ws)) break;
    added.push(type);
  }
  return added;
}
function marketListsNoTickContracts(symbol){
  return TICK_CONTRACT_TYPES.every(type=>contractTypeUnlisted(symbol,type));
}
// The pass-level half of the same rule: a market that offers no tick contract type cannot
// be quoted at all, so the pass names it once and leaves the request unspent.
function ticklessMarketSkip(sym){
  if(!marketListsNoTickContracts(sym)) return false;
  if(noteMarketWithoutTicks(sym)) autoLog(`${sym} lists none of the tick contract types this bot quotes on this connection, so it is skipped instead of asking it once per type. No order sent.`,'info');
  setAutoRunStatus(`Waiting: ${sym} lists no tick contract types on this connection; skipped. Other approved markets are still scanned.`);
  return true;
}
// Said once per session per market, instead of on every pass the scan keeps selecting it.
function noteMarketWithoutTicks(sym){
  const note=S.auto.skipNoted && S.auto.skipNoted.sessionId===S.auto.sessionId?S.auto.skipNoted:{sessionId:S.auto.sessionId,symbols:[]};
  S.auto.skipNoted=note;
  if(note.symbols.includes(sym)) return false;
  note.symbols.push(sym);
  return true;
}
function rememberUnlistedContractType(order,ws){
  if(!order || !autoAccountValid() || ws!==S.ws || order.accountId!==S.accountId || order.currency!==S.currency) return false;
  const key=contractTypeKey(order.symbol,order.type); if(!key) return false;
  if(!unlistedContractTypes.some(x=>x.ws===ws && x.accountId===S.accountId && x.currency===S.currency && x.key===key)){
    // Bounded like the exact-contract list; reconnect is the way to forget.
    if(unlistedContractTypes.length>=50) return false;
    unlistedContractTypes.push({ws,accountId:S.accountId,currency:S.currency,key,symbol:order.symbol,type:order.type});
  }
  renderContractExclusions();
  return true;
}
// One terms shape for the excluded contracts too: the remembered key holds the
// text fields, so the panel can say which contract was skipped rather than only how
// many.
function excludedContractTerms(entry){
  try{
    const [symbol,type,barrier,dur]=JSON.parse(entry.key);
    return autoOrderTerms({symbol,type,barrier:barrier==null?undefined:barrier,dur});
  }catch(e){ return ''; }
}
// The reason travels with the contract it explains, so the panel does not have to
// repeat the whole line to say why the most recent one was skipped.
function exclusionReason(source){
  return source==='offerings'?'outside reported ranges':source==='unlisted'?'tick contract not listed':source==='unclear'?'duration unverified':source==='barrier'?'barrier rejected':'rejected';
}
function renderContractExclusions(){
  const el=$('autoDurationBlocks'); if(!el) return;
  const types=unlistedContractTypes.filter(x=>x.ws===S.ws && x.accountId===S.accountId && x.currency===S.currency);
  const exact=rejectedDemoDurations.filter(x=>x.ws===S.ws && x.accountId===S.accountId && x.currency===S.currency);
  const parts=[];
  if(exact.length){
    // This panel exists to say why a contract is not being bought, so it names the
    // contracts instead of only counting them; the remembered set is bounded, and a
    // long list is cut short rather than hidden.
    const terms=exact.map(entry=>{ const term=excludedContractTerms(entry); return term?`${term} (${exclusionReason(entry.source)})`:''; }).filter(Boolean);
    const shown=terms.slice(0,8), more=terms.length-shown.length;
    parts.push(`${exact.length} exact contract${exact.length===1?'':'s'} skipped on this connection: ${shown.join(', ')}${more>0?` and ${more} more`:''}.`);
  }
  if(types.length) parts.push(`${types.length} market/type pair${types.length===1?'':'s'} skipped because Deriv did not list that tick contract type there (${types.map(x=>`${x.symbol} ${x.type}`).join(', ')}); every barrier and duration of that pair is skipped, other types on the market are not.`);
  if(!parts.length) parts.push('No contract exclusions remembered for this connection.');
  parts.push('Offerings can change; reconnect to clear.');
  el.textContent=parts.join(' ');
}
function rejectedDurationKey(symbol,type,barrier,duration){
  const digit=['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(type);
  if(!/^[A-Za-z0-9_]{2,30}$/.test(symbol||'') || !['CALL','PUT','DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF','DIGITEVEN','DIGITODD'].includes(type) || !Number.isInteger(duration) || duration<1 || duration>10 || (digit && (!Number.isInteger(barrier) || barrier<0 || barrier>9))) return null;
  return JSON.stringify([symbol,type,digit?barrier:null,duration]);
}
function durationPreviouslyRejected(symbol,decision){
  const key=rejectedDurationKey(symbol,decision?.type,decision?.barrier,decision?.duration||decision?.dur||5);
  return !!key && rejectedDemoDurations.some(x=>x.ws===S.ws && x.accountId===S.accountId && x.currency===S.currency && x.key===key);
}
function rememberRejectedDuration(order,ws,source='rejected'){
  if(!autoAccountValid() || ws!==S.ws || order.accountId!==S.accountId || order.currency!==S.currency || S.auto.sessionId!==order.botSessionId) return false;
  const key=rejectedDurationKey(order.symbol,order.type,order.barrier,order.dur); if(!key) return false;
  if(!rejectedDemoDurations.some(x=>x.ws===ws && x.accountId===S.accountId && x.currency===S.currency && x.key===key)){
    // Keep a bounded set. Once full, stop safely rather than forgetting a
    // rejected contract and repeatedly sending it during this connection.
    if(rejectedDemoDurations.length>=100) return false;
    rejectedDemoDurations.push({ws,accountId:S.accountId,currency:S.currency,key,source});
  }
  renderContractExclusions();
  return true;
}
// Brief, session-local quote cooldowns reduce repeated low-return quotes and
// repeated duration errors across barriers. A low Differs quote pauses all
// Differs barriers on that market/duration/stake, not other contract types.
// These are not broker eligibility
// claims: repeated below-minimum quotes extend the pause from 30 to 60 to 120
// seconds, so improved quotes could be missed. Never reuse a previous quote.
// Every account strategy remembers a below-minimum quote, because re-requesting
// the same contract that just failed the floor spends an observation for
// nothing; the cheaper the contract, the more often that happens.
const QUOTE_COOLDOWN_MS=30000, LOW_QUOTE_MEMORY_MS=600000;
function quoteCooldownKey(symbol,type,barrier,duration,stake,kind){
  const exact=rejectedDurationKey(symbol,type,barrier,duration);
  if(!exact || !Number.isFinite(stake) || stake<=0) return null;
  return kind==='duration'?JSON.stringify([symbol,type,duration]):type==='DIGITDIFF'?JSON.stringify([symbol,type,duration,stake]):JSON.stringify([exact,stake]);
}
function rememberQuoteCooldown(order,kind){
  if(S.auto.sessionId!==order.botSessionId || !S.auto.running || !['duration','below'].includes(kind)) return;
  // Duration errors are still only remembered by Unified, which sustains
  // per-contract skips; other strategies already record rejected durations for
  // the whole connection.
  if(kind==='duration' && S.auto.strategy!=='unified') return;
  const key=quoteCooldownKey(order.symbol,order.type,order.barrier,order.dur,order.stake,kind), now=Date.now();
  if(!key || !Number.isFinite(now)) return;
  if(!Array.isArray(S.auto.quoteCooldowns)) S.auto.quoteCooldowns=[];
  const session=S.auto.sessionId;
  S.auto.quoteCooldowns=S.auto.quoteCooldowns.filter(x=>x.session===session && Number.isFinite(x.at) && now>=x.at && now-x.at<(x.kind==='below'?LOW_QUOTE_MEMORY_MS:QUOTE_COOLDOWN_MS));
  const previous=S.auto.quoteCooldowns.find(x=>x.kind===kind && x.key===key);
  const count=kind==='below'?Math.min(3,(Number.isInteger(previous?.count)?previous.count:0)+1):1;
  S.auto.quoteCooldowns=S.auto.quoteCooldowns.filter(x=>!(x.kind===kind && x.key===key)).slice(-199);
  // A below-minimum pause is a statement about one floor: record which one, so a
  // lower minimum frees the contract instead of holding it for two more minutes.
  const floor=kind==='below'?Number(S.auto.minProfit):null;
  S.auto.quoteCooldowns.push({kind,key,at:now,count,session,minimum:Number.isFinite(floor)?floor:null});
}
function clearLowQuoteCooldown(order){
  if(!S.auto.running || S.auto.sessionId!==order.botSessionId || !Array.isArray(S.auto.quoteCooldowns)) return;
  const key=quoteCooldownKey(order.symbol,order.type,order.barrier,order.dur,order.stake,'below');
  if(key) S.auto.quoteCooldowns=S.auto.quoteCooldowns.filter(x=>x.kind!=='below' || x.key!==key || x.session!==S.auto.sessionId);
}
function quoteCooldownReason(symbol,decision){
  if(!Array.isArray(S.auto.quoteCooldowns)) return '';
  const now=Date.now(), dur=decision?.duration||decision?.dur||5;
  if(!Number.isFinite(now)) return 'quote cooldown';
  const session=S.auto.sessionId;
  const keys={duration:S.auto.strategy==='unified'?quoteCooldownKey(symbol,decision?.type,decision?.barrier,dur,S.auto.curStake,'duration'):null,below:quoteCooldownKey(symbol,decision?.type,decision?.barrier,dur,S.auto.curStake,'below')};
  const floor=Number(S.auto.minProfit);
  S.auto.quoteCooldowns=S.auto.quoteCooldowns.filter(x=>x.session===session && Number.isFinite(x.at) && now>=x.at && now-x.at<(x.kind==='below'?LOW_QUOTE_MEMORY_MS:QUOTE_COOLDOWN_MS)
    // A pause recorded under a different minimum says nothing about this one.
    && (x.kind!=='below' || (Number.isFinite(x.minimum) && Number.isFinite(floor) && Math.abs(x.minimum-floor)<=1e-9)));
  const match=S.auto.quoteCooldowns.find(x=>keys[x.kind] && x.key===keys[x.kind] && now-x.at<QUOTE_COOLDOWN_MS*(x.kind==='below'?2**Math.min(2,Math.max(0,(x.count||1)-1)):1));
  return match?(match.kind==='duration'?'duration error cooldown':'below-minimum quote cooldown'):'';
}
// Read-only broker offerings diagnostic. Results never control automated
// decisions and cannot establish that a quote or purchase will succeed.
let contractAvailabilityPending=null, lastRejectedDemoQuote=null, rejectedQuoteProbe=null;
function clearRejectedDemoQuote(){
  lastRejectedDemoQuote=null; rejectedQuoteProbe=null;
  const probeButton=$('autoRejectedQuoteProbe'); if(probeButton) probeButton.hidden=true;
  const probeStatus=$('autoRejectedQuoteStatus'); if(probeStatus) probeStatus.textContent='';
  const button=$('autoAvailabilityLast'); if(button) button.hidden=true;
  const note=$('autoAvailabilityLastInfo'); if(note) note.textContent='';
}
function rememberRejectedDemoQuote(order,ws){
  if(!order || order.kind!=='auto' || order.phase!=='proposal' || !S.connected || !S.isDemo || ws!==S.ws || order.accountId!==S.accountId || !/^[A-Za-z0-9_]{2,30}$/.test(order.symbol||'') || !['CALL','PUT','DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF','DIGITEVEN','DIGITODD'].includes(order.type) || !Number.isInteger(order.dur) || order.dur<1 || order.dur>10) return;
  clearContractAvailability('A demo quote was rejected. Check its market without placing a trade.');
  rejectedQuoteProbe=null;
  const barrierTypes=['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'];
  const canProbe=order.currency==='USD' && Number.isFinite(order.stake) && order.stake>=1 && (!barrierTypes.includes(order.type) || (Number.isInteger(order.barrier) && order.barrier>=0 && order.barrier<=9));
  lastRejectedDemoQuote={symbol:order.symbol,type:order.type,duration:order.dur,accountId:order.accountId,ws,stake:order.stake,currency:order.currency,barrier:order.barrier,canProbe};
  const probeButton=$('autoRejectedQuoteProbe'); if(probeButton) probeButton.hidden=!canProbe;
  const probeStatus=$('autoRejectedQuoteStatus'); if(probeStatus) probeStatus.textContent='';
  const button=$('autoAvailabilityLast'); if(button) button.hidden=false;
  const note=$('autoAvailabilityLastInfo'); if(note) note.textContent=`Last rejected demo quote: ${order.type} ${order.symbol} · ${order.dur} ticks. No purchase sent for this quote.`;
}
// Explicit read-only proposal recheck. The proposal ID is never retained or
// passed to buy; this path is isolated from manualOrder and auto execution.
function probeRejectedDemoQuote(source='last'){
  if(!['last','selected'].includes(source)) return;
  const ws=S.ws, selectedType=$('autoProbeType')?.value, chosenDuration=$('autoProbeDuration')?.value || 'original';
  if(!['original','1','5','10'].includes(chosenDuration)) return;
  const last=source==='last'?lastRejectedDemoQuote:{symbol:$('autoSymbol')?.value,type:selectedType,duration:5,accountId:S.accountId,ws,stake:1,currency:S.currency,barrier:0,canProbe:['CALL','PUT'].includes(selectedType) && S.currency==='USD'};
  const out=$('autoRejectedQuoteStatus');
  if(!out) return;
  if(rejectedQuoteProbe) return;
  if(!last || !last.canProbe || !S.connected || !S.isDemo || !S.accountId || S.feed!=='deriv' || !ws || ws!==last.ws || ws.readyState!==1 || S.accountId!==last.accountId || S.currency!==last.currency || !S.activeMarkets?.includes(last.symbol) || !/^[A-Za-z0-9_]{2,30}$/.test(last.symbol||'')) {out.textContent='Demo quote details are unavailable for this account or market; no request sent.';return;}
  if(S.auto.running || S.manualOrder || S.uncertainOrder || S.monitor.running || readDemoAutoStart()) {out.textContent='Stop automation, cancel any armed start and resolve pending orders before a read-only recheck.';return;}
  const duration=chosenDuration==='original'?last.duration:Number(chosenDuration);
  const q={req:++S.orderSeq,last,source,ws,symbol:last.symbol,type:last.type,barrier:last.barrier,stake:last.stake,dur:duration,currency:last.currency,accountId:last.accountId};
  rejectedQuoteProbe=q;
  out.textContent=`Requesting a read-only quote for ${q.type} ${q.symbol}, ${q.dur} ticks. No purchase will be sent.`;
  try {ws.send(JSON.stringify({proposal:1,amount:q.stake,basis:'stake',contract_type:q.type,currency:q.currency,duration:q.dur,duration_unit:'t',underlying_symbol:q.symbol,...(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(q.type)?{barrier:String(q.barrier)}:{}),req_id:q.req}));}
  catch(e){rejectedQuoteProbe=null;out.textContent='Could not request a read-only quote. No purchase sent.';return;}
  setTimeout(()=>{if(rejectedQuoteProbe===q){rejectedQuoteProbe=null;out.textContent='Read-only quote timed out. No purchase sent.';}},15000);
}
function handleRejectedQuoteProbe(d,ws){
  const q=rejectedQuoteProbe;
  if(!q || ws!==q.ws || d.req_id!==q.req || (!d.error && !d.proposal)) return false;
  rejectedQuoteProbe=null; const out=$('autoRejectedQuoteStatus'); if(!out) return true;
  if((q.source==='last' && lastRejectedDemoQuote!==q.last) || (q.source==='selected' && $('autoSymbol')?.value!==q.symbol) || !S.connected || !S.isDemo || S.ws!==ws || S.accountId!==q.accountId || S.currency!==q.currency || !S.activeMarkets?.includes(q.symbol) || S.auto.running || S.manualOrder || S.uncertainOrder || S.monitor.running || readDemoAutoStart()) {out.textContent='Account, market or order state changed; quote discarded. No purchase sent.';return true;}
  if(d.error){out.textContent=`${q.type} ${q.symbol} · ${q.dur} ticks · read-only quote rejected: ${safeBrokerErrorCode(d.error)}. No purchase sent.`;return true;}
  if(!proposalEchoMatches(d,q)){out.textContent='Read-only quote response did not match the request. No purchase sent.';return true;}
  const p=d.proposal, numeric=v=>(typeof v==='number' || (typeof v==='string' && v.trim()!=='')) && Number.isFinite(Number(v));
  if(typeof p.id!=='string' || !p.id.trim() || !numeric(p.ask_price) || !numeric(p.payout) || Number(p.ask_price)<=0 || Number(p.ask_price)>q.stake || Number(p.payout)<=0){out.textContent='Read-only quote was invalid. No purchase sent.';return true;}
  const ask=Number(p.ask_price), payout=Number(p.payout);
  out.textContent=`${q.type} ${q.symbol} · ${q.dur} ticks · cost ${q.currency} ${fmtAccountAmount(ask)} · payout ${q.currency} ${fmtAccountAmount(payout)} · approximate profit if won ${q.currency} ${fmtApproxAmount(payout-ask)}. Snapshot only; no purchase sent. Future quotes and settlement may differ.`;
  return true;
}
// Explicit, sequential comparison of no-buy demo quotes. Proposal IDs are never
// retained or passed to buy. Snapshots are not simultaneous or predictions.
const READ_ONLY_COMPARISON_TYPES=[
  {type:'CALL'},{type:'PUT'},{type:'DIGITEVEN'},{type:'DIGITODD'},
  {type:'DIGITOVER',barrier:5},{type:'DIGITUNDER',barrier:5},
  {type:'DIGITDIFF',barrier:5},{type:'DIGITMATCH',barrier:5}
];
let readOnlyQuoteComparison=null;
const readOnlyComparisonRequests=new Set();
function cancelReadOnlyQuoteComparison(reason='Comparison cancelled. No purchase sent.'){
  if(!readOnlyQuoteComparison) return;
  readOnlyQuoteComparison=null;
  if($('autoCompareStatus')) $('autoCompareStatus').textContent=reason;
}
function readOnlyComparisonValid(c){
  return !!c && S.connected && S.isDemo===true && S.feed==='deriv' && S.ws===c.ws && c.ws.readyState===1 && S.accountId===c.accountId && S.currency==='USD' && S.activeMarkets?.includes(c.symbol) && $('autoSymbol')?.value===c.symbol && !S.auto.running && !S.manualOrder && !S.uncertainOrder && !S.monitor.running && !readDemoAutoStart();
}
function startReadOnlyQuoteComparison(){
  const out=$('autoCompareStatus'), rows=$('autoCompareRows'), ws=S.ws, symbol=$('autoSymbol')?.value;
  if(!out || !rows || readOnlyQuoteComparison) return;
  if(!S.connected || !S.isDemo || S.feed!=='deriv' || !S.accountId || S.currency!=='USD' || !ws || ws.readyState!==1 || !/^[A-Za-z0-9_]{2,30}$/.test(symbol||'') || !S.activeMarkets?.includes(symbol)) {out.textContent='Connect a USD Demo account and choose an available market. No purchase sent.';return;}
  if(S.auto.running || S.manualOrder || S.uncertainOrder || S.monitor.running || readDemoAutoStart()){out.textContent='Stop the bot, cancel armed start and resolve pending orders before comparing. No purchase sent.';return;}
  const c={ws,accountId:S.accountId,symbol,index:0,pending:null,lines:[]};readOnlyQuoteComparison=c;
  rows.textContent='';out.textContent=`Comparing $1 five-tick demo quotes on ${symbol}. No purchases will be sent.`;
  sendNextReadOnlyComparison(c);
}
function sendNextReadOnlyComparison(c){
  if(readOnlyQuoteComparison!==c) return;
  if(!readOnlyComparisonValid(c)){cancelReadOnlyQuoteComparison('Account, market or order state changed; comparison stopped. No purchase sent.');return;}
  if(c.index>=READ_ONLY_COMPARISON_TYPES.length){readOnlyQuoteComparison=null;$('autoCompareStatus').textContent=`Comparison complete for ${c.symbol} at ${new Date().toLocaleTimeString()}. No purchases sent. Snapshots are not simultaneous; quotes can change.`;return;}
  if(readOnlyComparisonRequests.size>=1000){cancelReadOnlyQuoteComparison('Comparison limit reached; refresh the page before another check. No purchase sent.');return;}
  const choice=READ_ONLY_COMPARISON_TYPES[c.index], req=++S.orderSeq;readOnlyComparisonRequests.add(req);
  const order={req,symbol:c.symbol,type:choice.type,barrier:choice.barrier,stake:1,currency:'USD',dur:5,createdAt:Date.now()};c.pending=order;
  const message={proposal:1,amount:1,basis:'stake',contract_type:order.type,currency:'USD',duration:5,duration_unit:'t',underlying_symbol:c.symbol,...(order.barrier===undefined?{}:{barrier:String(order.barrier)}),req_id:req};
  try{c.ws.send(JSON.stringify(message));}catch(e){cancelReadOnlyQuoteComparison('Quote request could not be sent; comparison stopped. No purchase sent.');return;}
  setTimeout(()=>{if(readOnlyQuoteComparison===c && c.pending===order) cancelReadOnlyQuoteComparison('Quote timed out; comparison stopped. No purchase sent.');},15000);
}
function handleReadOnlyQuoteComparison(d,ws){
  const c=readOnlyQuoteComparison, q=c?.pending;
  if(!c || !q || ws!==c.ws || d.req_id!==q.req || (!d.error && !d.proposal)) return readOnlyComparisonRequests.has(d.req_id);
  if(!readOnlyComparisonValid(c) || !timestampWithin(q.createdAt,15000)){cancelReadOnlyQuoteComparison('Account, market, order state or quote timing changed; quote discarded. No purchase sent.');return true;}
  c.pending=null;const label=q.type+(q.barrier===undefined?'':' '+q.barrier);
  if(d.error) c.lines.push(`${label}: rejected (${safeBrokerErrorCode(d.error)}).`);
  else{
    const p=d.proposal, ask=parseAccountBalance(p?.ask_price), payout=parseAccountBalance(p?.payout);
    if(!completeProposalEcho(d,q) || typeof p?.id!=='string' || !p.id.trim() || !Number.isFinite(ask) || ask<=0 || ask>1 || !Number.isFinite(payout) || payout<=0 || !Number.isFinite(100*ask/payout)) c.lines.push(`${label}: quote terms or amounts unavailable.`);
    else c.lines.push(`${label}: cost USD ${fmtAccountAmount(ask)} · payout USD ${fmtAccountAmount(payout)} · approximate profit if won USD ${fmtApproxAmount(payout-ask)} · break-even ${(100*ask/payout).toFixed(2)}%.`);
  }
  $('autoCompareRows').textContent=c.lines.join('\n');c.index++;sendNextReadOnlyComparison(c);return true;
}
function clearContractAvailability(message='Not checked.'){
  contractAvailabilityPending=null;
  const out=$('autoAvailabilityStatus'); if(out) out.textContent=message;
}
function checkContractAvailability(source='selected'){
  const out=$('autoAvailabilityStatus'), ws=S.ws, last=source==='last'?lastRejectedDemoQuote:null;
  if(source!=='selected' && source!=='last') return;
  if(source==='last' && (!last || last.ws!==ws || last.accountId!==S.accountId)) return clearContractAvailability('No rejected demo quote is available for this connection.');
  const symbol=last?last.symbol:$('autoSymbol')?.value;
  if(!out) return;
  if(!S.connected || !S.accountId || S.feed!=='deriv' || !ws || ws.readyState!==1) return clearContractAvailability('Connect an account to check current offerings.');
  if(!/^[A-Za-z0-9_]{2,30}$/.test(symbol||'') || !Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(symbol)) return clearContractAvailability('Choose a currently available market first.');
  if(contractAvailabilityPending) return;
  const pending={req:++S.orderSeq,ws,symbol,accountId:S.accountId,source,last}; contractAvailabilityPending=pending;
  out.textContent=`Checking ${symbol} with Deriv. No quote or purchase requested.`;
  try{ws.send(JSON.stringify({contracts_for:symbol,req_id:pending.req}));}
  catch(e){return clearContractAvailability('Could not request offerings; check your connection.');}
  setTimeout(()=>{if(contractAvailabilityPending===pending) clearContractAvailability('Offerings request timed out. No purchase requested.');},15000);
}
// Compare only explicit tick units. Bare numbers and time-based units are
// intentionally unknown rather than being guessed or converted to ticks.
function compareRejectedTickDuration(rows,last){
  if(!last || !Number.isInteger(last.duration) || last.duration<1) return '';
  const matching=rows.filter(r=>r.contract_type===last.type && r.expiry_type==='tick');
  if(!matching.length) return `No matching ${last.type} tick range was returned; availability cannot be determined.`;
  let inside=false, unknown=false;
  for(const row of matching){
    const a=/^([1-9]\d{0,5})t$/.exec(row.min_contract_duration), b=/^([1-9]\d{0,5})t$/.exec(row.max_contract_duration);
    if(!a || !b || Number(a[1])>Number(b[1])){unknown=true;continue;}
    if(last.duration>=Number(a[1]) && last.duration<=Number(b[1])) inside=true;
  }
  if(inside) return `${last.type} at ${last.duration} ticks is within a reported tick range; this does not confirm barrier eligibility or a successful quote.`;
  if(unknown) return `Cannot determine whether ${last.type} at ${last.duration} ticks is within range: some duration units or limits are unclear.`;
  return `${last.type} at ${last.duration} ticks is outside the reported tick ranges for that type; offerings can change.`;
}
// Display only broker-provided, well-formed range text for the rejected type.
// This is a diagnostic, never an instruction to trade or a unit conversion.
function describeRejectedContractRanges(rows,last){
  if(!last || !Array.isArray(rows)) return '';
  const types=new Set(['tick','intraday','daily']);
  const valid=v=>typeof v==='string' && /^\d{1,6}[tsmhd]?$/.test(v);
  const matches=rows.filter(r=>r && r.contract_type===last.type && types.has(r.expiry_type));
  if(!matches.length) return `No ${last.type} ranges with a recognized expiry type were returned.`;
  const ranges=[...new Set(matches.filter(r=>valid(r.min_contract_duration) && valid(r.max_contract_duration)).map(r=>`${r.expiry_type}: ${r.min_contract_duration}–${r.max_contract_duration}`))].sort().slice(0,20);
  const incomplete=matches.some(r=>!valid(r.min_contract_duration) || !valid(r.max_contract_duration));
  return `${last.type} reported ranges: ${ranges.length?ranges.join(' · '):'none with readable limits'}.${incomplete?' Some ranges were omitted because their limits were unclear.':''} Units not shown by Deriv are unknown; do not infer tick support.`;
}
function handleContractAvailability(d,ws){
  const p=contractAvailabilityPending;
  if(!p || ws!==p.ws || d.req_id!==p.req || (!d.error && !d.contracts_for)) return false;
  if(!S.connected || S.ws!==ws || S.accountId!==p.accountId || (p.source==='selected' && $('autoSymbol')?.value!==p.symbol) || (p.source==='last' && lastRejectedDemoQuote!==p.last) || !S.activeMarkets?.includes(p.symbol)) {clearContractAvailability('Account or market changed; check again.');return true;}
  if(d.error){clearContractAvailability('Offerings check failed: '+safeBrokerErrorCode(d.error)+'. No purchase requested.');return true;}
  if(d.echo_req && (typeof d.echo_req!=='object' || d.echo_req.contracts_for!==p.symbol || (d.echo_req.req_id!==undefined && d.echo_req.req_id!==p.req))) {clearContractAvailability('Offerings response did not match the request.');return true;}
  const rows=d.contracts_for?.available, supported=new Set(['CALL','PUT','DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF','DIGITEVEN','DIGITODD']);
  if(!Array.isArray(rows) || rows.length>1000 || rows.some(r=>!r || typeof r!=='object' || r.underlying_symbol!==p.symbol || typeof r.contract_type!=='string' || typeof r.expiry_type!=='string')){clearContractAvailability('Offerings response was incomplete or invalid; check Deriv.');return true;}
  const relevant=rows.filter(r=>supported.has(r.contract_type) && r.expiry_type==='tick');
  const safeDuration=x=>typeof x==='string' && /^\d{1,6}[tsmhd]?$/.test(x);
  if(relevant.some(r=>!safeDuration(r.min_contract_duration) || !safeDuration(r.max_contract_duration))){clearContractAvailability('Tick contract duration details were incomplete; check Deriv.');return true;}
  const entries=[...new Set(relevant.map(r=>`${r.contract_type}: ${r.min_contract_duration}–${r.max_contract_duration}`))].sort();
  contractAvailabilityPending=null;
  const comparison=p.source==='last'?compareRejectedTickDuration(relevant,p.last):'';
  const reportedRanges=p.source==='last'?describeRejectedContractRanges(rows,p.last):'';
  const summary=entries.length?`${p.symbol} · tick offerings reported by Deriv: ${entries.join(' · ')}. Snapshot only; a quote or purchase may still be rejected.`:`${p.symbol}: no supported tick contract types were listed in this response. Offerings can change; check Deriv.`;
  $('autoAvailabilityStatus').textContent=summary+(comparison?' '+comparison:'')+(reportedRanges?' '+reportedRanges:'');
  return true;
}
// Market selection can load a feed but cannot authorize a trade or alter a running session.
function autoTraderMarketChanged(){
  cancelReadOnlyQuoteComparison('Market changed; comparison stopped. No purchase sent.');
  if($('autoCompareRows')) $('autoCompareRows').textContent='';
  if($('autoCompareStatus')) $('autoCompareStatus').textContent='Market changed. Compare again for current quotes.';
  if(rejectedQuoteProbe?.source==='selected'){ rejectedQuoteProbe=null; const out=$('autoRejectedQuoteStatus'); if(out) out.textContent='Market changed; quote check cancelled. No purchase sent.'; }
  clearContractAvailability('Market changed. Run a new read-only check.');
  const sym=$('autoSymbol')?.value;
  if(S.auto.running){toast('A running session keeps its approved market settings. Changes apply next session.');}
  else if(S.connected && S.feed==='deriv' && sym && S.activeMarkets?.includes(sym) && !subscribeLiveSymbol(sym)) toast('Could not subscribe to the selected market.');
  renderAutoVisualScanner();
}
function renderAutoDigitInsight(sym){
  const chart=$('autoDigitChart'), sample=$('autoDigitSample'), preview=$('autoDecisionPreview');
  if(!chart || !sample || !preview) return;
  const fresh=!!sym && S.feed==='deriv' && marketHasRecentTick(sym);
  const verified=fresh && Number.isInteger(S.precisionKnown[sym]);
  if(!verified){chart.innerHTML=''; sample.textContent='No fresh verified digit data'; preview.textContent='Waiting for fresh ticks and verified precision. No order requested.'; return;}
  const ticks=S.ticks[sym]||[], stats=digitStats(sym,ticks);
  sample.textContent=`${stats.n} observed ticks · ${sym}`;
  chart.innerHTML=stats.n?stats.freq.map((n,d)=>`<div class="auto-digit-column" aria-label="Digit ${d}: ${n} of ${stats.n}"><span class="auto-digit-count">${n}</span><div class="auto-digit-track"><i class="${percentClass(n/stats.n*100)}"></i></div><b>${d}</b></div>`).join(''):'';
  if(stats.n<AUTO_SCAN_TICKS){preview.textContent=`Collecting verified ticks: ${stats.n}/${AUTO_SCAN_TICKS}. No order requested by this snapshot.`;return;}
  const strategy=S.auto.running?S.auto.strategy:$('autoStrategy')?.value;
  if(strategy!=='over_under'){preview.textContent='Over/Under snapshot is available when that strategy is selected. Digit counts remain read-only.';return;}
  const decision=autoDecision(sym,'over_under',ticks), raw=$('autoConf')?.value;
  const threshold=S.auto.running?S.auto.conf:(typeof raw==='string' && raw.trim()?Number(raw):NaN);
  if(!decision || !Number.isFinite(decision.win)){preview.textContent='No strategy snapshot available.';return;}
  const type=decision.type==='DIGITOVER'?'Over':'Under';
  const filter=Number.isFinite(threshold) && threshold>=0 && threshold<=100?(decision.win>=threshold?`meets ${threshold}% score filter`:`below ${threshold}% score filter`):'set a valid score filter';
  preview.textContent=`${type} ${decision.barrier} · observed score ${decision.win.toFixed(1)}% across ${stats.n} ticks · ${filter}. No order requested by this snapshot.`;
}
function renderAutoVisualScanner(){
  if(!$('autoScanMarkets')) return;
  try{ applyAutoScope(); }catch(e){ /* scope only */ }
  const sym=S.auto.running && S.auto.mode==='account'?(S.auto.lastScanSymbol||S.auto.symbol):$('autoSymbol')?.value;
  const selected=autoScanSnapshot(sym);
  const subscribed=new Set(Object.values(S.tickRequests||{}));
  const markets=S.feed==='deriv' && S.connected && Array.isArray(S.activeMarkets)?SYMBOLS.filter(m=>S.activeMarkets.includes(m.sym) && subscribed.has(m.sym)).slice(0,AUTO_SCAN_MARKET_LIMIT):[];
  const rows=markets.map(m=>({m,data:autoScanSnapshot(m.sym)}));
  const fresh=rows.filter(r=>r.data).length;
  renderAutoScanResets();
  const scanningAll=Boolean($('autoScanTrade')?.checked) && autoScanningStrategy();
  $('autoScanSymbol').textContent=sym||(scanningAll&&markets.length?`All markets · ${markets.length}`:'Choose a bot market');
  renderAutoDigitInsight(sym);
  $('autoScanFeed').textContent=selected?'LIVE OBSERVATIONS':'WAITING FOR DATA';
  $('autoScanCoverage').textContent=`${fresh} / ${rows.length}`;
  $('autoScanProgress').innerHTML=`<span class="${percentClass(rows.length?fresh/rows.length*100:0)}"></span>`;
  if($('autoScanEvaluated')){
    const approved=S.auto.running && S.auto.mode==='account' && S.auto.scanTrade?S.auto.scanSymbols:[];
    const checked=approved.filter(symbol=>marketHasRecentTick(symbol) && S.activeMarkets?.includes(symbol) && subscribed.has(symbol) && S.auto.scanEvaluations?.[symbol]);
    const passed=checked.filter(symbol=>S.auto.scanEvaluations[symbol].passed).length;
    $('autoScanEvaluated').textContent=approved.length?`Last checks: ${checked.length}/${approved.length} approved markets · ${passed} met the score filter. Not quotes or predictions.`:(S.auto.running?'Multi-market scan is not active for this session.':'Bot stopped: live market movements below are observations, not strategy checks.');
  }
  const ring=(name,count,pct,colorClass)=>`<div class="scan-ring ${percentClass(selected && selected.moves?pct:0)} ${colorClass}"><div><span>${name}</span><strong>${selected && selected.moves?pct.toFixed(1)+'%':'—'}</strong><small>${selected?countLabel(count,'move'):'No fresh data'}</small></div></div>`;
  $('autoScanRings').innerHTML=ring('↑ Up',selected?.up,selected?.upPct,'scan-ring-up')+ring('→ Flat',selected?.flat,selected?.flatPct,'scan-ring-flat')+ring('↓ Down',selected?.down,selected?.downPct,'scan-ring-down');
  $('autoScanSample').textContent=selected?`${selected.n} / ${AUTO_SCAN_TICKS} ticks · ${countLabel(selected.moves,'observed move')}${selected.n<AUTO_SCAN_TICKS?' · collecting':''}`:'Waiting for fresh ticks on the bot market.';
  $('autoScanMarkets').innerHTML=rows.length?rows.map(({m,data})=>{
    const title=htmlEscape(m.name), code=htmlEscape(m.sym);
    if(!data) return `<div class="scan-market is-waiting"><div class="scan-market-name"><b>${title}</b><span>WAITING / STALE</span></div><small>${code} · no recent tick</small><div class="scan-bars"><i></i></div></div>`;
    const detail=data.moves?`${data.upPct.toFixed(0)}% / ${data.flatPct.toFixed(0)}% / ${data.downPct.toFixed(0)}%`:'Waiting for a second tick';
    const approved=S.auto.running && S.auto.scanTrade && S.auto.scanSymbols.includes(m.sym);
    const busy=!!(S.manualOrder || S.uncertainOrder || (S.accountContracts||[]).some(c=>c.accountId===S.accountId && c.status==='OPEN'));
    const scanStatus=approved?(busy?'PAUSED':data.n>=AUTO_SCAN_TICKS && S.precisionKnown[m.sym]!==undefined?'SCANNING':'COLLECTING'):'LIVE';
    const evaluation=approved?S.auto.scanEvaluations?.[m.sym]:null;
    const lastCheck=evaluation && Number.isFinite(evaluation.at)
      ?`<div class="scan-evaluation"><span>LAST CHECK · ${evaluation.durationBlocked?'DURATION SKIPPED':evaluation.cooldown?'QUOTE COOLDOWN':evaluation.passed?(S.auto.strategy==='unified'?'SIGNAL MET':'FILTER MET'):(Number.isFinite(evaluation.score)?(evaluation.score>=S.auto.conf?'EVIDENCE SHORT':'BELOW FILTER'):'NO QUALIFYING SIGNAL')}</span>${Number.isFinite(evaluation.score)?`<b>${evaluation.type==='DIGITOVER'?'Over':evaluation.type==='DIGITUNDER'?'Under':htmlEscape(evaluation.type)}${['DIGITOVER','DIGITUNDER','DIGITDIFF','DIGITMATCH'].includes(evaluation.type)?' '+evaluation.barrier:''} · ${evaluation.score.toFixed(1)}%${Number.isFinite(evaluation.lower)?` · ${evaluation.lower.toFixed(1)}% at ${Math.round(EDGE_CONFIDENCE*100)}%`:''}</b>`:''}${!evaluation.passed && evaluation.explanation?`<small>${htmlEscape(evaluation.explanation)} ${Number.isFinite(evaluation.below) && Number.isFinite(evaluation.minimum)?`${countedNoun(evaluation.below,'group','groups')} below ${evaluation.minimum}% filter.`:''}</small>`:''}<small>${evaluation.sample} observed ticks · ${new Date(evaluation.at).toLocaleTimeString()}</small></div>`
      :approved?'<div class="scan-evaluation"><span>NO STRATEGY CHECK YET</span></div>':'';
    return `<div class="scan-market${m.sym===sym?' is-selected':''}"><div class="scan-market-name"><b>${title}</b><span>${scanStatus}</span></div><small>${code} · ${data.n}/${AUTO_SCAN_TICKS} ticks · ${detail}</small><div class="scan-bars" role="img" aria-label="Up ${data.up} · flat ${data.flat} · down ${data.down} · ${countLabel(data.moves,'move')}"><i class="${percentClass(data.upPct)}"></i><i class="${percentClass(data.flatPct)}"></i><i class="${percentClass(data.downPct)}"></i></div>${lastCheck}</div>`;
  }).join(''):'<p class="scan-caption">Connect to Deriv and wait for market subscriptions.</p>';
}
// Keep equal observed frequencies together; a tie is not a unique leader.
function observedDigitExtremes(freq,n){
  const max=Math.max(...freq), min=Math.min(...freq);
  const digitsAt=count=>freq.map((value,digit)=>value===count?digit:null).filter(digit=>digit!==null);
  const describe=(digits,count)=>`${digits.join(', ')} · ${count}/${n}${digits.length>1?' each':''} (${(100*count/n).toFixed(1)}%)`;
  const most=digitsAt(max), least=digitsAt(min);
  return {most:describe(most,max),least:describe(least,min),nonMatches:describe(least,n-min)};
}
function renderDigits(){
  const sym=S.selected, st=digitStats(sym);
  $('digitSample').textContent=st.n; $('digitSymLabel').textContent=symByCode(sym).name;
  if($('digitFreshness')) $('digitFreshness').textContent=REAL_DATA_ONLY && S.feed==='deriv' && !marketHasRecentTick(sym)?'No recent tick; these are historical observations.':'';
  if(!st.n){ ['lastDigits','digitLegend','overUnderTable','parityPanel','transitionMatrix','streakPanel'].forEach(id=>{ $(id).textContent='Waiting for ticks and verified Deriv precision.'; }); ['digitFreqChart','dcircles'].forEach(id=>{ const cv=$(id); if(cv && cv.getContext){const c=cv.getContext('2d'); if(c) c.clearRect(0,0,cv.width,cv.height);} }); return; }
  const extremes=observedDigitExtremes(st.freq,st.n);
  const last20=st.digits.slice(-20).reverse();
  $('lastDigits').innerHTML=last20.map(d=>`<div class="digit-ball ${d%2===0?'even':'odd'}" title="${d%2===0?'Even':'Odd'}">${d}</div>`).join('');
  drawBars($('digitFreqChart'), ['0','1','2','3','4','5','6','7','8','9'], st.freq.map(v=>v/st.n*100), ['#ff444f','#ffb020','#00d09c','#2e9bff','#b388ff','#ff7a45','#00d09c','#ffb020','#2e9bff','#ff444f']);
  $('digitLegend').innerHTML = st.freq.map((f,i)=>`<span>${i}: ${Math.round(f/(st.n||1)*100)}%</span>`).join('');
  // Equals is neither over nor under; show it rather than implying the two
  // displayed percentages must sum to 100%.
  const barrierReady=!!(marketHasRecentTick(sym) && st.n>=50 && S.ws && S.ws.readyState===1 && S.accountId && S.currency);
  const barrierWrap=$('overUnderTable'),table=barrierWrap.querySelector?.('.digit-barrier-table');
  // Preserve button and child nodes across ticks so keyboard focus and an
  // in-progress pointer click are not destroyed by a market-data refresh.
  if(!table || table.dataset.sym!==sym){
    barrierWrap.innerHTML='<table class="digit-barrier-table" data-sym="'+htmlEscape(sym)+'"><caption>Counts and percentages of the observed tick sample</caption><thead><tr><th scope="col">Barrier</th><th scope="col">Over</th><th scope="col">Equal</th><th scope="col">Under</th></tr></thead><tbody>'+st.freq.map((equal,b)=>{
      const below=st.freq.slice(0,b).reduce((sum,n)=>sum+n,0),above=st.n-below-equal;
      const cell=count=>`<span data-count>${count}</span> <span data-percent>(${(count/st.n*100).toFixed(1)}%)</span>`;
      const action=(direction,count)=>`<button type="button" class="digit-barrier-action" data-sym="${htmlEscape(sym)}" data-direction="${direction}" data-barrier="${b}" aria-label="Prepare ${direction.toLowerCase()} ${b} read-only quote" data-csp-click="prepareObservedBarrier(this.dataset.sym,'${direction}',${b})" ${barrierReady?'':'disabled'}>${cell(count)}</button>`;
      return `<tr><th scope="row">${b}</th><td>${action('OVER',above)}</td><td data-equal="${b}">${cell(equal)}</td><td>${action('UNDER',below)}</td></tr>`;
    }).join('')+'</tbody></table>';
  }else{
    const update=(element,count)=>{
      element.querySelector('[data-count]').textContent=String(count);
      element.querySelector('[data-percent]').textContent=`(${(count/st.n*100).toFixed(1)}%)`;
    };
    let below=0;
    st.freq.forEach((equal,b)=>{
      const above=st.n-below-equal;
      const over=table.querySelector(`[data-direction="OVER"][data-barrier="${b}"]`),under=table.querySelector(`[data-direction="UNDER"][data-barrier="${b}"]`);
      over.disabled=!barrierReady;under.disabled=!barrierReady;
      update(over,above);update(table.querySelector(`[data-equal="${b}"]`),equal);update(under,below);below+=equal;
    });
  }
  $('parityPanel').innerHTML = `
    <div class="big-stat"><span>Even</span><b class="up">${st.evenPct.toFixed(1)}%</b></div>
    <div class="big-stat"><span>Odd</span><b class="value-amber">${st.oddPct.toFixed(1)}%</b></div>
    <div class="big-stat"><span>Rise (non-flat moves)</span><b class="up">${st.movements?st.risePct.toFixed(1)+'%':'—'}</b></div>
    <div class="big-stat"><span>Fall (non-flat moves)</span><b class="down">${st.movements?st.fallPct.toFixed(1)+'%':'—'}</b></div>
    <div class="big-stat"><span>Most observed match digits</span><b>${extremes.most}</b></div>
    <div class="big-stat"><span>Most observed non-match digits</span><b>${extremes.nonMatches}</b></div>`;
  // transition matrix
  let html='<table class="matrix"><tr><th>From (n) →</th>'+Array.from({length:10},(_,i)=>`<th>${i}</th>`).join('')+'</tr>';
  st.transPct.forEach((row,i)=>{ const count=st.trans[i].reduce((a,b)=>a+b,0); html+=`<tr><th>${i} (${count})</th>`+row.map(v=>{ const tone=v>15?' matrix-cell-high':v>11?' matrix-cell-medium':''; return `<td class="matrix-value${tone}">${count?v.toFixed(0):'—'}</td>`; }).join('')+'</tr>'; });
  $('transitionMatrix').innerHTML=html+'</table>';
  $('streakPanel').innerHTML = `
    <div class="streak-row"><span>Most observed digits</span><b>${extremes.most}</b></div>
    <div class="streak-row"><span>Least observed digits</span><b>${extremes.least}</b></div>
    <div class="streak-row"><span>Current streak</span><b>Digit ${st.digits[st.digits.length-1]} × ${st.streaks[st.digits[st.digits.length-1]]||1}</b></div>
    ${st.gaps.map((g,i)=>`<div class="streak-row"><span>Gap — digit ${i}</span><b>${g} ticks</b></div>`).join('')}`;
  // D-circles
  const cv=$('dcircles'); if(cv){ const {ctx,w,h}=setupCanvas(cv); ctx.clearRect(0,0,w,h); const cx=w/2,cy=h/2,R=Math.min(w,h)/2-14;
    st.freq.forEach((f,i)=>{ const ang=(i/10)*Math.PI*2-Math.PI/2; const x=cx+Math.cos(ang)*R, y=cy+Math.sin(ang)*R; const pct=f/(st.n||1); ctx.beginPath(); ctx.arc(x,y,10+pct*22,0,7); ctx.fillStyle=`hsl(${i*36},80%,55%)`; ctx.globalAlpha=.85; ctx.fill(); ctx.globalAlpha=1; ctx.fillStyle='#fff'; ctx.font='bold 11px JetBrains Mono'; ctx.textAlign='center'; ctx.fillText(i,x,y+4); });
    ctx.fillStyle='#8aa0b8'; ctx.font='11px Inter'; ctx.fillText('D-Circles — size = frequency',cx,cy+4);
  }
}

/* ================= SIGNALS ================= */
function computeSignals(onlySymbol=null){
  const out=[];
  SYMBOLS.forEach(s=>{
    if(onlySymbol && s.sym!==onlySymbol) return;
    if(REAL_DATA_ONLY && !marketHasRecentTick(s.sym)) return;
    const st=digitStats(s.sym); if(st.n<50) return;
    // best over/under
    let bestOU={type:'OVER',barrier:0,win:-1};
    for(let b=0;b<10;b++){ if(st.over[b]>bestOU.win) bestOU={type:'OVER',barrier:b,win:st.over[b]}; if(st.under[b]>bestOU.win) bestOU={type:'UNDER',barrier:b,win:st.under[b]}; }
    const parity = st.evenPct>st.oddPct? {type:'EVEN',win:st.evenPct}:{type:'ODD',win:st.oddPct};
    const coldest = Object.entries(st.match).sort((a,b)=>a[1]-b[1])[0];
    const differsWin = 100 - (+coldest[1]);
    const riseFall = st.risePct>st.fallPct? {type:'RISE',win:st.risePct}:{type:'FALL',win:st.fallPct};
    const candidates=[
      {sym:s.sym,name:s.name,signal:`${bestOU.type} ${bestOU.barrier}`,win:bestOU.win,conf:bestOU.win,sample:st.n},
      {sym:s.sym,name:s.name,signal:parity.type,win:parity.win,conf:parity.win,sample:st.n},
      {sym:s.sym,name:s.name,signal:`DIFFERS ${coldest[0]}`,win:differsWin,conf:Math.min(98,differsWin),sample:st.n},
      ...(st.movements?[{sym:s.sym,name:s.name,signal:riseFall.type,win:riseFall.win,conf:riseFall.win,sample:st.movements,unit:'non-flat moves',flat:st.flat}]:[]),
    ];
    candidates.sort((a,b)=>b.win-a.win); out.push(candidates[0]);
  });
  return out.sort((a,b)=>b.win-a.win);
}
// The scanner compares candidate types with different denominators.
function signalSample(s){
  return s.unit==='non-flat moves'?`${s.sample} non-flat moves · ${s.flat} unchanged excluded`:`${s.sample} observed ticks`;
}
function renderSignals(){
  const sigs=computeSignals(); const only=$('onlyEdge')?.checked;
  const shown=only? sigs.filter(s=>s.win>55):sigs;
  $('signalPill').textContent=shown.length;
  $('signalCards').innerHTML=shown.slice(0,8).map(s=>`
    <div class="signal-card"><div class="head"><div><b>${s.name}</b><div class="muted small mono">${s.sym}</div></div><div class="conf ${s.win>55?'signal-conf-high':'signal-conf-caution'}">${s.win.toFixed(1)}%</div></div>
    <div class="signal-description">⚡ ${s.signal}</div><div class="edge-bar"><i class="${percentClass(s.win)}"></i></div>
    <div class="muted small">Observed frequency · ${signalSample(s)}</div>
    <button class="btn btn-red btn-sm btn-block signal-quote-button" data-csp-click="prepareObservedQuote('${s.sym}','${s.signal}')">Prepare 1-tick quote →</button>
    <button class="btn btn-ghost btn-sm btn-block" data-csp-click="selectSymbol('${s.sym}');showView('digits')">View analysis</button></div>`).join('')||emptyStateMarkup({compact:true,icon:'⌁',title:'No market has enough verified observations yet',hint:'Signals appear once a market has 50 recent ticks with known precision.'});
  $('signalTable').innerHTML=`<tr><th>Symbol</th><th>Signal</th><th>Observed frequency</th><th>Sample</th><th></th></tr>`+
    shown.map(s=>`<tr><td>${s.name}</td><td><b>${s.signal}</b></td><td><span class="pill-win">${s.win.toFixed(1)}%</span></td><td>${signalSample(s)}</td><td><button class="btn btn-ghost btn-sm" data-csp-click="prepareObservedQuote('${s.sym}','${s.signal}')">Prepare quote</button> <button class="btn btn-ghost btn-sm" data-csp-click="selectSymbol('${s.sym}');showView('digits')">Analyse</button></td></tr>`).join('');
  $('dashSignals').innerHTML=sigs.slice(0,5).map(s=>`<div class="ou-row"><span>${s.name} — <b>${s.signal}</b></span><span class="pill-win">${s.win.toFixed(1)}% · ${signalSample(s)}</span></div>`).join('')||emptyStateMarkup({compact:true,icon:'⌁',title:'Waiting for enough live ticks',hint:'A signal needs 50 observed ticks in this tab before it appears here.'});
  $('scanInfo').textContent=`${sigs.length} recent markets with enough ticks · ${new Date().toLocaleTimeString()}`;
}
function scanSignals(manual){ renderSignals(); if(manual) toast('Updated observed frequencies for markets with enough ticks.'); }
// Recalculate the exact selected barrier from recent, verified browser ticks.
function observedBarrierStats(sym,direction,barrier){
  if(!['OVER','UNDER'].includes(direction) || !Number.isInteger(barrier) || barrier<0 || barrier>9 || !marketHasRecentTick(sym) || S.precisionKnown[sym]===undefined) return null;
  const st=digitStats(sym); if(st.n<50)return null;
  const count=direction==='OVER'?st.freq.slice(barrier+1).reduce((a,b)=>a+b,0):st.freq.slice(0,barrier).reduce((a,b)=>a+b,0);
  return {count,sample:st.n,percent:100*count/st.n};
}
function prepareObservedBarrier(sym,direction,barrier){
  if(S.selected!==sym || !observedBarrierStats(sym,direction,barrier))return toast('The market or observations changed or became stale. Review the table.');
  prepareObservedQuote(sym,`${direction} ${barrier}`,'barrier');
}
let observedTradeIntent=null;
// Keep the pre-confirmation view current without changing the prepared terms.
function refreshObservedTradeCurrent(){
  const out=$('observedTradeCurrent'),i=observedTradeIntent;
  if(!out)return;
  const matches=i && S.connected && S.feed==='deriv' && i.ws===S.ws && i.ws?.readyState===1 && i.accountId===S.accountId && i.currency===S.currency && i.generation===S.feedGeneration && i.symbol===S.selected && $('contractType')?.value===i.type && Number($('barrier')?.value)===i.barrier && Number($('duration')?.value)===i.duration;
  if(!matches){out.hidden=true;out.textContent='';return;}
  out.hidden=false;
  const price=(S.ticks[i.symbol]||[]).at(-1),precision=S.precisionKnown[i.symbol];
  const priceText=marketHasRecentTick(i.symbol) && Number.isInteger(precision) && Number.isFinite(price)?`Latest browser-received ${i.symbol} price: ${fmtPrice(price,precision)}.`:'Latest market price unavailable or stale.';
  let observation;
  if(i.barrierObservation){
    const direction=i.type==='DIGITOVER'?'OVER':'UNDER',now=observedBarrierStats(i.symbol,direction,i.barrier);
    observation=now?`${i.signal} now: ${now.count}/${now.sample} observations (${now.percent.toFixed(1)}%).`:`${i.signal} observations unavailable or stale.`;
  }else{
    const now=computeSignals(i.symbol).find(s=>s.sym===i.symbol);
    observation=now && Number.isFinite(now.win) && Number.isFinite(now.sample)?`Current scanner condition: ${now.signal} · ${now.win.toFixed(1)}% · ${signalSample(now)}.`:'Current scanner condition unavailable or stale.';
  }
  out.textContent=`${priceText} ${observation} Prepared terms stay the same. Execution may differ; past frequency is not a win probability.`;
}
// The click carries only a displayed condition, never consent to trade. Recompute
// it before preparing terms so a stale card cannot silently select another trade.
function prepareObservedQuote(sym,displayedSignal,source='scanner'){
  const ws=S.ws;
  if(!S.connected || S.feed!=='deriv' || !ws || ws.readyState!==1 || !S.accountId || !S.currency) return toast('Connect an account before preparing a quote.');
  if(S.auto.running || S.monitor.running || S.manualOrder || S.uncertainOrder || readDemoAutoStart()) return toast('Stop automation and monitoring and resolve pending or uncertain orders first.');
  const match=/^(OVER|UNDER|DIFFERS) ([0-9])$/.exec(displayedSignal);
  let barrierObservation=null;
  if(source==='barrier'){
    if(S.selected!==sym || !match || !['OVER','UNDER'].includes(match[1]) || !(barrierObservation=observedBarrierStats(sym,match[1],Number(match[2])))) return toast('The market or observations changed or became stale. Review the table.');
  }else{
    if(source!=='scanner')return toast('This condition cannot be prepared as a manual quote.');
    const current=computeSignals().find(s=>s.sym===sym);
    if(!current || current.signal!==displayedSignal){renderSignals(); return toast('The observed condition changed or became stale. Review the updated list.');}
  }
  const types={OVER:'DIGITOVER',UNDER:'DIGITUNDER',DIFFERS:'DIGITDIFF',EVEN:'DIGITEVEN',ODD:'DIGITODD',RISE:'CALL',FALL:'PUT'};
  const type=types[match?match[1]:displayedSignal];
  if(!type) return toast('This condition cannot be prepared as a manual quote.');
  selectSymbol(sym);
  if(S.selected!==sym || S.ws!==ws || !marketHasRecentTick(sym)) return toast('Market changed or became stale. Review the updated list.');
  $('contractType').value=type;
  $('barrier').value=match?match[2]:'5';
  $('duration').value='1';
  showView('trade');
  observedTradeIntent={symbol:sym,signal:displayedSignal,type,barrier:Number($('barrier').value),duration:1,ws,accountId:S.accountId,currency:S.currency,generation:S.feedGeneration,barrierObservation};
  if($('observedTradeNotice')) $('observedTradeNotice').textContent=`Prepared ${displayedSignal} on ${sym} for 1 tick using your existing stake.${barrierObservation?` Observed: ${barrierObservation.count}/${barrierObservation.sample} (${barrierObservation.percent.toFixed(1)}%).`:''} Past frequency is not a win probability; rise/fall excludes unchanged prices. Review terms and the quote. A purchase requires a separate fresh quote and confirmation.`;
  refreshObservedTradeCurrent();
  requestManualQuotePreview();
}


/* ================= TRADING ================= */
const MANUAL_TICK_TYPES=new Set(['DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD','DIGITMATCH','DIGITDIFF','CALL','PUT']);
function updateProposal(){
  if($('observedTradeNotice')) $('observedTradeNotice').textContent='Review market, contract, stake and duration before requesting a quote.';
  refreshManualQuotePreview();
  const type=$('contractType').value, barrier=+$('barrier').value, stake=+$('stake').value, dur=+$('duration').value;
  refreshObservedTradeCurrent();
  if(!MANUAL_TICK_TYPES.has(type)){ $('proposalBox').textContent='This contract type is not supported by the tick-contract form. Multipliers require a different contract configuration.'; return {type,barrier,stake,dur}; }
  if(REAL_DATA_ONLY && !S.connected){ $('proposalBox').textContent='Connect to Deriv to request an actual quote.'; return {type,barrier,stake,dur}; }
  if(S.connected){
    $('proposalBox').textContent=`${type} on ${S.selected} · Barrier: ${barrier} · Stake: ${S.currency} ${fmtAccountAmount(stake)} · Duration: ${dur} ticks. Request a quote to see Deriv's actual price and payout; no order is placed without confirmation.`;
    return {type,barrier,stake,dur};
  }
  const payoutMap={DIGITOVER:0.92,DIGITUNDER:0.92,DIGITEVEN:0.95,DIGITODD:0.95,DIGITMATCH:8.5,DIGITDIFF:0.12,CALL:0.9,PUT:0.9};
  const profit=stake*(payoutMap[type]||0.9);
  $('proposalBox').innerHTML=`<b>${htmlEscape(type)}</b> on <b>${htmlEscape(S.selected)}</b><br>Barrier: ${barrier} · Stake: $${fmtAccountAmount(stake)} · Duration: ${dur} ticks<br>Illustrative simulation only — not a Deriv quote: <b class="up">$${fmt(stake+profit)}</b> payout · Est. profit: <b class="up">$${fmt(profit)}</b>`;
  return {type,barrier,stake,dur,profit};
}
// Conditional quote arithmetic assumes full loss or the quoted payout, not a forecast.
function quoteEconomics(ask,payout,currency){
  if(!Number.isFinite(ask) || ask<=0 || !Number.isFinite(payout) || payout<=0) return 'Quote arithmetic unavailable.';
  const rate=ask/payout*100;
  const threshold=!Number.isFinite(rate)?'unavailable':rate<0.005?'<0.01%':rate>100 && rate<100.005?'>100%':`${rate.toFixed(2)}%`;
  return `Net at quoted payout: approximately ${currency} ${fmtApproxAmount(payout-ask)}; full loss: ${currency} ${fmtAccountAmount(ask)}; break-even win rate (approx.): ${threshold}. Assumes full loss or quoted payout; excludes refunds, early sale and adjustments. Not a forecast.`;
}
// The quote readout is a card, not a paragraph: the same facts in labelled
// rows, so cost and payout can be compared without reading a sentence. The
// text content keeps the previous wording and order, and no row is invented:
// a contract without a barrier simply has no barrier row (it used to print
// "undefined").
function renderProposal(p,order){
  const rows=[];
  const barrier=order.barrier;
  if(barrier!==undefined && barrier!==null && Number.isFinite(Number(barrier))) rows.push(['Barrier:',String(barrier)]);
  rows.push(['Duration:',`${order.dur} ticks`]);
  rows.push(['Ask:',`${order.currency} ${fmtAccountAmount(p.ask_price)}`]);
  rows.push(['Payout:',`${order.currency} ${fmtAccountAmount(p.payout)}`]);
  rows.push(['Quote ID:',`${p.id}.`]);
  $('proposalBox').innerHTML=`<div class="quote-card">`+
    `<div class="quote-head"><b>Deriv quote for ${htmlEscape(order.type)} on ${htmlEscape(order.symbol)}</b><span class="quote-tag">Not an order</span></div>`+
    `<div class="quote-rows">`+
      rows.map(([label,value])=>`<div class="quote-row"><span>${htmlEscape(label)}</span> <b>${htmlEscape(value)}</b></div>`).join('')+
    `</div>`+
    `<p class="quote-econ">${htmlEscape(quoteEconomics(Number(p.ask_price),Number(p.payout),order.currency))}</p>`+
    `<p class="quote-note">Quote may expire; request another to trade.</p>`+
  `</div>`;
}
// A separate, short-lived proposal preview never authorizes or submits a purchase.
let manualQuotePreview=null;
const manualQuotePreviewRequests=new Set();
// The board stores only validated quote snapshots in memory, never proposal IDs or credentials.
let manualQuoteHistory=null;
function clearManualQuoteHistory(){
  manualQuoteHistory=null;
  if($('manualQuoteHistoryStatus')) $('manualQuoteHistoryStatus').textContent='No quote snapshots in this tab.';
  if($('manualQuoteHistoryRows')) $('manualQuoteHistoryRows').textContent='';
}
function refreshManualQuoteHistory(){
  const h=manualQuoteHistory;
  if(h && (!S.connected || S.feed!=='deriv' || S.ws!==h.ws || h.ws.readyState!==1 || S.accountId!==h.accountId || S.currency!==h.currency)) clearManualQuoteHistory();
}
function recordManualQuoteSnapshot(q,ask,payout){
  const receivedAt=Date.now();
  if(!Number.isFinite(receivedAt) || receivedAt<0 || receivedAt>8640000000000000) return;
  refreshManualQuoteHistory();
  if(!manualQuoteHistory) manualQuoteHistory={ws:q.ws,accountId:q.accountId,currency:q.currency,quotes:[]};
  const h=manualQuoteHistory;
  if(h.ws!==q.ws || h.accountId!==q.accountId || h.currency!==q.currency) return;
  h.quotes.unshift({receivedAt,symbol:q.symbol,type:q.type,barrier:q.barrier,dur:q.dur,ask,payout,currency:q.currency});
  h.quotes=h.quotes.slice(0,PREVIEW_HISTORY_LIMIT);
  if($('manualQuoteHistoryStatus')) $('manualQuoteHistoryStatus').textContent=`${countedNoun(h.quotes.length,'past snapshot','past snapshots')}, newest first. Not current or tradable quotes.`;
  if($('manualQuoteHistoryRows')) $('manualQuoteHistoryRows').textContent=h.quotes.map(x=>{
    return `${browserStamp(x.receivedAt)} · ${autoOrderTerms(x)} · ask ${x.currency} ${fmtAccountAmount(x.ask)} · payout ${x.currency} ${fmtAccountAmount(x.payout)} · net at payout ≈ ${x.currency} ${fmtApproxAmount(x.payout-x.ask)}`;
  }).join('\n');
}
function invalidateManualQuotePreview(reason){
  manualQuotePreview=null;
  if($('manualPreviewStatus')) $('manualPreviewStatus').textContent=reason;
  if($('manualPreviewResult')){ $('manualPreviewResult').textContent=''; $('manualPreviewResult').hidden=true; }
}
function manualPreviewContextValid(q){
  const age=Date.now()-q.startedAt;
  return S.connected && S.feed==='deriv' && !S.auto.running && !S.monitor.running && !S.manualOrder && !S.uncertainOrder && !readDemoAutoStart() && S.ws===q.ws && q.ws.readyState===1 && S.accountId===q.accountId && S.currency===q.currency && S.selected===q.symbol && Array.isArray(S.activeMarkets) && S.activeMarkets.includes(q.symbol) && $('contractType')?.value===q.type && $('barrier')?.value===q.barrierInput && $('stake')?.value===q.stakeInput && $('duration')?.value===q.durationInput && Number.isFinite(age) && age>=0 && age<=15000;
}
function refreshManualQuotePreview(){
  refreshManualQuoteHistory();
  if(manualQuotePreview && !manualPreviewContextValid(manualQuotePreview)) invalidateManualQuotePreview('Quote expired or settings changed; request another.');
}
function requestManualQuotePreview(){
  invalidateManualQuotePreview('');
  const type=$('contractType')?.value, barrier=Number($('barrier')?.value), stake=Number($('stake')?.value), dur=Number($('duration')?.value), ws=S.ws;
  if(!MANUAL_TICK_TYPES.has(type) || !String($('stake')?.value||'').trim() || !String($('duration')?.value||'').trim() || !String($('barrier')?.value||'').trim() || !Number.isFinite(stake) || stake<=0 || !Number.isInteger(dur) || dur<1 || !Number.isInteger(barrier) || barrier<0 || barrier>9) return invalidateManualQuotePreview('Choose a supported contract, positive stake, whole-number duration and barrier 0–9.');
  if(!S.connected || S.feed!=='deriv' || !ws || ws.readyState!==1 || !S.accountId || !S.currency || !Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(S.selected)) return invalidateManualQuotePreview('Connect an account and select an available market.');
  if(S.auto.running || S.monitor.running || S.manualOrder || S.uncertainOrder || readDemoAutoStart()) return invalidateManualQuotePreview('Stop automation or monitoring and resolve pending or uncertain orders before previewing.');
  const req=++S.orderSeq, q={req,ws,accountId:S.accountId,currency:S.currency,symbol:S.selected,type,barrier,stake,dur,barrierInput:$('barrier').value,stakeInput:$('stake').value,durationInput:$('duration').value,startedAt:Date.now()};
  if(!Number.isFinite(q.startedAt)) return invalidateManualQuotePreview('Browser clock is invalid; no quote requested.');
  manualQuotePreview=q; manualQuotePreviewRequests.add(req);
  if(manualQuotePreviewRequests.size>200) manualQuotePreviewRequests.delete(manualQuotePreviewRequests.values().next().value);
  try{ws.send(JSON.stringify({proposal:1,amount:stake,basis:'stake',contract_type:type,currency:q.currency,duration:dur,duration_unit:'t',underlying_symbol:q.symbol,...(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(type)?{barrier:String(barrier)}:{}),req_id:req}));}
  catch(e){return invalidateManualQuotePreview('Could not request a quote. No order was placed.');}
  $('manualPreviewStatus').textContent='Requesting a read-only quote. No order will be placed.';
  setTimeout(()=>{if(manualQuotePreview===q) invalidateManualQuotePreview('Quote timed out or expired; request another.');},15000);
}
// Correlation alone does not validate echoed terms. Missing echoes are tolerated for
// compatibility, but any supplied request fields must agree with what we sent.
function proposalEchoMatches(message,expected){
  const echo=message.echo_req;
  if(echo===undefined) return true;
  if(!echo || typeof echo!=='object' || Array.isArray(echo)) return false;
  const sameText=(key,value)=>echo[key]===undefined || (typeof echo[key]==='string' && echo[key]===value);
  const sameNumber=(key,value)=>echo[key]===undefined || (Number.isFinite(parseAccountBalance(echo[key])) && parseAccountBalance(echo[key])===value);
  const usesBarrier=['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(expected.type);
  return sameNumber('proposal',1) && sameNumber('req_id',message.req_id) && sameNumber('amount',expected.stake) && sameText('basis','stake') && sameText('contract_type',expected.type) && sameText('currency',expected.currency) && sameNumber('duration',expected.dur) && sameText('duration_unit','t') && sameText('symbol',expected.symbol) && sameText('underlying_symbol',expected.symbol) && (usesBarrier?sameNumber('barrier',expected.barrier):echo.barrier===undefined);
}
// An ambiguous offerings response is not approval. A successful proposal is
// usable only if the broker echoes every term of the exact request.
function completeProposalEcho(message,order){
  const e=message.echo_req;
  if(!e || typeof e!=='object' || Array.isArray(e)) return false;
  const required=['proposal','req_id','amount','basis','contract_type','currency','duration','duration_unit','underlying_symbol'];
  if(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(order.type)) required.push('barrier');
  return required.every(k=>Object.hasOwn(e,k)) && proposalEchoMatches(message,order);
}
function handleManualQuotePreviewMessage(d,ws){
  if(!manualQuotePreviewRequests.has(d.req_id)) return false;
  const q=manualQuotePreview;
  if(!q || q.req!==d.req_id || q.ws!==ws) return true;
  if(!manualPreviewContextValid(q)){invalidateManualQuotePreview('Quote expired or settings changed; request another.');return true;}
  if(d.error){invalidateManualQuotePreview('Deriv rejected the read-only quote. No order was placed.');return true;}
  if(!d.proposal) return true;
  if(q.received) return true;
  if(!proposalEchoMatches(d,q)){invalidateManualQuotePreview('Quote request details mismatch. No order was placed.');return true;}
  const p=d.proposal, numeric=v=>(typeof v==='number' || (typeof v==='string' && v.trim()!=='')) && Number.isFinite(Number(v));
  if(typeof p.id!=='string' || !p.id.trim() || !numeric(p.ask_price) || !numeric(p.payout) || Number(p.ask_price)<=0 || Number(p.ask_price)>q.stake || Number(p.payout)<=0){invalidateManualQuotePreview('Invalid quote response. No order was placed.');return true;}
  q.received=true;
  recordManualQuoteSnapshot(q,Number(p.ask_price),Number(p.payout));
  $('manualPreviewStatus').textContent='Read-only Deriv quote received. No order was placed. Validity is not guaranteed; purchase requires a separate fresh quote and confirmation.';
  $('manualPreviewResult').hidden=false;
  $('manualPreviewResult').textContent=`${q.type} ${q.symbol} · barrier ${q.barrier} · ${countedNoun(q.dur,'tick','ticks')} · ask ${q.currency} ${fmtAccountAmount(p.ask_price)} · payout ${q.currency} ${fmtAccountAmount(p.payout)}. ${quoteEconomics(Number(p.ask_price),Number(p.payout),q.currency)}`;
  return true;
}
function buyContract(){
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return toast('Legacy manual trading is disabled in the demo-only staging test.');
  invalidateManualQuotePreview('Purchase requires a new quote and confirmation.');
  if(S.monitor.running) return toast('Stop the read-only monitor before placing an order.');
  const p=updateProposal();
  if(!MANUAL_TICK_TYPES.has(p.type)) return toast('This contract type is not supported by the tick-contract form.');
  if(REAL_DATA_ONLY && !S.connected) return toast('Connect to Deriv to request an account quote.');
  if(!Number.isFinite(p.stake) || p.stake<=0 || !Number.isInteger(p.dur) || p.dur<1 || !Number.isInteger(p.barrier) || p.barrier<0 || p.barrier>9) return toast('Enter a positive stake, whole-number duration and barrier from 0 to 9.');
  if(S.connected){
    if(!ensureRiskSettingsCurrent()) return toast('Risk settings changed or could not be verified. Review and save valid limits before requesting a quote.');
    if(REAL_DATA_ONLY && (!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(S.selected))) return toast('Wait for an available Deriv market before requesting a quote.');
    if(S.auto.running && S.auto.mode==='account') return toast('Stop the account bot before placing a manual order.');
    if(!S.ws || S.ws.readyState!==1) return toast('Connection unavailable; no order was sent.');
    if(S.manualOrder || S.uncertainOrder) return toast('Review the pending or uncertain order before trading again.');
    if(!S.accountId || !S.currency) return toast('Account identity or currency unavailable; no order was sent.');
    if(!Number.isFinite(S.balance) || p.stake>S.balance) return toast('Stake exceeds the available account balance.');
    const cap=Number(S.risk.maxStakePct);
    if(!Number.isFinite(cap) || cap<=0 || cap>100 || p.stake>S.balance*cap/100) return toast('Stake exceeds your configured maximum stake percentage.');
    const req=++S.orderSeq;
    const intent=observedTradeIntent;
    const validIntent=intent && intent.ws===S.ws && intent.accountId===S.accountId && intent.currency===S.currency && intent.generation===S.feedGeneration && intent.symbol===S.selected && intent.type===p.type && intent.barrier===p.barrier && intent.duration===p.dur;
    const observedSignal=validIntent?intent.signal:null, barrierObservation=validIntent?intent.barrierObservation:null;
    S.manualOrder={phase:'proposal', req, symbol:S.selected, accountId:S.accountId, currency:S.currency, ...p, observedSignal, barrierObservation};
    try { S.ws.send(JSON.stringify({proposal:1, amount:p.stake, basis:'stake', contract_type:p.type, currency:S.currency, duration:p.dur, duration_unit:'t', underlying_symbol:S.selected, ...(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(p.type)?{barrier:String(p.barrier)}:{}), req_id:req})); }
    catch(e){ failManualOrder('Could not request a proposal.',false,true); return; }
    setTimeout(()=>{ if(S.manualOrder && S.manualOrder.phase==='proposal' && S.manualOrder.req===req) failManualOrder('Quote request timed out; no purchase sent.',false,true); },15000);
    renderAccountTracking(); toast('Requesting an account quote — no purchase yet.'); return;
  }
  if(!Object.hasOwn(SIM_PROFIT_RATES,p.type)) return toast('This contract type is not supported in the simulator.');
  const riskError=checkSimulationRisk(p.stake); if(riskError) return toast(riskError);
  // mock buy
  const id='MOCK-'+Math.floor(rand(100000,999999));
  const c={id,type:p.type,symbol:S.selected,stake:p.stake,barrier:p.barrier,dur:p.dur,entryTick:S.tickCounts[S.selected]||0,entryPrice:S.ticks[S.selected][S.ticks[S.selected].length-1],status:'OPEN'};
  S.openContracts.push(c); renderOpenContracts(); toast(`✅ Bought ${p.type} (mock) — settles in ${p.dur} ticks`);
  addAlert(`Bought ${p.type} on ${S.selected} for $${p.stake}`);
}

// Account records are separate from the simulation journal. The write-ahead marker
// is persisted before a buy so a refresh cannot silently permit a duplicate order.
function saveAccountData(key,value){
  try{ localStorage.setItem(key,JSON.stringify(value)); return true; }
  catch(e){ return false; }
}
function renderAccountTracking(){
  renderAutoSessionContracts(); renderLocalAutoHistory(); renderTradeHistory();
  // The session report names any contract from this session that is still open, so
  // it has to be rebuilt wherever those records change, not only on a quote event.
  try{ renderSessionReport(); }catch(e){ /* Diagnostics must never block account tracking. */ }
  renderPortfolioComparison();
  const status=$('accountOrderStatus');
  if(status){
    const uncertain=!!S.uncertainOrder;
    status.textContent=uncertain?(S.uncertainOrder.trackingDamaged?'ACCOUNT TRACKING UNAVAILABLE OR DAMAGED — verify account history and open contracts in Deriv before acknowledging.':'BUY STATUS UNKNOWN — verify account history in Deriv before acknowledging.'):(S.manualOrder?'Account order in progress.':'No uncertain account order.');
  }
  if($('recoveryStatus')) $('recoveryStatus').textContent=S.recoveryStatus;
  if($('orderCoordination')) $('orderCoordination').textContent=hasBuyLock()?'Same-origin tabs can coordinate purchase submissions and settlement writes. Other devices and older app versions are not covered.':'Cross-tab order and settlement coordination unavailable in this browser. Avoid other tabs; other devices are not covered.';
  if($('ackOrderBtn')) $('ackOrderBtn').hidden=!S.uncertainOrder;
  const list=$('accountContracts'); if(!list) return;
  const records=Array.isArray(S.accountContracts)?S.accountContracts:[];
  const current=records.filter(c=>c.accountId===S.accountId).slice(0,20);
  // Build nodes with textContent: contract data may originate outside the app.
  list.textContent='';
  if(!S.connected || !S.accountId){ list.textContent='Connect an account to see locally tracked contracts. Check Deriv for the authoritative history.'; return; }
  if(!current.length){ list.textContent='No locally tracked contracts for this account. Check Deriv for the complete history.'; return; }
  current.forEach(c=>{
    const row=document.createElement('div'); row.className='contract';
    const amount=Number.isFinite(c.profit)?` · P/L ${c.currency} ${fmtAccountAmount(c.profit)}`:'';
    row.textContent=`${c.type} ${c.symbol} · ID ${c.id} · ${c.status}${amount}`;
    list.appendChild(row);
  });
}
function acknowledgeUncertainOrder(){
  if(!S.uncertainOrder) return;
  if(S.manualOrder) return toast('Wait for the current order to finish before acknowledging.');
  const expected=S.uncertainOrder, expectedSnapshot=JSON.stringify(expected);
  if(!window.confirm(expected.trackingDamaged?'Local account tracking could not be read. Check account history and open contracts in Deriv. Clearing discards damaged local tracking; continue only after checking?':'Have you checked the correct Deriv account history and verified whether this order was placed? Only clear this warning after checking.')) return;
  const clear=()=>{
    if(S.manualOrder || S.uncertainOrder!==expected || JSON.stringify(S.uncertainOrder)!==expectedSnapshot) return toast('Order state changed; verify in Deriv before acknowledging.');
    const stored=readAccountState().order;
    if(JSON.stringify(stored)!==expectedSnapshot) return toast('Another tab changed the warning. Reconnect and verify in Deriv.');
    if(expected.trackingDamaged && !saveAccountData('dbx_account_contracts',[])) return toast('Could not reset damaged tracking; trading remains blocked.');
    if(!saveAccountData('dbx_uncertain_order',null)) return toast('Could not save the acknowledgement; trading remains blocked.');
    S.uncertainOrder=null; S.manualOrder=null; renderAccountTracking();
    toast('Warning cleared. Continue to monitor your Deriv account.');
  };
  if(!hasBuyLock()) return clear();
  try{ Promise.resolve(navigator.locks.request('dbx-account-buy-v1',{mode:'exclusive',ifAvailable:true},lock=>{if(!lock) return toast('Another tab is submitting an order; verify in Deriv before acknowledging.'); clear();})).catch(()=>toast('Could not coordinate with other tabs; warning not cleared.')); }
  catch(e){ toast('Could not coordinate with other tabs; warning not cleared.'); }

}
// Decline a pre-buy demo quote without ending the authorized session. Only
// new observations may trigger another decision for this market.
function skipDemoBotQuote(order,message){
  if(S.manualOrder!==order || order.kind!=='auto' || !['offerings','proposal','locking'].includes(order.phase)) return;
  if(S.auto.scanTrade && S.auto.scanCounts) S.auto.scanCounts[order.symbol]=S.tickCounts[order.symbol]||0;
  else S.auto.lastDecisionTick=S.tickCounts[order.symbol]||0;
  releaseBuyLock(order); S.manualOrder=null; renderAccountTracking();
  autoLog(`${message} No purchase sent; waiting for new observations.`, 'info');
}
// keepSession marks a failure that belongs to one candidate rather than to the
// session: a quote or contract-duration request that could not be made, timed out,
// or came back with a broker error. No purchase was sent in any of those, so a
// scan-all demo session can skip that market and quote the next one instead of
// ending. Purchase-phase failures, uncertain markers and the session guards keep
// the stop.
function failManualOrder(message,definitive=false,keepSession=false){
  if(!S.manualOrder) return;
  const isBot=S.manualOrder.kind==='auto';
  // The phase at the moment of failure, before the order is cleared: a failure
  // that happened at or after the purchase is never treated as a skipped
  // candidate, whatever the caller asked for.
  const phaseWas=S.manualOrder.phase;
  closeLiveTradeConfirmation();
  releaseBuyLock(S.manualOrder);
  if(S.manualOrder.phase==='buy' && !definitive){
    // The persisted marker stays in place; do not automatically retry.
    S.manualOrder=null;
    message+=' Buy status is unknown. Check Deriv account history before trading again.';
  } else {
    S.manualOrder=null;
    if(definitive && S.uncertainOrder){
      if(saveAccountData('dbx_uncertain_order',null)) S.uncertainOrder=null;
    }
  }
  if(isBot && S.auto.running && S.auto.mode==='account'){
    if(keepSession && phaseWas!=='buy' && !S.uncertainOrder && S.auto.scanTrade && S.auto.confirmedReal!==true) autoLog(`${message} That candidate is skipped; the session keeps scanning the markets that still answer.`,'warn');
    else { autoLog(message,'warn'); stopAutoTrader(message); }
  }
  renderAccountTracking(); logConn(message); toast(message);
}
function safeContractId(id){ return (typeof id==='string' || typeof id==='number') && /^\d+$/.test(String(id)) && Number.isSafeInteger(Number(id)) && Number(id)>0; }
function subscribeAccountContract(ws,id){
  if(!safeContractId(id)){ logConn('Invalid contract ID; check Deriv for settlement.'); return; }
  try{ ws.send(JSON.stringify({proposal_open_contract:1,contract_id:Number(id),subscribe:1})); }
  catch(e){ logConn('Could not subscribe to contract updates. Check Deriv for contract '+id+'.'); }
}
// Read-only, request-correlated status checks for contracts already known locally.
// Never infer that an unknown purchase did not occur or clear an uncertain marker.
function clearRecoveryRequests(){
  S.recoveryRequests={}; S.recoverySeen=new Set(); S.recoveryStatus='Not checked; connect and refresh.';
  const el=$('recoveryStatus'); if(el) el.textContent=S.recoveryStatus;
}
function refreshTrackedContracts(manual=true){
  const ws=S.ws;
  if(!S.connected || !S.accountId || !ws || ws.readyState!==1){if(manual) toast('Connect to Deriv before checking tracked contracts.'); return;}
  if(Object.keys(S.recoveryRequests).length){if(manual) toast('Contract checks are already in progress.'); return;}
  const records=(S.accountContracts||[]).filter(c=>c.accountId===S.accountId && c.status==='OPEN' && safeContractId(c.id));
  if(S.recoverySeen.size>=1000){S.recoveryStatus='Too many checks in this connection; reconnect before retrying.'; renderAccountTracking(); return;}
  if(!records.length){S.recoveryStatus='No locally tracked open contracts to check. Other account activity may be missing.'; renderAccountTracking(); return;}
  // A finite batch avoids flooding the socket on damaged or unusually large state.
  const batch=records.slice(0,25); let sent=0;
  for(const c of batch){
    const req=++S.orderSeq, pending={req,id:String(Number(c.id)),accountId:S.accountId,ws};
    S.recoveryRequests[req]=pending; S.recoverySeen.add(req);
    try{ws.send(JSON.stringify({proposal_open_contract:1,contract_id:Number(c.id),req_id:req})); sent++;}
    catch(e){delete S.recoveryRequests[req]; S.recoveryStatus='Some checks could not be sent; verify in Deriv.';}
    setTimeout(()=>{if(S.recoveryRequests[req]===pending){delete S.recoveryRequests[req]; S.recoveryStatus='A contract status check timed out; verify in Deriv and retry.'; renderAccountTracking();}},15000);
  }
  if(sent===batch.length) S.recoveryStatus=`Checking ${countedNoun(sent,'locally tracked open contract','locally tracked open contracts')}${records.length>batch.length?'; more remain':' '}.`;
  renderAccountTracking();
}
// Optional broker fields, when present, must agree with the locally tracked contract.
// account_id is a numeric internal ID in the schema, not the login ID stored here.
function contractResponseMatches(record,poc){
  return !!record && !!poc && [['currency','currency'],['contract_type','type'],['underlying_symbol','symbol']].every(([broker,local])=>poc[broker]===undefined || (typeof poc[broker]==='string' && poc[broker]===record[local]));
}
function handleRecoveryMessage(d,ws){
  const pending=S.recoveryRequests[d.req_id];
  if(!pending) return ws===S.ws && S.recoverySeen.has(d.req_id);
  if(pending.ws!==ws || ws!==S.ws) return false;
  if(!d.error && !d.proposal_open_contract) return false;
  delete S.recoveryRequests[d.req_id];
  if(!S.connected || S.accountId!==pending.accountId){S.recoveryStatus='Account changed; check contracts in Deriv.'; renderAccountTracking(); return true;}
  const poc=d.proposal_open_contract;
  if(d.error || !poc || !safeContractId(poc.contract_id) || String(Number(poc.contract_id))!==pending.id){S.recoveryStatus='A contract check failed or returned a mismatched ID; verify in Deriv.'; renderAccountTracking(); return true;}
  const record=(S.accountContracts||[]).find(c=>c.accountId===pending.accountId && safeContractId(c.id) && String(Number(c.id))===pending.id);
  if(!record || record.status!=='OPEN'){renderAccountTracking(); return true;}
  if(!contractResponseMatches(record,poc)){S.recoveryStatus='Contract details do not match local tracking; verify in Deriv.'; renderAccountTracking(); return true;}
  if(poc.is_sold===1 || poc.is_sold===true){
    if(!Number.isFinite(parseAccountBalance(poc.profit))){S.recoveryStatus='Settlement profit missing or invalid; verify in Deriv.'; renderAccountTracking(); return true;}
    handleAccountContractMessage(d,ws,true);
  }else if(poc.is_sold===0 || poc.is_sold===false){S.recoveryStatus='Tracked contract reported open; verify complete account history in Deriv.';}
  else S.recoveryStatus='Contract status missing or invalid; verify in Deriv.';
  renderAccountTracking(); return true;
}
function resumeAccountTracking(ws){
  if(Array.isArray(S.accountContracts) && S.accountId){
    S.accountContracts.filter(c=>c.accountId===S.accountId && c.status==='OPEN' && safeContractId(c.id)).forEach(c=>subscribeAccountContract(ws,c.id));
  }
  renderAccountTracking();
  refreshTrackedContracts(false);
}
// Apply a sold response only to the matching account and known locally open record.
// With Web Locks, settlement writes share the buy lock and merge from persisted state.
function handleAccountContractMessage(d,ws,fromRecovery=false){
  if(ws!==S.ws || !d.proposal_open_contract || !Array.isArray(S.accountContracts)) return;
  const poc=d.proposal_open_contract; if(!safeContractId(poc.contract_id)) return;
  const id=String(Number(poc.contract_id)), accountId=S.accountId;
  const record=S.accountContracts.find(c=>c.accountId===accountId && safeContractId(c.id) && String(Number(c.id))===id);
  if(!record || record.status!=='OPEN' || (poc.is_sold!==1 && poc.is_sold!==true)) return;
  if(!contractResponseMatches(record,poc)){S.recoveryStatus='Contract details do not match local tracking; verify in Deriv.'; renderAccountTracking(); logConn('Settlement details do not match local tracking; check Deriv.'); return;}
  const profit=parseAccountBalance(poc.profit), sub=d.subscription && d.subscription.id;
  if(!Number.isFinite(profit)){ logConn('Settlement for '+id+' has no valid profit; check Deriv.'); return; }
  const report=(text)=>{ if(fromRecovery && ws===S.ws && S.accountId===accountId){S.recoveryStatus=text; renderAccountTracking();} };
  const apply=()=>{
    if(ws!==S.ws || !S.connected || S.accountId!==accountId) return;
    const local=(S.accountContracts||[]).find(c=>c.accountId===accountId && safeContractId(c.id) && String(Number(c.id))===id);
    if(!local || local.status!=='OPEN') return;
    let records=S.accountContracts, authoritative=local;
    if(hasBuyLock()){
      const shared=readAccountState();
      if(shared.order?.trackingDamaged){logConn('Local tracking unavailable; check Deriv for contract '+id+'.'); report('Local tracking unavailable; verify in Deriv.'); return;}
      records=shared.contracts; authoritative=records.find(c=>c.accountId===accountId && safeContractId(c.id) && String(Number(c.id))===id);
      if(!authoritative || authoritative.symbol!==local.symbol || authoritative.type!==local.type || authoritative.currency!==local.currency || authoritative.stake!==local.stake || authoritative.botSessionId!==local.botSessionId){logConn('Local contract records differ; check Deriv for contract '+id+'.'); report('Local contract records differ; verify in Deriv.'); return;}
      if(authoritative.status==='SETTLED' && Math.abs(authoritative.profit-profit)>amountTolerance(authoritative.profit,profit)){logConn('Conflicting settlement profit; check Deriv for contract '+id+'.'); report('Conflicting settlement profit; verify in Deriv.'); return;}
    }
    if(authoritative.status==='OPEN'){
      const updated={...authoritative,status:'SETTLED',profit};
      records=records.map(c=>c===authoritative?updated:c);
      if(!saveAccountData('dbx_account_contracts',records)){ logConn('Could not save settlement; check Deriv for contract '+id+'.'); report('Could not save settlement; verify in Deriv and retry.'); return; }
    }
    S.accountContracts=records; invalidatePortfolio(); renderAccountTracking();
    // Only a locally open-to-settled transition updates this tab's bot session once.
    if(local.botSessionId && local.botSessionId===S.auto.sessionId && local.accountId===S.auto.accountId){
      if(profit===0){ S.auto.totalPayout=(S.auto.totalPayout||0)+local.stake; S.auto.breakEven=(S.auto.breakEven||0)+1; S.auto.lossStreak=0; S.auto.curStake=S.auto.stake; autoLog(`Account contract ${local.id} (${autoOrderTerms(local)}) settled at break-even; verify in Deriv.`); renderAutoStats(); }
      else onAutoSettle({id:local.id,symbol:local.symbol,type:local.type,barrier:local.barrier,dur:local.dur,stake:local.stake,profit,win:profit>0});
    }
    report('Tracked settlement updated from Deriv; verify complete history in Deriv.');
    toast('Account contract '+id+' settled; check Deriv for details.');
    if(sub){ try{ws.send(JSON.stringify({forget:sub}));}catch(e){} }
  };
  if(!hasBuyLock()){ apply(); return; }
  let pending=true;
  const timer=setTimeout(()=>{if(pending){pending=false; logConn('Settlement coordination timed out; verify in Deriv and retry.'); report('Settlement coordination timed out; verify in Deriv and retry.');}},15000);
  report('Waiting to update tracked settlement; verify in Deriv.');
  try{
    const request=navigator.locks.request('dbx-account-buy-v1',{mode:'exclusive'},()=>{
      if(!pending) return; pending=false; clearTimeout(timer);
      try{apply();}catch(e){logConn('Could not complete settlement update; verify in Deriv.'); report('Could not complete settlement update; verify in Deriv.');}
    });
    Promise.resolve(request).catch(()=>{if(pending){pending=false; clearTimeout(timer); logConn('Settlement coordination failed; verify in Deriv.'); report('Settlement coordination failed; verify in Deriv and retry.');}});
  }catch(e){ if(pending){pending=false; clearTimeout(timer); logConn('Settlement coordination failed; verify in Deriv.'); report('Settlement coordination failed; verify in Deriv and retry.');} }
}
// Browser-receipt time windows reject missing timestamps and backwards clock movement.
function timestampWithin(timestamp,limit){
  const age=Date.now()-timestamp;
  return Number.isFinite(timestamp) && Number.isFinite(age) && age>=0 && age<=limit;
}
// Web Locks coordinate participating same-origin tabs through buy acknowledgement.
// Other devices, older app versions and browsers without Web Locks remain uncoordinated.
function hasBuyLock(){ return typeof navigator!=='undefined' && !!navigator.locks && typeof navigator.locks.request==='function'; }
function releaseBuyLock(order){ if(order && order.releaseBuyLock){ const release=order.releaseBuyLock; order.releaseBuyLock=null; release(); } }
function submitCoordinatedBuy(order,ws,quote,ask,quoteReceivedAt){
  if(S.manualOrder!==order || order.phase!=='locking') return;
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return failManualOrder('Legacy order submission is disabled in staging mode; no purchase was sent.');
  if(!ensureRiskSettingsCurrent()){
    if(S.manualOrder===order) failManualOrder('Risk settings changed or could not be verified; no purchase sent.');
    return;
  }
  // Even without Web Locks, re-read persisted safety state immediately before buying.
  // This detects prior changes but does not make simultaneous writes atomic.
  const shared=readAccountState();
  if(shared.order){ S.uncertainOrder=shared.order; S.accountContracts=shared.contracts; return failManualOrder('Another tab has an uncertain order or damaged tracking. Verify in Deriv; no purchase sent.'); }
  S.accountContracts=shared.contracts;
  if(!S.connected || S.ws!==ws || ws.readyState!==1 || order.accountId!==S.accountId || order.currency!==S.currency || S.uncertainOrder) return failManualOrder('Connection or account changed; no purchase sent.');
  if(REAL_DATA_ONLY && (!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(order.symbol))) return failManualOrder('Market is no longer available; no purchase sent.');
  if(REAL_DATA_ONLY && !balanceIsRecent()) return failManualOrder('Balance is stale; no purchase sent. Refresh it and request a new quote.');
  const serverLimit=oauthLimitMessage(ask);
  if(serverLimit) return failManualOrder(serverLimit);
  if(order.kind==='auto'){
    checkAutoTimer();
    if(S.manualOrder!==order) return;
    const quotedPayout=Number(quote?.payout), minimum=S.auto.minProfit;
    const accountFloor=autoProfitFloor();
    if(order.currency!=='USD' || !Number.isFinite(ask) || ask<DEMO_MIN_USD_STAKE || !Number.isFinite(minimum) || minimum<accountFloor || !Number.isFinite(quotedPayout) || quotedPayout-ask+amountTolerance(quotedPayout,ask,minimum)<minimum) return failManualOrder('Quote does not meet the USD stake and profit minimums; no purchase sent.');
    if(S.auto.scanTrade && (!S.auto.scanSymbols.includes(order.symbol) || !Object.values(S.tickRequests||{}).includes(order.symbol) || (S.ticks[order.symbol]||[]).length<50)) return failManualOrder('Scanned market is no longer eligible; no purchase sent.');
    if(!autoAccountValid() || S.auto.sessionId!==order.botSessionId || !timestampWithin(order.createdAt,10000) || (order.scanStartedAt!=null && !timestampWithin(order.scanStartedAt,10000)) || (REAL_DATA_ONLY && (!autoMarketTickCurrent(order.symbol) || S.precisionKnown[order.symbol]===undefined))) return failManualOrder('Bot or market data changed; no purchase sent.');
    if((S.accountContracts||[]).some(c=>c.accountId===S.accountId && c.status==='OPEN')) return failManualOrder('A locally tracked contract is open; no bot purchase sent.');
    const guard=checkAccountBotRisk(ask); if(guard) return failManualOrder(guard);
    // Re-evaluate against current accepted ticks immediately before purchase,
    // including after any balance refresh or lock wait.
    recordDemoScanMetric('rechecks',order.botSessionId);
    const quoteIssue=demoOrderSignalIssue(order,'quoted');
    // A quote was received before this check runs, so the line cannot say "Not
    // quoted" directly under the quote it is refusing (audit 154).
    if(quoteIssue){recordDemoScanMetric('changed',order.botSessionId); return skipDemoBotQuote(order,`${autoOrderTerms(order)}: Quote declined: ${quoteIssue}.`);}
    // The price side: the quote states what a win pays and the ticks state the
    // evidence. A buy is only defensible when the weakest rate the held ticks
    // support still beats the break-even rate this quote implies, so a fairly
    // priced contract is refused instead of bought on a hot window.
    const breakEven=ask/quotedPayout;
    const priced=contractEvidence(order.symbol,S.ticks[order.symbol],order);
    const pricedTests=Math.max(1,autoHypothesisCount(S.auto.strategy));
    const pricedLower=priced?wilsonLowerBound(priced.hits,priced.n,evidenceZ(pricedTests)):null;
    // Demo-only concession, 0 by default: how many points of win rate below
    // break-even the user has chosen to accept. At 0 this is the rule it always
    // was - strictly above break-even.
    let edgeMargin=edgeMarginPoints(S.auto.edgeMargin);
    // The first quote prices this market: with nothing measured at start, the margin
    // the gate will need is the shortfall between that quote's own break-even and the
    // ticks behind it. Setting it here is the same arithmetic the stop used to print
    // and then require a second press to apply — one press, one declared concession
    // (audit 145). Demo only, once per session, before any trade; a shortfall past
    // the 20 points the app allows is left to the stop to explain.
    if(S.auto.edgeMarginUnsized===true && S.isDemo===true && Number(S.auto.trades)===0){
      const sized=firstQuoteMargin(breakEven,pricedLower);
      if(sized){
        S.auto.edgeMarginUnsized=false;
        if(sized.margin>edgeMargin){
          autoLog(`MARGIN SET TO ${sized.margin} POINT(S) FROM ${edgeMargin} — the first quote priced this market: ${priced.hits} of ${priced.n} held ticks support ${fmtPercent(pricedLower*100)}% at 95% confidence against the ${fmtPercent(breakEven*100)}% break-even it needs, a gap of ${Math.round(sized.short*10)/10} points. The session keeps running with that margin. A bet below break-even loses on average; this is the concession, not an edge.`,'warn');
          S.auto.edgeMargin=sized.margin; edgeMargin=sized.margin;
          try{ const el=$('autoEdgeMargin'); if(el) el.value=String(sized.margin); saveAutoSettings(); }catch(e){ /* Display only. */ }
        }
      }
    }
    const edgeFloor=breakEven-edgeMargin/100;
    if(!Number.isFinite(pricedLower) || !(pricedLower>edgeFloor)){
      recordDemoScanMetric('noEdge',order.botSessionId);
      recordNoEdgeRefusal(order,pricedLower*100,breakEven*100,edgeMargin,priced?priced.rate*100:0,priced?priced.n:0);
      const counted=priced?`${priced.hits} of ${priced.n} held ticks (${priced.rate.toFixed(1)}%, ${(pricedLower*100).toFixed(1)}% at ${Math.round(EDGE_CONFIDENCE*100)}% confidence once ${countedNoun(pricedTests,'check','checks')} ${Number(pricedTests)===1?'is':'are'} counted)`:'no tick-level evidence at all';
      return skipDemoBotQuote(order,`Quote refused: ${autoOrderTerms(order)} — ${counted} does not beat the ${(breakEven*100).toFixed(1)}% win rate this quote needs${edgeMargin>0?`, nor the ${((breakEven-edgeMargin/100)*100).toFixed(1)}% the ${edgeMargin}-point margin already allows`:''} (${order.currency} ${fmtAccountAmount(ask)} for a payout of ${order.currency} ${fmtApproxAmount(quotedPayout)}).`);
    }
    // Demo-only, off by default: say plainly when the margin is what let this
    // quote through, and by how much the bet is below break-even.
    if(edgeMargin>0 && Number.isFinite(pricedLower) && pricedLower<=breakEven){
      autoLog(`${autoOrderTerms(order)}: ${fmtPointsBetween(breakEven*100,pricedLower*100)} points below the ${fmtPercent(breakEven*100)}% break-even this quote implies, inside the ${edgeMargin}-point margin (${fmtPercent(pricedLower*100)}% supported). A bet below break-even loses on average; this is the concession you set.`,'warn');
    }
  }else{
    const cap=Number(S.risk && S.risk.maxStakePct);
    const quoteAge=Date.now()-quoteReceivedAt;
    if(!Number.isFinite(quoteAge) || quoteAge<0 || quoteAge>30000) return failManualOrder('Quote expired or the clock changed; request a new quote.');
    if(S.isDemo!==order.confirmedDemoMode) return failManualOrder('Account mode changed; no purchase sent.');
    if(!Number.isFinite(S.balance) || ask>S.balance || !Number.isFinite(cap) || cap<=0 || cap>100 || ask>S.balance*cap/100) return failManualOrder('Balance or stake limit changed; no purchase sent.');
  }
  const marker={accountId:order.accountId,symbol:order.symbol,type:order.type,stake:ask,currency:order.currency,createdAt:Date.now(),kind:order.kind||'manual',botSessionId:order.botSessionId||null};
  if(!saveAccountData('dbx_uncertain_order',marker)) return failManualOrder('Unable to save order safety marker; no purchase sent.');
  S.uncertainOrder=marker; order.ask=ask; order.phase='buy'; order.req=++S.orderSeq;
  const cancelBeforeSend=message=>{
    if(S.manualOrder!==order){logConn(message+' Check local tracking and Deriv before retrying.');return;}
    // Do not clear a marker that changed in memory or storage, including in
    // another tab. Preserve uncertainty if ownership can no longer be proved.
    const stored=readAccountState().order;
    return failManualOrder(message,S.uncertainOrder===marker && JSON.stringify(stored)===JSON.stringify(marker));
  };
  // Storage and rendering can stall. Recheck after the write-ahead marker and
  // immediately before sending, so a stale decision cannot pass an earlier check.
  // No buy has been sent yet: definitive failure may safely clear this marker.
  if(order.kind==='auto'){
    checkAutoTimer();
    stopRealBotOnSchedulerGap(brokerMonotonicNow());
    if(S.manualOrder!==order || !autoAccountValid() || S.auto.sessionId!==order.botSessionId) return cancelBeforeSend('Bot or account changed before buy; no purchase sent.');
    const buyIssue=demoOrderSignalIssue(order,'quoted');
    if(buyIssue) return cancelBeforeSend(`${autoOrderTerms(order)}: Not bought: ${buyIssue}; no purchase sent.`);
    // The decision evaluation itself can be delayed; recheck elapsed time after it.
    stopRealBotOnSchedulerGap(brokerMonotonicNow());
    if(!autoAccountValid() || S.auto.sessionId!==order.botSessionId || !timestampWithin(order.createdAt,10000) || (order.scanStartedAt!=null && !timestampWithin(order.scanStartedAt,10000)) || (REAL_DATA_ONLY && (!autoMarketTickCurrent(order.symbol) || S.precisionKnown[order.symbol]===undefined)) || checkAccountBotRisk(ask)) return cancelBeforeSend('Bot, market data or risk changed before buy; no purchase sent.');
  }else{
    const cap=Number(S.risk && S.risk.maxStakePct);
    if(S.isDemo!==order.confirmedDemoMode || !timestampWithin(quoteReceivedAt,30000) || !Number.isFinite(S.balance) || ask>S.balance || !Number.isFinite(cap) || cap<=0 || cap>100 || ask>S.balance*cap/100) return cancelBeforeSend('Quote, account or stake limit changed before buy; no purchase sent.');
  }
  const limitChanged=oauthLimitMessage(ask);
  if(limitChanged) return cancelBeforeSend(limitChanged);
  if(!persistedRiskSettingsMatch()) return cancelBeforeSend('Risk settings changed or could not be verified before buy; no purchase sent.');
  if(S.manualOrder!==order || S.uncertainOrder!==marker || !S.connected || S.ws!==ws || ws.readyState!==1 || S.accountId!==order.accountId || S.currency!==order.currency || (REAL_DATA_ONLY && (!balanceIsRecent() || !S.activeMarkets?.includes(order.symbol)))) return cancelBeforeSend('Connection, balance or market changed before buy; no purchase sent.');
  try { ws.send(JSON.stringify({buy:quote.id, price:ask, req_id:order.req})); }
  catch(e){ return failManualOrder('Buy could not be confirmed.'); }
  const request=order.req;
  setTimeout(()=>{ if(S.manualOrder===order && order.phase==='buy' && order.req===request) failManualOrder('No buy response received.'); },15000);
  invalidatePortfolio(); renderAccountTracking();
}
function balanceIsRecent(){
  const age=Date.now()-S.balanceReceivedAt;
  return S.balanceReceivedAt!==null && Number.isFinite(age) && age>=0 && age<=BALANCE_MAX_AGE_MS;
}
function coordinateAccountBuy(order,ws,quote,ask,quoteReceivedAt){
  if(S.manualOrder!==order) return;
  if(REAL_DATA_ONLY && !balanceIsRecent()){
    order.phase='balance'; renderAccountTracking();
    refreshAccountBalance(ok=>{
      if(S.manualOrder!==order || order.phase!=='balance') return;
      if(!ok || !balanceIsRecent()) return failManualOrder('Could not verify a recent balance; no purchase sent.');
      coordinateAccountBuy(order,ws,quote,ask,quoteReceivedAt);
    });
    return;
  }
  order.phase='locking'; renderAccountTracking();
  if(!hasBuyLock()){ logConn('Cross-tab order coordination unavailable in this browser; other tabs can submit orders.'); return submitCoordinatedBuy(order,ws,quote,ask,quoteReceivedAt); }
  setTimeout(()=>{if(S.manualOrder===order && order.phase==='locking') failManualOrder('Cross-tab coordination timed out; no purchase sent.');},5000);
  try{
    const request=navigator.locks.request('dbx-account-buy-v1',{mode:'exclusive',ifAvailable:true},lock=>{
      if(S.manualOrder!==order || order.phase!=='locking') return;
      if(!lock) return failManualOrder('Another tab is submitting an account order; no purchase sent.');
      return new Promise(resolve=>{
        order.releaseBuyLock=resolve;
        try{ submitCoordinatedBuy(order,ws,quote,ask,quoteReceivedAt); }
        catch(e){ if(S.manualOrder===order) failManualOrder('Cross-tab order check failed; verify Deriv.'); else releaseBuyLock(order); }
        if(S.manualOrder!==order || order.phase!=='buy') releaseBuyLock(order);
      });
    });
    Promise.resolve(request).catch(()=>{if(S.manualOrder===order && order.phase==='locking') failManualOrder('Cross-tab coordination failed; no purchase sent.');});
  }catch(e){ if(S.manualOrder===order) failManualOrder('Cross-tab coordination failed; no purchase sent.'); }
}
// A non-blocking confirmation lets incoming ticks update the displayed market price.
// Neither this price nor browser receipt time guarantees broker entry or execution.
let liveTradeConfirmation=null;
function closeLiveTradeConfirmation(){
  liveTradeConfirmation=null;
  const dialog=$('tradeConfirmDialog');
  if(dialog?.open && typeof dialog.close==='function') dialog.close();
}
function refreshLiveTradeConfirmation(){
  const c=liveTradeConfirmation, out=$('tradeConfirmMarket');
  if(!c || !out) return;
  const ticks=S.ticks[c.order.symbol]||[], price=ticks.at(-1), precision=S.precisionKnown[c.order.symbol];
  if(!marketHasRecentTick(c.order.symbol) || !Number.isInteger(precision) || !Number.isFinite(price)){
    out.textContent='Latest market price unavailable or stale. Execution price may differ.';
  }else out.textContent=`Latest received ${c.order.symbol} market price: ${fmtPrice(price,precision)}. Execution price may differ.`;
  const condition=$('tradeConfirmCondition');
  if(condition){
    condition.hidden=!c.order.observedSignal;
    if(c.order.observedSignal){
      if(c.order.barrierObservation){
        const direction=c.order.type==='DIGITOVER'?'OVER':'UNDER', initial=c.order.barrierObservation;
        const now=observedBarrierStats(c.order.symbol,direction,c.order.barrier);
        condition.textContent=now?`Prepared ${c.order.observedSignal}: ${initial.count}/${initial.sample} (${initial.percent.toFixed(1)}%). Current observations: ${now.count}/${now.sample} (${now.percent.toFixed(1)}%). Contract terms above have not changed. Past frequency is not a win probability.`:`Prepared condition: ${c.order.observedSignal}. Current observation unavailable or stale; contract terms above have not changed.`;
      }else{
        const now=computeSignals(c.order.symbol).find(s=>s.sym===c.order.symbol);
        condition.textContent=now?`Prepared condition: ${c.order.observedSignal}. Current observed condition: ${now.signal} · ${now.win.toFixed(1)}% · ${signalSample(now)}. ${now.signal===c.order.observedSignal?'Condition unchanged.':'Condition changed; contract terms above have not changed.'} Past frequency is not a win probability.`:`Prepared condition: ${c.order.observedSignal}. Current observation unavailable or stale; contract terms above have not changed.`;
      }
    }else condition.textContent='';
  }
}
function cancelLiveTradeConfirmation(){
  const c=liveTradeConfirmation; if(!c) return;
  closeLiveTradeConfirmation();
  if(S.manualOrder===c.order && c.order.phase==='confirm'){
    S.manualOrder=null; renderAccountTracking(); toast('Account order cancelled.');
  }
}
function approveLiveTradeConfirmation(){
  const c=liveTradeConfirmation; if(!c) return;
  closeLiveTradeConfirmation();
  if(S.manualOrder!==c.order || c.order.phase!=='confirm') return toast('Order changed; no purchase sent.');
  if(!timestampWithin(c.receivedAt,30000)) return failManualOrder('Quote expired or the clock changed; request a new quote.');
  coordinateAccountBuy(c.order,c.ws,c.quote,c.ask,c.receivedAt);
}
function openLiveTradeConfirmation(order,ws,quote,ask,payout,receivedAt){
  const dialog=$('tradeConfirmDialog');
  if(!dialog || typeof dialog.showModal!=='function') return false;
  const terms=$('tradeConfirmTerms');
  if(!terms || !$('tradeConfirmMarket')) return false;
  const mode=S.isDemo?'DEMO':'REAL';
  terms.textContent=`${mode} account · ${order.type} on ${order.symbol}\nBarrier: ${order.barrier}; duration: ${order.dur} ticks\nQuote cost: ${order.currency} ${fmtAccountAmount(ask)}; payout: ${order.currency} ${fmtAccountAmount(payout)}\n${quoteEconomics(ask,payout,order.currency)}${hasBuyLock()?'':'\nCross-tab coordination unavailable; avoid other tabs.'}`;
  liveTradeConfirmation={order,ws,quote,ask,receivedAt};
  refreshLiveTradeConfirmation();
  try{dialog.showModal();}catch(e){liveTradeConfirmation=null; return false;}
  setTimeout(()=>{if(liveTradeConfirmation?.order===order) failManualOrder('Quote expired; request a new quote.');},30000);
  return true;
}
function handleManualOrderMessage(d, ws){
  const order=S.manualOrder;
  if(!order || ws!==S.ws) return;
  // A buy error is not proof of non-execution; retain the persisted marker.
  if(d.error && d.req_id===order.req){
    const code=safeBrokerErrorCode(d.error);
    if(order.kind==='auto') recordAutoBrokerError(order,d.error);
    // The OAuth terminal's server-side risk gate rejects before any purchase is
    // forwarded; label that separately from a broker-side order error.
    if(d.error?.code==='RiskLimitExceeded'){ const caps=oauthCapCopy(); return failManualOrder(`The server risk limit rejected this order; no purchase was sent. Each OAuth order is capped at ${caps.order} account-currency units${caps.dailyLimit?`, and routed gross exposure at ${caps.day} per UTC day`:''}. Check the limits shown in Connect.`,true); }
    if(S.connectionMethod==='oauth' && d.error?.code==='RequestRejected'){
      const detail=order.phase==='buy'?'The terminal rejected the purchase request. Check Deriv for this order before trying again.':'The terminal rejected this request before any purchase was sent. Check the market, duration and any unresolved order shown in Connect.';
      return failManualOrder(detail,order.phase!=='buy');
    }
    let durationRejected=false;
    try{durationRejected=order.kind==='auto' && order.phase==='proposal' && d.error?.code==='TradingDurationNotAllowed' && proposalEchoMatches(d,order) && rememberRejectedDuration(order,ws);}catch(e){ /* Always stop even if diagnostics fail. */ }
    if(order.kind==='auto' && order.phase==='proposal') {try{rememberRejectedDemoQuote(order,ws);}catch(e){ /* Diagnostics must not affect order safety. */ }}
    // Only a fully echoed, pre-buy InvalidBarrier rejection is local to the
    // exact digit contract. Generic validation/account errors still stop.
    let barrierRejected=false;
    try{
      barrierRejected=order.kind==='auto' && order.phase==='proposal' &&
        ['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(order.type) &&
        d.error?.code==='ContractBuyValidationError' && d.error?.subcode==='InvalidBarrier' &&
        completeProposalEcho(d,order) && timestampWithin(order.createdAt,10000) &&
        !S.uncertainOrder && !checkAccountBotRisk(order.stake) &&
        rememberRejectedDuration(order,ws,'barrier');
    }catch(e){ /* A failure to verify stops the bot. */ }
    if(barrierRejected){
      skipDemoBotQuote(order,'Deriv rejected this exact barrier; skipping this exact contract until reconnect.');return;
    }
    if(durationRejected && order.requireCompleteEcho && completeProposalEcho(d,order)){
      rememberQuoteCooldown(order,'duration');
      skipDemoBotQuote(order,'Deriv rejected this duration; skipping this exact contract until reconnect.');return;
    }
    // A proposal error happens before any buy is sent. Do not infer its cause or
    // silently retry: the broker's untrusted message is intentionally hidden.
    // A refused quote is not a failed order, so it is not called one, and the
    // instruction is given once (audit 158).
    // Name the contract in the failure itself. A 14-market session can fail on one
    // of them, and a stop line that does not say which leaves the owner to match it
    // against a list of the last ten broker replies (audit 159).
    const terms=brokerFailureTerms(order);
    if(order.phase!=='buy'){
      const what=`Quote request for ${terms} failed: ${code}. No purchase was sent — a quote is a price, not an order.`;
      // Do not send the owner to check what this page has already checked. The
      // offerings reply for this exact contract is held on the order, and the
      // broker card prints it; the stop should agree with it (audit 160).
      const offerings=typeof order.offeringsInfo==='string'?order.offeringsInfo:'';
      const listed=offerings==='tick range included requested duration';
      const missing=offerings==='no matching tick type listed' || offerings==='empty or incomplete listing';
      const next=durationRejected
        ? ' This exact contract will be skipped until the connection is renewed.'
        : order.kind==='auto'
          ? (listed
              ? ' The offerings check already listed this contract for this tick range, so availability and duration are not what failed. The session is stopping; check the account and the connection in Deriv before restarting.'
              : missing
                ? ' Deriv did not list this contract at the last offerings check. The session is stopping; check contract availability, the account and the connection in Deriv before restarting.'
                : ' The session is stopping; check contract availability, duration, the account and the connection in Deriv before restarting.')
          : ' Check the market, duration and the account in Deriv before trying again.';
      failManualOrder(what+next,true); return;
    }
    // The purchase had already been sent, so its outcome is not knowable here;
    // failManualOrder appends the account-history warning for this phase. The
    // contract is named so that warning can be acted on in Deriv.
    failManualOrder(`Deriv order error on ${terms}: ${code}. Check Deriv.`,false); return;
  }
  if(order.phase==='proposal' && d.req_id===order.req && d.proposal){
    if(!proposalEchoMatches(d,order) || (order.requireCompleteEcho && !completeProposalEcho(d,order))) return failManualOrder('Quote request details missing or mismatched; no purchase sent.');
    const quote=d.proposal, numeric=v=>(typeof v==='number' || (typeof v==='string' && v.trim()!=='')) && Number.isFinite(Number(v));
    if(typeof quote.id!=='string' || !quote.id.trim() || !numeric(quote.ask_price) || !numeric(quote.payout) || Number(quote.ask_price)<=0 || Number(quote.ask_price)>order.stake || Number(quote.payout)<=0) return failManualOrder('Invalid or higher-than-requested quote; no purchase sent.');
    const ask=Number(quote.ask_price), payout=Number(quote.payout), quoteReceivedAt=Date.now();
    if(order.kind==='auto' && (order.currency!=='USD' || ask<DEMO_MIN_USD_STAKE)) return failManualOrder('Quoted stake is below USD 1.00 or the currency is not USD; no purchase sent.');
    if(order.kind!=='auto') renderProposal(quote,order);
    if(order.kind==='auto'){
      checkAutoTimer();
      if(!autoAccountValid() || S.auto.sessionId!==order.botSessionId || !timestampWithin(order.createdAt,10000)) return failManualOrder('Bot stopped, quote expired, or account changed; no purchase sent.');
      // A market that went stale (or lost its precision) while the quote was in
      // flight is one skipped candidate, not a dead session: another market may be
      // current, and ending the scan threw away the tick window the gate needs.
      if(REAL_DATA_ONLY && (!autoMarketTickCurrent(order.symbol) || S.precisionKnown[order.symbol]===undefined)) return failManualOrder('Market data became stale or precision is unavailable; no purchase sent.',false,true);
      if(S.auto.scanTrade && (!S.auto.scanSymbols.includes(order.symbol) || !S.activeMarkets?.includes(order.symbol) || !Object.values(S.tickRequests||{}).includes(order.symbol) || (S.ticks[order.symbol]||[]).length<50)) return failManualOrder('Scanned market is no longer eligible; no purchase sent.');
      const minimum=S.auto.minProfit ?? 0;
      if(!Number.isFinite(minimum) || minimum<0) return failManualOrder('Invalid minimum quoted profit; no purchase sent.');
      if(order.scanStartedAt!=null && !timestampWithin(order.scanStartedAt,10000)) return failManualOrder('Quote search expired or the clock changed; no purchase sent.');
      if(payout-ask+amountTolerance(payout,ask,minimum)<minimum){
        recordDemoScanMetric('below',order.botSessionId);
        noteBelowMinimumQuote(order,payout-ask);
        rememberQuoteCooldown(order,'below');
        const currentRisk=checkAccountBotRisk(order.stake);
        if(currentRisk) return failManualOrder(currentRisk);
        if(order.remainingCandidates && order.remainingCandidates.length){
          const guard=checkAccountBotRisk(order.stake);
          if(guard) return failManualOrder(guard);
          if(!S.connected || S.ws!==ws || ws.readyState!==1 || order.accountId!==S.accountId || order.currency!==S.currency || S.uncertainOrder || (REAL_DATA_ONLY && (!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(order.symbol)))) return failManualOrder('Account or market changed; no purchase sent.');
          // The band is ordered widest payout first, so a band contract that has just
          // quoted under the minimum says every band contract still queued behind it
          // is priced worse: asking them buys the same answer twice. The 9:24 R_50
          // pass asked DIGITUNDER 8 at the band's 80% end, was told 0.23, then asked
          // DIGITOVER 1 at the same end one second later and was told 0.23 again,
          // before the decided contract died on the duration check — three requests,
          // no buy (audit 191).
          const pruned=pruneWorsePayoutBand(order);
          if(!pruned.queue.length) return skipDemoBotQuote(order,`Quote skipped: ${autoOrderTerms(order)} — approximate potential profit ${order.currency} ${fmtApproxAmount(payout-ask)} is below your minimum ${order.currency} ${fmtAccountAmount(minimum)}.`);
          autoLog(`Skipped ${autoOrderTerms(order)}: approximate quoted profit ${order.currency} ${fmtApproxAmount(payout-ask)} below minimum; checking next quote.${pruned.dropped?` The ${countedNoun(pruned.dropped,'wider-payout contract','wider-payout contracts')} queued behind it ${pruned.dropped===1?'is':'are'} not asked: the band is ordered widest payout first, so ${pruned.dropped===1?'it':'they'} cannot pay more than this quote did.`:''}`, 'info');
          const [next,...remaining]=pruned.queue;
          S.manualOrder=null; renderAccountTracking();
          return requestDemoBotOrder(next,order.symbol,remaining,order.scanStartedAt);
        }
        return skipDemoBotQuote(order,`Quote skipped: ${autoOrderTerms(order)} — approximate potential profit ${order.currency} ${fmtApproxAmount(payout-ask)} is below your minimum ${order.currency} ${fmtAccountAmount(minimum)}.`);
      }
      // A quote states a price; the ticks state the evidence. Buying is only
      // defensible when the weakest rate the held ticks still support beats the
      // break-even rate this quote implies — probability × payout above the stake
      // — so a fairly priced contract is refused instead of being bought because
      // one window happened to look hot.
      clearLowQuoteCooldown(order);
      recordDemoScanMetric('meets',order.botSessionId);
      autoLog(`Quote: ${autoOrderTerms(order)} — cost ${order.currency} ${fmtAccountAmount(ask)}, approximate potential profit ${order.currency} ${fmtApproxAmount(payout-ask)}, break-even win rate ${(ask/payout*100).toFixed(1)}%. Not a profit forecast.`, 'info');
      const guard=checkAccountBotRisk(ask);
      if(guard) return failManualOrder(guard);
    }else{
      // A duplicate response must not open another confirmation or submit another buy.
      order.phase='confirm'; order.confirmedDemoMode=S.isDemo;
      if(openLiveTradeConfirmation(order,ws,quote,ask,payout,quoteReceivedAt)) return;
      const confirmed=window.confirm(`ACCOUNT TRADE (${S.isDemo?'DEMO':'REAL'})\n${order.type} on ${order.symbol}\nBarrier: ${order.barrier}; duration: ${order.dur} ticks\nCost: ${order.currency} ${fmtAccountAmount(ask)}; payout: ${order.currency} ${fmtAccountAmount(payout)}\n${quoteEconomics(ask,payout,order.currency)}${order.observedSignal?'\nThe prepared observed condition is not updated in this confirmation.':''}\nLive market price updates are unavailable in this confirmation. Entry price may differ. You may lose the full stake.${oauthLimitNote()}${smallBalanceExposureNote()}${hasBuyLock()?'':'\nCross-tab coordination is unavailable in this browser; avoid trading in other tabs.'} Buy this contract?`);
      if(!confirmed){ if(S.manualOrder===order && order.phase==='confirm') S.manualOrder=null; renderAccountTracking(); toast('Account order cancelled.'); return; }
      if(S.manualOrder!==order || order.phase!=='confirm') return toast('Order changed; no purchase sent.');
    }
    if(S.manualOrder!==order) return toast('Order changed; no purchase sent.');
    return coordinateAccountBuy(order,ws,quote,ask,quoteReceivedAt);
  } else if(order.phase==='buy' && d.req_id===order.req && d.buy){
    if(!safeContractId(d.buy.contract_id)) return failManualOrder('Buy response did not include a safely representable contract ID.');
    const id=String(Number(d.buy.contract_id)), records=Array.isArray(S.accountContracts)?S.accountContracts:[];
    // A reused ID cannot prove which purchase the broker acknowledged; never overwrite history.
    if(records.some(c=>c.accountId===order.accountId && safeContractId(c.id) && Number(c.id)===Number(id))) return failManualOrder('Buy response reused a locally tracked contract ID.');
    const contract={id,accountId:order.accountId,symbol:order.symbol,type:order.type,barrier:Number.isInteger(order.barrier)?order.barrier:null,dur:Number.isInteger(order.dur)?order.dur:null,stake:order.ask,currency:order.currency,status:'OPEN',createdAt:Date.now(),botSessionId:order.kind==='auto'?order.botSessionId:null};
    const all=[contract,...records];
    const updated=[...all.filter(c=>c.status==='OPEN'),...all.filter(c=>c.status!=='OPEN').slice(0,LOCAL_SETTLED_CONTRACT_LIMIT)];
    if(!saveAccountData('dbx_account_contracts',updated)) return failManualOrder('Purchase confirmed but local tracking could not be saved.');
    S.accountContracts=updated;
    if(!saveAccountData('dbx_uncertain_order',null)) return failManualOrder('Purchase confirmed but the safety marker could not be cleared.');
    S.uncertainOrder=null; S.manualOrder=null; releaseBuyLock(order); renderAccountTracking();
    if(order.kind==='auto' && S.auto.sessionId===order.botSessionId){ S.auto.trades++; S.auto.totalStake=(S.auto.totalStake||0)+order.ask; autoLog(`${S.auto.confirmedReal?'Real-money':'Demo'} account BUY ${autoOrderTerms(order)} · ${order.currency} ${fmtAccountAmount(order.ask)} · contract ${id}`,'info'); renderAutoStats(); }
    subscribeAccountContract(ws,id);
    toast('Account contract purchased: '+id+'.'); logConn('Account contract purchased: '+id+'. Check Deriv for the authoritative status.');
  }
}

function quickTrade(type){ $('contractType').value=type; showView('trade'); updateProposal(); }

// Educational fixed payout assumptions, NOT Deriv quotes or expected returns.
const SIM_PROFIT_RATES={DIGITOVER:0.92,DIGITUNDER:0.92,DIGITEVEN:0.95,DIGITODD:0.95,DIGITMATCH:8.5,DIGITDIFF:0.12,CALL:0.9,PUT:0.9};
function simulateSettlement(c, exit){
  const d=lastDigit(exit,c.symbol);
  const outcomes={DIGITOVER:()=>d>c.barrier,DIGITUNDER:()=>d<c.barrier,DIGITEVEN:()=>d%2===0,DIGITODD:()=>d%2===1,DIGITMATCH:()=>d===c.barrier,DIGITDIFF:()=>d!==c.barrier,CALL:()=>exit>c.entryPrice,PUT:()=>exit<c.entryPrice};
  if(!outcomes[c.type] || !Number.isFinite(exit) || !Number.isFinite(c.stake)) return null;
  const win=outcomes[c.type]();
  return {win,profit:win?c.stake*SIM_PROFIT_RATES[c.type]:-c.stake};
}
// Simulator-only half-Kelly using the decision score as an assumed probability.
// Fixed SIM_PROFIT_RATES are illustrative and ignore real prices and fees.
function simulatedKellyStake(balance,cap,score,type){
  const rate=Object.hasOwn(SIM_PROFIT_RATES,type)?SIM_PROFIT_RATES[type]:null;
  if(!Number.isFinite(balance) || balance<=0 || !Number.isFinite(cap) || cap<=0 || !Number.isFinite(score) || score<0 || score>100 || !Number.isFinite(rate) || rate<=0) return null;
  const p=score/100, fullKelly=(p*rate-(1-p))/rate;
  return Math.min(cap,balance*Math.max(0,fullKelly)/2);
}
// Sizing policies are deterministic simulations, not loss-recovery guarantees.
function nextSimStake(stake,base,recovery,win,state={},profit=0){
  if(recovery==='fibonacci'){
    state.fibIndex=Math.max(0,(state.fibIndex||0)+(win?-2:1));
    if(state.fibIndex>30) return Infinity; // stop rather than grow without bound
    let a=1,b=1;
    for(let i=0;i<state.fibIndex;i++) [a,b]=[b,a+b];
    return base*a;
  }
  if(recovery==='paroli'){
    state.winStreak=win?(state.winStreak||0)+1:0;
    if(state.winStreak>=3){ state.winStreak=0; return base; }
    return win?stake*2:base;
  }
  if(recovery==='oscar'){
    state.cyclePnl=(state.cyclePnl||0)+profit;
    if(state.cyclePnl>=base-1e-9){ state.cyclePnl=0; return base; }
    // Cap the stake to the remaining target in stake units, not guaranteed payout.
    return Math.min(win?stake+base:stake,base-state.cyclePnl);
  }
  if(win) return base;
  if(recovery==='martingale') return stake*2;
  if(recovery==='dalembert') return stake+base;
  if(recovery==='ai') return stake*1.5;
  return base;
}

function settleMock(){
  S.openContracts.slice().forEach(c=>{
    if((S.tickCounts[c.symbol]||0) - c.entryTick >= c.dur){
      const ticks=S.ticks[c.symbol]; const exit=ticks[ticks.length-1]; const d=lastDigit(exit,c.symbol);
      const result=simulateSettlement(c,exit);
      if(!result) return;
      const {win,profit}=result;
      S.balance+=profit; S.equity.push(S.balance); recordSimulationResult(profit);
      const entry={id:c.id,type:c.type,symbol:c.symbol,stake:c.stake,barrier:c.barrier,entry:c.entryPrice,exit,digit:d,win,profit,time:new Date().toLocaleTimeString(),source:c.auto?'Simulated bot':'Simulated manual'};
      S.journal.unshift(entry); saveJournal();
      S.openContracts=S.openContracts.filter(x=>x.id!==c.id);
      addAlert(`${win?'✅ WIN':'❌ LOSS'} ${c.type} ${c.symbol} — ${profit>=0?'+':''}$${fmt(profit)}`);
      if(c.auto) onAutoSettle({...entry,dur:c.dur});
      renderOpenContracts(); updateConnUI();
    }
  });
}
function renderOpenContracts(){
  if(REAL_DATA_ONLY){
    const list=$('openContracts'), snapshot=S.accountPortfolio;
    const usable=S.connected && S.portfolioStatus==='loaded' && snapshot && snapshot.accountId===S.accountId && snapshot.currency===S.currency;
    $('openCount').textContent=usable?`${snapshot.contracts.length} in snapshot`:'';
    if(!S.connected) list.textContent='Connect to Deriv to view open positions.';
    else if(S.portfolioStatus==='loading') list.textContent='Loading open positions from Deriv…';
    else if(!usable) list.textContent='Open positions unavailable or out of date. '+(S.portfolioDiagnostic?S.portfolioDiagnostic+' ':'')+'Refresh or check Deriv.';
    else if(!snapshot.contracts.length) list.textContent='No open positions in the last Deriv snapshot.';
    else{
      list.textContent='';
      snapshot.contracts.forEach(c=>{
        const row=document.createElement('div'); row.className='contract';
        const price=c.buyPrice===null?'':` · Paid ${c.currencyInvalid?'currency invalid':c.currency||'currency not supplied'} ${fmtAccountAmount(c.buyPrice)}`;
        row.textContent=`${c.type||'Contract'}${c.symbol?' · '+c.symbol:''}${c.id?' · ID '+c.id:''}${price}${c.description?' · '+c.description:''}`;
        list.appendChild(row);
      });
    }
    renderPortfolio(); renderPortfolioComparison(); return;
  }
  $('openCount').textContent=S.openContracts.length+' open';
  $('openContracts').innerHTML=S.openContracts.length? S.openContracts.map(c=>`<div class="contract"><div class="row"><b>${c.type}</b><span>${c.symbol}</span><span class="pill-win">OPEN</span></div><div class="row"><span>Stake</span><b>$${fmt(c.stake)}</b></div><div class="row"><span>Barrier</span><b>${c.barrier}</b></div><div class="row"><span>Entry</span><b>${fmtPrice(c.entryPrice)}</b></div></div>`).join('') : '<p class="muted">No open contracts. Place a trade to see it here.</p>';
  renderPortfolio();
}
function renderPortfolio(){
  if(REAL_DATA_ONLY && !S.connected){ $('portfolioBox').textContent='Connect to Deriv to view account balance. Check Deriv for your portfolio.'; return; }
  if(S.connected){ const snapshot=S.accountPortfolio; const detail=S.portfolioStatus==='loaded' && snapshot && snapshot.accountId===S.accountId && snapshot.currency===S.currency?` Open positions snapshot: ${new Date(snapshot.receivedAt).toLocaleTimeString()}.`:' Open positions snapshot unavailable.'; const time=S.balanceReceivedAt!==null?`Last balance received at ${new Date(S.balanceReceivedAt).toLocaleTimeString()}; it may be stale.`:'Balance has not been received.'; const status=S.balanceStatus==='loading'?' Refreshing balance…':S.balanceDiagnostic?' '+S.balanceDiagnostic:''; $('portfolioBox').textContent=`Account balance: ${S.currency||'currency unavailable'} ${Number.isFinite(S.balance)?fmtAccountAmount(S.balance):'unavailable'}. ${time}${status}${detail} Check Deriv for account history and P/L.`; return; }
  const openStake=S.openContracts.reduce((a,c)=>a+c.stake,0);
  $('portfolioBox').innerHTML=`<div class="big-stat"><span>Balance</span><b>$${fmtAccountAmount(S.balance)}</b></div><div class="big-stat"><span>Open stake</span><b>$${fmt(openStake)}</b></div><div class="big-stat"><span>Session P/L</span><b class="${pnlClass(S.balance-10000)}">${S.balance-10000>=0?'+':''}$${fmt(S.balance-10000)}</b></div>`;
}

/* ================= BOTS ================= */
const BOT_TEMPLATES=[
  {id:'apex',icon:'🏆',name:'Apex Bot 2026',desc:'Adaptive AI recovery bot. Switches strategy with market regime, recovers drawdowns, protects capital.',tags:['AI Recovery','Adaptive','Pro'],strategy:'ai_recovery'},
  {id:'speed',icon:'🚀',name:'Speedbot',desc:'Ultra-fast execution engine. Reacts to every tick the instant a signal fires — built for Volatility 75.',tags:['Speed','V75','Fast'],strategy:'speedbot'},
  {id:'over',icon:'📈',name:'Over/Under Sniper',desc:'Buys only when Over/Under win-rate exceeds your threshold on 500+ ticks. High-precision digit entries.',tags:['Digits','Over/Under'],strategy:'over_under'},
  {id:'evenodd',icon:'⚖️',name:'Even/Odd Hunter',desc:'Tracks parity streaks and gaps. Enters when Even/Odd bias is statistically extreme.',tags:['Digits','Parity'],strategy:'even_odd'},
  {id:'match',icon:'🎯',name:'Matches/Differs Pro',desc:'Differs on the coldest digit, Matches on the hottest — with gap-based timing.',tags:['Digits','Matches'],strategy:'matches'},
  {id:'mart',icon:'🔁',name:'Martingale Classic',desc:'Classic ×2 recovery after every loss. Configurable max steps and stop-loss.',tags:['Martingale','Recovery'],strategy:'martingale'},
  {id:'dal',icon:'➕',name:'D\'Alembert Bot',desc:'Gentle +1 stake recovery. Lower risk than Martingale, steadier equity curve.',tags:['D\'Alembert','Safe'],strategy:'dalembert'},
  {id:'boom',icon:'💥',name:'Boom/Crash Spike',desc:'Waits for spike patterns on Boom/Crash, then rides the mean-reversion.',tags:['Boom','Crash','Spike'],strategy:'boom_crash'},
  {id:'step',icon:'👣',name:'Step Index Walker',desc:'Step Index moves in fixed steps — bot exploits the step rhythm with Rise/Fall bias.',tags:['Step','Rise/Fall'],strategy:'step'},
  {id:'rsi',icon:'📊',name:'RSI Mean-Reversion',desc:'Buys oversold, sells overbought using RSI(14) + Bollinger Bands on live candles.',tags:['RSI','Bollinger','Mean-Reversion'],strategy:'rsi'},
  {id:'dcircles',icon:'⭕',name:'D-Circles Bot',desc:'Trades the D-Circles distribution — enters on the digit with the strongest statistical case.',tags:['D-Circles','Distribution'],strategy:'dcircles'},
  {id:'risefall',icon:'↗',name:'Rise/Fall Momentum',desc:'Follows tick-to-tick momentum bias across all synthetic indices.',tags:['Momentum','Rise/Fall'],strategy:'rise_fall'},
  {id:'fib',icon:'🌀',name:'Fibonacci Recovery',desc:'Uses the 1-1-2-3-5-8 Fibonacci sequence for controlled, mathematical drawdown recovery.',tags:['Fibonacci','Recovery'],strategy:'martingale'},
  {id:'oscar',icon:'🎩',name:'Oscar\'s Grind',desc:'Increases stake by +1 unit only after wins in a losing cycle — targets +1 unit profit per cycle.',tags:['Low Risk','Grind'],strategy:'dalembert'},
  {id:'antimart',icon:'⚡',name:'Anti-Martingale (Paroli)',desc:'Doubles stake on winning streaks to ride hot runs while keeping losses at base stake.',tags:['Streak','Paroli'],strategy:'speedbot'},
  {id:'kelly',icon:'📐',name:'Kelly Criterion Bot',desc:'Dynamically sizes each stake using the Kelly formula based on live win-rate edge.',tags:['Math','Sizing'],strategy:'ai_recovery'},
  {id:'macd',icon:'📉',name:'MACD Crossover Bot',desc:'Enters Rise/Fall on MACD(12,26,9) signal-line crossovers confirmed by histogram momentum.',tags:['MACD','Trend'],strategy:'rise_fall'},
  {id:'bb_squeeze',icon:'🎯',name:'Bollinger Squeeze',desc:'Detects low-volatility Bollinger Band squeezes and trades the explosive breakout tick.',tags:['Bollinger','Breakout'],strategy:'rsi'},
  {id:'diff90',icon:'🛡️',name:'Differs 90% Safe',desc:'Targets ~90% win-rate Digit Differs on the coldest digit with strict streak-gap filtering.',tags:['Digits','High Win%'],strategy:'matches'},
  {id:'over1',icon:'🔥',name:'Over 1 / Under 8 Sniper',desc:'High-probability Over 1 or Under 8 entries when digits 0-1 or 8-9 are statistically cold.',tags:['Digits','Sniper'],strategy:'over_under'},
  {id:'ai_ens',icon:'🧠',name:'AI Ensemble Pro',desc:'Combines digit frequency, Markov transition matrix, and RSI momentum into one consensus vote.',tags:['AI','Ensemble'],strategy:'ai_recovery'},
  {id:'v100_turbo',icon:'🏎️',name:'V100 Turbo Scalper',desc:'High-frequency 1-tick scalper tuned for Volatility 100 (1s) micro-trends.',tags:['V100','Scalp'],strategy:'speedbot'},
  {id:'streak_rev',icon:'🔄',name:'Streak Reversal Bot',desc:'Fades extreme 4+ consecutive Even/Odd or Rise/Fall streaks using mean-reversion.',tags:['Reversal','Mean'],strategy:'even_odd'},
  {id:'scanner_bot',icon:'📡',name:'Multi-Market Scanner',desc:'Scans all 10 synthetic indices simultaneously and trades only the highest-edge symbol.',tags:['Scanner','All Markets'],strategy:'ai_recovery'},
];
// Existing saved built-ins are refreshed from these definitions; custom bots remain local.
const BOT_OVERRIDES={
  apex:{desc:'Uses the over/under frequency scan; recovery is selected separately.',tags:['Frequency','Recovery optional']},
  speed:{desc:'Uses the over/under frequency scan; not high-frequency execution.',tags:['Frequency','Shared logic']},
  over:{desc:'Selects the largest observed over/under frequency from the local tick buffer.',tags:['Digits','Observed frequency']},
  evenodd:{desc:'Selects the more frequent parity in the local tick buffer.',tags:['Digits','Parity']},
  match:{desc:'Selects a Differs contract on the least frequent digit in the local tick buffer.',tags:['Digits','Differs']},
  mart:{desc:'Uses the over/under frequency scan with Martingale ×2 selected as the recovery mode.',recovery:'martingale',tags:['Frequency','Martingale']},
  dal:{desc:'Uses the over/under frequency scan with D’Alembert selected as the recovery mode.',recovery:'dalembert',tags:['Frequency','D’Alembert']},
  dcircles:{desc:'Selects Differs on the least frequent digit in the local tick buffer; past frequency is not a forecast.',tags:['Digits','Observed frequency']},
  boom:{desc:'Tests a simple recent price-change threshold for mean reversion; the score is the observed one-tick direction frequency, including flat moves; not a forecast.',tags:['Price change','Experimental']},
  step:{desc:'Uses observed rise/fall frequency on the selected symbol.',tags:['Rise/Fall','Frequency']},
  rsi:{desc:'Uses RSI(14) extremes to select Rise/Fall contracts; the score is a heuristic.',tags:['RSI','Mean reversion']},
  fib:{strategy:'over_under',recovery:'fibonacci',desc:'Frequency scan with Fibonacci sizing: advance one step after a loss and move back two after a win.',tags:['Fibonacci','Sizing']},
  oscar:{strategy:'over_under',recovery:'oscar',desc:'Frequency scan with Oscar-style sizing: increase after wins during a cycle, capped by the remaining one-unit target.',tags:['Oscar','Sizing']},
  antimart:{strategy:'over_under',recovery:'paroli',desc:'Frequency scan with Paroli sizing: double after wins, reset on loss or after three wins.',tags:['Paroli','Sizing']},
  kelly:{strategy:'over_under',recovery:'kelly',name:'Half-Kelly Simulator',desc:'Frequency scan with half-Kelly sizing capped at the base stake. Uses an uncalibrated historical score and illustrative payout, not Deriv prices.',tags:['Half Kelly','Simulator only']},
  scanner_bot:{strategy:'multi_market',desc:'Simulates a scan of all supported mock markets, choosing the highest observed Over 1 or Under 8 frequency. This score is not an edge or forecast.',tags:['Multi-market','Simulation']},
  ai_ens:{name:'Digit Transition Ensemble',strategy:'digit_ensemble',desc:'Blends observed digit parity and last-digit transitions, with an RSI extreme filter. A model score is not a forecast.',tags:['Digits','Transitions','RSI filter']},
  v100_turbo:{name:'One-Tick Momentum',strategy:'one_tick_momentum',symbol:'1HZ100V',desc:'Selects a one-tick Rise/Fall contract based on recent tick direction; not high-frequency execution.',tags:['One tick','Momentum']},
  macd:{strategy:'macd_cross',desc:'Selects Rise/Fall on a MACD(12,26,9) signal-line crossover.',tags:['MACD','Crossover']},
  bb_squeeze:{strategy:'bb_squeeze',desc:'Selects a direction after price breaks the previous Bollinger bands following a relative squeeze.',tags:['Bollinger','Breakout']},
  diff90:{strategy:'diff_cold',name:'Cold Digit Differs',desc:'Selects Differs on the least frequent digit when its gap is at least three ticks. No win rate is guaranteed.',tags:['Digits','Gap']},
  over1:{strategy:'over1_under8',desc:'Compares observed frequencies for Over 1 and Under 8.',tags:['Digits','Frequency']},
  streak_rev:{strategy:'parity_reversal',desc:'Selects the opposite parity after a streak of at least four even or odd digits.',tags:['Parity','Reversal']},
};
function defaultBots(){ return BOT_TEMPLATES.map(b=>({...b,...BOT_OVERRIDES[b.id],installed:false})); }
function normalizeBots(saved){
  const savedList=Array.isArray(saved)?saved:[];
  const templates=defaultBots().map(b=>({...b,installed:!!savedList.find(old=>old && old.id===b.id && old.installed)}));
  const seen=new Set();
  const custom=savedList.filter(b=>b && typeof b.id==='string' && /^custom-\d+$/.test(b.id) && b.strategy==='custom' && !seen.has(b.id) && seen.add(b.id)).slice(0,200).map(b=>({id:b.id,strategy:'custom',icon:'🧩',name:String(b.name||'Custom Bot').slice(0,80),desc:'Saved custom flow',tags:['Custom','Builder'],installed:!!b.installed,symbol:typeof b.symbol==='string' && /^[A-Za-z0-9_.-]{1,64}$/.test(b.symbol)?b.symbol:'',stake:Number.isFinite(b.stake)&&b.stake>0&&b.stake<=1000000?b.stake:null,blocks:Array.isArray(b.blocks) && b.blocks.length<=50 && b.blocks.every(k=>typeof k==='string' && Object.hasOwn(BLOCKS,k))?[...b.blocks]:null}));
  return [...custom,...templates];
}
function htmlEscape(value){ return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
// A saved draft is configuration, not a live quote or an execution result.
function savedFlowPreview(bot){
  if(bot.strategy!=='custom') return '';
  const blocks=Array.isArray(bot.blocks)?bot.blocks:[];
  const valid=Array.isArray(bot.blocks) && blocks.every(k=>typeof k==='string' && Object.hasOwn(BLOCKS,k));
  const market=typeof bot.symbol==='string' && /^[A-Za-z0-9_.-]{1,64}$/.test(bot.symbol)?bot.symbol:'Invalid market';
  const stake=Number.isFinite(bot.stake) && bot.stake>0?String(bot.stake):'Invalid';
  const availability=market==='Invalid market'?'Market invalid; replace this flow':S.feed==='deriv' && S.connected && Array.isArray(S.activeMarkets)?(S.activeMarkets.includes(market)?'Available in current market list':'Not in current market list'):'Market availability not checked';
  const list=!Array.isArray(bot.blocks)?'<li>Invalid block list; recreate the flow</li>':blocks.length?blocks.map(k=>`<li>${htmlEscape(typeof k==='string' && Object.hasOwn(BLOCKS,k)?BLOCKS[k].label:'Unsupported block')}</li>`).join(''):'<li>No blocks saved</li>';
  const notes=valid?builderFlowDiagnostics(blocks):['Unsupported block detected; review this flow before use.'];
  return `<details class="saved-flow-preview"><summary>Review saved flow</summary><div class="saved-flow-body"><div><strong>Market:</strong> ${htmlEscape(market)} · ${htmlEscape(availability)}</div><div><strong>Base stake:</strong> ${htmlEscape(stake)} (account currency)</div><ol>${list}</ol><div class="saved-flow-notes">${htmlEscape(notes.length?notes.join(' '):'Add blocks to inspect the flow.')}</div><div>Session limits and recovery settings are configured separately. This check does not predict results.</div></div></details>`;
}
// One card shape for both kinds of entry, so a saved flow and a preset differ
// only by their tags, actions and the section they are rendered under.
function botCardMarkup(b){
  return `<div class="bot-card"><div class="ic">${htmlEscape(b.icon)}</div><h4>${htmlEscape(b.name)}</h4><p>${htmlEscape(b.unavailable?'Not implemented yet; this card cannot run an unrelated fallback strategy.':b.desc)}${REAL_DATA_ONLY && (b.strategy==='multi_market' || b.recovery==='kelly')?' Not available in real-data mode.':''}</p><div class="bot-meta">${(b.tags||[]).map(t=>`<span>${htmlEscape(t)}</span>`).join('')}</div>${savedFlowPreview(b)}<div class="btn-row">${b.unavailable?'<span class="muted">Not implemented</span>':`<button class="btn ${b.installed?'btn-outline':'btn-ghost'} btn-sm" data-csp-click="installBot('${b.id}')" aria-pressed="${b.installed?'true':'false'}" title="Pinned bots are listed first in their section">${b.installed?'✓ Pinned':'Pin'}</button><button class="btn btn-ghost btn-sm" data-csp-click="runBot('${b.id}')">Review in Auto-Trader</button>${b.strategy==='custom' && /^custom-\d+$/.test(b.id)?`<button class="btn btn-ghost btn-sm" data-csp-click="editWorkspaceBot('${b.id}')">✎ Edit flow</button><button class="btn btn-ghost btn-sm" data-csp-click="deleteWorkspaceBot('${b.id}')">Delete flow</button>`:''}`}</div></div>`;
}
// The grid holds two kinds of card: flows saved in this browser and the
// presets that ship with the app. They are labelled apart so a saved flow is
// never read as a preset, and an empty library says where a flow comes from
// instead of showing presets with no explanation.
function renderBots(){
  const bots=(S.bots||defaultBots()).filter(b=>!REAL_DATA_ONLY || (b.strategy!=='multi_market' && b.recovery!=='kelly'));
  const saved=bots.filter(b=>b.strategy==='custom'), presets=bots.filter(b=>b.strategy!=='custom');
  const pinnedFirst=list=>list.slice().sort((a,b)=>(b.installed?1:0)-(a.installed?1:0));
  const savedBody=saved.length?pinnedFirst(saved).map(botCardMarkup).join('')
    :emptyStateMarkup({compact:true,icon:'🧩',title:'No saved flows yet',hint:'A block flow saved in the Bot Builder or the Bot Workspace appears here. The presets below need no saving.',action:`<button class="btn btn-outline btn-sm" type="button" data-csp-click="showView('builder')">Open the Bot Builder <span aria-hidden="true">↗</span></button>`});
  $('botGrid').innerHTML=`<h5 class="grid-section">Saved flows <span>${saved.length} in this browser</span></h5>`+savedBody
    +(presets.length?`<h5 class="grid-section">Built-in presets <span>${presets.length} · shipped with the app</span></h5>`+pinnedFirst(presets).map(botCardMarkup).join(''):'');
}
function installBot(id){
  withBotSettingsLock(()=>{
    const existing=normalizeBots(S.bots||[]), b=existing.find(x=>x.id===id);
    if(!b || b.unavailable) return;
    const error=workspaceBotStorageError(existing); if(error) return toast(error);
    b.installed=!b.installed;
    try{localStorage.setItem('dbx_bots',JSON.stringify(existing));}catch(e){return toast('Could not save bot settings.');}
    S.bots=existing; renderBots(); toast(b.installed?`📌 ${b.name} pinned first in its section`:`${b.name} unpinned`);
  },toast);
}
function loadBot(id){
  const b=(S.bots||defaultBots()).find(x=>x.id===id); if(!b || b.unavailable) return null;
  if(b.strategy==='custom'){ if(!validHandoffBlocks(b.blocks)) return null; S.builderBlocks=[...b.blocks]; renderBuilder(); }
  $('autoRecovery').value=b.recovery||'none';
  return b;
}
function botHandoffBlocked(){
  if(S.auto.running){ toast('Stop the running bot before changing Auto-Trader settings.'); return true; }
  if(readDemoAutoStart()){ toast('Cancel armed auto-start before changing Auto-Trader settings.'); return true; }
  return false;
}
function validHandoffMarket(symbol){
  return SYMBOLS.some(s=>s.sym===symbol) && (!REAL_DATA_ONLY || S.feed!=='deriv' || (Array.isArray(S.activeMarkets) && S.activeMarkets.includes(symbol)));
}
function validHandoffBlocks(blocks){
  return Array.isArray(blocks) && blocks.length>0 && blocks.length<=50 && blocks.every(k=>typeof k==='string' && Object.hasOwn(BLOCKS,k)) && blocks.filter(k=>BLOCKS[k].type==='act').length===1;
}
// Confirmations authorize a particular draft and account context, not later edits.
function snapshotBotHandoff(bot){
  const controls=['autoRecovery','autoStrategy','autoSymbol','autoStake','autoQuoteSearch','bwName','bwStake','bwStrategy'];
  return {bot:JSON.stringify(bot),draft:JSON.stringify(S.builderBlocks),connected:S.connected,ws:S.ws,accountId:S.accountId,currency:S.currency,feed:S.feed,selected:S.selected,available:validHandoffMarket(bot.symbol),controls:controls.map(id=>({id,value:$(id)?.value,checked:$(id)?.checked}))};
}
function botHandoffChanged(id,snapshot){
  if(botHandoffBlocked()) return true;
  const current=(S.bots||defaultBots()).find(b=>b && b.id===id);
  const changed=!current || JSON.stringify(current)!==snapshot.bot || JSON.stringify(S.builderBlocks)!==snapshot.draft || S.connected!==snapshot.connected || S.ws!==snapshot.ws || S.accountId!==snapshot.accountId || S.currency!==snapshot.currency || S.feed!==snapshot.feed || S.selected!==snapshot.selected || validHandoffMarket(current.symbol)!==snapshot.available || snapshot.controls.some(c=>$(c.id)?.value!==c.value || $(c.id)?.checked!==c.checked);
  if(changed) toast('The flow, account, market or controls changed. Review and try again.');
  return changed;
}
function runBot(id){
  if(botHandoffBlocked()) return;
  const b=(S.bots||defaultBots()).find(x=>x.id===id);
  if(!b || b.unavailable || !Object.hasOwn(STRATEGIES,b.strategy)) return toast('This bot is not implemented.');
  if(REAL_DATA_ONLY && (b.strategy==='multi_market' || b.recovery==='kelly')) return toast('This preset is simulator-only and is not available in real-data mode.');
  const symbol=b.strategy==='custom'?b.symbol:(b.symbol||S.selected);
  if(!validHandoffMarket(symbol)) return toast('Saved market is unavailable. Choose an available market before continuing.');
  if(b.strategy==='custom'){
    if(!validHandoffBlocks(b.blocks) || !Number.isFinite(b.stake) || b.stake<=0 || b.stake>1000000) return toast('Saved flow needs valid blocks, exactly one buy action and a valid stake. Edit it before continuing.');
    if(S.builderBlocks.length && JSON.stringify(S.builderBlocks)!==JSON.stringify(b.blocks)){
      const snapshot=snapshotBotHandoff(b);
      if(!window.confirm('Replace the current visual flow with this saved flow? Unsaved changes will be lost.')) return;
      if(botHandoffChanged(id,snapshot) || !validHandoffMarket(symbol)) return;
    }
    S.builderBlocks=[...b.blocks]; renderBuilder();
  }
  $('autoRecovery').value=b.recovery||'none';
  $('autoStrategy').value=b.strategy; $('autoSymbol').value=symbol;
  if(b.stake>0) $('autoStake').value=String(b.stake);
  $('autoQuoteSearch').checked=false;
  showView('autotrader'); setAutoRunStatus('Prepared from Bot Library. Quote search is off. Review all settings before starting or arming.');
  toast('Loaded for review. No bot was started.');
}
/* ================= BUILDER ================= */
const BLOCKS={digit_over:{label:'IF Last Digit > 5',type:'cond'},digit_under:{label:'IF Last Digit < 5',type:'cond'},even:{label:'IF Digit is Even',type:'cond'},odd:{label:'IF Digit is Odd',type:'cond'},streak:{label:'IF same digit ≥ 3 in a row',type:'cond'},rsi:{label:'IF simple RSI(14) < 30 or > 70',type:'cond'},buy_over:{label:'THEN Buy OVER',type:'act'},buy_under:{label:'THEN Buy UNDER',type:'act'},buy_even:{label:'THEN Buy EVEN',type:'act'},buy_odd:{label:'THEN Buy ODD',type:'act'},martingale:{label:'Martingale ×2 on loss',type:'risk'},stop:{label:'Stop after 3 losses',type:'risk'}};
function addBlock(k){ if(!Object.hasOwn(BLOCKS,k)) return; S.builderBlocks.push(k); renderBuilder(); }
function removeBlock(i){ S.builderBlocks.splice(i,1); renderBuilder(); }
function clearBuilder(){ S.builderBlocks=[]; renderBuilder(); }
function renderBuilder(){
  $('builderCount').textContent=S.builderBlocks.length+' blocks';
  renderBotWorkspace(); renderBotFlowCheck();
  if($('bwFlow')) $('bwFlow').innerHTML=S.builderBlocks.length?S.builderBlocks.map((k,i)=>`<div class="flow-item"><span>${i+1}. ${htmlEscape(BLOCKS[k].label)}</span><button aria-label="Remove block ${i+1}" data-csp-click="removeBlock(${i})">✕</button></div>`).join(''):'<p class="muted">Add a condition and an action to begin.</p>';
  $('builderFlow').innerHTML=S.builderBlocks.length? S.builderBlocks.map((k,i)=>`<div class="flow-item"><span>${i+1}. ${htmlEscape(BLOCKS[k].label)}</span><button aria-label="Remove block ${i+1}" data-csp-click="removeBlock(${i})">✕</button></div>`).join('') : '<p class="muted">Your flow is empty — click blocks on the left to build a strategy.</p>';
  const notes=builderFlowDiagnostics(S.builderBlocks);
  if($('builderFlowCheck')) $('builderFlowCheck').textContent=notes.length?notes.join('\n'):'Add blocks to inspect the flow.';
  const name=$('builderName')?.value||'My Bot', blocks=S.builderBlocks;
  const conditions=blocks.filter(k=>BLOCKS[k]?.type==='cond'), actions=blocks.filter(k=>BLOCKS[k]?.type==='act');
  const action=actions.length===1?BLOCKS[actions[0]].label+(actions[0]==='buy_over'||actions[0]==='buy_under'?' (barrier 5)':''):'Choose exactly one buy action';
  const recovery=blocks.includes('martingale')?'Martingale ×2 on loss (overrides Auto-Trader recovery)':'Recovery selected in Auto-Trader';
  $('builderCode').textContent = blocks.length? `// Draft: ${name}\n// Evaluated on eligible observed ticks, not every tick\nALL CONDITIONS:\n${conditions.length?conditions.map(k=>'  '+BLOCKS[k].label).join('\n'):actions.length===1?'  None: action can qualify on every eligible evaluation':'  None'}\nACTION: ${action} · 5-tick contract\nRISK: ${recovery}${blocks.includes('stop')?'\nSTOP: after 3 consecutive losses':''}\n// Other score and risk limits apply in Auto-Trader\n// Draft market: ${$('builderSymbol')?.value||'not selected'} · base stake: ${$('builderStake')?.value||'not set'} (account currency)` : '// Add blocks to generate your strategy…';
}
function saveBuilderBot(){
  const report=message=>{ if($('builderSaveStatus')) $('builderSaveStatus').textContent=message; };
  saveCustomFlow($('builderName')?.value,$('builderStake')?.value,$('builderSymbol')?.value,S.builderBlocks,report);
}
function runBuilderBot(){
  if(botHandoffBlocked()) return;
  const symbol=$('builderSymbol').value, stake=Number($('builderStake').value);
  if(!validHandoffBlocks(S.builderBlocks)) return toast('Build a flow with supported blocks and exactly one buy action.');
  if(!validHandoffMarket(symbol)) return toast('Choose an available market before continuing.');
  if(!Number.isFinite(stake) || stake<=0 || stake>1000000) return toast('Enter a valid base stake.');
  $('autoStrategy').value='custom'; $('autoSymbol').value=symbol; $('autoStake').value=String(stake); $('autoQuoteSearch').checked=false;
  showView('autotrader'); setAutoRunStatus('Prepared from Bot Builder. Quote search is off. Review all settings before starting.');
  toast('Loaded for review. No bot was started.');
}

/* ================= AUTO-TRADER ================= */
const STRATEGIES={unified:'Unified Strategy Bot',multi_market:'Multi-Market Frequency Scanner',digit_ensemble:'Digit Transition Ensemble',one_tick_momentum:'One-Tick Momentum',macd_cross:'MACD Crossover',bb_squeeze:'Bollinger Squeeze',diff_cold:'Cold Digit Differs',over1_under8:'Over 1 / Under 8',parity_reversal:'Parity Streak Reversal',titan_ai:'Titan AI Multi-Market Pro',over_under:'Over/Under Sniper',even_odd:'Even/Odd Hunter',matches:'Matches/Differs Pro',martingale:'Martingale Classic',dalembert:"D'Alembert Bot",boom_crash:'Boom/Crash Spike',step:'Step Index Walker',rsi:'RSI Mean-Reversion',dcircles:'D-Circles Bot',rise_fall:'Rise/Fall Momentum',ai_recovery:'Apex Bot 2026 (AI Recovery)',speedbot:'Speedbot',custom:'Custom Builder Bot'};
// Explicit, short-lived, one-session consent; no credentials are stored here.
// USD-only automation does not guess exchange rates. The reduced floor is
// opt-in and demo-only; manual orders and the real-account floor are unchanged.
const DEMO_MIN_USD_STAKE=1, DEMO_MIN_USD_WIN_PROFIT=0.09, REAL_MIN_USD_WIN_PROFIT=0.50, AUTO_MAX_CONSECUTIVE_LOSSES=2;
// A demo win has to be worth recovering a loss in a handful of trades. 0.09 is the
// absolute floor a typed value may reach, but a page that picks it for you buys
// twelve small wins per loss; DEMO_RECOVERY_WIN_PROFIT is what the demo paths now
// propose, so four wins recover one USD 1.00 loss (audit 161).
const DEMO_RECOVERY_WIN_PROFIT=0.25, DEMO_RECOVERY_WINS=Math.round(DEMO_MIN_USD_STAKE/DEMO_RECOVERY_WIN_PROFIT);
// The minimum quoted profit a session has to clear. A demo account that has not
// been confirmed as real is the only one that accepts less than the real-money
// floor; the buy path and the session start both read it from here so a third
// copy cannot drift from them.
// The floor belongs to the account, not to the last session's confirmation. Before
// the first start after a reload, `confirmedReal` is still undefined, and reading
// that as "real" held a demo account at the 0.50 floor: item 137's measured-price
// fix refused its own 0.09 answer as below the floor, item 140's demo-floor fix
// deferred to that fix whenever any evidence existed, and the session started at
// 0.50 with nothing the market offers able to pay it (audit 143). A confirmed real
// session keeps the real floor, and so does any account that is not demo.
function autoProfitFloor(){
  // The connected account decides. `confirmedReal` is written when a session starts,
  // so a reloaded page has none — and a leftover `true` from an older real session
  // must not hold the demo account the user is connected to at the real floor either
  // (audit 143, 144). A non-demo or unconnected page keeps the real-money floor.
  if(S.isDemo===true && S.connected===true) return DEMO_MIN_USD_WIN_PROFIT;
  return REAL_MIN_USD_WIN_PROFIT;
}
// The largest stake one routed order may use, from the caps that would refuse it:
// the server's per-order limit when the server has reported one, the balance, and
// the Risk Manager's percentage of it. Null when none of the three is known, so a
// sentence can tell "no bigger stake is allowed" from "we cannot say".
// What this tab last measured about the prices it was quoted, kept across a
// reload. Items 135 and 136 correct the minimum and the margin from the session's
// own evidence, but a reload wipes that evidence, so the first start after refresh
// always burned a session re-learning a price it had already seen. Only numbers the
// tab observed are stored: no account, no contract, no balance. It expires, and it
// is only used for the same account type and currency it was measured under.
const QUOTE_EVIDENCE_KEY='dbx_quote_evidence', QUOTE_EVIDENCE_MAX_AGE=12*60*60*1000;
let quoteEvidenceMemory=null;
function readQuoteEvidence(){
  if(quoteEvidenceMemory) return quoteEvidenceMemory;
  try{
    const raw=typeof localStorage!=='undefined'?localStorage.getItem(QUOTE_EVIDENCE_KEY):null;
    if(!raw) return null;
    const v=JSON.parse(raw);
    const at=Number(v&&v.at);
    const fresh=Number.isFinite(at) && at>0 && Date.now()>=at && Date.now()-at<=QUOTE_EVIDENCE_MAX_AGE;
    if(!v || typeof v!=='object' || Array.isArray(v) || v.v!==1 || !fresh || typeof v.isDemo!=='boolean' || typeof v.currency!=='string' || !/^[A-Z]{3}$/.test(v.currency)) return null;
    const stake=Number(v.stake), profit=Number(v.bestBelowProfit), lower=Number(v.bestLower);
    const text=x=>typeof x==='string' && x.length>0 && x.length<=120?x:'';
    // Win rates are stored as percentages: reject anything that could not be one.
    const pct=x=>{ const n=Number(x); return Number.isFinite(n)&&n>0&&n<=100?n:null; };
    const out={at,isDemo:v.isDemo,currency:v.currency,stake:stake>0&&Number.isFinite(stake)?stake:null,
      bestBelowProfit:Number.isFinite(profit)&&profit>0&&profit<=1000?profit:null,
      bestBelowTerms:text(v.bestBelowTerms),
      bestLower:Number.isFinite(lower)&&lower>0&&lower<=100?lower:null,
      bestLowerTerms:text(v.bestLowerTerms),
      bestLowerSample:Number.isFinite(Number(v.bestLowerSample))?Number(v.bestLowerSample):0,
      bestEdgeGap:pct(v.bestEdgeGap),bestEdgeHave:pct(v.bestEdgeHave),bestEdgeNeed:pct(v.bestEdgeNeed),
      bestEvidenceHave:pct(v.bestEvidenceHave),bestEvidenceNeed:pct(v.bestEvidenceNeed),bestEvidenceRate:pct(v.bestEvidenceRate),
      bestEvidenceTests:Number.isFinite(Number(v.bestEvidenceTests))&&Number(v.bestEvidenceTests)>=0&&Number(v.bestEvidenceTests)<=100000?Math.floor(Number(v.bestEvidenceTests)):0,
      bestEvidenceSample:Number.isFinite(Number(v.bestEvidenceSample))&&Number(v.bestEvidenceSample)>=0&&Number(v.bestEvidenceSample)<=2000?Math.floor(Number(v.bestEvidenceSample)):0,
      bestEvidenceTerms:text(v.bestEvidenceTerms),
      bestEdgeTerms:text(v.bestEdgeTerms),
      bestEdgeRate:pct(v.bestEdgeRate),
      bestEdgeSample:Number.isFinite(Number(v.bestEdgeSample))&&Number(v.bestEdgeSample)>=0&&Number(v.bestEdgeSample)<=2000?Math.floor(Number(v.bestEdgeSample)):0,
      requests:Number.isFinite(Number(v.requests))&&Number(v.requests)>0&&Number(v.requests)<=100000?Math.floor(Number(v.requests)):0};
    if(!out.stake || (!out.bestBelowProfit && !out.bestLower && !(out.bestEdgeGap>0) && !(out.bestEvidenceHave>0 && out.bestEvidenceNeed>0))) return null;
    quoteEvidenceMemory=out; return out;
  }catch(e){ return null; }
}
function writeQuoteEvidence(patch){
  try{
    const previous=readQuoteEvidence()||{};
    const stake=Number(S.auto.stake)||DEMO_MIN_USD_STAKE;
    if(!(stake>0)) return;
    const requests=Math.max(Number(previous.requests)||0,Number(patch.requests)||0);
    const next={v:1,at:Date.now(),isDemo:S.isDemo===true,currency:/^[A-Z]{3}$/.test(String(S.currency||''))?String(S.currency):'USD',stake,requests,
      bestBelowProfit:previous.bestBelowProfit??null,bestBelowTerms:previous.bestBelowTerms||'',
      bestLower:previous.bestLower??null,bestLowerTerms:previous.bestLowerTerms||'',bestLowerSample:previous.bestLowerSample||0,
      bestEdgeGap:previous.bestEdgeGap??null,bestEdgeHave:previous.bestEdgeHave??null,bestEdgeNeed:previous.bestEdgeNeed??null,bestEdgeTerms:previous.bestEdgeTerms||'',
      bestEvidenceHave:previous.bestEvidenceHave??null,bestEvidenceNeed:previous.bestEvidenceNeed??null,bestEvidenceRate:previous.bestEvidenceRate??null,
      bestEvidenceTests:previous.bestEvidenceTests||0,bestEvidenceSample:previous.bestEvidenceSample||0,bestEvidenceTerms:previous.bestEvidenceTerms||'',
      bestEdgeRate:previous.bestEdgeRate??null,bestEdgeSample:previous.bestEdgeSample||0,...patch};
    quoteEvidenceMemory=next;
    if(typeof localStorage!=='undefined') localStorage.setItem(QUOTE_EVIDENCE_KEY,JSON.stringify(next));
  }catch(e){ /* Storage is a convenience, never a condition. */ }
}
function quoteEvidenceMatches(evidence){
  return !!evidence && evidence.isDemo===(S.isDemo===true) && evidence.currency===String(S.currency||'USD');
}
// The floor evidence the next start can act on: this session's counters when they
// are unambiguous, otherwise what the tab measured before the last reload.
function quoteFloorEvidence(){
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  if(m){
    const requests=Number(m.requests)||0, below=Number(m.below)||0, meets=Number(m.meets)||0, best=Number(m.bestBelowProfit);
    if(requests>=5 && below>=5 && meets===0 && Number.isFinite(best) && best>0)
      return {requests,below,meets,best,terms:String(m.bestBelowTerms||''),stake:Number(S.auto.stake),source:'session'};
  }
  const stored=readQuoteEvidence();
  if(stored && stored.bestBelowProfit && quoteEvidenceMatches(stored) && stored.stake>0){
    const requests=stored.requests||5;
    return {requests,below:requests,meets:0,best:stored.bestBelowProfit,terms:stored.bestBelowTerms,stake:stored.stake,source:'stored'};
  }
  return null;
}
// A stopped session's own quote evidence, priced into the one setting it convicts.
// Every quote the tab saw paid less than the minimum, so the minimum is what has to
// move; the largest profit the quotes actually paid is the highest minimum that can
// be met here, and anything below this account's floor is not a setting at all
// (item 133 says so instead). Returns null unless the evidence is unambiguous.
function unpayableMinimumFix(stake){
  if(S.auto.running) return null;
  const evidence=quoteFloorEvidence();
  if(!evidence) return null;
  const formStake=Number(stake);
  if(!Number.isFinite(formStake) || formStake<=0) return null;
  // The quotes were priced at the stake they were measured under; the form may
  // have changed it since.
  const scaled=evidence.best*formStake/evidence.stake;
  // The measured price may lower the minimum to what the quotes paid, but never
  // back below the four-wins recovery target on a demo account: a tab whose quotes
  // all paid 0.09 measured the very model the owner asked to stop trading, and
  // recommending it again would undo that choice (audit 162).
  const measuredFloor=autoProfitFloor();
  const floor=S.isDemo===true?Math.max(measuredFloor,DEMO_RECOVERY_WIN_PROFIT):measuredFloor;
  const measured=Math.floor(scaled*100+1e-9)/100;
  // Never recommend a price below the four-wins target on demo: if the quotes all
  // paid 0.09, the session starts at 0.25 — what the owner asked for — rather than
  // at the 0.09 those quotes paid (audit 162).
  const minimum=Math.max(measured,floor);
  const current=Number($('autoMinProfit')?.value);
  if(!Number.isFinite(current) || minimum<=0 || minimum>=current-1e-9) return null;
  return {minimum,measured,previous:current,quotes:evidence.requests,below:evidence.below,best:scaled,terms:evidence.terms,stake:formStake,floor,measuredFloor,source:evidence.source};
}
// The stop after five below-minimum quotes is honest, but it is also predictable
// from the tab's own record before the session starts: the 01:05 run proved it, and
// the next consent still read as if the session had a chance. The confirm now names
// the wall it is about to hit, prices the only two ways past it, and says plainly
// that the bot will not choose the cheaper one for the owner (audit 165).
function unpayableMinimumNote(stake, minimum){
  const evidence=quoteFloorEvidence();
  if(!evidence) return '';
  const s=Number(stake), m=Number(minimum);
  if(!Number.isFinite(s) || s<=0 || !Number.isFinite(m) || m<=0) return '';
  // One or two quotes are an anecdote, not a wall: the stop waits for five and so
  // does the sentence that predicts it (audit 165).
  if(evidence.requests<5) return '';
  const scaled=evidence.best*s/evidence.stake;
  if(!(scaled>0) || scaled>=m-1e-9) return '';
  const cur=typeof S.currency==='string'&&S.currency?S.currency:'USD';
  const wins=Math.ceil(s/Math.max(scaled,0.01));
  // The demo close names a lever a Real account does not have: its profit floor is
  // 0.50 and its stake is capped at 1.00, so "set a minimum these contracts can
  // pay" is advice the form refuses (audit 174). A Real session is told the one
  // thing that does clear it — a contract that pays enough on a 1.00 stake.
  const closing=S.isDemo!==true
    ? ` On a Real account the minimum cannot go below ${cur} ${fmtAccountAmount(REAL_MIN_USD_WIN_PROFIT)} and the stake cannot go above ${cur} ${fmtAccountAmount(DEMO_MIN_USD_STAKE)} per order, so what clears a ${cur} ${fmtAccountAmount(m)} minimum here is a contract that pays at least ${cur} ${fmtAccountAmount(s+m)} on a ${cur} ${fmtAccountAmount(s)} stake — a Rise/Fall quote near 1.95, or a high-payout digit barrier such as Differs. Press Start to look again anyway, or Cancel.`
    : ` Press Start to look again anyway, or Cancel and set a minimum these contracts can pay.`;
  return `\n\nTHIS MINIMUM HAS NOT BEEN PAYABLE HERE\nThe ${countedNoun(evidence.requests.toLocaleString(),'quote','quotes')} this tab saw${evidence.terms?` (last: ${evidence.terms})`:''} paid at most ${cur} ${fmtAccountAmount(scaled)} on a ${cur} ${fmtAccountAmount(s)} stake, every one of them below your ${cur} ${fmtAccountAmount(m)} minimum. A session asks for fresh quotes and is likely to stop after five of them without buying; the market may have changed, but nothing on record says it has. The bot will not lower the minimum to ${cur} ${fmtAccountAmount(scaled)} for you: a win that size needs about ${wins.toLocaleString()} of them to undo one ${cur} ${fmtAccountAmount(s)} loss. ${closing}`;
}
// The price gate's evidence, the same way: counters first for a session that can
// still be stopped, the stored record for a start that has no counters yet. Only a
// gap — the 95% floor the ticks support against the break-even the quote implied —
// is kept, because that is the number the margin setting has to cover.
// The margin is a whole number of points and the gate needs the quote's supported
// rate strictly above break-even minus the margin, so a gap of exactly five points
// still needs six: the smallest integer that clears a shortfall, never the shortfall
// itself.
function marginForGap(gap){
  const g=Number(gap);
  if(!Number.isFinite(g) || g<=0) return 0;
  return Math.floor(g+1e-9)+1;
}
function priceGateStopEvidence(){
  if(S.auto.running!==true || S.auto.mode!=='account') return null;
  const m=S.auto.scanMetrics;
  if(!m) return null;
  const meets=Number(m.meets)||0, noEdge=Number(m.noEdge)||0;
  const gap=Number(m.bestEdgeGap), have=Number(m.bestEdgeHave), need=Number(m.bestEdgeNeed);
  if(meets<5 || noEdge<5 || Number(S.auto.trades)>0) return null;
  if(!(gap>0) || !(have>0) || !(need>0)) return null;
  return {meets,noEdge,gap,have,need,terms:String(m.bestEdgeTerms||''),rate:Number(m.bestEdgeRate)||0,sample:Number(m.bestEdgeSample)||0,source:'session'};
}
function priceGateStoredEvidence(){
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  if(m && Number(m.bestEdgeGap)>0)
    return {gap:Number(m.bestEdgeGap),have:Number(m.bestEdgeHave),need:Number(m.bestEdgeNeed),terms:String(m.bestEdgeTerms||''),rate:Number(m.bestEdgeRate)||0,sample:Number(m.bestEdgeSample)||0,source:'session'};
  const stored=readQuoteEvidence();
  if(stored && quoteEvidenceMatches(stored) && stored.bestEdgeGap>0)
    return {gap:stored.bestEdgeGap,have:stored.bestEdgeHave,need:stored.bestEdgeNeed,terms:stored.bestEdgeTerms,rate:stored.bestEdgeRate||0,sample:stored.bestEdgeSample||0,source:'stored'};
  return null;
}
// How long the window has to be before a 20-point margin clears it at the rate the
// refused contract actually won: the same 95% floor the gate applies, searched over
// sample sizes. Null when no window inside the app's limit reaches it.
function priceGateWindowNeed(ratePct,needPct){
  const rate=Number(ratePct), bar=Number(needPct)-20;
  if(!(rate>0) || rate>=100 || !Number.isFinite(bar)) return null;
  let z;
  try{ z=evidenceZ(Math.max(1,autoHypothesisCount(S.auto.strategy||'over_under'))); }catch(e){ return null; }
  for(let n=10;n<=2000;n++){
    const hits=Math.max(0,Math.min(n,Math.round(rate/100*n)));
    if(wilsonLowerBound(hits,n,z)*100>bar) return n;
  }
  return null;
}
// The margin the next start should carry so a quote the gate already refused can
// pass: the break-even of the payout this start will use, less the 95% floor that
// contract's ticks supported. Percentages both, so a reload or another stake does
// not change the gap; only a wider gap than the 20-point cap is not a setting.
function priceGateMarginFix(stake,minimum){
  if(S.auto.running) return null;
  const evidence=priceGateStoredEvidence();
  if(!evidence) return null;
  const s=Number(stake), m=Number(minimum);
  if(!(s>0) || !Number.isFinite(m) || m<0) return null;
  const needed=marginForGap(evidence.gap);
  const current=edgeMarginPoints($('autoEdgeMargin')?.value);
  if(!Number.isFinite(needed) || needed<1 || needed>20 || needed<=current) return null;
  const payout=s+m;
  return {margin:needed,previous:current,gap:evidence.gap,have:evidence.have,need:evidence.need,terms:evidence.terms,
    rate:evidence.rate,sample:evidence.sample,source:evidence.source,payout,bleed:needed/100*payout};
}
// A demo account's form still carries the real-money floor, and on these markets
// no USD 1.00 stake pays USD 0.50: a first session quotes five times, learns a
// price it could have assumed, and stops. With nothing measured, the demo floor is
// the only minimum the page can honestly start from, so it starts there and says
// so; a value the user typed is left alone, and any measured price still wins.
function demoFloorStartFix(stake,minimum){
  if(S.auto.running || S.connected!==true) return null;
  if(S.isDemo!==true) return null;
  if(quoteFloorEvidence()) return null;
  const current=Number(minimum), s=Number(stake);
  if(!Number.isFinite(current) || !(s>0)) return null;
  if(current<=DEMO_RECOVERY_WIN_PROFIT+1e-9) return null;
  if(Math.abs(current-REAL_MIN_USD_WIN_PROFIT)>1e-9) return null;
  // 0.50 is the real-money floor, not a demo choice: a 0.50 win needs a payout of
  // 1.50 on a 1.00 stake, and the tick contracts this bot quotes pay about a tenth
  // of that. A saved 0.50 on a demo account used to be left alone as "a choice",
  // which reproduced the same dead session on every start after a reload
  // (audit 144). Any other saved number is still left exactly where it is.
  return {minimum:DEMO_RECOVERY_WIN_PROFIT,previous:current,stake:s,payout:s+DEMO_RECOVERY_WIN_PROFIT,
    winsToRecover:s/DEMO_RECOVERY_WIN_PROFIT,floor:DEMO_MIN_USD_WIN_PROFIT};
}
// When the tab's own measured price is below the recovery target, the fix above
// declines — and the dialog has to say why the session may sit idle rather than
// buy. Nothing is lowered; the owner is told which numbers are in play.
function recoveryWaitNote(minimum){
  if(S.auto.running || S.isDemo!==true) return '';
  const evidence=quoteFloorEvidence();
  if(!evidence) return '';
  const current=Number(minimum);
  if(!Number.isFinite(current)) return '';
  const stake=Number(evidence.stake)||DEMO_MIN_USD_STAKE;
  const best=Number(evidence.best)||0;
  if(!(best>0) || best>=current-1e-9) return '';
  if(current<DEMO_RECOVERY_WIN_PROFIT-1e-9) return '';
  const wins=Math.ceil(stake/Math.max(best,0.01));
  return `\n\nMINIMUM STAYS AT USD ${fmtAccountAmount(current)}\nThe quotes this tab measured paid at most USD ${fmtAccountAmount(best)}${evidence.terms?` (${evidence.terms})`:''}, which needs about ${wins.toLocaleString()} wins to recover one USD ${fmtAccountAmount(stake)} loss. The session keeps your minimum and waits for a contract that pays it instead of buying those; a ${fmtCents(best)} win is a choice you can still make yourself in Bot settings.`;
}
function autoMaxStakeAllowed(){
  const caps=[];
  try{ if(validOAuthRisk(S.oauthRisk)){ const server=Number(S.oauthRisk.maxOrderStake); if(Number.isFinite(server)&&server>0) caps.push(server); } }catch(e){ /* Untrusted cache. */ }
  const balance=Number(S.balance);
  if(Number.isFinite(balance)&&balance>0) caps.push(balance);
  if(validRiskSettings(S.risk)&&Number.isFinite(balance)&&balance>0){
    let percent=balance*S.risk.maxStakePct/100;
    if(S.auto.confirmedReal===true && S.auto.realOneDollarOverride===true) percent=Math.max(percent,DEMO_MIN_USD_STAKE);
    caps.push(percent);
  }
  return caps.length?Math.min(...caps):null;
}
// How many subscribed markets one account session may scan. Each market is an
// independent chance at a qualifying observation, so more markets mean fewer
// idle minutes; it does not raise any per-order or daily money limit.
const AUTO_SCAN_MARKET_LIMIT=20;
function demoUsdMinimumError(c,currency,isDemo=false){
  if(currency!=='USD') return 'Automation requires a USD account for the dollar minimums; manual trading is unchanged.';
  if(!Number.isFinite(c.stake) || c.stake<DEMO_MIN_USD_STAKE) return 'Bot base stake must be at least USD 1.00.';
  const minimum=isDemo===true?DEMO_MIN_USD_WIN_PROFIT:REAL_MIN_USD_WIN_PROFIT;
  if(!Number.isFinite(c.minProfit) || c.minProfit<minimum) return `Bot minimum quoted win profit must be at least USD ${minimum.toFixed(2)}.`;
  return null;
}
const DEMO_AUTO_KEY='dbx_demo_auto_once_v1', DEMO_AUTO_PERMIT={};
let autoIntentInProgress=false, autoIntentRevision=0;
function validDemoAutoStart(c){
    if(!c || c.version!==17 || !validRiskSettings(c.risk) || !Number.isInteger(c.edgeMargin) || c.edgeMargin<0 || c.edgeMargin>20 || typeof c.accountId!=='string' || !c.accountId || typeof c.currency!=='string' || !c.currency || !Number.isFinite(c.expiresAt) || c.expiresAt<=Date.now() || c.expiresAt>Date.now()+8*3600000 || typeof c.strategy!=='string' || !Object.hasOwn(STRATEGIES,c.strategy) || ['custom','multi_market'].includes(c.strategy) || typeof c.symbol!=='string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(c.symbol) || !['none','dalembert','ai','martingale','fibonacci','oscar','paroli'].includes(c.recovery) || !Number.isFinite(c.stake) || c.stake<=0 || !Number.isFinite(c.tp) || c.tp<=0 || !Number.isFinite(c.sl) || c.sl<=0 || !Number.isFinite(c.conf) || c.conf<0 || c.conf>100 || !Number.isFinite(c.minProfit) || c.minProfit<0 || typeof c.quoteSearch!=='boolean' || (c.quoteSearch && (c.strategy!=='over_under' || c.minProfit<=0)) || typeof c.guard!=='boolean') return false;
    return !demoUsdMinimumError(c,c.currency,true);
}
function readDemoAutoStart(){
  try{const c=JSON.parse(sessionStorage.getItem(DEMO_AUTO_KEY)||'null'); return validDemoAutoStart(c)?c:null;}catch(e){return null;}
}
function renderDemoAutoStart(){
  const el=$('autoStartStatus'); if(!el) return;
  const c=readDemoAutoStart();
  el.textContent=_autoStartBlocked?'Automatic demo start blocked; close this tab or clear site data.':c?`Armed for one demo session: ${c.strategy} on ${c.symbol}, no trade cap — it stops after ${streakStopWords(Math.min(AUTO_MAX_CONSECUTIVE_LOSSES,Number(c.risk?.maxLossStreak)||AUTO_MAX_CONSECUTIVE_LOSSES))}. Expires ${new Date(c.expiresAt).toLocaleTimeString()}.`:'Not armed.';
}
function refreshArmedDemoStatus(){
  const el=$('autoStartStatus'); if(!el) return;
  if(_autoStartBlocked){el.textContent='Automatic start blocked; could not clear consent. Close this tab or clear site data.'; return;}
  const c=readDemoAutoStart();
  if(!c){ if(el.textContent.startsWith('Armed')) el.textContent='Not armed: consent expired or is unavailable.'; return; }
  let reason;
  if(!S.connected || !S.isDemo || !S.ws || S.ws.readyState!==1) reason='waiting for a connected demo account';
  else if(S.accountId!==c.accountId || S.currency!==c.currency) reason='waiting for the originally authorized account and currency';
  else if(S.manualOrder || S.uncertainOrder || (S.accountContracts||[]).some(x=>x.accountId===c.accountId && x.status==='OPEN')) reason='waiting for pending or locally tracked open contracts; verify in Deriv';
  else if(!S.activeMarkets?.includes(c.symbol)) reason='waiting for market availability';
  else if(S.precisionKnown[c.symbol]===undefined) reason='waiting for verified tick precision';
  else if(!marketHasRecentTick(c.symbol)) reason='waiting for a recent tick';
  else if((S.ticks[c.symbol]||[]).length<50) reason=`collecting verified ticks (${(S.ticks[c.symbol]||[]).length}/50)`;
  else reason='waiting for the next tick and risk checks';
  el.textContent=`Armed: ${reason}. Expires ${new Date(c.expiresAt).toLocaleTimeString()}.`;
}
function disarmDemoAutoStart(notify=true){
  if(notify) autoIntentRevision++; // Explicit cancellation invalidates pending confirmation dialogs.
  try{sessionStorage.removeItem(DEMO_AUTO_KEY); if(sessionStorage.getItem(DEMO_AUTO_KEY)!==null) throw Error('not removed');}
  catch(e){ _autoStartBlocked=true; if(notify) toast('Could not cancel auto-start. Close this tab or clear its site data.'); return false; }
  renderDemoAutoStart(); if(notify) toast('Automatic demo start cancelled.'); return true;
}
function demoAutoStartSettingsError(c,direct=false){
  if(!c.strategy || !Object.hasOwn(STRATEGIES,c.strategy) || (!direct && ['custom','multi_market'].includes(c.strategy))) return 'Choose a supported demo strategy (not Custom Builder or Multi-Market for auto-start).';
  if(!c.symbol || !/^[A-Za-z0-9_.-]{1,64}$/.test(c.symbol)) return 'Choose a valid market.';
  if(!Number.isFinite(c.stake) || c.stake<=0) return 'Enter a base stake greater than zero.';
  if(!Number.isFinite(c.tp) || c.tp<=0) return 'Enter a Take Profit greater than zero.';
  if(!Number.isFinite(c.sl) || c.sl<=0) return 'Enter a Stop Loss greater than zero.';
  if(!Number.isFinite(c.conf) || c.conf<0 || c.conf>100) return 'Set Minimum strategy score between 0 and 100.';
  if(!Number.isFinite(c.minProfit) || c.minProfit<0) return 'Set Minimum quoted profit to zero or greater.';
  if(!Number.isInteger(c.edgeMargin) || c.edgeMargin<0 || c.edgeMargin>20) return 'Set the edge margin to a whole number from 0 to 20.';
  if(!['none','dalembert','ai','martingale','fibonacci','oscar','paroli',...(direct?['kelly']:[])].includes(c.recovery)) return 'Choose a supported recovery mode.';
  if(c.quoteSearch && c.strategy!=='over_under') return 'Quote search is only supported for Over/Under Sniper.';
  if(c.quoteSearch && c.minProfit<=0) return 'Quote search requires a minimum quoted profit greater than zero.';
  return null;
}
function reportDemoAutoStartError(message){
  const status=$('autoStartStatus'); if(status) status.textContent='Not armed: '+message;
  toast(message);
}
function sameBotRisk(a,b){
  return validRiskSettings(a) && validRiskSettings(b) && ['dailyLoss','maxStakePct','maxLossStreak','timer'].every(key=>a[key]===b[key]);
}
function armDemoAutoStart(){
  if(autoIntentInProgress) return toast('An automation confirmation is already in progress.');
  autoIntentInProgress=true; const revision=autoIntentRevision;
  try{return armDemoAutoStartAttempt(revision);}finally{autoIntentInProgress=false;}
}
function armDemoAutoStartAttempt(revision){
  if(!ensureRiskSettingsCurrent()) return reportDemoAutoStartError('Risk settings changed or could not be verified; review and save valid limits before arming.');
  if($('autoScanTrade')?.checked) return reportDemoAutoStartError('Scanning every market needs a manually confirmed session; untick "Scan every market" to arm single-market auto-start.');
  if(_autoStartBlocked){ if($('autoStartStatus')) $('autoStartStatus').textContent='Automatic start blocked; close this tab or clear site data.'; return toast('Automatic demo start is blocked; close this tab or clear site data.'); }
  if(readDemoAutoStart()){ refreshArmedDemoStatus(); return toast('Already armed. Cancel the existing consent before changing settings.'); }
  if(S.monitor.running) return reportDemoAutoStartError('Stop the read-only monitor before arming demo automation.');
  if(!S.connected || !S.isDemo || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || !S.accountId) return reportDemoAutoStartError('Connect a demo account before arming auto-start.');
  if(S.auto.running || S.manualOrder || S.uncertainOrder || (S.accountContracts||[]).some(c=>c.accountId===S.accountId && c.status==='OPEN')) return reportDemoAutoStartError('Stop the bot and resolve pending or locally tracked open orders first.');
  const c={version:17,edgeMargin:edgeMarginPoints($('autoEdgeMargin')?.value),risk:{dailyLoss:S.risk.dailyLoss,maxStakePct:S.risk.maxStakePct,maxLossStreak:S.risk.maxLossStreak,timer:S.risk.timer},accountId:S.accountId,currency:S.currency,expiresAt:Date.now()+8*3600000,strategy:$('autoStrategy').value,symbol:$('autoSymbol').value,stake:Number($('autoStake').value),tp:Number($('autoTP').value),sl:Number($('autoSL').value),conf:Number($('autoConf').value),minProfit:Number($('autoMinProfit').value),recovery:$('autoRecovery').value,quoteSearch:!!$('autoQuoteSearch').checked,guard:!!$('autoGuard').checked};
  if(c.strategy==='unified' && S.builderBlocks.length) return reportDemoAutoStartError('A configured custom flow requires a manually confirmed session.');
  const settingsError=demoAutoStartSettingsError(c);
  if(settingsError) return reportDemoAutoStartError(settingsError);
  const minimumError=demoUsdMinimumError(c,S.currency,true); if(minimumError) return reportDemoAutoStartError(minimumError);
  if(!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(c.symbol)) return reportDemoAutoStartError('Wait for the selected Deriv market to become available.');
  if(!validRiskSettings(S.risk)) return reportDemoAutoStartError('Save valid Risk Manager settings before arming.');
  if(!Number.isFinite(S.balance) || c.stake>S.balance) return reportDemoAutoStartError('Base stake exceeds the available account balance.');
  if(c.stake>S.balance*S.risk.maxStakePct/100) return reportDemoAutoStartError('Base stake exceeds the maximum stake percentage in Risk Manager.');
  if(c.stake>c.sl) return reportDemoAutoStartError('Stop Loss must be at least as large as the base stake.');
  if(c.stake>S.risk.dailyLoss) return reportDemoAutoStartError('Base stake exceeds the Risk Manager loss limit.');
  if(!validDemoAutoStart(c)) return reportDemoAutoStartError('Could not validate the demo account or auto-start authorization.');
  const account=S.accountId, ws=S.ws, riskAtConfirm=JSON.stringify(S.risk);
  if(!window.confirm(`ARM ONE AUTOMATIC DEMO SESSION?${recoveryWaitNote(c.minProfit)}${c.minProfit<DEMO_RECOVERY_WIN_PROFIT?`\nReduced DEMO profit minimum: a $1.00 loss at $${Number(c.minProfit).toFixed(2)} per win needs about ${Math.ceil(DEMO_MIN_USD_STAKE/Math.max(Number(c.minProfit),0.01))} wins to recover, ignoring adjustments. $${DEMO_RECOVERY_WIN_PROFIT.toFixed(2)} per win is ${DEMO_RECOVERY_WINS} wins.`:''}\n${c.strategy} on ${c.symbol}; stake ${c.stake} ${c.currency}; no trade cap; take profit ${c.tp}; maximum session loss ${c.sl}; stop after ${consecutiveLossLimit()} consecutive settled loss${consecutiveLossLimit()===1?'':'es'}${consecutiveLossLimit()<AUTO_MAX_CONSECUTIVE_LOSSES?' (Risk Manager is stricter than two)':''}; score ${c.conf}%; recovery ${c.recovery}; minimum quoted win profit ${c.minProfit}; quote search ${c.quoteSearch?'up to 18 quotes':'off'}; drawdown guard ${c.guard?'on':'off'}.${edgeMarginConsentNote({...c,currency:c.currency},true)}${edgeMarginBleedNote({...c,currency:c.currency})}${edgeGateArithmeticNote({...c,currency:c.currency})}\nRisk settings: session loss ${c.risk.dailyLoss}, max stake ${c.risk.maxStakePct}% of balance, max loss streak ${c.risk.maxLossStreak}, timer ${c.risk.timer} minutes.\n\n${rejectedDemoDurations.filter(x=>x.ws===S.ws && x.accountId===S.accountId && x.currency===S.currency).length?'Exact contracts previously rejected, not listed, outside reported ranges or unverified will be skipped for this connection, and a tick contract type Deriv does not list on a market is skipped there at every barrier until reconnect.\n':''}${c.strategy==='unified'?'Unified pauses below-minimum exact quotes for 30, 60 or 120 seconds after repeated low quotes; for Differs, the pause covers all barriers on that market, duration and stake. After a duration rejection, the same market/type/duration pauses across barriers. Other markets and types remain eligible; different barriers may have different payouts. Improved quotes may be missed during a pause. Quotes can change. Unified requires at least two groups to agree on exact terms. When the quote for that agreed contract pays less than your minimum, the session may also quote other barriers on the same market whose payout can meet it — each with its own fresh quote and the same price gate, and never one approved by the price of another contract. Opposite directions or different barriers/durations in the same contract family block that family; unrelated single-group signals do not. Multiple qualifying contracts wait. Conditional fifth-tick methods use overlapping observations from the same feed, including samples conditioned on the last price movement; they are not independent evidence or a forecast. Custom builder and simulator-only multi-market are excluded. Agreement is not a prediction.\n':''}A fully echoed InvalidBarrier quote rejection skips that exact contract until reconnect; other validation errors stop the bot.\n${hasBuyLock()?'':'Cross-tab coordination is unavailable in this browser; avoid other tabs.\n'}This tab may start and buy automatically when data is ready, including after a refresh. Consent expires in 8 hours and is used once. Closing, duplicating, or restoring tabs may affect tab storage; copies may start separate sessions. Limits are local and cannot guarantee protection. Continue?`)) return;
  if(revision!==autoIntentRevision || !S.connected || !S.isDemo || S.feed!=='deriv' || S.accountId!==account || S.currency!==c.currency || S.ws!==ws || ws.readyState!==1 || S.auto.running || S.monitor.running || S.manualOrder || S.uncertainOrder || (S.accountContracts||[]).some(x=>x.accountId===account && x.status==='OPEN') || !S.activeMarkets?.includes(c.symbol) || JSON.stringify(S.risk)!==riskAtConfirm || !Number.isFinite(S.balance) || c.stake>S.balance || c.stake>S.balance*S.risk.maxStakePct/100 || readDemoAutoStart()) return reportDemoAutoStartError('Session, account, market or risk settings changed; auto-start not armed.');
  try{sessionStorage.setItem(DEMO_AUTO_KEY,JSON.stringify(c)); if(!readDemoAutoStart()) throw Error('not saved');}
  catch(e){return reportDemoAutoStartError('Could not save auto-start consent.');}
  renderDemoAutoStart(); prepareDemoAutoStartMarket(); refreshArmedDemoStatus(); toast('One automatic demo session armed; waiting for verified ticks.');
}
function prepareDemoAutoStartMarket(){
  const c=readDemoAutoStart();
  if(c && S.connected && S.isDemo && S.accountId===c.accountId && S.currency===c.currency && Array.isArray(S.activeMarkets) && S.activeMarkets.includes(c.symbol)) subscribeLiveSymbol(c.symbol);
}
function maybeStartArmedDemo(sym){
  if(!ensureRiskSettingsCurrent()) return;
  const c=readDemoAutoStart();
  if(_autoStartBlocked || !c || sym!==c.symbol || !S.connected || !S.isDemo || S.feed!=='deriv' || S.accountId!==c.accountId || S.currency!==c.currency || !S.ws || S.ws.readyState!==1 || S.auto.running || S.manualOrder || S.uncertainOrder || (S.accountContracts||[]).some(x=>x.accountId===c.accountId && x.status==='OPEN') || !S.activeMarkets?.includes(sym) || S.precisionKnown[sym]===undefined || (S.ticks[sym]||[]).length<50 || !marketHasRecentTick(sym)) return;
  if(!sameBotRisk(c.risk,S.risk) || !Number.isFinite(S.balance) || c.stake>S.balance || c.stake>S.balance*S.risk.maxStakePct/100 || c.stake>c.sl || c.stake>S.risk.dailyLoss){ if(!disarmDemoAutoStart(false)){ if($('autoStartStatus')) $('autoStartStatus').textContent='Automatic start blocked; could not clear consent. Close this tab or clear site data.'; return; } reportDemoAutoStartError('Account or risk limits changed; automatic start cancelled.'); logConn('Automatic demo start cancelled: account or risk limits changed.'); return; }
  // Consume before starting; a reload, storage failure or disconnect cannot restart it.
  if(!disarmDemoAutoStart(false)){ if($('autoStartStatus')) $('autoStartStatus').textContent='Automatic start blocked; could not clear consent. Close this tab or clear site data.'; logConn('Automatic demo start blocked: tab storage unavailable.'); return; }
  for(const [id,value] of Object.entries({autoStrategy:c.strategy,autoSymbol:c.symbol,autoStake:c.stake,autoTP:c.tp,autoSL:c.sl,autoConf:c.conf,autoMinProfit:c.minProfit,autoRecovery:c.recovery,autoEdgeMargin:c.edgeMargin})) $(id).value=String(value);
  $('autoQuoteSearch').checked=c.quoteSearch; $('autoGuard').checked=c.guard;
  startAutoTrader(DEMO_AUTO_PERMIT);
  if(S.auto.running) autoLog('Automatically started the one authorized demo session.','warn');
}
// A minimum quoted profit is an absolute amount, so on a small stake it can ask
// for most of the stake back and quietly disqualify every contract. State the
// share whenever the minimum is a quarter of the stake or more.
function autoMinimumShareNote(c){
  const stake=Number(c?.stake), minimum=Number(c?.minProfit), currency=c?.currency||S.currency;
  if(!Number.isFinite(stake) || !Number.isFinite(minimum) || stake<=0 || minimum<=0) return '';
  const share=minimum/stake*100;
  if(share<25) return '';
  return `\nMinimum quoted profit ${currency} ${fmtAccountAmount(minimum)} is ${fmtPercent(share)}% of the ${currency} ${fmtAccountAmount(stake)} stake, so only a quote paying at least that share of the stake qualifies; cheaper contracts are skipped without an order.`;
}
// Fixed-odds digital contracts pay roughly the inverse of their win chance, so a
// score filter and a profit floor can pull in opposite directions: a contract
// observed winning 70% of the time pays about 1.40 at a 1.00 stake, well under a
// 0.50 minimum. Say so before the session starts, instead of letting it skip
// every quote and look broken.
function autoPayoutFeasibilityNote(c,currency){
  const stake=Number(c?.stake), minimum=Number(c?.minProfit), conf=Number(c?.conf);
  if(!Number.isFinite(stake)||!Number.isFinite(minimum)||!Number.isFinite(conf)||stake<=0||minimum<=0||conf<=0||conf>100) return '';
  // A quote must pay minimum/stake of the stake. Higher hit rates pay less, so a
  // filter above roughly stake/(stake+minimum) — less a small house edge — asks
  // for quotes that cannot clear the minimum.
  const highestUsefulRate=100*stake/(stake+minimum)*0.98;
  if(conf<highestUsefulRate) return '';
  const head=`\nScore filter vs profit floor: a ${fmtPercent(conf)}% minimum score only accepts contracts observed winning at least ${fmtPercent(conf)}% of the time, and such contracts typically pay far less than the ${fmtPercent(minimum/stake*100)}% of the ${currency} ${fmtAccountAmount(stake)} stake your ${currency} ${fmtAccountAmount(minimum)} minimum needs — above about ${fmtPercent(Math.floor(highestUsefulRate))}% win rate the payout usually cannot reach it. Expect many quotes to be skipped for a low payout.`;
  // On a Real account one of those levers does not exist: the 0.50 floor cannot be
  // lowered, and Even/Odd pays about 1.09, which cannot clear 0.50 on a 1.00 stake.
  // Naming an impossible lever is the same defect as promising a cap the server does
  // not apply — so the Real sentence names what can actually pay it (audit 151).
  if(S.isDemo!==true){
    const floor=REAL_MIN_USD_WIN_PROFIT;
    const floorText=minimum>floor+1e-9
      ? `A Real account's profit floor is ${currency} ${fmtAccountAmount(floor)}, so the minimum can come down at most that far`
      : `A Real account's profit floor is ${currency} ${fmtAccountAmount(floor)} and cannot be set lower`;
    return `${head} ${floorText}; the other levers are a lower score filter, or a contract that pays at least ${currency} ${fmtAccountAmount(stake+minimum)} on a ${currency} ${fmtAccountAmount(stake)} stake. A Rise/Fall quote near 1.95 can pay that, and so can a high-payout digit barrier such as Differs; Even/Odd at about 1.09 cannot. This is arithmetic on typical payouts, not a forecast.`;
  }
  return `${head} A lower score filter, a lower minimum or an Even/Odd-style contract keeps them eligible. This is arithmetic on typical payouts, not a forecast.`;
}
// A margin buys trades at a stated price per trade; the session's own limits are
// what that price actually spends. State both, so a stop loss that is smaller
// than the bleed the margin authorises is visible before the session starts.
function edgeMarginBleedNote(c,currency){
  const n=Number(c?.edgeMargin), stake=Number(c?.stake), minimum=Number(c?.minProfit);
  const sl=Number(c?.sl);
  if(!Number.isInteger(n) || n<=0 || !Number.isFinite(stake) || stake<=0 || !Number.isFinite(minimum) || minimum<0) return '';
  const cur=typeof c?.currency==='string'&&c.currency?c.currency:(typeof currency==='string'&&currency?currency:'USD');
  const payout=stake+minimum, per=n/100*payout;
  if(!(per>0)) return '';
  const limits=Number.isFinite(sl)&&sl>0
    ?` At about ${cur} ${fmtCents(per)} per settled trade your ${cur} ${fmtAccountAmount(sl)} session stop loss is reached after roughly ${countedNoun(Math.max(1,Math.ceil(sl/per)).toLocaleString(),'settled loss','settled losses')} at that rate, and ${streakStopWords(consecutiveLossLimit())} stop the session; there is no trade cap.`
    :` ${streakStopWords(consecutiveLossLimit()).replace(/^./,c=>c.toUpperCase())} stop the session; there is no trade cap.`;
  return `\nExpected bleed: at ${countedNoun(n,'point','points')} below break-even the margin gives up about ${cur} ${fmtCents(per)} per settled trade on a ${cur} ${fmtAccountAmount(payout)} payout, on average.${limits} Only a smaller margin, a smaller stake or fewer trades moves that number; the evidence decides whether any trade beats it.`;
}
// The price gate compares the 95% lower bound of the held ticks with the win
// rate a quote implies. That is arithmetic the user can be shown before a
// session, and until now nobody was: two sessions of thousands of checks and
// twenty quotes each ended without an order, and the confirmation had said
// nothing about how many of a window's ticks the gate actually asks for.
function edgeGateArithmeticNote(c,currency){
  const cur=typeof c?.currency==='string'&&c.currency?c.currency:(typeof currency==='string'&&currency?currency:'USD');
  const stake=Number(c?.stake), minimum=Number(c?.minProfit);
  if(!Number.isFinite(stake) || stake<=0 || !Number.isFinite(minimum) || minimum<0) return '';
  const payout=stake+minimum;
  if(!(payout>0)) return '';
  const breakEven=stake/payout;
  const margin=Math.max(0,Math.min(20,Number(c.edgeMargin)||0));
  const markets=c.scanTrade?(Array.isArray(c.scanSymbols)&&c.scanSymbols.length?c.scanSymbols.length:(Array.isArray(S.auto?.scanSymbols)&&S.auto.scanSymbols.length?S.auto.scanSymbols.length:14)):1;
  let z;
  try{ z=evidenceZ(Math.max(1,autoHypothesisCount(c.strategy||'over_under')*markets)); }catch(e){ return ''; }
  // Smallest count of winning ticks out of 100 whose lower bound clears the bar.
  const required=m=>{
    const bar=breakEven-m/100;
    for(let hits=1;hits<=100;hits++) if(wilsonLowerBound(hits,100,z)>bar) return hits;
    return null;
  };
  const now=required(margin);
  if(now!==null && now<80) return '';
  const maxMargin=required(20);
  const countText=n=>n===null?'more than 100 of 100':n>=100?'all 100 of 100':`${n} of 100`;
  const nowText=countText(now);
  const maxText=maxMargin===null?'still more than 100 of 100 at the 20-point margin':`${countText(maxMargin)} at the 20-point margin`;
  const why=`\nEvidence gate: a quote that clears your minimum pays about ${cur} ${fmtAccountAmount(payout)} on a ${cur} ${fmtAccountAmount(stake)} stake, a break-even win rate of ${fmtPercent(breakEven*100)}%. The gate asks the 95% lower bound of the held ticks to beat that${margin>0?` less your ${margin}-point margin`:''}; on 100 ticks that is ${nowText}, and ${maxText}. A quote that pays more per stake needs fewer winning ticks, and more held ticks raise the bound for the same observed rate. This is arithmetic on the gate, not a forecast.`;
  return why;
}
// Recovery modes raise the stake after a loss, but the server's per-order cap
// does not move. If the next step would exceed it, the session stops after a
// loss instead of escalating; say so before consent.
function autoRecoveryCapNote(c,currency){
  if(!c || !['dalembert','ai','martingale','fibonacci','oscar','paroli'].includes(c.recovery)) return '';
  const budget=oauthBudgetOrders(c.stake);
  if(!budget) return '';
  const max=Number(budget.risk.maxOrderStake), stake=Number(budget.stake);
  if(!Number.isFinite(max) || !Number.isFinite(stake) || stake<=0) return '';
  // Twice the stake is an upper bound for the first recovery step, so use it.
  if(2*stake<=max+amountTolerance(2*stake,max)) return '';
  return `\nRecovery vs the server cap: your recovery setting raises the stake after a loss, but the next step (up to twice the ${currency} ${fmtAccountAmount(stake)} stake) would be above the server's ${budget.risk.currency} ${fmtAccountAmount(max)} per-order limit. That order cannot be routed, so the bot stops after a loss instead of escalating; a fixed stake matches this cap.`;
}
// A plain-text recap of the last session, built only from values this tab
// observed. It exists so a session can be explained without reading the log,
// and it never contains broker text.
// A session timestamp is null until the session ends, and null must not go
// through Number(): Number(null) is 0, which is finite, so a running session
// reported "ended: 12/31/1969, 4:00:00 PM" (the epoch in a western timezone) on
// the same report that said "Stop reason: still running". Only a real number is
// a time; a missing one is reported as unknown.
function sessionTime(value){
  return typeof value==='number'&&Number.isFinite(value)?value:Number.NaN;
}
// A session can stop while a purchase from it is still unconfirmed in Deriv or a
// contract it opened is still running. The stop line has always said so; the report
// did not, so a report copied for someone else could read as final while exposure
// was live.
function autoSessionOutstanding(){
  // A broker purchase request only exists in an account session, and only this
  // session's request is this session's exposure; a simulator order never reaches
  // Deriv, so it is not reported as one waiting there.
  const pending=!!(S.auto.mode==='account' && S.manualOrder && S.manualOrder.kind==='auto' && S.manualOrder.phase==='buy' && S.manualOrder.botSessionId===S.auto.sessionId);
  const open=(Array.isArray(S.accountContracts)?S.accountContracts:[]).filter(contract=>contract && contract.botSessionId && contract.botSessionId===S.auto.sessionId && contract.status==='OPEN');
  return {pending,open};
}
function sessionReportText(){
  if(!S.auto.sessionId) return '';
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  const lines=['Auto-Trader session report'];
  const started=sessionTime(S.auto.startedAt), ended=sessionTime(S.auto.endedAt);
  const stamp=value=>Number.isFinite(value)?new Date(value).toLocaleString():'—';
  const elapsed=Number.isFinite(ended)&&Number.isFinite(started)&&ended>=started?` (${Math.max(0,Math.round((ended-started)/1000))} s)`:'';
  lines.push(`Started: ${stamp(started)} · ended: ${stamp(ended)}${elapsed}`);
  // Which build produced this report: a pasted report that cannot name its own
  // commit leaves the reader guessing which version of the page measured it.
  lines.push(`Page build: ${buildStampText()}`);
  lines.push(`Script: ${scriptFingerprint()||'no fingerprint (this page was not built, so the running file cannot be named)'}`);
  { const mix=scriptMixWarning(); if(mix) lines.push(`Upload: ${mix}.`); }
  if(S.auto.mode==='account') lines.push(`Account: ${S.auto.accountId||'—'} · ${S.auto.confirmedReal?'REAL money':'Demo'} · ${S.auto.currency||'—'}`);
  lines.push(`Strategy: ${STRATEGIES[S.auto.strategy]||S.auto.strategy||'—'} · ${S.auto.scanTrade?`markets: ${(S.auto.scanSymbols||[]).join(', ')||'—'}`:`market: ${S.auto.symbol||'—'}`}`);
  // The stake and the minimum are money, like every other figure here; a report
  // copied out of the app read "Stake: 1.00" with no unit at all.
  const currency=S.auto.currency||'USD';
  lines.push(`Edge margin: ${Number(S.auto.edgeMargin)>0?`${countedNoun(Number(S.auto.edgeMargin),'point','points')} below break-even accepted, a declared loss rate of ${fmtPercent(Number(S.auto.edgeMargin))}% of the payout per trade`:'none (a quote must beat its own break-even)'}`);
  lines.push(`Stake: ${currency} ${fmtAccountAmount(S.auto.stake)} · minimum quoted profit: ${currency} ${fmtAccountAmount(S.auto.minProfit)} · score filter: ${fmtPercent(Number(S.auto.conf))}% · recovery: ${S.auto.recovery||'none'}`);
  // The gate judges a window of ticks, and the report named every setting but
  // that one, so a copied report could not be checked against the arithmetic.
  {
    const window=evidenceSampleSize();
    const plan=priceGateMarginNeeded();
    const held=Object.values(S.auto.scanEvaluations||{}).map(row=>Number(row&&row.sample)).filter(n=>Number.isFinite(n)&&n>=5);
    const spread=held.length?`this session judged ${Math.min(...held)} to ${countedNoun(Math.max(...held),'tick','ticks')} per market`:'no market evaluated yet';
    // "A 20-point margin clears it on this window" sat two lines under "Edge margin:
    // 11 point(s)" and read as a contradiction: the 20 is what a quote priced at the
    // minimum's own break-even would need, while the gate measures each quote against
    // its own break-even — the 0.39/0.40 payouts this session bought broke even at
    // 71.4-71.9%, well inside 11 points (audit 178). Name the price the number is for.
    const beNote=plan&&plan.overCap
      ?`; the cap needs a window of about ${countedNoun(plan.sampleFor20||'more than 2000','tick','ticks')} at this rate`
      :plan?`; a quote priced at the ${fmtPercent(plan.breakEven)}% break-even this ${currency} ${fmtAccountAmount(S.auto.minProfit)} minimum implies needs a ${Math.min(20,plan.needed)}-point margin on this window, and each quote's own break-even is what the gate measures it against (this session set ${countedNoun(plan.have,'point','points')})`
      :'';
    lines.push(`Evidence window: ${countedNoun(window,'tick','ticks')} is what the gate compares, the middle of the samples this session held (${spread})${beNote}.`);
  }
  lines.push(`Stop reason: ${S.auto.stopReason||(Number.isFinite(ended)?'not recorded (the session ended without a reason)':'still running')}`);
  lines.push(`Trades opened: ${Number(S.auto.trades)||0} · won: ${Number(S.auto.wins)||0} · lost: ${Number(S.auto.losses)||0} · session P/L: ${signedPnl(Number(S.auto.pnl)||0,currency)}`);
  // The figures above are this tab's settled records only. Anything still live is
  // named, so the report cannot be read as a final account state.
  const outstanding=autoSessionOutstanding();
  if(outstanding.pending) lines.push('A purchase request from this session was sent but not confirmed; check Deriv before assuming no trade.');
  if(outstanding.open.length) lines.push(`Open contract${outstanding.open.length===1?'':'s'} from this session may still settle: ${outstanding.open.map(contract=>String(contract.id)).join(', ')}. Session P/L excludes ${outstanding.open.length===1?'it':'them'}.`);
  // A reset zeroes the counters but not the session, its start time or the settled
  // records that stay in the local list. Without this the report claims a session
  // that opened no trades while the panel beside it lists one.
  const resetAt=sessionTime(S.auto.statsResetAt);
  if(Number.isFinite(resetAt) && (!Number.isFinite(started) || resetAt>=started)) lines.push(`Counters were reset at ${stamp(resetAt)} (browser time). Trades settled before the reset are not counted above; the session's local records and Deriv still list them.`);
  if(m){
    const best=Number.isFinite(m.bestBelowProfit)&&m.bestBelowProfit>=0?` (best ${S.auto.currency} ${fmtApproxAmount(m.bestBelowProfit)}${m.bestBelowTerms?' for '+m.bestBelowTerms:''})`:'';
    const priced=Number.isSafeInteger(m.noEdge)&&m.noEdge>0?` · refused on price: ${m.noEdge} (closest ${m.bestEdgeTerms||'not recorded'}, ${fmtPercent(Number(m.bestEdgeHave)||0)}% supported against ${fmtPercent(Number(m.bestEdgeNeed)||0)}% needed${Number(m.bestEdgeMargin)>0?`, after the ${Number(m.bestEdgeMargin)}-point margin`:''})`:'';
    const evidential=Number.isSafeInteger(m.evidence)&&m.evidence>0?` · refused on evidence: ${m.evidence} (closest ${m.bestEvidenceTerms||'not recorded'}, ${fmtPercent(Number(m.bestEvidenceHave)||0)}% supported against your ${fmtPercent(Number(m.bestEvidenceNeed)||0)}% bar on ${countedNoun(Number(m.bestEvidenceTests)||0,'check','checks')})`:'';
    const agreeing=Number.isSafeInteger(m.agreement)&&m.agreement>0?` · refused on agreement: ${m.agreement} (closest ${m.bestAgreementTerms||'not recorded'}, ${Number(m.bestAgreementGroups)||0} of ${Number(m.bestAgreementRequired)||0} groups${m.bestAgreementOther?`; next nearest ${m.bestAgreementOther}, ${Number(m.bestAgreementOtherSame)>0?'same family':'another family'}`:''}${(Number(m.agreementSame)||0)+(Number(m.agreementOther)||0)>0?`; ${Number(m.agreementSame)||0} of them had their second group on the same family, ${Number(m.agreementOther)||0} on another`:''})`:'';
    // A contract check that stops after the duration check never reaches a quote, so
    // it belongs in the tally: without it the report's own figures (quote requests
    // plus contract unavailable) did not add up to the contract checks the panel
    // showed beside them (audit 175).
    const refusedAfter=Number.isSafeInteger(m.offeringsChanged)&&m.offeringsChanged>0?` · refused after the duration check: ${m.offeringsChanged}`:'';
    lines.push(`Strategy checks: ${m.evaluations} · quote requests: ${m.requests} · below minimum: ${m.below}${best}${priced}${evidential}${agreeing}${refusedAfter} · contract unavailable: ${m.unavailable}`);
    // A report that ends with a wall of refusals should say whether the session's
    // own settings could ever be satisfied.
    const floorVerdict=quoteFloorVerdict()||scoreFilterFloorConflict();
    if(floorVerdict) lines.push(floorVerdict);
  }
  if(S.oauthServerBuild) lines.push(`Server build: ${S.oauthServerBuild}`);
  const budget=oauthBudgetOrders(S.auto.curStake);
  if(budget && budget.unlimited===true)
    lines.push(`Server budget: no daily gross-buy cap · per-order limit ${budget.risk.currency} ${fmtAccountAmount(budget.risk.maxOrderStake)} · ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyUsed)} routed today`);
  else if(budget)
    lines.push(`Server budget today (UTC): ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyRemaining)} of ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyLossCap)} left · per-order limit ${budget.risk.currency} ${fmtAccountAmount(budget.risk.maxOrderStake)}`);
  return lines.join('\n');
}
function renderSessionReport(){
  const out=$('autoSessionReport'); if(!out) return;
  const text=sessionReportText();
  out.textContent=text;
  const button=$('autoSessionReportCopy'); if(button) button.hidden=!text;
}
function copySessionReport(){
  const text=sessionReportText();
  if(!text) return toast('No session report yet.');
  const done=()=>toast('Session report copied.');
  const fallback=()=>toast('Copying is unavailable here; the report is shown under Scan activity and can be selected by hand.');
  try{
    const clipboard=globalThis.navigator?.clipboard;
    if(clipboard && typeof clipboard.writeText==='function'){
      const result=clipboard.writeText(text);
      if(result && typeof result.then==='function'){ result.then(done,fallback); return; }
      return done();
    }
  }catch(e){ /* fall through to the visible report */ }
  fallback();
}
// A coherent starting configuration for the connected account, offered as one
// explicit choice: the shipped defaults (70% filter, recovery, a take profit
// larger than a small balance) cannot work at a 1.00 stake on a small account.
// Nothing is written until the user confirms, and the numbers are shown first.
function autoFitSettings(){
  if(S.auto.running) return {error:'Stop the Auto-Trader before changing its settings.'};
  if(!S.connected || !S.accountId) return {error:'Connect an account first.'};
  if(!Number.isFinite(S.balance) || S.balance<DEMO_MIN_USD_STAKE) return {error:'The last received balance is below USD 1.00, so no USD 1.00 stake is possible.'};
  if(S.currency!=='USD') return {error:'The Auto-Trader requires a USD account.'};
  const risk=validOAuthRisk(S.oauthRisk)?S.oauthRisk:null;
  const perOrder=risk?Number(risk.maxOrderStake):Infinity;
  if(Number.isFinite(perOrder) && perOrder<DEMO_MIN_USD_STAKE) return {error:'The server allows less than USD 1.00 per order, so no bot stake is possible.'};
  const stake=DEMO_MIN_USD_STAKE;
  const minimum=S.isDemo?DEMO_RECOVERY_WIN_PROFIT:REAL_MIN_USD_WIN_PROFIT;
  if(S.balance<stake) return {error:'The last received balance is below USD 1.00.'};
  // Keep the score filter inside what a quote can pay at this stake and floor.
  const highestUsefulRate=100*stake/(stake+minimum)*0.98;
  const conf=Math.max(50,Math.min(90,Math.floor(highestUsefulRate)-5));
  const budget=oauthBudgetOrders(stake);
  const round2=value=>Math.round(value*100)/100;
  const tp=Math.max(0.1,round2(S.balance*0.1));
  const sl=Math.min(round2(S.balance),Math.max(stake,round2(S.balance*0.2)));
  const current={stake:Number($('autoStake')?.value),minProfit:Number($('autoMinProfit')?.value),conf:Number($('autoConf')?.value),recovery:$('autoRecovery')?.value,tp:Number($('autoTP')?.value),sl:Number($('autoSL')?.value)};
  const proposed={stake,minProfit:minimum,conf,recovery:'none',tp,sl};
  return {proposed,current,risk,budget};
}
// The button that sets the settings, and the sentence that explains when it
// cannot: a window too small for any combination is a wait, not a dead end.
function renderAutoFixOffer(){
  const button=$('autoFixSettings'), note=$('autoFixNote');
  if(!button && !note) return;
  let plan=null;
  try{ plan=feasibleTradingSettings(); }catch(e){ plan=null; }
  const show=!!plan && !plan.none && !S.auto.running;
  if(button) button.hidden=!show;
  if(note) note.textContent=!plan||S.auto.running?'':plan.none
    ?`Not enough ticks yet: ${plan.sample} held, about ${plan.sampleFor20||'more than 2000'} needed at the ${fmtPercent(plan.conf)}% rate this payout implies. This line updates with the feed; the button appears when the count reaches it.`
    :'';
  const row=$('autoFixRow');
  if(row) row.hidden=!(show || (note && note.textContent));
}
// Item 129. Every item before this one ended by telling the user which number to
// type. The arithmetic is in the app; this turns it into the setting itself: search
// the small space of (minimum, score filter, margin) and return the combination a
// qualifying quote could actually pass on the window this session holds. Nothing is
// written without the confirmation that follows.
// The margin the price gate actually needs, measured from the contracts the held
// ticks already support. Both gates are statements about the same measured rate: a
// quote must clear the score filter (the contract's 95% floor) before it is asked
// for, and it must beat break-even minus the margin after it is priced. The old
// search assumed a qualifying quote would win at the filter's rate, which neither
// gate does, so on an 89%-win DIGITDIFF market it recommended a 91% filter nothing
// could pass and a margin sized for a rate that never existed. This is the same
// arithmetic the buy path runs, done once, on the numbers the scan recorded.
// The rate the ticks behind a recorded bound actually won. The stored bound belongs
// to the sample it was measured on, so a plan for this session's window needs the
// rate, not that bound: the same rate certifies 88.2% on 1,392 ticks and 79.3% on
// 239, and the price gate will judge the window the tab holds (audit 145).
function storedObservedRate(tests){
  const stored=readQuoteEvidence();
  if(!stored || !quoteEvidenceMatches(stored)) return null;
  for(const value of [stored.bestEdgeRate,stored.bestEvidenceRate]){
    const v=Number(value);
    if(Number.isFinite(v) && v>0 && v<100) return v;
  }
  const bound=Number(stored.bestLower), sample=Number(stored.bestLowerSample);
  if(!(bound>0) || !(bound<100) || !(sample>0)) return null;
  // Invert the same 95% bound the gate computes: the rate whose bound at that sample
  // is the number that was recorded.
  const z=evidenceZ(tests);
  let lo=bound/100, hi=0.999;
  for(let i=0;i<48;i++){
    const mid=(lo+hi)/2;
    const hits=Math.max(1,Math.min(sample,Math.round(mid*sample)));
    const value=wilsonLowerBound(hits,sample,z);
    if(!Number.isFinite(value)) return null;
    if(value*100<bound-1e-9) lo=mid; else hi=mid;
  }
  const rate=(lo+hi)/2*100;
  return rate>0 && rate<100?rate:null;
}
// What one priced quote justifies: the points between the break-even that quote
// needs and the floor the ticks behind it support. Null when there is no gap or the
// gap is past the 20 points this app allows — that is a wall, not a margin.
function firstQuoteMargin(breakEven, lower){
  if(!Number.isFinite(breakEven) || !Number.isFinite(lower) || !(lower>0)) return null;
  const short=(breakEven-lower)*100;
  if(!(short>-1e-9) || short>20+1e-9) return null;
  return {margin:Math.max(0,Math.ceil(short-1e-9)),short};
}
// One paragraph for whichever way the margin moved. It is the number this payout
// and the measured rate need, so a margin carried over from an older payout has to
// be able to come down as well as up; the sentence says which happened and what the
// number costs per settled trade (audit 164).
function marginConsentNote(fix){
  const cur=typeof S.currency==='string'&&S.currency?S.currency:'USD';
  const move=fix.lowered
    ?(fix.margin>0?`MARGIN LOWERED TO ${fix.margin} POINT(S) FROM ${fix.previousMargin}`:`MARGIN CLEARED — WAS ${fix.previousMargin} POINT(S)`)
    :`MARGIN SET TO ${fix.margin} POINT(S) FROM ${fix.previousMargin}`;
  const evidence=`Your ticks support ${fmtPercent(fix.lower)}% at 95% confidence for the best contract in the window (${fix.bestTerms}); this payout's break-even is ${fmtPercent(fix.breakEven)}%.`;
  if(fix.lowered){
    const tail=fix.margin>0
      ?` The price is a declared loss rate: about ${cur} ${fmtCents(fix.bleed)} per settled trade on a ${cur} ${fmtAccountAmount(fix.payout)} payout.`
      :` No quote below that break-even is bought.`;
    return `\n\n${move}\n${evidence} The margin this gap needs is ${countedNoun(fix.margin,'point','points')} — the ${fix.previousMargin}-point margin was set for an older payout and would have bought quotes this evidence does not support.${tail}`;
  }
  return `\n\n${move}\n${evidence} A quote can only pass the price gate with at least ${countedNoun(fix.margin,'point','points')} of margin below that. The price is a declared loss rate: about ${cur} ${fmtCents(fix.bleed)} per settled trade on a ${cur} ${fmtAccountAmount(fix.payout)} payout.${fix.filterBlocks?`\nYour ${fmtPercent(fix.conf)}% score filter is above the ${fmtPercent(fix.lower)}% the ticks support, so no contract can qualify until the filter comes down to ${fmtPercent(Math.floor(fix.lower))}% or the window strengthens.`:''}`;
}
function measuredMarginPlan(stake, minimum, filter){
  const s=Number(stake), m=Number(minimum), f=Number(filter);
  if(!(s>0) || !Number.isFinite(m) || m<0 || !Number.isFinite(f) || f<=0) return null;
  let best=null;
  for(const [sym,e] of Object.entries(S.auto.scanEvaluations||{})){
    if(!e || !Number.isFinite(e.lower) || e.lower<=0) continue;
    if(!best || e.lower>best.lower) best={sym,lower:e.lower,type:String(e.type||''),barrier:e.barrier,sample:Number(e.sample)||0};
  }
  if(!best){
    const stored=readQuoteEvidence();
    if(stored && stored.bestLower && quoteEvidenceMatches(stored))
      best={label:`${stored.bestLowerTerms||'the best contract seen earlier'} — measured before the last reload`,lower:stored.bestLower,sample:stored.bestLowerSample||0};
  }
  if(!best) return null;
  const breakEven=s/(s+m)*100;
  const strategy=String($('autoStrategy')?.value||S.auto.strategy||'over_under');
  const tests=autoHypothesisCount(strategy), z=evidenceZ(tests);
  const window=Math.max(5,evidenceSampleSize());
  // A bound from a 1,392-tick window planned a 4-point margin for a 239-tick window
  // that needed 13, and the gate then refused every quote the plan promised would
  // pass — a whole session spent learning what the tab already knew. The plan is now
  // computed from the observed rate at the window the tab actually holds.
  const rate=Number(best.rate)>0&&Number(best.rate)<100?Number(best.rate):storedObservedRate(tests);
  let lower=best.lower;
  if(rate){
    const n=Math.min(2000,window);
    const hits=Math.max(0,Math.min(n,Math.round(rate/100*n)));
    const recomputed=wilsonLowerBound(hits,n,z);
    if(Number.isFinite(recomputed) && recomputed>0) lower=recomputed*100;
  }
  // More than the 20 points this app allows is not a plan: the gate could not pass
  // a single quote on it, and the stop that follows says how many ticks would.
  const raw=Math.ceil(breakEven-lower-1e-9);
  if(!Number.isFinite(raw) || raw>20) return null;
  const margin=Math.max(0,raw);
  const previousMargin=edgeMarginPoints($('autoEdgeMargin')?.value);
  return {stake:s,minProfit:m,conf:f,margin,previousMargin,payout:s+m,bleed:margin/100*(s+m),
    lowered:margin<previousMargin,raised:margin>previousMargin,
    sample:best.sample||window,window,breakEven,lower,measured:true,rate:rate||0,
    bestTerms:best.label||`${best.type}${Number.isInteger(best.barrier)?` barrier ${best.barrier}`:''} on ${best.sym}`,
    filterBlocks:f>lower+1e-9};
}
function feasibleTradingSettings(){
  // A stopped session plans for the next one, so the stake comes from the form;
  // a running one plans for what it is using now.
  let formStake=null;
  try{ const form=autoSettingsFromForm(); formStake=Number(form&&form.stake); }catch(e){ formStake=null; }
  const stake=!S.auto.running && Number.isFinite(formStake) && formStake>0 ? formStake : (Number(S.auto.stake)||DEMO_MIN_USD_STAKE);
  const sample=evidenceSampleSize();
  // What the gates measured beats what the search assumed: if the scan recorded a
  // rate for a contract and a margin clears break-even against it, that is the plan.
  const measured=measuredMarginPlan(stake, Number($('autoMinProfit')?.value), Number($('autoConf')?.value));
  if(measured) return measured.margin>measured.previousMargin?measured:null;
  const floorPayout=S.isDemo===false?REAL_MIN_USD_WIN_PROFIT:DEMO_MIN_USD_WIN_PROFIT;
  let markets=1;
  try{ markets=Math.max(1, scannableMarkets().length || (Array.isArray(S.auto.scanSymbols)?S.auto.scanSymbols.length:1)); }catch(e){ markets=1; }
  let z; try{ z=evidenceZ(Math.max(1,autoHypothesisCount(S.auto.strategy||'over_under')*markets)); }catch(e){ return null; }
  const mins=[0.09,0.12,0.15,0.20,0.25,0.30,0.40,0.50,0.75,1.00].filter(v=>v>=floorPayout-1e-9);
  const confs=[]; for(let c=50;c<=95;c+=1) confs.push(c);
  let best=null;
  for(const minimum of mins){
    const payout=stake+minimum, breakEven=stake/payout*100, ceiling=breakEven;
    for(const conf of confs.filter(c=>c<=Math.floor(ceiling))){
      const hits=Math.max(0,Math.min(sample,Math.round(conf/100*sample)));
      const lower=wilsonLowerBound(hits,sample,z)*100;
      if(!Number.isFinite(lower)) continue;
      const needed=Math.ceil(breakEven-lower);
      if(needed<0 || needed>20) continue;
      const bleed=needed/100*payout;
      const candidate={stake,minProfit:minimum,conf,margin:needed,bleed,sample,breakEven,lower};
      if(!best || bleed<best.bleed-1e-9 || (Math.abs(bleed-best.bleed)<=1e-9 && (minimum>best.minProfit || (minimum===best.minProfit && conf>best.conf)))) best=candidate;
    }
  }
  if(best) return best;
  // Nothing clears on this window: report the smallest window that would, at the
  // rate the demo floor's payout implies.
  const minimum=mins[0], payout=stake+minimum, breakEven=stake/payout*100;
  const conf=Math.max(1,Math.min(99,Math.floor(breakEven)));
  let sampleFor20=null;
  for(let n=10;n<=2000;n++){
    const hits=Math.max(0,Math.min(n,Math.round(conf/100*n)));
    if(wilsonLowerBound(hits,n,z)*100>breakEven-20){ sampleFor20=n; break; }
  }
  return {none:true,sample,sampleFor20,breakEven,conf};
}
function applyTradingSettings(){
  const plan=feasibleTradingSettings();
  if(!plan) return toast('These settings could not be computed; nothing was changed.');
  if(plan.none){
    return toast(`No combination of minimum, filter and margin clears the gate on the ${countedNoun(plan.sample,'tick','ticks')} this session holds. At the ${plan.conf}% rate this payout implies, a window of about ${countedNoun(plan.sampleFor20||'more than 2000','tick','ticks')} would be needed; nothing was changed.`);
  }
  const currency=String(S.currency||'USD');
  const lines=[
    'SET THE BOT SETTINGS THAT CAN TRADE ON THIS WINDOW?',
    `Evidence window: ${countedNoun(plan.sample,'tick','ticks')}. A qualifying ${fmtPercent(plan.conf)}% quote would be judged at about ${fmtPercent(plan.lower)}% at 95% confidence, against a break-even of ${fmtPercent(plan.breakEven)}%.`,
    '',
    `• Minimum quoted profit: ${currency} ${fmtAccountAmount(plan.minProfit)}`,
    `• Score filter: ${fmtPercent(plan.conf)}%`,
    `• Edge margin: ${countedNoun(plan.margin,'point','points')} — ${fmtPercent(plan.margin)}% of the payout per settled trade, about ${currency} ${fmtCents(plan.bleed)} on a ${currency} ${fmtAccountAmount(plan.stake+plan.minProfit)} payout`,
    '',
    'This is the cheapest combination that clears the gate on the evidence window the session actually holds. The margin is a declared loss rate, not an edge: only a smaller margin, a smaller stake or fewer trades moves it. Losses are possible; this places no trade.',
    'These settings are fixed when a session starts. Press Start after applying them.'
  ];
  if(!window.confirm(lines.join('\n'))) return toast('Bot settings unchanged.');
  const written={autoMinProfit:plan.minProfit,autoConf:plan.conf,autoEdgeMargin:plan.margin};
  for(const [id,value] of Object.entries(written)){ const el=$(id); if(el) el.value=String(value); }
  saveAutoSettings();
  try{ renderAutoStartSummary(); }catch(e){ /* Visual refresh only. */ }
  toast(`Applied: minimum ${currency} ${fmtAccountAmount(plan.minProfit)}, filter ${fmtPercent(plan.conf)}%, margin ${plan.margin}. Press Start.`);
}
function fitAutoSettingsToAccount(){
  const fit=autoFitSettings();
  if(fit.error) return toast(fit.error);
  const {proposed:p,current:c,risk,budget}=fit;
  const percentLimit=S.risk.maxStakePct;
  const needsPercent=Number.isFinite(percentLimit) && S.balance*percentLimit/100<DEMO_MIN_USD_STAKE;
  // List only what actually changes, so the dialog is a short, checkable list.
  const changes=[];
  const note=(label,from,to,why)=>{ if(String(from)!==String(to)) changes.push(`• ${label}: ${from} → ${to}${why?' ('+why+')':''}`); };
  note('Stake',fmtAccountAmount(c.stake),fmtAccountAmount(p.stake),'the server allows 1.00 per order');
  note('Minimum quoted profit',fmtAccountAmount(c.minProfit),fmtAccountAmount(p.minProfit),'the floor for this account type');
  note('Score filter',`${fmtPercent(c.conf)}%`,`${fmtPercent(p.conf)}%`,'a higher win rate cannot pay this minimum');
  note('Recovery',c.recovery||'none',p.recovery,'the per-order limit leaves no room to escalate');
  note('Take profit',fmtAccountAmount(c.tp),fmtAccountAmount(p.tp),'about 10% of the balance');
  note('Maximum session loss',fmtAccountAmount(c.sl),fmtAccountAmount(p.sl),'about 20% of the balance, never below one stake');
  if(!changes.length && !needsPercent) return toast('These bot settings already fit this account.');
  const lines=[
    `FIT BOT SETTINGS TO ${S.accountId} (${S.isDemo?'DEMO':'REAL'})?`,
    `Last received balance: USD ${fmtAccountAmount(S.balance)}${budget?` · server limit ${budget.risk.currency} ${fmtAccountAmount(budget.risk.maxOrderStake)} per order, ${budget.unlimited===true?'no daily gross-buy cap on either account mode':`${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyRemaining)} of ${budget.risk.currency} ${fmtAccountAmount(budget.risk.dailyLossCap)} left today`}`:''}.`,
    '',
    changes.length?changes.join('\n'):'No bot setting needs to change.',
    '',
    needsPercent?`Your ${fmtPercent(percentLimit)}% maximum stake is below USD 1.00 at this balance, so the bot will still refuse to start until you press "Set risk limit for $1 stake".`:'',
    'Starting values, not a recommendation or a forecast; losses are possible. No trade is placed and no server limit changes. The bot still needs its own start confirmation.'
  ].filter(line=>line!=='');
  if(!window.confirm(lines.join('\n'))) return toast('Bot settings unchanged.');
  const written={stake:p.stake,minProfit:p.minProfit,conf:p.conf,recovery:p.recovery,tp:p.tp,sl:p.sl};
  const fields={stake:'autoStake',minProfit:'autoMinProfit',conf:'autoConf',recovery:'autoRecovery',tp:'autoTP',sl:'autoSL'};
  for(const [key,id] of Object.entries(fields)){ const el=$(id); if(el) el.value=String(written[key]); }
  saveAutoSettings();
  try{ renderAutoVisualScanner(); }catch(e){ /* Visual refresh only. */ }
  toast('Bot settings fitted to this account. Review them, then start the bot.');
  renderSessionReport();
}
// The Auto-Trader settings lived only in the form, so a reload put the shipped
// defaults back — a 70% score filter that cannot pay the Real minimum, a 2.00
// stop loss on a small balance, martingale recovery under a 1.00 per-order cap.
// Remember what this browser last used and restore it on load. Restoring is not
// starting: it never connects, arms or buys.
const AUTO_SETTINGS_KEY='dbx_auto_settings';
const AUTO_SETTINGS_FIELDS={stake:'autoStake',minProfit:'autoMinProfit',conf:'autoConf',recovery:'autoRecovery',tp:'autoTP',sl:'autoSL',edgeMargin:'autoEdgeMargin'};
const AUTO_RECOVERY_MODES=['none','dalembert','ai','martingale','fibonacci','oscar','paroli'];
function autoSettingsValid(v){
  if(!v || typeof v!=='object' || Array.isArray(v)) return false;
  const within=(x,min,max)=>typeof x==='number' && Number.isFinite(x) && x>=min && x<=max;
  if(!within(v.stake,1,1000000) || !within(v.minProfit,0.05,1000000) || !within(v.tp,0.01,1000000) || !within(v.sl,0.01,1000000)) return false;
  if(!Number.isInteger(v.conf) || v.conf<0 || v.conf>100) return false;
  // A trade cap is no longer a setting (audit 156); a profile written before that
  // still carries the number and is read without it.
  if(v.maxTrades!==undefined && (!Number.isInteger(v.maxTrades) || v.maxTrades<1 || v.maxTrades>10000)) return false;
  // Stored settings written before the margin existed carry no value for it; a
  // value that is present has to be one this build could have written.
  if(v.edgeMargin!==undefined && (!Number.isInteger(v.edgeMargin) || v.edgeMargin<0 || v.edgeMargin>20)) return false;
  return AUTO_RECOVERY_MODES.includes(v.recovery);
}
function readSavedAutoSettings(){
  let raw=null; try{ raw=localStorage.getItem(AUTO_SETTINGS_KEY); }catch(e){ return null; }
  if(!raw || raw.length>2000) return null;
  let data; try{ data=JSON.parse(raw); }catch(e){ return null; }
  if(!data || data.version!==1 || !autoSettingsValid(data.values)) return null;
  return {values:data.values,savedAt:Number.isFinite(data.savedAt)?data.savedAt:null,accountId:typeof data.accountId==='string' && /^[A-Za-z0-9]{2,20}$/.test(data.accountId)?data.accountId:null,minProfitTyped:data.minProfitTyped===true,edgeMarginTyped:data.edgeMarginTyped===true,edgeMarginPayout:data.edgeMarginPayout===undefined?null:Number(data.edgeMarginPayout)};
}
// Scanning every market is the default way to run the bot. Only these strategies
// evaluate more than one market; the scope helper keeps the checkbox honest
// instead of letting a start fail at the confirmation step.
const AUTO_SCAN_STRATEGIES=['over_under','unified'];
function autoScanningStrategy(){ return AUTO_SCAN_STRATEGIES.includes(String($('autoStrategy')?.value||'')); }
function scannableMarkets(){
  const subscribed=new Set(Object.values(S.tickRequests||{}));
  return Array.isArray(S.activeMarkets)?SYMBOLS.filter(m=>S.activeMarkets.includes(m.sym) && subscribed.has(m.sym)):[];
}
function applyAutoScope(){
  const box=$('autoScanTrade'); if(!box) return false;
  // A select that has not been populated yet is not a reason to uncheck this box:
  // the uncheck is permanent, so an early render used to clear the default for the
  // whole session. Only a known non-scanning strategy clears it.
  const strategy=String($('autoStrategy')?.value||'');
  if(strategy && !autoScanningStrategy()) box.checked=false;
  return Boolean(box.checked);
}
// A whole number of points, 0 by default; anything unusable is no concession.
function edgeMarginPoints(value){ const n=Number(value); return Number.isInteger(n) && n>0 ? Math.min(20,n) : 0; }
// Every consent screen names the concession, not only the log after a trade it
// allowed: a session that may buy below break-even is a decision about expected
// value, and it belongs in the text the user confirms.
function edgeMarginConsentNote(c,isDemo=true){
  const n=Number(c?.edgeMargin);
  if(!Number.isInteger(n) || n<=0) return '';
  const unit=n===1?'point':'points';
  const stake=Number(c?.stake), minimum=Number(c?.minProfit);
  const payout=Number.isFinite(stake)&&Number.isFinite(minimum)&&stake>0&&minimum>=0?stake+minimum:null;
  const cur=typeof c?.currency==='string'&&c.currency?c.currency:(S.currency||'USD');
  // The price of the concession is not a matter of opinion: buying n points
  // under the break-even a quote implies loses n% of the payout per settled
  // trade, on average, for as long as the margin is set.
  const price=payout===null?'':` The price is exact: ${fmtPercent(n)}% of the payout per settled trade, about ${cur} ${fmtCents(n/100*payout)} on a ${cur} ${fmtAccountAmount(payout)} payout, for as long as this margin is set.`;
  return `\nEDGE MARGIN: this ${isDemo===true?'demo':'REAL-MONEY'} session may buy quotes whose conservative win-rate estimate is up to ${n} ${unit} below the break-even the quote implies.${isDemo===true?'':price} Nothing here makes that profitable; it is a declared loss rate, not a strategy, and the log names every trade it allows.`;
}
function autoSettingsFromForm(){
  return {stake:Number($('autoStake')?.value),minProfit:Number($('autoMinProfit')?.value),conf:Number($('autoConf')?.value),recovery:String($('autoRecovery')?.value||''),tp:Number($('autoTP')?.value),sl:Number($('autoSL')?.value),edgeMargin:edgeMarginPoints($('autoEdgeMargin')?.value)};
}
// What the start check will actually read, shown as chips above the button
// instead of making the user scroll back through the settings folds. Only
// values already in the form: no quote, no contract, no prediction.
function selectedOptionLabel(id){
  const el=$(id); if(!el) return '';
  const chosen=el.selectedOptions;
  if(chosen && chosen.length) return String(chosen[0].textContent||chosen[0].text||'').trim();
  return typeof el.value==='string'?el.value.trim():'';
}
function renderAutoStartSummary(){
  const box=$('autoStartSummary'); if(!box) return;
  try{
    const form=autoSettingsFromForm();
    // A running session uses the settings it started with; the form is what the
    // next one will use. The chips described the form either way, so after an
    // edit the panel showed numbers the running bot was not using.
    const live=S.auto.running && S.auto.mode==='account' && S.auto.sessionId;
    // A stopped session is still the session on screen: the run state above and the
    // report below describe it. Falling back to the form the moment it stopped meant
    // a session whose log said "MARGIN SET TO 11 POINT(S) FROM 10" was summarised two
    // panels above its own report as 10 points while the report said 11 (audit 176).
    // What a new start would change is named separately, as it already was while
    // running.
    const described=live || (S.auto.mode==='account' && !!S.auto.stopReason);
    const values=described
      ?{stake:Number(S.auto.stake),minProfit:Number(S.auto.minProfit),conf:Number(S.auto.conf),recovery:String(S.auto.recovery||''),tp:Number(S.auto.tp),sl:Number(S.auto.sl),edgeMargin:Math.max(0,Number(S.auto.edgeMargin)||0)}
      :form;
    const sym=String($('autoSymbol')?.value||'');
    const known=SYMBOLS.find(item=>item.sym===sym);
    const currency=String(S.currency||'USD');
    const money=value=>Number.isFinite(value)?`${currency} ${fmtAccountAmount(value)}`:'—';
    const scanning=Boolean($('autoScanTrade')?.checked) && autoScanningStrategy();
    const chips=[
      scanning?['Scope',scannableMarkets().length?`All markets (${scannableMarkets().length})`:'All markets']:['Market',known?known.name:(sym||'Not chosen')],
      ['Strategy',selectedOptionLabel('autoStrategy')||'Not chosen'],
      ['Stake',money(values.stake)],
      ['Stops after',streakStopWords(consecutiveLossLimit())+(consecutiveLossLimit()<AUTO_MAX_CONSECUTIVE_LOSSES?' · Risk Manager':'')],
      ['Take profit',money(values.tp)],
      ['Max session loss',money(values.sl)],
      ['Min win profit',money(values.minProfit)],
      ['Score filter',Number.isFinite(values.conf)?`${fmtPercent(values.conf)}%`:'—'],
      // The margin is priced in the panel, not only in the start dialog: at n points
      // the session gives up n% of the payout per settled trade, which is the number
      // a saved 16-point margin was hiding (audit 164).
      ...(values.edgeMargin>0?[['Edge margin',`${values.edgeMargin} pts below break-even${Number.isFinite(values.stake)&&Number.isFinite(values.minProfit)?` · about ${currency} ${fmtCents(values.edgeMargin/100*(values.stake+values.minProfit))} per settled trade`:''}`]]:[])
    ];
    // What the form would change, named once, so an edit cannot look applied.
    if(described){
      const pending=[], add=(key,label,text)=>{ const next=Number(form[key]); if(Number.isFinite(next) && Math.abs(next-Number(values[key]))>1e-9) pending.push(`${label} ${text}`); };
      add('stake','stake',fmtAccountAmount(Number(form.stake)));
      add('minProfit','minimum',fmtAccountAmount(Number(form.minProfit)));
      add('conf','score filter',`${fmtPercent(Number(form.conf))}%`);
      add('tp','take profit',fmtAccountAmount(Number(form.tp)));
      add('sl','max session loss',fmtAccountAmount(Number(form.sl)));
      add('edgeMargin','edge margin',`${Number(form.edgeMargin)} pts`);
      if(pending.length) chips.push(['Pending',`${pending.join(', ')} — applies when you start the next session`]);
    }
    box.innerHTML=chips.map(([label,value])=>`<span class="start-chip"><span>${htmlEscape(label)}</span><b>${htmlEscape(value)}</b></span>`).join('');
  }catch(e){ box.innerHTML=''; }
}
function installAutoStartSummary(){
  // A minimum typed into the field is the owner's own value and is never moved by
  // the restore correction; every other field is watched because it changes the
  // read-out, this one also because it changes what a reload may correct.
  const minimumField=$('autoMinProfit');
  if(minimumField && typeof minimumField.addEventListener==='function'){
    const typed=()=>{ autoMinProfitTyped=true; };
    minimumField.addEventListener('input',typed);
    minimumField.addEventListener('change',typed);
  }
  // Same for the margin: a margin the owner typed is a concession they chose, and
  // only a margin the app wrote is re-derived when the payout changes (audit 164).
  const marginField=$('autoEdgeMargin');
  if(marginField && typeof marginField.addEventListener==='function'){
    const typed=()=>{ autoEdgeMarginTyped=true; };
    marginField.addEventListener('input',typed);
    marginField.addEventListener('change',typed);
  }
  for(const id of ['autoStake','autoTP','autoSL','autoConf','autoRecovery','autoStrategy','autoSymbol','autoScanTrade','autoEdgeMargin']){
    const field=$(id); if(!field || typeof field.addEventListener!=='function') continue;
    field.addEventListener('input',renderAutoStartSummary);
    field.addEventListener('change',renderAutoStartSummary);
  }
  renderAutoStartSummary();
}
function saveAutoSettings(){
  const values=autoSettingsFromForm();
  if(!autoSettingsValid(values)) return false;
  let saved=false;
  try{ localStorage.setItem(AUTO_SETTINGS_KEY,JSON.stringify({version:1,savedAt:Date.now(),accountId:S.accountId||null,values,minProfitTyped:autoMinProfitTyped===true,edgeMarginTyped:autoEdgeMarginTyped===true,edgeMarginPayout:Number(values.stake)+Number(values.minProfit)})); saved=true; }
  catch(e){ saved=false; }
  // Only the tooltip changes here: this runs on a blur or a settings edit, and
  // rewriting a paragraph above the controls would move them under the pointer
  // between a press and a release, so a click could be lost.
  markAutoSettingsSaved(saved);
  return saved;
}
function markAutoSettingsSaved(saved){
  const el=$('autoSettingsSaved'); if(!el) return;
  el.title=saved?'Saved in this browser just now; nothing is stored on the server.':'This browser would not store the settings, so a reload returns to the defaults.';
}
// Written once at load, before any interaction, so its length cannot shift the
// controls while they are being clicked.
function renderAutoSettingsSaved(){
  const el=$('autoSettingsSaved'); if(!el) return;
  const saved=readSavedAutoSettings();
  const moved=autoMinimumMigratedFrom;
  const migration=moved!==null && Number.isFinite(moved)
    ?` The demo minimum was saved at ${S.currency||'USD'} ${fmtAccountAmount(moved)} — about ${Math.ceil(DEMO_MIN_USD_STAKE/Math.max(moved,0.01))} wins to recover one ${S.currency||'USD'} ${fmtAccountAmount(DEMO_MIN_USD_STAKE)} loss — so it was moved to ${S.currency||'USD'} ${fmtAccountAmount(DEMO_RECOVERY_WIN_PROFIT)}, which recovers one in ${DEMO_RECOVERY_WINS}. Type ${fmtAccountAmount(moved)} in the field yourself to keep it.`
    :'';
  const cleared=autoMarginClearedFrom;
  const marginNote=cleared && Number.isFinite(cleared.margin) && cleared.margin>0
    ?` The edge margin was cleared: ${countedNoun(cleared.margin,'point','points')} below break-even was set for a different payout${cleared.payout?` and gives up about ${S.currency||'USD'} ${fmtCents(cleared.margin/100*cleared.payout)} per settled trade on the ${S.currency||'USD'} ${fmtAccountAmount(cleared.payout)} payout the form now holds`:''}. Type a margin in the field yourself to keep one.`
    :'';
  el.textContent=(saved
    ?`Kept in this browser${saved.accountId?` from ${saved.accountId}`:''}${saved.savedAt?` on ${new Date(saved.savedAt).toLocaleString()}`:''} and restored after a reload. Restoring never connects, arms or buys; the start confirmation still applies every check.`
    :'These settings are kept in this browser and restored after a reload. Restoring never connects, arms or buys.')+migration+marginNote;
}
// A minimum the owner typed into the field is theirs and survives every reload.
// A minimum the app shipped is not: a profile written under the 0.09 default
// restored twelve-win arithmetic into the form, and the chips above the Start
// button then described a session the owner had already rejected — the 00:15 run
// at USD 0.09 was still on screen after both the default and the measured-price
// rule had moved to USD 0.25. A restored demo minimum below the four-wins target
// is moved to it once, at load, and the line under the settings says what moved
// and why; typing 0.09 in the field marks the value as the owner's own and nothing
// moves it again (audit 163).
let autoMinProfitTyped=false, autoEdgeMarginTyped=false, autoMinimumMigratedFrom=null, autoMarginClearedFrom=null;
function demoMinimumRestoreFix(){
  const saved=readSavedAutoSettings();
  if(!saved || saved.minProfitTyped===true) return null;
  const el=$('autoMinProfit'); if(!el) return null;
  const current=Number(el.value);
  if(!Number.isFinite(current) || current<=0) return null;
  if(current>=DEMO_RECOVERY_WIN_PROFIT-1e-9) return null;
  // A real account reads its own floor and refuses this value at start; the
  // correction belongs to the demo page the old default was shipped to.
  if(S.isDemo===false) return null;
  el.value=DEMO_RECOVERY_WIN_PROFIT.toFixed(2);
  autoMinimumMigratedFrom=current;
  try{ saveAutoSettings(); }catch(e){ /* The form is already corrected. */ }
  return {from:current,to:DEMO_RECOVERY_WIN_PROFIT};
}
// A margin is only as old as the payout it was computed for: 16 points of slack
// under a 0.09 payout's 91.7% break-even is a different bet under a 0.25 payout's
// 80%, and the panel kept it after the payout moved because nothing recorded which
// payout it belonged to. A profile's margin is cleared unless the payout it was
// written for is the one the form now holds, or the owner typed it (audit 166).
function staleMarginRestoreFix(){
  const saved=readSavedAutoSettings();
  if(!saved || saved.edgeMarginTyped===true) return null;
  const el=$('autoEdgeMargin'); if(!el) return null;
  const margin=edgeMarginPoints(el.value);
  if(!(margin>0)) return null;
  const payout=Number($('autoStake')?.value)+Number($('autoMinProfit')?.value);
  const at=Number(saved.edgeMarginPayout);
  // The same payout (within a cent) keeps its margin: nothing has moved under it.
  if(Number.isFinite(at) && at>0 && Number.isFinite(payout) && payout>0 && Math.abs(payout-at)<=Math.max(0.01,at*0.01)) return null;
  el.value='0';
  autoMarginClearedFrom={margin,payout:Number.isFinite(payout)&&payout>0?payout:null};
  try{ saveAutoSettings(); }catch(e){ /* The form is already corrected. */ }
  return {margin,payout:Number.isFinite(payout)&&payout>0?payout:null,payoutAt:Number.isFinite(at)&&at>0?at:null};
}
function restoreAutoSettings(){
  const saved=readSavedAutoSettings();
  // Only values this browser actually stored are written back: a blob saved
  // before a field existed must leave that field at its shipped value, not write
  // the string "undefined" into it.
  if(saved){ for(const [key,id] of Object.entries(AUTO_SETTINGS_FIELDS)){ const el=$(id); if(el && saved.values[key]!==undefined) el.value=String(saved.values[key]); } }
  try{ demoMinimumRestoreFix(); }catch(e){ /* A restore must never block the page. */ }
  try{ staleMarginRestoreFix(); }catch(e){ /* A restore must never block the page. */ }
  renderAutoSettingsSaved();
  try{ renderAutoVisualScanner(); }catch(e){ /* Visual refresh only. */ }
  return !!saved;
}
// A first run with no account, no verified market and no session looks like a
// finished terminal with nothing in it. This short guide says which of the three
// steps is actually done, from this tab's own state, and hides itself once all
// three are. Dismissing it is remembered in this browser only.
const START_GUIDE_KEY='dbx_start_guide_hidden';
const START_GUIDE_DONE_KEY='dbx_start_guide_done';
let startGuideSignature='';
function startGuideHiddenFlag(key){ try{ return localStorage.getItem(key)==='1'; }catch(e){ return false; } }
function startGuideDismissed(){ return startGuideHiddenFlag(START_GUIDE_KEY) || startGuideHiddenFlag(START_GUIDE_DONE_KEY); }
function startGuideState(){
  const ticks=Array.isArray(S.ticks?.[S.selected])?S.ticks[S.selected]:[];
  const selectedName=(SYMBOLS.find(item=>item.sym===S.selected)||{}).name||S.selected||'';
  const marketReady=S.feed==='deriv' && ticks.length>0;
  const sessionStarted=S.auto?.running===true || Number.isFinite(sessionTime(S.auto?.endedAt));
  return [
    {done:Boolean(S.connected),label:'Connect your Deriv account',
     hint:S.connected?`Connected${S.accountId?` as ${S.accountId}`:''}${S.isDemo?' · Demo':' · Real'}.`:'Sign in with your own account; the session stays in this tab.',
     view:'connect',action:'Open Connect'},
    {done:marketReady,label:'Pick a market and wait for ticks',
     hint:marketReady?`${selectedName} is receiving verified ticks in this tab.`:'Charts, frequencies and quotes need ticks this browser has actually observed.',
     view:'markets',action:'Open markets'},
    {done:sessionStarted,label:'Review the Auto-Trader, then start a session',
     hint:sessionStarted?'A session has been started in this tab; its report stays under Scan activity.':'Start on Demo first. The start confirmation lists every check before any order.',
     view:'autotrader',action:'Open Auto-Trader'}
  ];
}
function renderStartGuide(){
  const box=$('startGuide'); if(!box) return;
  const steps=startGuideState();
  const done=steps.filter(step=>step.done).length;
  const dismissed=startGuideDismissed();
  const signature=JSON.stringify([steps.map(step=>step.done),steps[1].hint,dismissed]);
  // Rewriting the list on every refresh could replace a button between a press
  // and its release, so only rewrite when the answer actually differs.
  if(signature!==startGuideSignature){
    startGuideSignature=signature;
    const stepsBox=$('startGuideSteps');
    if(stepsBox) stepsBox.innerHTML=steps.map((step,index)=>`<li class="start-step${step.done?' done':''}">`+
      `<span class="start-step-mark" aria-hidden="true">${step.done?'✓':index+1}</span>`+
      `<div class="start-step-body"><b>${htmlEscape(step.label)}</b><small>${htmlEscape(step.hint)}</small></div>`+
      `<button class="btn btn-outline btn-sm" type="button" data-csp-click="showView('${step.view}')">${htmlEscape(step.action)}</button></li>`).join('');
    const count=$('startGuideCount');
    if(count) count.textContent=`${done} of ${steps.length} done`;
  }
  const complete=done===steps.length;
  // Finishing the guide is remembered too: a later stop must not bring the
  // first-run steps back to someone who has already used the terminal.
  if(complete && !startGuideHiddenFlag(START_GUIDE_DONE_KEY)){ try{ localStorage.setItem(START_GUIDE_DONE_KEY,'1'); }catch(e){ /* storage is optional */ } }
  box.hidden=dismissed || complete;
}
function dismissStartGuide(){
  try{ localStorage.setItem(START_GUIDE_KEY,'1'); }catch(e){ /* storage is optional here */ }
  renderStartGuide();
  toast('Guide hidden in this browser. Clearing site data brings it back.');
}
function setAutoRunStatus(message){
  if($('autoRunStatus')) $('autoRunStatus').textContent=message;
  if(S.auto) S.auto.statusAt=Date.now();
  try{ renderAutoStatusAge(); }catch(e){ /* the age line is display only */ }
}
// A running bot may sit silent while it waits for ticks, so the age of the last
// status write is shown beside it: proof the loop is alive, or a warning that it
// is not. It describes the tab, not the broker.
function renderAutoStatusAge(){
  const el=$('autoRunStatusAge'); if(!el) return;
  const at=Number(S.auto && S.auto.statusAt), now=Date.now();
  if(!Number.isFinite(at) || at<=0 || !Number.isFinite(now)){ if(el.textContent) el.textContent=''; return; }
  const age=Math.max(0,Math.floor((now-at)/1000));
  const running=S.auto && S.auto.running===true;
  const stale=running && age>=15;
  const text=age<2?'Updated just now':`Updated ${age}s ago`;
  if(el.textContent!==text) el.textContent=text;
  if(typeof el.classList?.toggle==='function') el.classList.toggle('stale',stale);
  const title=stale
    ?`No bot status write for ${age} seconds. The session may be waiting for ticks, or this browser may be slowing its timers. Open contracts are unaffected by this line.`
    :'Time since the bot last wrote a status line in this tab.';
  if(el.title!==title) el.title=title;
}
function autoStartError(message){ setAutoRunStatus('Not started: '+message); toast(message); }
// Session-local operational counters; never inferred from price movements or
// written as broker trade/settlement data.
function newDemoScanMetrics(sessionId){return {session:typeof sessionId==='string'?sessionId:'',evaluations:0,offerings:0,unavailable:0,offeringsChanged:0,requests:0,below:0,meets:0,rechecks:0,changed:0,noEdge:0,bestBelowProfit:-1,bestBelowTerms:'',bestEdgeHave:0,bestEdgeNeed:0,bestEdgeMargin:0,bestEdgeTerms:'',evidence:0,bestEvidenceHave:0,bestEvidenceNeed:0,bestEvidenceRate:0,bestEvidenceTests:0,bestEvidenceTerms:'',agreement:0,bestAgreementGroups:0,bestAgreementRequired:0,bestAgreementTerms:'',bestAgreementOther:'',bestAgreementOtherSame:0,agreementSame:0,agreementOther:0};}
// A page that names its own build. scripts/build-site.sh writes the commit, its
// date and the number of audit items into the document, so a deployed copy can be
// compared with the repository without guessing which version is live.
function pageBuildStamp(){
  let meta='';
  try{ const el=typeof document!=='undefined' && document.querySelector?document.querySelector('meta[name="derivbot-build"]'):null; meta=el?String(el.getAttribute('content')||'').trim():''; }catch(e){ meta=''; }
  const script=typeof BUILD_STAMP==='string'?BUILD_STAMP.trim():'';
  const pageOk=!!meta && !/^(not stamped|unknown)/.test(meta);
  const scriptOk=!!script && !/^(not stamped|unknown)/.test(script);
  // A page and a script from different builds is the one case a reader must never
  // have to infer: it means only part of the upload landed.
  if(pageOk && scriptOk && meta!==script) return {text:'', script, page:meta, mismatch:true, label:'Build mismatch', detail:`the page is from build ${meta} but the script running it is from build ${script}, so only part of the upload landed; reload and re-upload every file from dist/`};
  if(scriptOk) return {text:script, script, page:pageOk?meta:'', mismatch:false, label:`Build ${script}`, detail:''};
  if(pageOk) return {text:'', script:'', page:meta, mismatch:false, label:'Build stamp unread', detail:`the page names build ${meta} but the script carries no stamp, so the running script may be an older file`};
  return {text:'', script, page:meta, mismatch:false, label:'Build stamp missing', detail:'this page was built without a recorded commit, so the deployed files may be older than the repository'};
}
// One sentence for the panel and the report: the build, or why it cannot be named.
function buildStampText(){ const s=pageBuildStamp(); return s.text||s.detail; }
// The script's own fingerprint, or '' when this copy was never built (the raw
// source file in the repository carries no hash, which is honest: it is not a
// deployment).
function scriptFingerprint(){ const h=typeof BUILD_HASH==='string'?BUILD_HASH.trim():''; return /^[a-f0-9]{16}$/.test(h)?h:''; }
// The fingerprint of the script this page was built beside, from its <meta>.
function pageScriptFingerprint(){
  try{ const el=typeof document!=='undefined' && document.querySelector?document.querySelector('meta[name="derivbot-script"]'):null; const v=el?String(el.getAttribute('content')||'').trim():''; return /^[a-f0-9]{16}$/.test(v)?v:''; }catch(e){ return ''; }
}
// One sentence when the page and the script came from different builds. A same
// commit stamp cannot show this; a file that names itself can.
function scriptMixWarning(){
  const page=pageScriptFingerprint(), script=scriptFingerprint();
  if(!page || !script || page===script) return '';
  return `the page was built with script ${page} but ${script} is the file running, so only part of the upload landed`;
}
function renderPageBuild(){
  const out=$('pageBuild'); if(!out) return;
  const stamp=pageBuildStamp();
  out.textContent=stamp.text
    ?`Page build ${stamp.text}. Compare it with the repository to see whether this deployment is current.`
    :`Page build check failed: ${stamp.detail}.`;
  const line=$('scriptFingerprint');
  if(line){
    const fp=scriptFingerprint(), mix=scriptMixWarning();
    line.textContent=mix?`Upload check failed: ${mix}.`
      :fp?`Running script ${fp}. A report pasted from this page names the same file, so it can be matched against a build.`
      :'Running script: no fingerprint (this page was not built, so the file running cannot be named).';
  }
}
// The panel's fields and the counters behind them are one list: a label added here
// without a key in newDemoScanMetrics() would render as an em dash forever.
const DEMO_SCAN_FIELDS=[['evaluations','Strategy checks'],['offerings','Contract checks'],['unavailable','Contract unavailable'],['offeringsChanged','Refused after duration check'],['requests','Quote requests'],['below','Below minimum'],['meets','Met profit minimum'],['noEdge','Refused on price'],['evidence','Refused on evidence'],['agreement','Refused on agreement'],['rechecks','Pre-buy rechecks'],['changed','Condition changed']];
// A session can quote for a long time and never place an order because every
// contract its score filter selects pays less than its profit floor. The grid
// then reads as a long list of refusals with no statement that the two settings
// never met, so the panel says it once the evidence is unambiguous: several
// quotes, none of which met the floor, and a best quote that is itself below it.
function quoteFloorVerdict(){
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  if(!m) return '';
  const requests=Number(m.requests), below=Number(m.below), meets=Number(m.meets);
  const floor=Number(S.auto.minProfit), stake=Number(S.auto.stake), conf=Number(S.auto.conf);
  const best=Number(m.bestBelowProfit);
  if(!Number.isSafeInteger(requests) || requests<5) return '';
  if(!Number.isSafeInteger(meets) || meets!==0) return '';
  if(!Number.isSafeInteger(below) || below!==requests) return '';
  if(!Number.isFinite(floor) || floor<=0 || !Number.isFinite(stake) || stake<=0) return '';
  if(!Number.isFinite(best) || best<0 || best>=floor) return '';
  const currency=S.auto.currency||'USD';
  const payout=stake+floor;
  const breakEven=payout>0?stake/payout*100:null;
  const filter=Number.isFinite(conf)?`${fmtPercent(conf)}%`:'the score';
  // The floor is an absolute amount, so the same contract pays more at a larger
  // stake; saying which settings can move is more useful than another refusal.
  const rate=breakEven===null?'':` A quote that clears it pays at least ${currency} ${fmtAccountAmount(payout)} on a ${currency} ${fmtAccountAmount(stake)} stake, a break-even win rate of ${fmtPercent(breakEven)}%; the ${filter} score filter only put forward contracts that paid less.`;
  // A Real account cannot raise the stake above 1.00 or lower the 0.50 floor, so
  // naming those levers sends the owner to settings that do not exist there
  // (audit 151, 174). Name the contract that could pay instead.
  const levers=S.isDemo!==true
    ?`On a Real account the stake cannot go above ${currency} ${fmtAccountAmount(DEMO_MIN_USD_STAKE)} per order and the minimum cannot go below ${currency} ${fmtAccountAmount(REAL_MIN_USD_WIN_PROFIT)}, so what clears both is a contract that pays at least ${currency} ${fmtAccountAmount(payout)} on a ${currency} ${fmtAccountAmount(stake)} stake — a Rise/Fall quote near 1.95, or a high-payout digit barrier such as Differs. The bot has not relaxed either setting.`
    :`Change the stake, the minimum or the score filter; the bot has not relaxed either.`;
  return `No quote this session could meet your ${currency} ${fmtAccountAmount(floor)} minimum: all ${requests.toLocaleString()} quoted below it and the largest paid ${currency} ${fmtApproxAmount(best)} (${m.bestBelowTerms||'contract not recorded'}).${rate} ${levers}`;
}
// A score filter above the win rate the profit floor implies can only ever
// select contracts that pay less than the floor. At fair pricing a contract that
// wins x% of the time pays about 100/x - 1 per unit staked, so a floor needs a
// filter at or below stake/(stake+floor). The panel used to leave the two
// settings contradicting each other silently, which reads as a bot that scans
// forever.
function scoreFilterFloorConflict(){
  const stake=Number(S.auto.stake), floor=Number(S.auto.minProfit), conf=Number(S.auto.conf);
  if(!Number.isFinite(stake) || stake<=0) return '';
  if(!Number.isFinite(floor) || floor<=0) return '';
  if(!Number.isFinite(conf) || conf<=0 || conf>=100) return '';
  const ceiling=stake/(stake+floor)*100;
  if(conf<=ceiling+0.05) return '';
  const currency=S.auto.currency||'USD';
  // A modelled payout, not a broker quote: rounded to cents so it reads as an
  // estimate rather than a price, which fmtAccountAmount would preserve verbatim.
  const atFilter=fmtCents(100/conf*stake), atFilterProfit=fmtCents(100/conf*stake-stake);
  // Two of the three levers this sentence used to name do not exist on a Real
  // account: the per-order cap holds the stake at 1.00 and the 0.50 floor cannot be
  // lowered. Naming them sent a Real user to look for settings they cannot change
  // (audit 151).
  const closing=S.isDemo!==true
    ? ` Lower the filter to ${fmtPercent(ceiling)}% or less; on a Real account the stake cannot go above ${currency} ${fmtAccountAmount(DEMO_MIN_USD_STAKE)} per order and the profit floor cannot go below ${currency} ${fmtAccountAmount(REAL_MIN_USD_WIN_PROFIT)}, so what clears both settings is a contract that pays at least ${currency} ${fmtAccountAmount(stake+floor)} on a ${currency} ${fmtAccountAmount(stake)} stake — a Rise/Fall quote near 1.95, or a high-payout digit barrier such as Differs.`
    : ` Lower the filter to ${fmtPercent(ceiling)}% or less, raise the stake, or lower the minimum.`;
  return `Your ${fmtPercent(conf)}% score filter and your ${currency} ${fmtAccountAmount(floor)} minimum select different contracts: at fair pricing a contract that wins ${fmtPercent(conf)}% of the time pays about ${currency} ${atFilter} on a ${currency} ${fmtAccountAmount(stake)} stake, a profit of ${currency} ${atFilterProfit}, below your minimum. Any quote that clears ${currency} ${fmtAccountAmount(floor)} wins less than ${fmtPercent(ceiling)}% of the time, which the filter will not put forward.${closing}`;
}
// The price gate is the one gate whose bar moves with a setting, and until a
// quote clears the floor it never fires — so a session stuck on the floor was
// never told the margin it would need next. Compute it from the settings the
// session is running with: the score filter's own promise, discounted to the
// 95% floor the gate uses, against the break-even of the payout the minimum buys.
// How many ticks the gate is judging: the middle of this session's own samples,
// so the arithmetic uses the window the scan actually holds. 100 when nothing
// has been evaluated yet — the assumption the note used to make always.
function evidenceSampleSize(){
  const rows=S.auto.scanEvaluations&&typeof S.auto.scanEvaluations==='object'?Object.values(S.auto.scanEvaluations):[];
  const sizes=rows.map(row=>Number(row&&row.sample)).filter(n=>Number.isFinite(n)&&n>=5&&n<=2000).sort((a,b)=>a-b);
  if(sizes.length) return sizes[Math.floor((sizes.length-1)/2)];
  // A stopped session has evaluated nothing, but the markets are still holding
  // ticks — and those are the window the next session will judge. Without this
  // the first plan of a fresh page assumed 100 ticks whatever the markets held.
  const held=Object.values(S.ticks||{}).map(list=>Array.isArray(list)?list.length:0).filter(n=>Number.isFinite(n)&&n>=5&&n<=2000).sort((a,b)=>a-b);
  if(held.length) return held[Math.floor((held.length-1)/2)];
  return 100;
}
function priceGateMarginNeeded(){
  const stake=Number(S.auto.stake), minimum=Number(S.auto.minProfit), conf=Number(S.auto.conf);
  if(!Number.isFinite(stake)||stake<=0||!Number.isFinite(minimum)||minimum<0||!Number.isFinite(conf)||conf<=0) return null;
  const payout=stake+minimum; if(!(payout>0)) return null;
  const breakEven=stake/payout*100;
  let markets=1;
  try{ markets=Math.max(1, scannableMarkets().length || (Array.isArray(S.auto.scanSymbols)?S.auto.scanSymbols.length:1)); }catch(e){ markets=1; }
  let z;
  try{ z=evidenceZ(Math.max(1,autoHypothesisCount(S.auto.strategy||'over_under')*markets)); }catch(e){ return null; }
  // The gate judges the ticks the strategy actually held, so the sample size is
  // not 100 by default: a 26-tick window sits about 10 points lower than a 100-tick
  // one at the same rate, and a recommendation that assumed 100 would name a
  // margin the gate would then refuse.
  const sample=evidenceSampleSize();
  const hitsAt=sample>0?Math.max(0,Math.min(sample,Math.round(conf/100*sample))):0;
  const lower=wilsonLowerBound(hitsAt,sample,z)*100;
  if(!Number.isFinite(lower)) return null;
  const needed=Math.ceil(breakEven-lower);
  if(!Number.isFinite(needed)) return null;
  // A quote cannot both win X% of the time and pay the minimum if X% is above the
  // rate the minimum's payout implies, so that ceiling comes first.
  const ceiling=stake/payout*100;
  const idealFilter=Math.max(1,Math.min(100,Math.floor(Math.min(ceiling,breakEven))));
  const idealHits=sample>0?Math.max(0,Math.min(sample,Math.round(idealFilter/100*sample))):0;
  const idealLower=wilsonLowerBound(idealHits,sample,z)*100;
  const idealMargin=Number.isFinite(idealLower)?Math.ceil(breakEven-idealLower):null;
  // When the cap cannot reach the bar, the window is what has to grow: find the
  // smallest sample at this rate that a 20-point margin could clear.
  let sampleFor20=null;
  if(needed>20){
    const capBar=breakEven-20;
    for(let n=10;n<=2000;n++){
      const hits=Math.max(0,Math.min(n,Math.round(conf/100*n)));
      if(wilsonLowerBound(hits,n,z)*100>capBar){ sampleFor20=n; break; }
    }
  }
  return {needed:Math.max(0,Math.min(99,needed)), overCap:needed>20, lower, breakEven, ceiling, idealFilter, idealMargin, sample, sampleFor20, have:Math.max(0,Math.min(20,Number(S.auto.edgeMargin)||0))};
}
// Ten counters and four sentences describe a session that bought nothing, and
// none of them says which gate is actually doing the blocking or what number
// would change it. This is that sentence, computed only from what this session
// observed: the floor, the price gate, the evidence bar or the agreement rule,
// whichever is binding, with the setting that would move it.
// One sentence, one number: the margin that would let the best contract the
// score filter allows through, and what the session has instead.
function marginShortfallSentence(){
  const plan=priceGateMarginNeeded(); if(!plan) return '';
  const conf=Number(S.auto.conf), have=plan.have;
  // Above the ceiling, no margin can help: the quote that pays this minimum wins
  // less often than the filter asks for.
  if(conf>plan.ceiling+0.05) return ` Your ${fmtPercent(conf)}% filter sits above the ${fmtPercent(plan.ceiling)}% ceiling this minimum implies, so no margin can lift the gate: the filter has to come down to ${plan.idealFilter}% or less.`;
  if(plan.overCap){
    const head=` Even a 20-point margin would not lift the gate at your ${fmtPercent(conf)}% filter on the ${countedNoun(plan.sample,'tick','ticks')} this session judged: a ${fmtPercent(conf)}% rate has a 95% floor of about ${fmtPercent(plan.lower)}%, and this payout's break-even is ${fmtPercent(plan.breakEven)}%, so the gap is ${Math.ceil(plan.breakEven-plan.lower)} points.`;
    const windowText=plan.sampleFor20?`at this rate a 20-point margin needs about ${countedNoun(plan.sampleFor20,'tick','ticks')}`:'no window length reaches it within the cap';
    if(Number.isFinite(plan.idealMargin) && plan.idealMargin<=20)
      return `${head} A filter near ${plan.idealFilter}% (the rate this payout's break-even implies) with a margin of about ${countedNoun(plan.idealMargin,'point','points')} is the nearest setting that clears it on this window; ${windowText}. You have ${have}.`;
    return `${head} Even the ${plan.idealFilter}% filter this payout's break-even implies needs about ${countedNoun(plan.idealMargin,'point','points')} on this window, so the window is what has to grow: ${windowText}. You have ${have}.`;
  }
  if(plan.needed<=have) return '';
  return ` The next gate is the price gate, and a margin of ${countedNoun(Math.min(20,plan.needed),'point','points')} or more is what would let a qualifying ${fmtPercent(conf)}% quote through it on the ${countedNoun(plan.sample,'tick','ticks')} this session judged: that rate's 95% floor is about ${fmtPercent(plan.lower)}%, and the gate needs it above ${fmtPercent(plan.breakEven)}% less the margin. You have ${have}.`;
}
function tradeBlockerConclusion(){
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  if(!m || !S.auto.running) return '';
  const currency=S.auto.currency||'USD';
  const stake=Number(S.auto.stake), minimum=Number(S.auto.minProfit);
  const requests=Number(m.requests)||0, below=Number(m.below)||0, meets=Number(m.meets)||0;
  const noEdge=Number(m.noEdge)||0, evidence=Number(m.evidence)||0, agreement=Number(m.agreement)||0;
  const evaluations=Number(m.evaluations)||0;
  const placed=Number(S.auto.trades)||0;
  if(!Number.isFinite(stake) || stake<=0) return '';
  // A session that placed orders is not a session where "nothing can trade": the 03:00
  // run bought ten contracts, won all ten, and then stopped because the server's 10.00
  // daily budget was spent — and the panel under it said its score filter was what
  // blocked it, because that sentence only ever looked at 8 refusals and never at the
  // 10 orders. Once anything is placed the conclusion names the wall that ended it:
  // the server budget, then the session's own trade cap (audit 147).
  if(placed>0){
    const budget=oauthBudgetOrders(stake);
    if(budget && budget.unlimited!==true && budget.orders===0){
      const cur=budget.risk.currency, left=`${cur} ${fmtAccountAmount(budget.remaining)}`, cap=`${cur} ${fmtAccountAmount(budget.risk.dailyLossCap)}`;
      if(budget.reason==='budget-below-stake')
        return `This session placed ${countedNoun(placed.toLocaleString(),'order','orders')}, and what stops the next one is the server's daily budget: ${left} of ${cap} gross buy exposure left today (UTC) cannot cover a ${cur} ${fmtAccountAmount(stake)} stake. No order can be routed until 00:00 UTC. Neither your filter nor the price gate is the wall — the orders were routed, and the budget is what ran out.`;
      return `This session placed ${countedNoun(placed.toLocaleString(),'order','orders')}, and what stops the next one is the server's daily budget: ${left} of ${cap} gross buy exposure left today (UTC). No order can be routed until 00:00 UTC. Neither your filter nor the price gate is the wall — the orders were routed, and the budget is what ran out.`;
    }
    // A session has no trade cap any more (audit 156): once orders are routed it
    // stops on the take-profit, the stop loss, two losses in a row, or the user.
    return '';
  }
  // No quote this session met the minimum: the floor is the binding gate, and the
  // payout this session actually saw prices the fix. Not every request is answered
  // with a usable price — a timeout, a rejected proposal or an unclear range ends
  // without a floor comparison — so the sentence states the shortfall instead of
  // demanding that the counters add up exactly.
  if(requests>0 && meets===0 && below>0){
    const best=Number(m.bestBelowProfit);
    if(!Number.isFinite(best) || best<0) return '';
    const needed=stake+minimum;
    const ratio=Number.isFinite(minimum)&&minimum>0?best/stake:null;
    const stakeFor=ratio>0?minimum/ratio:null;
    const unanswered=Math.max(0,requests-below);
    const paidLine=unanswered===0
      ? `All ${countedNoun(requests.toLocaleString(),'quote','quotes')} paid less`
      : `${below.toLocaleString()} of ${countedNoun(requests.toLocaleString(),'quote request','quote requests')} answered with a price, none met it, and ${unanswered.toLocaleString()} had no usable price`;
    // Both ways out are settings the app itself can refuse: a bigger stake has to
    // fit the per-order caps, and a lower minimum has to clear this account's
    // floor. Naming one that the next check would block is the same dead end this
    // sentence exists to end, so each way out is stated only when it is open.
    const floor=autoProfitFloor();
    const kind=floor===REAL_MIN_USD_WIN_PROFIT?'real-money':'demo';
    const spent=` At the payout this session actually saw (${currency} ${fmtCents(best)} of profit on a ${currency} ${fmtAccountAmount(stake)} stake), `;
    const smallerMinimum=fmtCents(Math.floor(best*100)/100);
    const biggerStake=Number.isFinite(stakeFor)&&stakeFor>stake;
    const stakeNeeded=biggerStake?`a ${currency} ${fmtAccountAmount(minimum)} minimum needs a stake of about ${currency} ${fmtAccountAmount(Math.ceil(stakeFor*100)/100)}`:'';
    const minOpen=best>=floor-1e-9;
    const capStake=autoMaxStakeAllowed();
    const stakeFits=biggerStake && (capStake===null || stakeFor<=capStake+1e-9);
    let stakeText='';
    if(minOpen && stakeFits && capStake===null)
      stakeText=`${spent}${stakeNeeded} if the account's per-order limit allows it, or a minimum of ${currency} ${smallerMinimum} or less.`;
    else if(minOpen && stakeFits)
      stakeText=`${spent}${stakeNeeded}, or a minimum of ${currency} ${smallerMinimum} or less.`;
    else if(minOpen)
      stakeText=`${spent}a bigger stake cannot help: the most one order may use is ${currency} ${fmtAccountAmount(capStake)}, so a minimum of ${currency} ${smallerMinimum} or less is the only way out.`;
    else if(stakeFits)
      stakeText=`${spent}${stakeNeeded}; the minimum itself cannot come down, because a ${kind} session may not buy below ${currency} ${fmtAccountAmount(floor)}.`;
    else if(capStake!==null && biggerStake)
      return `Nothing can trade at these settings, and the minimum is what blocks it: it needs a payout of ${currency} ${fmtAccountAmount(needed)} on a ${currency} ${fmtAccountAmount(stake)} stake. ${paidLine} — the largest paid ${currency} ${fmtCents(best)}${m.bestBelowTerms?` (${m.bestBelowTerms})`:''}. No setting can trade these prices on this account: the most one order may stake is ${currency} ${fmtAccountAmount(capStake)}, which pays at most ${currency} ${fmtCents(capStake*ratio)} at this payout, and a ${kind} session may not buy below ${currency} ${fmtAccountAmount(floor)}. That is a gap between the account type and the payout, not a setting.`;
    else if(biggerStake)
      stakeText=`${spent}${stakeNeeded}, and that stake has to fit the account's per-order limit; the minimum itself cannot come down, because a ${kind} session may not buy below ${currency} ${fmtAccountAmount(floor)}.`;
    else
      stakeText=` No stake can pay this minimum at the payout this session saw (${currency} ${fmtCents(best)} of profit on a ${currency} ${fmtAccountAmount(stake)} stake), and a ${kind} session may not buy below ${currency} ${fmtAccountAmount(floor)}.`;
    return `Nothing can trade at these settings, and the minimum is what blocks it: it needs a payout of ${currency} ${fmtAccountAmount(needed)} on a ${currency} ${fmtAccountAmount(stake)} stake. ${paidLine} — the largest paid ${currency} ${fmtCents(best)}${m.bestBelowTerms?` (${m.bestBelowTerms})`:''}.${stakeText}${marginShortfallSentence()}`;
  }
  // Whichever gate refused the most checks is the one to name. These sentences used
  // to be tried in a fixed order — minimum, price, filter, agreement — so the 02:39
  // run, which refused 1,251 markets on the two-group rule and 2 on the score bar,
  // told the user their score filter was what blocked it and never mentioned the
  // rule that actually refused 1,251 times (audit 146). A tie keeps the later gate:
  // a price refusal means the earlier gates let a contract through and it was
  // priced, which is a smaller and more specific wall than "nothing qualified".
  const sentences=[];
  if(noEdge>0 && Number(m.bestEdgeNeed)>0){
    const margin=Math.max(0,Math.min(20,Number(S.auto.edgeMargin)||0));
    sentences.push({count:noEdge,text:`Nothing can trade at these settings, and the price gate is what blocks it: ${countedNoun(noEdge.toLocaleString(),'quote','quotes')} cleared your minimum and were refused on the win rate they implied. The closest supported ${fmtPercent(Number(m.bestEdgeHave))}% against ${fmtPercent(Number(m.bestEdgeNeed))}% needed${margin>0?` after your ${margin}-point margin`:''}.${marginShortfallSentence()} A larger margin accepts worse odds at a known cost; a contract that pays more per stake needs a lower win rate.`});
  }
  if(evidence>0 && Number(m.bestEvidenceNeed)>0){
    const have=Number(m.bestEvidenceHave), need=Number(m.bestEvidenceNeed);
    const breakEven=Number.isFinite(stake)&&stake>0&&Number.isFinite(minimum)&&minimum>=0?stake/(stake+minimum)*100:null;
    // The wall behind the wall: when even the widest margin this app allows is below
    // the close the filter refused, no filter that admits it can lead to a buy, and
    // saying so is more use than suggesting one.
    const capBar=breakEven===null?null:breakEven-20;
    const unreachable=capBar!==null && have<capBar-1e-9;
    sentences.push({count:evidence,text:`Nothing can trade at these settings, and your score filter is what blocks it: the closest contract supported ${fmtPercent(have)}% against the ${fmtPercent(need)}% bar once ${countedNoun(Number(m.bestEvidenceTests)||0,'check','checks')} were counted${Number(m.bestEvidenceRate)>0?`, though its ticks themselves won ${fmtPercent(Number(m.bestEvidenceRate))}% of the time — more ticks can raise the supported rate toward that, and no sample can raise it above it`:''}.${unreachable?` Even the widest margin this app allows needs ${fmtPercent(capBar)}% on this payout, ${countedNoun(Math.ceil(capBar-have),'point','points')} above what the ticks support, so a lower filter would admit contracts that still could not be bought: at ${fmtPercent(breakEven)}% break-even this payout has nothing to sell these ticks.`:' A lower filter admits more contracts; it does not make them better.'}`});
  }
  if(agreement>0){
    sentences.push({count:agreement,text:`Nothing can trade at these settings, and the two-group agreement rule is what blocks it: ${countedNoun(agreement.toLocaleString(),'market check','market checks')} had a qualifying contract but fewer than ${Number(m.bestAgreementRequired)||2} distinct groups on it${Number(m.agreementOther)>0&&Number(m.agreementSame)===0?`, and the nearest second group named a different contract family every time (${String(m.bestAgreementOther||'another contract')})`:''}. Related presets share a vote, so this is the rule working as designed, not a fault. Trading one condition at a time is the mode that does not need the second group.`});
  }
  if(sentences.length){
    const worst=sentences.reduce((a,b)=>b.count>a.count?b:a);
    return worst.text;
  }
  if(evaluations>0) return `No contract has qualified yet after ${countedNoun(evaluations.toLocaleString(),'strategy check','strategy checks')}. Nothing is being refused on price or evidence, so the strategy has not proposed a contract that passes your filter.`;
  return '';
}
function renderDemoScanMetrics(){
  const out=$('autoScanMetrics'); if(!out) return;
  const m=S.auto.mode==='account' && S.auto.sessionId?S.auto.scanMetrics:null;
  const note=$('autoScanNote');
  // A settings conflict is not a refusal and does not depend on a session: it
  // belongs on its own line, where a refusal sentence cannot be misread as its
  // cause, and it is written before the session checks so it shows either way.
  const settingsLine=$('autoScanSettingsNote');
  if(settingsLine){ let settingsNote=''; try{settingsNote=scoreFilterFloorConflict();}catch(e){ settingsNote=''; } settingsLine.textContent=settingsNote; }
  // The conclusion is written before the grid checks, because a session with no
  // counters is exactly when "nothing can trade" needs saying.
  const blockerLine=$('autoBlockerNote');
  if(blockerLine){ let blockerNote=''; try{blockerNote=tradeBlockerConclusion();}catch(e){ blockerNote=''; } blockerLine.textContent=blockerNote; }
  // A sentence that says nothing can trade should carry the way out of it, not
  // leave the user to find a button in another fold.
  renderAutoFixOffer();
  // The grid and the sentence under it must always describe the same session. A
  // restart replaces the counters; if the panel still held the old object it would
  // print an old session's reasons beside this one's numbers.
  const stale=!!m && !!m.session && !!S.auto.sessionId && m.session!==S.auto.sessionId;
  if(!m||stale){
    const html=emptyStateMarkup({compact:true,icon:'◇',title:stale?'Counts from an earlier session':'No account session yet',
      hint:stale?'These counters were replaced when the bot restarted; start it again to count this session.':'Start the auto-trader to count strategy checks, quote requests and trades in this tab.'});
    out.innerHTML=html; if(note) note.textContent=''; return;
  }
  const fields=DEMO_SCAN_FIELDS;
  const minimum=Number(S.auto.minProfit), stake=Number(S.auto.stake);
  try{renderSessionReport();}catch(e){ /* Diagnostics must never affect order flow. */ }
  let belowNote='',edgeNote='',evidenceNote='',agreementNote='';
  // Building the sentence must not be able to leave this render's grid beside the
  // previous render's text, so nothing is written unless every part of it builds.
  try{
    belowNote=m.below>0 && Number.isFinite(m.bestBelowProfit) && m.bestBelowProfit>=0 && Number.isFinite(minimum) && Number.isFinite(stake) && stake>0
      ? `Best below-minimum quote: ${S.auto.currency} ${fmtApproxAmount(m.bestBelowProfit)} for ${m.bestBelowTerms}. Your minimum is ${S.auto.currency} ${fmtAccountAmount(minimum)}, which needs a quote paying at least ${fmtPercent(minimum/stake*100)}% of the ${S.auto.currency} ${fmtAccountAmount(stake)} stake; lower quotes are skipped and no order is sent.`
      : '';
    // A quote that pays but is not worth taking is a different refusal from a quote
    // that pays too little, and the session used to count neither.
    edgeNote=m.noEdge>0 && Number.isFinite(m.bestEdgeNeed) && m.bestEdgeNeed>0 && Number.isFinite(m.bestEdgeHave) && m.bestEdgeHave>=0
      ? `${belowNote?' ':''}Closest price refusal: ${m.bestEdgeTerms} needed a ${fmtPercent(m.bestEdgeNeed)}% win rate and the held ticks supported ${fmtPercent(m.bestEdgeHave)}%${Number(m.bestEdgeMargin)>0?`; the ${Number(m.bestEdgeMargin)}-point margin was already applied, so the bar it had to clear was ${fmtPercent(Number(m.bestEdgeNeed)-Number(m.bestEdgeMargin))}%`:''}; the quote is skipped and no order is sent.`
      : '';
    // A score the ticks cannot support is a third refusal, and the one most likely
    // to end a session with no order, so it is named with the count it was judged on.
    evidenceNote=m.evidence>0
      ? `${belowNote||edgeNote?' ':''}${m.bestEvidenceNeed>0
        ? `Closest evidence refusal: ${m.bestEvidenceTerms||'an unnamed contract'} supported ${fmtPercent(Number(m.bestEvidenceHave)||0)}% against your ${fmtPercent(Number(m.bestEvidenceNeed)||0)}% bar once ${countedNoun(Number(m.bestEvidenceTests)||0,'check','checks')} were counted${Number(m.bestEvidenceRate)>0?` (its ticks won ${fmtPercent(Number(m.bestEvidenceRate))}% of the time; more ticks raise the supported rate toward that, never above it)`:''}; the contract was skipped and no order was sent.`
        : `${countedNoun(m.evidence.toLocaleString(),'contract','contracts')} the ticks could not be counted for ${Number(m.evidence)===1?'was':'were'} skipped; no order was sent.`}`
      : '';
    // The unified strategy needs two distinct logic groups on the same contract. A
    // pass where one group agreed is not a failed scan, and the panel says so.
    agreementNote=m.agreement>0 && m.bestAgreementRequired>0
      ? `${belowNote||edgeNote||evidenceNote?' ':''}Closest agreement refusal: ${m.bestAgreementTerms||'an unnamed contract'} had ${Number(m.bestAgreementGroups)||0} of the ${m.bestAgreementRequired} distinct groups the unified strategy needs${m.bestAgreementOther?`; the nearest other group put forward ${m.bestAgreementOther}, ${Number(m.bestAgreementOtherSame)>0?'the same contract family at another barrier':'a different contract family'}`:''}; the contract is skipped and no order is sent.`
      : '';
  }catch(e){ return; }
  // Written only once both halves are ready: a failure while building the
  // sentence leaves the previous grid and sentence together instead of pairing
  // this session's numbers with another render's text.
  let verdict='';
  try{verdict=quoteFloorVerdict();}catch(e){ verdict=''; }
  out.innerHTML=fields.map(([key,label])=>`<div><strong>${Number.isSafeInteger(m[key]) && m[key]>=0?m[key].toLocaleString():'—'}</strong><span>${label}</span></div>`).join('');
  if(note) note.textContent=belowNote+edgeNote+evidenceNote+agreementNote+(verdict?` ${verdict}`:'');
}
// Remember the best quote that fell below the minimum so the session can report
// how close it came; a quote that qualifies is not recorded here.
function noteBelowMinimumQuote(order,profit){
  const m=S.auto.scanMetrics, value=Number(profit);
  if(!S.auto.running || S.auto.mode!=='account' || !m || S.auto.sessionId!==order.botSessionId || !Number.isFinite(value) || value<0) return;
  if(value<=m.bestBelowProfit) return;
  // One terms shape for every contract this panel names. A barrier of 0 is a real
  // barrier (DIGITOVER 0 is the most likely contract to win), so it is tested for
  // existence, not truthiness, and the duration is named with it.
  m.bestBelowProfit=value; m.bestBelowTerms=autoOrderTerms(order);
  // Keep the price this tab was actually quoted, so a reload does not have to
  // re-learn it before the next start can correct the minimum (audit 138).
  writeQuoteEvidence({bestBelowProfit:value,bestBelowTerms:m.bestBelowTerms,requests:Number(m.requests)||0});
  try{renderDemoScanMetrics();}catch(e){ /* Diagnostics must never affect order flow. */ }
}
// Remember the price refusal that came closest to being worth taking, so the
// session can say whether a payout was merely short or nowhere near.
function recordNoEdgeRefusal(order,havePct,needPct,marginPts,ratePct,sample){
  const m=S.auto.scanMetrics;
  if(!S.auto.running || S.auto.mode!=='account' || !m || S.auto.sessionId!==order.botSessionId) return;
  if(!Number.isFinite(havePct) || !Number.isFinite(needPct) || needPct<=0) return;
  // The shortfall is what a margin has to cover, and the widest one is the binding
  // requirement: a margin set from the mildest refusal is refused again by the next
  // contract, which is how a corrected session would go back to watching.
  const gap=Math.round((needPct-havePct)*1e9)/1e9;
  if(!(gap>0)) return;
  if(m.bestEdgeGap>0 && gap<=m.bestEdgeGap+1e-9) return;
  m.bestEdgeGap=gap; m.bestEdgeHave=havePct; m.bestEdgeNeed=needPct; m.bestEdgeTerms=autoOrderTerms(order);
  m.bestEdgeRate=Number.isFinite(ratePct)&&ratePct>0&&ratePct<100?ratePct:0;
  m.bestEdgeSample=Number.isFinite(sample)&&sample>0?Math.floor(sample):0;
  // The demo edge margin lowers the bar the quote had to clear; a session that
  // still refused on price has to be able to say the margin was already spent.
  m.bestEdgeMargin=Number.isInteger(marginPts)&&marginPts>0?Math.min(20,marginPts):0;
  // Keep the widest shortfall this tab has seen, not just this session's (audit
  // 139): the next start sets the margin from it, so a reload must not wipe the one
  // number that turns a refused quote into a buy, and each start's margin covers
  // everything already measured. Percentages, so a changed stake does not change
  // what they mean.
  const stored=readQuoteEvidence();
  if(stored && stored.bestEdgeGap>0 && gap<=stored.bestEdgeGap+1e-9) return;
  writeQuoteEvidence({bestEdgeGap:Math.round(gap*10)/10,bestEdgeHave:Math.round(havePct*10)/10,bestEdgeNeed:Math.round(needPct*10)/10,
    bestEdgeTerms:m.bestEdgeTerms,bestEdgeRate:m.bestEdgeRate>0?Math.round(m.bestEdgeRate*10)/10:null,
    bestEdgeSample:m.bestEdgeSample});
}
// Remember the evidence refusal that came closest to clearing the bar, so a
// session that never quoted can say how short it was and on how many checks.
function recordEvidenceRefusal(order,havePct,needPct,tests,sessionId,sample,ratePct){
  const m=S.auto.scanMetrics;
  if(!S.auto.running || S.auto.mode!=='account' || !m || S.auto.sessionId!==sessionId) return;
  if(!Number.isFinite(havePct) || !Number.isFinite(needPct) || needPct<=0) return;
  const gap=havePct-needPct;
  if(m.bestEvidenceNeed>0 && gap<=m.bestEvidenceHave-m.bestEvidenceNeed) return;
  m.bestEvidenceHave=havePct; m.bestEvidenceNeed=needPct;
  m.bestEvidenceTests=Number.isFinite(tests)?tests:0;
  m.bestEvidenceSample=Number.isFinite(sample)&&sample>0?Math.floor(sample):0;
  // The observed rate is kept beside the bound: the bound rises toward it as ticks
  // accumulate, so only the observed rate can say a longer sample is hopeless.
  m.bestEvidenceRate=Number.isFinite(ratePct)&&ratePct>0&&ratePct<=100?ratePct:0;
  m.bestEvidenceTerms=order?autoOrderTerms(order):'';
  // Keep the closest refusal across visits too (audit 141): a score filter that
  // refuses every contract is the one wall that needs no quote to prove itself,
  // and re-learning it after a reload costs another whole session.
  const stored=readQuoteEvidence();
  if(stored && stored.bestEvidenceNeed>0 && gap<=stored.bestEvidenceHave-stored.bestEvidenceNeed) return;
  writeQuoteEvidence({bestEvidenceHave:Math.round(havePct*10)/10,bestEvidenceNeed:Math.round(needPct*10)/10,
    bestEvidenceRate:m.bestEvidenceRate>0?Math.round(m.bestEvidenceRate*10)/10:null,
    bestEvidenceTests:m.bestEvidenceTests,bestEvidenceSample:m.bestEvidenceSample,bestEvidenceTerms:m.bestEvidenceTerms});
}
// A 95% bound rises toward the observed rate as ticks accumulate, so a rate that is
// under the margin *at this sample* may clear it a few ticks later. This is the
// smallest sample whose bound would reach the target, or null when the observed rate
// itself cannot — the bound converges on the observed rate and never passes it, so no
// sample would help (audit 142).
function ticksForBound(ratePct,targetPct,tests){
  const rate=Number(ratePct), target=Number(targetPct);
  if(!Number.isFinite(rate) || !Number.isFinite(target) || rate<=0 || rate>=100) return null;
  if(rate<=target+1e-9) return null;
  const z=evidenceZ(tests), p=rate/100;
  for(let n=4;n<=EVIDENCE_COLLECT_MAX_TICKS;n++){
    const lower=wilsonLowerBound(Math.round(p*n),n,z);
    if(Number.isFinite(lower) && lower*100>=target-1e-9) return n;
  }
  return null;
}
// The evidence wall: a score filter the ticks cannot clear means no quote is ever
// requested, so items 137 and 139 (which need answered quotes) never see it and
// the session watches for as long as it is left running. This reads the closest
// refusal the session kept and decides which of the two honest answers applies:
// a lower filter that the evidence actually supports, or a rate no filter can
// make payable.
function evidenceStopEvidence(){
  if(S.auto.running!==true || S.auto.mode!=='account') return null;
  const m=S.auto.scanMetrics;
  if(!m) return null;
  const have=Number(m.bestEvidenceHave), need=Number(m.bestEvidenceNeed);
  if(Number(S.auto.trades)>0 || Number(m.requests)>0) return null;
  if(Number(m.evidence)<20 || Number(m.evaluations)<20) return null;
  if(!(have>0) || !(need>0) || have>=need) return null;
  return {have,need,tests:Number(m.bestEvidenceTests)||0,sample:Number(m.bestEvidenceSample)||0,
    rate:Number(m.bestEvidenceRate)||0,terms:String(m.bestEvidenceTerms||''),checks:Number(m.evidence)||0,source:'session'};
}
function storedEvidenceWall(){
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  if(m && Number(m.bestEvidenceNeed)>0 && m.bestEvidenceHave>0 && m.bestEvidenceHave<m.bestEvidenceNeed)
    return {have:Number(m.bestEvidenceHave),need:Number(m.bestEvidenceNeed),tests:Number(m.bestEvidenceTests)||0,
      sample:Number(m.bestEvidenceSample)||0,rate:Number(m.bestEvidenceRate)||0,terms:String(m.bestEvidenceTerms||''),source:'session'};
  const stored=readQuoteEvidence();
  if(stored && quoteEvidenceMatches(stored) && stored.bestEvidenceNeed>0 && stored.bestEvidenceHave>0 && stored.bestEvidenceHave<stored.bestEvidenceNeed)
    return {have:stored.bestEvidenceHave,need:stored.bestEvidenceNeed,tests:stored.bestEvidenceTests,
      sample:stored.bestEvidenceSample,rate:Number(stored.bestEvidenceRate)||0,terms:stored.bestEvidenceTerms,source:'stored'};
  return null;
}
// The filter the recorded evidence supports: strictly below the closest rate the
// gate actually computed, so the next pass can clear it. Null when there is no
// evidence, when the filter already admits that rate, or when even a 20-point
// margin cannot make the rate pay this payout — lowering a filter that cannot
// lead to a buy would only spend another session.
function evidenceFilterFix(stake,minimum,filter){
  if(S.auto.running) return null;
  const evidence=storedEvidenceWall();
  if(!evidence) return null;
  const s=Number(stake), m=Number(minimum), f=Number(filter);
  if(!(s>0) || !Number.isFinite(m) || m<0 || !Number.isFinite(f) || f<=0) return null;
  const breakEven=s/(s+m)*100;
  if(evidence.have<=breakEven-20+1e-9) return null;
  const needed=Math.floor(evidence.have);
  if(!Number.isFinite(needed) || needed<1 || needed>=f) return null;
  return {filter:needed,previous:f,have:evidence.have,need:evidence.need,tests:evidence.tests,sample:evidence.sample,
    terms:evidence.terms,breakEven,source:evidence.source};
}
// Remember the agreement refusal that came closest to the two-group rule, so a
// unified session that never traded can say how near the rule it came.
function recordAgreementRefusal(order,groups,required,sessionId,other){
  const m=S.auto.scanMetrics;
  if(!S.auto.running || S.auto.mode!=='account' || !m || S.auto.sessionId!==sessionId) return;
  if(!Number.isSafeInteger(groups) || groups<1 || !Number.isSafeInteger(required) || required<2) return;
  // A count of refusals says how far apart the groups were only if it also says
  // where the second group was: the same contract family at another barrier is a
  // different decision from a contract the rule would never put together.
  const otherTerms=other&&typeof other.terms==='string'?other.terms.slice(0,80):'';
  const same=!!otherTerms&&other.sameFamily===true;
  m.agreementSame=Math.min(Number.MAX_SAFE_INTEGER,(m.agreementSame||0)+(same?1:0));
  m.agreementOther=Math.min(Number.MAX_SAFE_INTEGER,(m.agreementOther||0)+(otherTerms&&!same?1:0));
  if(m.bestAgreementRequired>0 && groups<m.bestAgreementGroups) return;
  m.bestAgreementGroups=groups; m.bestAgreementRequired=required;
  m.bestAgreementTerms=order?autoOrderTerms(order):'';
  m.bestAgreementOther=otherTerms; m.bestAgreementOtherSame=same?1:0;
}
function recordDemoScanMetric(key,sessionId){
  const m=S.auto.scanMetrics;
  if(!S.auto.running || S.auto.mode!=='account' || S.auto.sessionId!==sessionId || !m || !Object.hasOwn(m,key)) return;
  m[key]=Math.min(Number.MAX_SAFE_INTEGER,m[key]+1);
  try{renderDemoScanMetrics();}catch(e){ /* Diagnostics must never affect order flow. */ }
}
function autoLog(msg,cls='info'){ S.auto.latestMessage=msg; if(S.auto.running) setAutoRunStatus(msg); const logClass=['info','win','loss','warn'].includes(cls)?cls:'info'; S.auto.log.unshift(`<div class="${logClass}">[${new Date().toLocaleTimeString()}] ${htmlEscape(msg)}</div>`); if(S.auto.log.length>120)S.auto.log.pop(); $('autoLog').innerHTML=S.auto.log.join(''); }
function clearAutoLog(){ S.auto.log=[]; if($('autoLog')) $('autoLog').innerHTML=''; }
// The log is one list for every session this tab has run, and nothing marked
// where one started: after a restart the previous session's lines sat above the
// new ones and a pasted log read as a single run whose counters belong only to
// the last session. A divider names the session, its strategy, its scope and its
// stake, and it is not a status message - it never becomes the line the user reads.
let autoSessionCount=0;
function autoLogDivider(text){
  S.auto.log.unshift(`<div class="divider">${htmlEscape(text)}</div>`);
  if(S.auto.log.length>120) S.auto.log.pop();
  const out=$('autoLog'); if(out) out.innerHTML=S.auto.log.join('');
}
function toggleAutoTrader(){ S.auto.running? stopAutoTrader('Stop button pressed.') : startAutoTrader(); }
function startAutoTrader(permit){
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return toast('Legacy automated trading is disabled in the demo-only staging test.');
  if(S.auto.running) return toast('A bot is already running. Stop it before starting another session.');
  if(autoIntentInProgress) return toast('An automation confirmation is already in progress.');
  autoIntentInProgress=true; const revision=autoIntentRevision;
  try{return startAutoTraderAttempt(permit,revision);}finally{autoIntentInProgress=false;}
}
// One button starts the session and stops it, and its colour has to follow the
// action rather than the markup: green reads as "proceed", so a running session
// left the only way out of it looking like the call to begin. The danger style is
// the same one the header gives its connecting action.
function setAutoStartAffordance(running){
  const btn=$('autoStartBtn'); if(!btn) return;
  btn.textContent=running?'■ STOP AUTO-TRADER':'▶ START AUTO-TRADER';
  btn.classList.remove(running?'btn-green':'btn-red');
  btn.classList.add(running?'btn-red':'btn-green');
}
function startAutoTraderAttempt(permit,revision){
  if(!ensureRiskSettingsCurrent()) return autoStartError('Risk settings changed or could not be verified; review and save valid limits before starting.');
  cancelReadOnlyQuoteComparison('Bot start requested; comparison stopped. No purchase sent.');
  if(S.monitor.running) return autoStartError('Stop the read-only monitor before starting the bot.');
  if(permit!==DEMO_AUTO_PERMIT && !disarmDemoAutoStart(false) && typeof sessionStorage!=='undefined') return autoStartError('Could not clear auto-start consent; close this tab or clear site data.');
  if(REAL_DATA_ONLY && !S.connected) return autoStartError('Connect a Deriv account to use the bot.');
  if(S.openContracts.some(c=>c.auto)) return autoStartError('Wait for the previous simulated bot contract to settle.');
  // Freeze every trading control before consent; later UI edits apply only to a new session.
  const c={scanTrade:!!$('autoScanTrade')?.checked,edgeMargin:edgeMarginPoints($('autoEdgeMargin')?.value),strategy:$('autoStrategy').value,symbol:$('autoSymbol').value,stake:Number($('autoStake').value),tp:Number($('autoTP').value),sl:Number($('autoSL').value),conf:Number($('autoConf').value),minProfit:Number($('autoMinProfit').value),recovery:$('autoRecovery').value,quoteSearch:!!$('autoQuoteSearch').checked,guard:!!$('autoGuard').checked,blocks:[...S.builderBlocks]};
  // Scanning every market does not depend on a chosen market, so an empty pick
  // must not block the start. A primary market is still recorded for the paths
  // that need one symbol, and the available-markets check below still applies.
  if(c.scanTrade && (!String(c.symbol||'').trim() || (Array.isArray(S.activeMarkets) && S.activeMarkets.length && !S.activeMarkets.includes(c.symbol)))) c.symbol=(Array.isArray(S.activeMarkets)&&S.activeMarkets[0])||S.selected||String(c.symbol||'');
  if(c.strategy==='custom' && c.blocks.includes('martingale')) c.recovery='martingale';
  // A stored minimum that this tab has already measured as unpayable is applied
  // here, before consent, and named inside the consent itself: the user asked to
  // press one button and confirm once, not to find a second button behind a
  // paragraph. Nothing is written to the form unless the session starts.
  const floorFix=unpayableMinimumFix(c.stake);
  if(floorFix) c.minProfit=floorFix.minimum;
  // With nothing measured at all — a first visit, or a cleared site — a demo
  // session started at the real-money floor could never quote a price it could
  // buy. It starts at the demo floor instead and says so in the same dialog.
  const demoFloorFix=floorFix?null:demoFloorStartFix(c.stake,c.minProfit);
  if(demoFloorFix) c.minProfit=demoFloorFix.minimum;
  // And the score filter, when the recorded evidence says the current one refuses
  // every contract before a quote is even asked for (audit 141). Applied before
  // the margin plan, so the plan is computed against the filter the session runs.
  const evidenceFix=evidenceFilterFix(c.stake,c.minProfit,c.conf);
  if(evidenceFix) c.conf=evidenceFix.filter;
  // And the margin, from the rate the scan recorded rather than from the filter:
  // the price gate refuses a quote whose measured floor is below break-even minus
  // the margin, so the margin is what the gap between those two numbers needs.
  const measuredFix=measuredMarginPlan(c.stake,c.minProfit,c.conf);
  // The margin is a number the payout and the measured rate decide, not a setting
  // that only grows. It was only ever raised, so a 16-point margin written for a
  // 0.09 payout (break-even 91.7%) survived the move to 0.25, where the same ticks
  // need none — and the session kept buying 16 points under an 80% break-even, a
  // declared loss of about 16% of the payout on every settled trade (audit 164).
  const marginFix=measuredFix && measuredFix.margin!==measuredFix.previousMargin && !(measuredFix.lowered && autoEdgeMarginTyped===true)?measuredFix:null;
  if(marginFix) c.edgeMargin=marginFix.margin;
  // And when the gate has already refused a quote this tab held, its own gap is the
  // smaller answer of the two: the scan's best rate can belong to a contract the
  // gate never priced, while this one was priced and refused (audit 139).
  // And the wall this record already proves, before the session spends a minute
  // finding it again.
  const unpayableNote=unpayableMinimumNote(c.stake,c.minProfit);
  const priceFix=priceGateMarginFix(c.stake,c.minProfit);
  if(priceFix && priceFix.margin>edgeMarginPoints(c.edgeMargin)) c.edgeMargin=priceFix.margin;
  // One paragraph, not two: whichever evidence set the margin is the one the
  // consent explains, so the numbers in the dialog are the numbers in the session.
  const marginFixWins=!!marginFix && (!priceFix || marginFix.margin>=priceFix.margin);
  const priceFixWins=!!priceFix && (!marginFix || priceFix.margin>marginFix.margin);
  saveAutoSettings();
  if(c.strategy==='unified' && permit===DEMO_AUTO_PERMIT) c.blocks=[];
  if(c.strategy==='unified' && c.blocks.length && !validHandoffBlocks(c.blocks)) return autoStartError('Custom flow is incomplete. Complete it or clear the builder before starting.');
  if(c.strategy==='unified' && c.blocks.some(k=>k==='martingale' || k==='stop')) return autoStartError('Unified custom signals cannot include recovery or stop blocks; use session recovery and risk settings instead.');
  const settingsError=demoAutoStartSettingsError(c,true);
  if(settingsError) return autoStartError(settingsError);
  if(c.strategy==='custom' && !validHandoffBlocks(c.blocks)) return autoStartError('Builder needs supported blocks and exactly one buy action.');
  if(!validRiskSettings(S.risk)) return autoStartError('Save valid risk settings before starting.');
  const accountMode=S.connected;
  if(accountMode){const minimumError=demoUsdMinimumError(c,S.currency,S.isDemo===true); if(minimumError) return autoStartError(minimumError);}
  if(c.scanTrade && (!accountMode || permit===DEMO_AUTO_PERMIT || !['over_under','unified'].includes(c.strategy))) return autoStartError('Market scanning requires a manually confirmed account session using Unified Strategy Bot or Over/Under Sniper.');
  // A session that cannot route a single order today would only look busy.
  const startBudget=accountMode?oauthBudgetOrders(c.stake):null;
  if(startBudget && startBudget.unlimited!==true && startBudget.orders<1) return autoStartError(oauthBudgetRefusal(startBudget));
  let scanSymbols=[], realOneDollarOverride=false;
  if(accountMode){
    if(!S.isDemo && (permit===DEMO_AUTO_PERMIT || !verifiedRealConnection || verifiedRealConnection.ws!==S.ws || verifiedRealConnection.accountId!==S.accountId || verifiedRealConnection.currency!==S.currency)) return autoStartError('Real account identity could not be verified. Reconnect before starting.');
    if(REAL_DATA_ONLY && (!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(c.symbol))) return autoStartError(c.scanTrade?'No available Deriv market is ready to scan yet.':'Wait for an available Deriv market before starting the bot.');
    if(REAL_DATA_ONLY && !subscribeLiveSymbol(c.symbol)) return autoStartError('Could not subscribe to the selected market.');
    if(S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || !S.accountId || !S.currency || !Number.isFinite(S.balance) || S.balance<=0) return autoStartError('Connect and authorize an account with a valid balance.');
    if(S.manualOrder || S.uncertainOrder || (Array.isArray(S.accountContracts) && S.accountContracts.some(x=>x.accountId===S.accountId && x.status==='OPEN'))) return autoStartError('Resolve pending or locally tracked open account contracts before starting.');
    // Buying below break-even is a concession the user must be able to see and the
    // demo account must be the one paying for it; real money keeps the strict rule.
    if(c.strategy==='multi_market' || c.recovery==='kelly') return autoStartError('Multi-market and Kelly modes are simulator-only.');
    if(c.stake>S.balance) return autoStartError(`Base stake exceeds the last received account balance (${S.currency} ${fmtAccountAmount(S.balance)}).`);
    realOneDollarOverride=!S.isDemo && c.stake===1 && c.stake>S.balance*S.risk.maxStakePct/100;
    if(c.stake>S.balance*S.risk.maxStakePct/100 && !realOneDollarOverride) return autoStartError(`Base stake exceeds Risk Manager's ${S.risk.maxStakePct}% of balance limit (approximately ${S.currency} ${fmtApproxAmount(S.balance*S.risk.maxStakePct/100)} at the last received balance). Review Max Stake % of Balance in Risk Manager.`);
    if(c.stake>c.sl) return autoStartError('Base stake exceeds the Auto-Trader stop loss. Review Bot settings.');
    if(c.stake>S.risk.dailyLoss) return autoStartError('Base stake exceeds the Risk Manager bot session loss limit.');
    if(c.scanTrade){
      const subscribed=new Set(Object.values(S.tickRequests||{}));
      scanSymbols=SYMBOLS.filter(m=>S.activeMarkets?.includes(m.sym) && subscribed.has(m.sym)).slice(0,AUTO_SCAN_MARKET_LIMIT).map(m=>m.sym);
      if(!scanSymbols.length) return autoStartError('No subscribed markets are available to scan.');
    }
    const accountAtConfirm=S.accountId, currencyAtConfirm=S.currency, wsAtConfirm=S.ws, demoAtConfirm=S.isDemo, verifiedAtConfirm=verifiedRealConnection, riskAtConfirm=JSON.stringify(S.risk);
    const confirmed=permit===DEMO_AUTO_PERMIT || window.confirm(`START AUTOMATED DERIV ${demoAtConfirm?'DEMO':'REAL-MONEY'} TRADING?${demoAtConfirm?'':'\nREAL MONEY IS AT RISK. Losses are possible and not limited by local controls.'}${realOneDollarOverride?`\n$1 STAKE EXCEPTION: this session permits an exact $1 stake above your ${S.risk.maxStakePct}% maximum stake setting. At the last received USD ${fmtAccountAmount(S.balance)} balance, losing $1 is approximately ${fmtPercent(100/S.balance)}% of the balance. Larger stakes still require the percentage limit. Other limits still apply.`:''}${demoAtConfirm&&!floorFix?recoveryWaitNote(c.minProfit):''}${demoAtConfirm && c.minProfit<DEMO_RECOVERY_WIN_PROFIT?`\nReduced DEMO profit minimum: a $1.00 loss at $${Number(c.minProfit).toFixed(2)} per win needs about ${Math.ceil(DEMO_MIN_USD_STAKE/Math.max(Number(c.minProfit),0.01))} wins to recover, ignoring adjustments. $${DEMO_RECOVERY_WIN_PROFIT.toFixed(2)} per win is ${DEMO_RECOVERY_WINS} wins.`:''}\nAccount: ${accountAtConfirm} (${currencyAtConfirm})\nStrategy: ${STRATEGIES[c.strategy]} on ${c.scanTrade?'approved subscribed markets: '+scanSymbols.join(', '):c.symbol}\n${c.scanTrade?(c.strategy==='unified'?'The first agreeing market in rotating order is checked; other qualifying markets can be re-evaluated after a skip using fresh data. No score ranking. Markets are fixed for this session.\n':'Highest eligible historical frequency is chosen; it is not a forecast. Markets are fixed for this session.\n'):''}${rejectedDemoDurations.filter(x=>x.ws===S.ws && x.accountId===S.accountId && x.currency===S.currency).length?'Exact contracts previously rejected, not listed, outside reported ranges or unverified will be skipped for this connection, and a tick contract type Deriv does not list on a market is skipped there at every barrier until reconnect; see Check market contracts.\n':''}Initial stake: ${c.stake}; no trade cap; take profit: ${c.tp}; maximum session loss: ${c.sl}; stop after ${consecutiveLossLimit()} consecutive settled loss${consecutiveLossLimit()===1?'':'es'}${consecutiveLossLimit()<AUTO_MAX_CONSECUTIVE_LOSSES?' (Risk Manager is stricter than two)':''}; minimum strategy score: ${c.conf}%; recovery: ${c.recovery}; minimum quoted win profit: ${c.minProfit}; quote search: ${c.quoteSearch?'up to 18 Over/Under quotes':'off'}; drawdown guard: ${c.guard?'on':'off'}.${c.strategy==='custom'?'\nBuilder blocks: '+c.blocks.map(k=>BLOCKS[k]?.label||'unknown').join(' → '):''}${c.strategy==='unified'?'\nUnified: below-minimum exact quotes pause for 30, 60 or 120 seconds after repeated low quotes; a below-minimum Differs quote pauses all Differs barriers on that market, duration and stake. Duration rejections pause the same market/type/duration across barriers. Other markets and types remain eligible; different barriers may have different payouts. Improved quotes may be missed during a pause. Quotes can change. At least two distinct logic groups must agree on the same contract and duration. Related presets share a vote. Opposite directions or different barriers/durations in the same contract family block that family; unrelated single-group signals do not. Multiple qualifying contracts wait. Conditional fifth-tick methods use overlapping observations from the same feed, including samples conditioned on the last price movement; they are not independent evidence or a forecast. Recovery presets share related votes; simulator-only scanner is excluded. Custom signal blocks: '+(c.blocks.length?c.blocks.map(k=>BLOCKS[k]?.label||'unknown').join(' → '):'none')+'. Recovery and stop blocks are not supported here. No quote search. Agreement is not a prediction.':''}${edgeMarginConsentNote({...c,currency:currencyAtConfirm},demoAtConfirm)}${edgeMarginBleedNote({...c,currency:currencyAtConfirm})}\nRisk settings: session loss ${S.risk.dailyLoss}, max stake ${S.risk.maxStakePct}% of balance, max loss streak ${S.risk.maxLossStreak}, timer ${S.risk.timer} minutes.${oauthLimitNote()}${oauthBudgetNote(c.stake)}${smallBalanceExposureNote()}${autoMinimumShareNote({...c,currency:currencyAtConfirm})}${autoPayoutFeasibilityNote({...c,currency:currencyAtConfirm})}${edgeGateArithmeticNote({...c,currency:currencyAtConfirm,scanSymbols})}${autoRecoveryCapNote({...c,currency:currencyAtConfirm})}\nA quote below the minimum pauses that exact contract for 30 seconds, up to 120 seconds after repeats, so it is not requested again immediately; other contracts and markets stay eligible. Quotes can improve or worsen during a pause. In an Over/Under Sniper session, before pausing it, up to three other barriers of the same contract type that also meet your score filter are quoted in the same pass, and the bot can buy the first of those quotes that pays at least your minimum; requesting a quote costs nothing and no contract is bought below the minimum.\n\n\nA fully echoed InvalidBarrier quote rejection skips that exact contract until reconnect; other validation errors stop the bot.\nScores are counts of held ticks, not forecasts: before a quote is asked for, the contract must clear your ${c.conf}% filter at 95% confidence after counting every contract that pass examined, so a hot window is not enough.\n${hasBuyLock()?'':'Cross-tab coordination is unavailable in this browser; avoid other tabs.\n'}Real automation stops if browser timer callbacks are delayed over 10 seconds, when detected; submitted contracts may still settle. Browser or network interruptions cannot be prevented. Orders will be placed automatically. Limits only track this browser session and cannot guarantee protection; other account activity is not included. This experimental flow needs further live verification. Continue?${floorFix?`

MINIMUM LOWERED TO ${S.currency} ${fmtAccountAmount(floorFix.minimum)} FROM ${S.currency} ${fmtAccountAmount(floorFix.previous)}\nYour minimum of ${S.currency} ${fmtAccountAmount(floorFix.previous)} needs a payout of ${S.currency} ${fmtAccountAmount(floorFix.previous+floorFix.stake)} on a ${S.currency} ${fmtAccountAmount(floorFix.stake)} stake. ${countedNoun(floorFix.quotes.toLocaleString(),'quote','quotes')} ${floorFix.source==='stored'?'this tab saw before the last reload':'this tab saw'} paid less${floorFix.terms?`; the largest paid ${S.currency} ${fmtAccountAmount(floorFix.best)} (${floorFix.terms})`:''}. ${floorFix.minimum>floorFix.measured+1e-9
  ?`The session starts at ${S.currency} ${fmtAccountAmount(floorFix.minimum)} — ${Math.ceil(floorFix.stake/floorFix.minimum)} wins to one ${S.currency} ${fmtAccountAmount(floorFix.stake)} loss — rather than at the ${S.currency} ${fmtAccountAmount(floorFix.measured)} those quotes paid, because a win that size needs about ${Math.ceil(floorFix.stake/Math.max(floorFix.measured,0.01))} of them. Fewer quotes will qualify.`
  :`The session starts with the lower minimum so those quotes can be considered.`} Cancel keeps ${S.currency} ${fmtAccountAmount(floorFix.previous)}.`:''}${demoFloorFix?`\n\nMINIMUM SET TO ${S.currency} ${fmtAccountAmount(demoFloorFix.minimum)} FROM ${S.currency} ${fmtAccountAmount(demoFloorFix.previous)}\nA ${S.currency} ${fmtAccountAmount(demoFloorFix.previous)} win needs a payout of ${S.currency} ${fmtAccountAmount(demoFloorFix.previous+demoFloorFix.stake)} on a ${S.currency} ${fmtAccountAmount(demoFloorFix.stake)} stake, which these tick contracts do not pay. The session starts at ${S.currency} ${fmtAccountAmount(demoFloorFix.minimum)} instead: a win that size needs about ${Math.ceil(demoFloorFix.winsToRecover).toLocaleString()} wins to recover one ${S.currency} ${fmtAccountAmount(demoFloorFix.stake)} loss, so you are not trading twelve of them for one loss. Fewer quotes qualify at this minimum — a contract that pays less is skipped and the next one is tried — and the price gate still refuses any quote whose ticks do not support its break-even. Type a lower minimum in Bot settings if you would rather have small wins; ${S.currency} ${fmtAccountAmount(demoFloorFix.floor)} is the absolute floor. Cancel keeps ${S.currency} ${fmtAccountAmount(demoFloorFix.previous)}.`:''}${unpayableNote}${evidenceFix?`\n\nSCORE FILTER SET TO ${fmtPercent(evidenceFix.filter)}% FROM ${fmtPercent(evidenceFix.previous)}%\nThe closest contract this tab checked held ${fmtPercent(evidenceFix.have)}% at 95% confidence once ${countedNoun(evidenceFix.tests.toLocaleString(),'check','checks')} were counted (${evidenceFix.terms||'contract not recorded'}${evidenceFix.sample>0?`, ${countedNoun(evidenceFix.sample.toLocaleString(),'tick','ticks')}`:''}); your ${fmtPercent(evidenceFix.previous)}% filter refused it without asking for a quote. The start sets the filter to ${fmtPercent(evidenceFix.filter)}%, which that evidence supports. The price gate still decides every purchase — a lower filter asks for quotes, it does not buy them. Cancel keeps ${fmtPercent(evidenceFix.previous)}%.`:''}${marginFixWins?marginConsentNote(marginFix):''}${accountMode && S.isDemo===true && !marginFix && !priceFix && edgeMarginPoints(c.edgeMargin)<20?`\n\nMARGIN NOT SET YET\nNothing has been measured on this page, so no margin can be justified until a quote is priced. The session asks for one quote; if the ticks behind it fall short of the break-even that quote needs, the session sets the margin to that shortfall itself — at most the 20 points this app allows — and keeps running, and it says the number in the log when it does. A bet below break-even loses on average, so that margin is a declared concession, not an edge. If the shortfall needs more than 20 points, the session stops and says so. Cancel keeps ${edgeMarginPoints(c.edgeMargin)}.`:''}${priceFixWins?`\n\nMARGIN RAISED TO ${priceFix.margin} POINT(S) FROM ${priceFix.previous}\nA quote this tab already had priced was refused because its ticks supported ${fmtPercent(priceFix.have)}% at 95% confidence against the ${fmtPercent(priceFix.need)}% break-even that quote needed — a gap of ${Math.round(priceFix.gap*10)/10} points. The start sets ${countedNoun(priceFix.margin,'point','points')} of margin to cover it, at a declared cost of about ${S.currency} ${fmtCents(priceFix.bleed)} per settled trade on a ${S.currency} ${fmtAccountAmount(priceFix.payout)} payout${priceFix.source==='stored'?' (measured before the last reload)':''}. Betting below break-even loses on average; this is the concession that lets an order be placed, not an edge. Cancel keeps ${priceFix.previous}.`:''}`);
    if(!confirmed){setAutoRunStatus('Not started: confirmation cancelled.'); return;}
    if(floorFix||demoFloorFix||marginFix||priceFix||evidenceFix){
      if(floorFix){ const el=$('autoMinProfit'); if(el) el.value=String(floorFix.minimum); }
      else if(demoFloorFix){ const el=$('autoMinProfit'); if(el) el.value=String(demoFloorFix.minimum); }
      if(evidenceFix){ const el=$('autoConf'); if(el) el.value=String(evidenceFix.filter); }
      if(marginFix||priceFix){ const el=$('autoEdgeMargin'); if(el) el.value=String(c.edgeMargin); }
      saveAutoSettings(); try{renderAutoStartSummary();}catch(e){ /* Visual refresh only. */ }
    }
    if(revision!==autoIntentRevision || S.auto.running || S.monitor.running || readDemoAutoStart()) return autoStartError('Session or automation consent changed; bot was not started.');
    if(c.scanTrade && scanSymbols.some(sym=>!S.activeMarkets?.includes(sym) || !Object.values(S.tickRequests||{}).includes(sym))) return autoStartError('Approved market subscriptions changed; review and start again.');
    if(!S.connected || S.isDemo!==demoAtConfirm || (!demoAtConfirm && verifiedRealConnection!==verifiedAtConfirm) || S.accountId!==accountAtConfirm || S.currency!==currencyAtConfirm || S.ws!==wsAtConfirm || wsAtConfirm.readyState!==1 || S.manualOrder || S.uncertainOrder || (S.accountContracts||[]).some(x=>x.accountId===accountAtConfirm && x.status==='OPEN') || JSON.stringify(S.risk)!==riskAtConfirm || !Number.isFinite(S.balance) || c.stake>S.balance || (c.stake>S.balance*S.risk.maxStakePct/100 && !realOneDollarOverride) || (REAL_DATA_ONLY && !S.activeMarkets?.includes(c.symbol))) return autoStartError('Account, market, balance or risk settings changed; bot was not started.');
  }else if(c.recovery!=='kelly'){
    const riskError=checkSimulationRisk(c.stake); if(riskError) return autoStartError(riskError);
  }
  const startedAt=Date.now();
  if(!Number.isFinite(startedAt) || startedAt<0) return autoStartError('Browser clock is invalid; bot was not started.');
  // A gap that predates this session is not a new interruption of this bot.
  // Discard old observations before marking it running; it must warm up again.
  if(accountMode && REAL_DATA_ONLY && Number.isFinite(S.tickTimes[c.symbol])){
    const age=startedAt-S.tickTimes[c.symbol];
    if(age<0) return autoStartError('Browser clock changed; wait for a valid market feed before starting.');
    if(age>MARKET_FRESH_MS) handleTickFeedGap(c.symbol);
  }
  // Begin scheduler monitoring at consent, not at a historical timer gap.
  if(accountMode && !S.isDemo){const heartbeatNow=brokerMonotonicNow();feedHeartbeatLast=Number.isFinite(heartbeatNow)?heartbeatNow:null;}
  const autoSessionId=`${startedAt}-${Math.random().toString(36).slice(2)}`;
  S.auto={...S.auto,edgeMargin:c.edgeMargin||0,running:true,mode:accountMode?'account':'simulation',accountId:accountMode?S.accountId:'',currency:accountMode?S.currency:'USD',confirmedReal:accountMode && !S.isDemo,edgeMarginUnsized:accountMode && S.isDemo===true && !marginFix && !priceFix,realOneDollarOverride:accountMode && realOneDollarOverride,confirmedWs:accountMode?S.ws:null,sessionId:autoSessionId,statsResetAt:null,lastDecisionTick:-1,scanTrade:c.scanTrade,scanSymbols,scanCounts:{},scanResets:[],quoteCooldowns:[],scanEvaluations:{},evidenceExtension:null,scanMetrics:accountMode?newDemoScanMetrics(autoSessionId):null,lastScanSymbol:'',startedAt,lastClockAt:startedAt,endedAt:null,stopReason:'',startBalance:S.balance,strategy:c.strategy,symbol:c.symbol,stake:c.stake,minProfit:c.minProfit,quoteSearch:c.quoteSearch,guard:c.guard,blocks:c.blocks,tp:c.tp,sl:c.sl,conf:c.conf,recovery:c.recovery,trades:0,wins:0,losses:0,breakEven:0,grossWins:0,grossLosses:0,pnl:0,totalStake:0,totalPayout:0,recoveryState:{},curStake:c.stake,lossStreak:0};
  $('autoBadge').textContent=accountMode?(S.isDemo?'DEMO ACCOUNT RUNNING':'REAL ACCOUNT RUNNING'):'SIMULATOR RUNNING'; $('autoBadge').classList.add('is-running');
  $('autoPill').textContent='ON'; setAutoStartAffordance(true);
  if(c.scanTrade && $('autoScanDetails')) $('autoScanDetails').open=true;
  renderDemoScanMetrics(); renderSessionReport();
  // The opening line names the stake in the session's money and ends its own
  // sentence: it read ", stake 1, recovery none" and then ran straight into the
  // budget note, which the log box renders on the same line as one sentence.
  autoLog(`▶ ${accountMode?(S.isDemo?'DERIV DEMO':'DERIV REAL MONEY'):'SIMULATOR'} Auto-Trader started — ${STRATEGIES[S.auto.strategy]} on ${S.auto.scanTrade?'approved markets '+S.auto.scanSymbols.join(', '):S.auto.symbol}, stake ${S.auto.currency||'USD'} ${fmtAccountAmount(S.auto.stake)}, recovery ${S.auto.recovery||'none'}.${oauthBudgetNote(c.stake)}`,'warn');
  // The list is newest-first, so this lands above the start line it belongs to:
  // every session in the one log begins at a visible edge.
  autoSessionCount++;
  autoLogDivider(`Session ${autoSessionCount} started`);
  setAutoRunStatus('Running: waiting for recent verified ticks and a qualifying signal.');
  toast(accountMode?(S.isDemo?'▶ Deriv demo Auto-Trader running':'▶ Real-money Auto-Trader running'):'▶ Simulated Auto-Trader running');
}
function checkAutoTimer(){
  if(!S.auto.running) return;
  if(!ensureRiskSettingsCurrent()) return;
  const now=Date.now(), started=S.auto.startedAt, previous=S.auto.lastClockAt ?? started;
  if(!Number.isFinite(now) || !Number.isFinite(started) || !Number.isFinite(previous) || now<started || now<previous){
    autoLog('Browser clock changed or is invalid; check any open contract in Deriv.','warn'); stopAutoTrader('Browser clock changed or is invalid; check any open contract in Deriv.'); return;
  }
  S.auto.lastClockAt=now;
  if(S.risk.timer>0 && now-started>=S.risk.timer*60000){ autoLog('Session timer reached; any open contract may still settle.','warn'); stopAutoTrader('Session timer reached; any open contract may still settle.'); }
}
function stopAutoTrader(reason='Stop reason was not recorded.'){  // The stop line is the one sentence that explains a finished session, and the
  // report repeats it. A caller that computed nothing must not leave "Stopped: "
  // and a bare timestamp in the log, nor "still running" in the report.
  reason=reason===undefined||reason===null?'Stop reason was not recorded.':String(reason);
  if(!reason.trim()) reason='Stop reason was not recorded.';
  autoIntentRevision++; const wasRunning=S.auto.running, lastEvent=S.auto.latestMessage; const disarmed=disarmDemoAutoStart(false); if(!disarmed) toast('Could not clear auto-start consent; close this tab or clear site data.'); S.auto.running=false; S.auto.endedAt=Date.now(); S.auto.stopReason=reason; if(S.manualOrder && S.manualOrder.kind==='auto' && ['offerings','proposal','balance','locking'].includes(S.manualOrder.phase)){ const dropped=S.manualOrder, unanswered=dropped.phase==='offerings'||dropped.phase==='proposal'; releaseBuyLock(dropped); S.manualOrder=null; renderAccountTracking(); // A pending quote is otherwise cleared without a word, so a log that ends on "Account quote requested …" and then the stop line leaves the reader to guess whether that quote was bought. The 4:24 session asked for 1HZ100V DIGITOVER barrier 2 at 4:24:11 and stopped thirteen seconds later on a stale feed (audit 182). Only the two phases that cannot have sent a buy say so; balance and locking may have one in flight and keep the existing caution.
  if(unanswered) autoLog(dropped.phase==='offerings'?`Contract durations for ${autoOrderTerms(dropped)} were requested and never answered; no quote was asked and no purchase was sent.`:`The quote requested for ${autoOrderTerms(dropped)} was never answered; no purchase was sent.`,'warn'); } try{renderSessionReport();}catch(e){ /* Diagnostics must never block stopping. */ } const outstanding=autoSessionOutstanding(); const hasOutstanding=outstanding.pending||outstanding.open.length>0; $('autoBadge').textContent='STOPPED'; $('autoBadge').classList.remove('is-running'); $('autoPill').textContent='OFF'; setAutoStartAffordance(false); const stoppedText='■ Auto-Trader stopped: '+reason+(hasOutstanding?' A submitted or open contract may still settle.':''); // The stop is usually triggered by the sentence it reports, and that sentence was just logged: a second line repeated it word for word (audit 155). Mark that line as the stop instead of writing the same text twice.
  const repeated=wasRunning && lastEvent===reason && S.auto.log.length>0;
  if(repeated){ S.auto.log[0]=`<div class="warn">[${new Date().toLocaleTimeString()}] ${htmlEscape(stoppedText)}</div>`; if($('autoLog')) $('autoLog').innerHTML=S.auto.log.join(''); }
  else autoLog(stoppedText,'warn'); // A stop is often triggered by the very message it reports, so replaying the last
// event would repeat the reason word for word in the one line the user reads. Only
// a genuinely earlier event is worth naming.
  setAutoRunStatus('Stopped: '+reason+(hasOutstanding?' A submitted or open contract may still settle.':'')+(wasRunning && lastEvent && lastEvent!==reason?' Last event: '+lastEvent:'')); }
// Historical conditional counts, not broker outcomes or predictions. Each
// sample pairs an earlier occurrence of the current digit with the fifth later
// observed tick. Samples can overlap and use the same feed as other signals.
function conditionalFifthTickSignal(sym,ticks,family){
  if(!Array.isArray(ticks) || ticks.length<50 || (REAL_DATA_ONLY && (S.feed!=='deriv' || !Number.isInteger(S.precisionKnown[sym]))) || ticks.some(t=>typeof t!=='number' || !Number.isFinite(t) || t<=0)) return null;
  const digits=ticks.map(t=>lastDigit(t,sym)), current=digits.at(-1), freq=Array(10).fill(0);
  let count=0;
  for(let i=0;i+5<digits.length;i++) if(digits[i]===current){freq[digits[i+5]]++;count++;}
  if(count<30) return null;
  const choose=candidates=>{
    candidates.sort((a,b)=>b.hits-a.hits);
    if(candidates.length<2 || candidates[0].hits===candidates[1].hits) return null;
    const c=candidates[0];return {type:c.type,barrier:c.barrier,duration:5,win:100*c.hits/count,reason:`Conditional fifth-tick observations after digit ${current}: ${c.hits}/${count} historical matches. Same feed, overlapping samples; not a forecast.`};
  };
  if(family==='parity'){
    const even=freq.reduce((sum,n,d)=>sum+(d%2===0?n:0),0);
    return choose([{type:'DIGITEVEN',barrier:0,hits:even},{type:'DIGITODD',barrier:0,hits:count-even}]);
  }
  if(family==='diff') return choose(freq.map((n,d)=>({type:'DIGITDIFF',barrier:d,hits:count-n})));
  if(family==='over-under'){
    const candidates=[];
    for(let b=0;b<10;b++){
      if(b<9) candidates.push({type:'DIGITOVER',barrier:b,hits:freq.slice(b+1).reduce((a,n)=>a+n,0)});
      if(b>0) candidates.push({type:'DIGITUNDER',barrier:b,hits:freq.slice(0,b).reduce((a,n)=>a+n,0)});
    }
    return choose(candidates);
  }
  return null;
}
// Historical fifth-tick samples conditioned on the immediately preceding
// price direction, not the last digit. Flats count in the denominator and are
// neither Rise nor Fall. Samples overlap and share the same live feed as all
// other groups; this is not independent evidence, a settlement, or a forecast.
function movementConditionalFifthTickSignal(sym,ticks,family){
  if(!Array.isArray(ticks) || ticks.length<50 || (REAL_DATA_ONLY && (S.feed!=='deriv' || !Number.isInteger(S.precisionKnown[sym]))) || ticks.some(t=>typeof t!=='number' || !Number.isFinite(t) || t<=0)) return null;
  const direction=Math.sign(ticks.at(-1)-ticks.at(-2));
  if(direction===0) return null;
  const freq=Array(10).fill(0); let count=0, rises=0, falls=0;
  for(let i=1;i+5<ticks.length;i++){
    if(Math.sign(ticks[i]-ticks[i-1])!==direction) continue;
    const end=ticks[i+5]; freq[lastDigit(end,sym)]++; count++;
    if(end>ticks[i]) rises++; else if(end<ticks[i]) falls++;
  }
  if(count<30) return null;
  const choose=candidates=>{
    candidates.sort((a,b)=>b.hits-a.hits);
    if(candidates.length<2 || candidates[0].hits===candidates[1].hits) return null;
    const c=candidates[0]; return {type:c.type,barrier:c.barrier,duration:5,win:100*c.hits/count,reason:`After a ${direction>0?'rise':'fall'}: ${c.hits}/${count} historical fifth-tick observations. Same feed, overlapping samples; not a forecast.`};
  };
  if(family==='rise-fall') return choose([{type:'CALL',barrier:0,hits:rises},{type:'PUT',barrier:0,hits:falls}]);
  if(family==='parity'){
    const even=freq.reduce((sum,n,d)=>sum+(d%2===0?n:0),0);
    return choose([{type:'DIGITEVEN',barrier:0,hits:even},{type:'DIGITODD',barrier:0,hits:count-even}]);
  }
  if(family==='over-under'){
    const candidates=[];
    for(let b=0;b<10;b++){
      if(b<9) candidates.push({type:'DIGITOVER',barrier:b,hits:freq.slice(b+1).reduce((a,n)=>a+n,0)});
      if(b>0) candidates.push({type:'DIGITUNDER',barrier:b,hits:freq.slice(0,b).reduce((a,n)=>a+n,0)});
    }
    return choose(candidates);
  }
  return null;
}
function autoDecision(sym, strat=S.auto.strategy, ticks=S.ticks[sym]||[], blocks=S.builderBlocks, evaluationCache=null){
  if(strat==='unified') return unifiedStrategyDecision(sym,ticks,S.auto.conf,autoDecision,blocks);
  if(strat==='conditional_diff_5') return conditionalFifthTickSignal(sym,ticks,'diff');
  if(strat==='conditional_parity_5') return conditionalFifthTickSignal(sym,ticks,'parity');
  if(strat==='conditional_over_5') return conditionalFifthTickSignal(sym,ticks,'over-under');
  if(strat==='movement_rise_fall_5') return movementConditionalFifthTickSignal(sym,ticks,'rise-fall');
  if(strat==='movement_parity_5') return movementConditionalFifthTickSignal(sym,ticks,'parity');
  if(strat==='movement_over_5') return movementConditionalFifthTickSignal(sym,ticks,'over-under');
  // Within one unified evaluation the inputs are identical. Never reuse this
  // cache across ticks, markets, pre-buy rechecks or separately injected evaluators.
  const st=evaluationCache?(evaluationCache.stats||(evaluationCache.stats=digitStats(sym,ticks))):digitStats(sym,ticks);
  if(ticks.length<50 || (REAL_DATA_ONLY && S.feed==='deriv' && S.precisionKnown[sym]===undefined)) return null;
  if(strat==='titan_ai'){
    // Use observed frequencies on the selected symbol, not an invented 70% fallback.
    if(st.n<50) return null;
    let best=null;
    for(let b=1;b<=8;b++){
      for(const candidate of [{type:'DIGITOVER',barrier:b,win:st.over[b]},{type:'DIGITUNDER',barrier:b,win:st.under[b]}]){
        if(!best || candidate.win>best.win) best=candidate;
      }
    }
    return {...best, reason:`Titan frequency scan on ${sym} (${st.n} ticks; not a forecast)`};
  }
  if(strat==='over_under'){ let best={type:'DIGITOVER',barrier:5,win:50}; for(let b=0;b<10;b++){ if(st.over[b]>best.win)best={type:'DIGITOVER',barrier:b,win:st.over[b]}; if(st.under[b]>best.win)best={type:'DIGITUNDER',barrier:b,win:st.under[b]}; } return {...best,reason:`Over/Under observed frequency ${best.win.toFixed(1)}% on ${st.n} ticks`}; }
  if(strat==='even_odd'){ return st.evenPct>st.oddPct? {type:'DIGITEVEN',barrier:0,win:st.evenPct,reason:`Even ${st.evenPct.toFixed(1)}% vs Odd ${st.oddPct.toFixed(1)}%`}:{type:'DIGITODD',barrier:0,win:st.oddPct,reason:`Odd ${st.oddPct.toFixed(1)}% vs Even ${st.evenPct.toFixed(1)}%`}; }
  if(strat==='matches'){ const sorted=Object.entries(st.match).sort((a,b)=>a[1]-b[1]); return {type:'DIGITDIFF',barrier:+sorted[0][0],win:100-sorted[0][1],reason:`Coldest digit ${sorted[0][0]} at ${sorted[0][1].toFixed(1)}% — observed non-match ${(100-sorted[0][1]).toFixed(1)}%`}; }
  if(strat==='rise_fall'||strat==='step'){ if(st.riseAllPct===st.fallAllPct) return null; return st.riseAllPct>st.fallAllPct? {type:'CALL',barrier:0,win:st.riseAllPct,reason:`Observed rise frequency ${st.riseAllPct.toFixed(1)}% including flat moves`}:{type:'PUT',barrier:0,win:st.fallAllPct,reason:`Observed fall frequency ${st.fallAllPct.toFixed(1)}% including flat moves`}; }
  if(strat==='rsi'){ const r=rsi(ticks); if(r!=null&&r<30) return {type:'CALL',barrier:0,win:100-r,reason:`RSI oversold ${r.toFixed(0)}`}; if(r!=null&&r>70) return {type:'PUT',barrier:0,win:r,reason:`RSI overbought ${r.toFixed(0)}`}; return null; }
  if(strat==='dcircles'){ const cold=st.freq.indexOf(Math.min(...st.freq)); return {type:'DIGITDIFF',barrier:cold,win:100-st.freq[cold]/st.n*100,reason:`D-Circles: least frequent digit ${cold} — Differs`}; }
  if(strat==='boom_crash'){ const recent=ticks.slice(-10); if(recent[0]<=0) return null; const spike=Math.abs(recent[recent.length-1]-recent[0])/recent[0]; if(spike>0.002){ const down=recent[recent.length-1]>recent[0]; return {type:down?'PUT':'CALL',barrier:0,win:down?st.fallAllPct:st.riseAllPct,reason:`Price change ${(spike*100).toFixed(2)}%; score is observed one-tick direction frequency including flat moves`}; } return null; }
  if(strat==='digit_ensemble'){
    const last=st.digits[st.digits.length-1];
    let occurrences=0, evenAfter=0;
    for(let i=0;i<st.digits.length-1;i++){
      if(st.digits[i]===last){ occurrences++; if(st.digits[i+1]%2===0) evenAfter++; }
    }
    const momentum=rsi(ticks);
    if(occurrences<5 || momentum==null || momentum<30 || momentum>70) return null;
    const evenScore=0.7*(evenAfter/occurrences*100)+0.3*st.evenPct;
    return evenScore>=50
      ? {type:'DIGITEVEN',barrier:0,win:evenScore,reason:`Ensemble: ${occurrences} transitions after ${last}; RSI filter passed`}
      : {type:'DIGITODD',barrier:0,win:100-evenScore,reason:`Ensemble: ${occurrences} transitions after ${last}; RSI filter passed`};
  }
  if(strat==='one_tick_momentum'){
    const recent=ticks.slice(-11); let up=0,down=0;
    for(let i=1;i<recent.length;i++){ if(recent[i]>recent[i-1]) up++; else if(recent[i]<recent[i-1]) down++; }
    if(up===down) return null;
    const rising=up>down, score=100*Math.max(up,down)/(recent.length-1);
    return {type:rising?'CALL':'PUT',barrier:0,win:score,duration:1,reason:`One-tick momentum: ${up} rises and ${down} falls in the last 10 moves`};
  }
  if(strat==='macd_cross'){
    const prev=macd(ticks.slice(0,-1)), cur=macd(ticks);
    if(!prev || !cur) return null;
    if(prev.hist<=0 && cur.hist>0) return {type:'CALL',barrier:0,win:st.riseAllPct,reason:'MACD crossed above signal; score is observed rise frequency'};
    if(prev.hist>=0 && cur.hist<0) return {type:'PUT',barrier:0,win:st.fallAllPct,reason:'MACD crossed below signal; score is observed fall frequency'};
    return null;
  }
  if(strat==='bb_squeeze'){
    const prior=ticks.slice(0,-1), band=bollinger(prior), reference=bollinger(prior.slice(0,-20));
    if(!band || !reference || reference.upper<=reference.lower || band.upper-band.lower>(reference.upper-reference.lower)*0.8) return null;
    const last=ticks[ticks.length-1];
    if(last>band.upper) return {type:'CALL',barrier:0,win:st.riseAllPct,reason:'Price broke above previous bands after a relative squeeze'};
    if(last<band.lower) return {type:'PUT',barrier:0,win:st.fallAllPct,reason:'Price broke below previous bands after a relative squeeze'};
    return null;
  }
  if(strat==='diff_cold'){
    const cold=st.freq.indexOf(Math.min(...st.freq));
    if(st.gaps[cold]<3) return null;
    return {type:'DIGITDIFF',barrier:cold,win:100-st.match[cold],reason:`Digit ${cold} appeared in ${st.match[cold].toFixed(1)}% of observations; gap ${st.gaps[cold]}`};
  }
  if(strat==='over1_under8'){
    return st.over[1]>=st.under[8]?{type:'DIGITOVER',barrier:1,win:st.over[1],reason:'Over 1 observed frequency'}:{type:'DIGITUNDER',barrier:8,win:st.under[8],reason:'Under 8 observed frequency'};
  }
  if(strat==='parity_reversal'){
    const digits=st.digits, parity=digits[digits.length-1]%2;
    let streak=0; for(let i=digits.length-1;i>=0 && digits[i]%2===parity;i--) streak++;
    if(streak<4) return null;
    return parity===0?{type:'DIGITODD',barrier:0,win:st.oddPct,reason:`${streak} even digits in a row; testing reversal`}:{type:'DIGITEVEN',barrier:0,win:st.evenPct,reason:`${streak} odd digits in a row; testing reversal`};
  }
  if(strat==='custom'){ return blocks.length ? evalBuilder(st,blocks,ticks) : null; }
  // These named presets intentionally share the frequency scan.
  if(!['martingale','dalembert','ai_recovery','speedbot'].includes(strat)) return null;
  let best={type:'DIGITOVER',barrier:5,win:50}; for(let b=0;b<10;b++){ if(st.over[b]>best.win)best={type:'DIGITOVER',barrier:b,win:st.over[b]}; if(st.under[b]>best.win)best={type:'DIGITUNDER',barrier:b,win:st.under[b]}; }
  return {...best,reason:`${strat==='ai_recovery'?'AI Recovery':'Speedbot'}: highest observed frequency ${best.win.toFixed(1)}%`};
}
// Related presets form one voting group, never multiple independent votes.
// Identical contracts require type, barrier and duration to match. Related
// directions in a contract family veto one another; unrelated single-group
// signals do not. Multiple eligible contracts abstain instead of being ranked.
const UNIFIED_GROUPS=[
  ['over_under','titan_ai','martingale','dalembert','ai_recovery','speedbot'],
  ['matches','dcircles','diff_cold'],
  ['even_odd','digit_ensemble','parity_reversal'],
  ['rise_fall','step'], ['one_tick_momentum'], ['macd_cross'],
  ['bb_squeeze'], ['rsi'], ['over1_under8'], ['boom_crash'],
  ['conditional_diff_5','conditional_parity_5','conditional_over_5'],
  ['movement_rise_fall_5','movement_parity_5','movement_over_5']
];
// Opposite directions are related contracts; their differences must never be
// ignored as unrelated noise. No ranking across incompatible families.
function unifiedContractFamily(type){
  if(type==='CALL' || type==='PUT') return 'rise-fall';
  if(type==='DIGITOVER' || type==='DIGITUNDER') return 'over-under';
  if(type==='DIGITEVEN' || type==='DIGITODD') return 'even-odd';
  if(type==='DIGITMATCH' || type==='DIGITDIFF') return 'match-diff';
  return null;
}
let lastUnifiedEvaluation=null;
// The near-miss behind a refusal for want of agreement, kept apart from the
// diagnostic payload that the browser/server parity check pins field for field.
let lastUnifiedAgreement=null;
function unifiedStrategyDecision(sym,ticks,minimum,evaluate=autoDecision,blocks=[]){
  if(!Number.isFinite(minimum) || minimum<0 || minimum>100){lastUnifiedEvaluation=null;lastUnifiedAgreement=null;return null;}
  const votes=new Map(), evaluationCache={};
  const evaluateGroup=evaluate===autoDecision?(symbol,strategy,values,customBlocks)=>autoDecision(symbol,strategy,values,customBlocks,evaluationCache):evaluate;
  const groups=validHandoffBlocks(blocks)?[...UNIFIED_GROUPS,['custom']]:UNIFIED_GROUPS;
  let below=0, inactive=0, conflicting=0;
  const conflictingFamilies=new Set();
  for(const group of groups){
    const groupVotes=new Map(); let hadBelow=false, hadSignal=false;
    for(const strategy of group){
      if(strategy==='boom_crash' && !/^(BOOM|CRASH)/.test(sym)) continue;
      const d=evaluateGroup(sym,strategy,ticks,strategy==='custom'?blocks:[]);
      if(!d || !Number.isFinite(d.win) || !['DIGITOVER','DIGITUNDER','DIGITDIFF','DIGITMATCH','DIGITEVEN','DIGITODD','CALL','PUT'].includes(d.type)) continue;
      const barrier=['DIGITOVER','DIGITUNDER','DIGITDIFF','DIGITMATCH'].includes(d.type)?d.barrier:null;
      if(barrier!==null && (!Number.isInteger(barrier) || barrier<0 || barrier>9)) continue;
      const duration=d.duration||5; if(!Number.isInteger(duration) || duration<1 || duration>5) continue;
      hadSignal=true;
      if(d.win<minimum){hadBelow=true;continue;}
      const key=JSON.stringify([d.type,barrier,duration]);
      const existing=groupVotes.get(key);
      if(!existing) groupVotes.set(key,{decision:d,score:d.win,strategies:[strategy]});
      else {existing.score=Math.min(existing.score,d.win);existing.strategies.push(strategy);}
    }
    if(!groupVotes.size){if(hadBelow) below++; else if(!hadSignal) inactive++; continue;}
    const byFamily=new Map();
    for(const [key,vote] of groupVotes){
      const family=unifiedContractFamily(JSON.parse(key)[0]);
      if(!byFamily.has(family)) byFamily.set(family,[]);
      byFamily.get(family).push([key,vote]);
    }
    for(const [family,choices] of byFamily){
      if(choices.length!==1){conflicting++;conflictingFamilies.add(family);continue;}
      const [key,vote]=choices[0];
      if(!votes.has(key)) votes.set(key,[]);
      votes.get(key).push(vote);
    }
  }
  const entries=[...votes.entries()];
  const qualified=entries.filter(([,groupVotes])=>groupVotes.length>=2);
  const familyOf=key=>unifiedContractFamily(JSON.parse(key)[0]);
  // A candidate needs exact agreement and no qualifying dissent in its own
  // contract family. A lone vote in another family is not a veto.
  const eligible=qualified.filter(([key])=>!conflictingFamilies.has(familyOf(key)) && !entries.some(([other])=>other!==key && familyOf(other)===familyOf(key)));
  const best=votes.size?Math.max(...entries.map(([,v])=>v.length)):0;
  // The closest contract, so a refusal for want of agreement can name what came
  // nearest and how many of the required groups it had.
  let closest=null;
  for(const [key,v] of entries){ if(!closest || v.length>closest.v.length) closest={key,v}; }
  // The best contract the groups put forward other than the closest one: a
  // refusal that names it says whether the groups were one barrier apart or
  // talking about different contracts altogether.
  let closestOther=null;
  for(const [key,v] of entries){
    if(key===closest?.key) continue;
    if(!closestOther || v.length>closestOther.v.length) closestOther={key,v};
  }
  let explanation;
  if(qualified.length>1) explanation=`Multiple contracts have qualifying agreements (${qualified.length}); waiting without ranking.`;
  else if(eligible.length===1) explanation=`${eligible[0][1].length} distinct groups agree on one contract; unrelated signals do not block it.`;
  else if(qualified.length) explanation='Qualifying groups disagree within a contract family on direction, barrier or duration.';
  else explanation=`At most ${countedNoun(best,'group','groups')} ${Number(best)===1?'agrees':'agree'}; at least 2 distinct groups must agree.`;
  const agreement=best>0 && !qualified.length && closest
    ?{groups:best,required:2,type:JSON.parse(closest.key)[0],barrier:JSON.parse(closest.key)[1],duration:JSON.parse(closest.key)[2],
      other:closestOther?{type:JSON.parse(closestOther.key)[0],barrier:JSON.parse(closestOther.key)[1],duration:JSON.parse(closestOther.key)[2],
        sameFamily:unifiedContractFamily(JSON.parse(closestOther.key)[0])===unifiedContractFamily(JSON.parse(closest.key)[0])}:null}
    :null;
  lastUnifiedEvaluation={sym,sample:ticks.length,minimum,explanation,below,inactive,conflicting};
  lastUnifiedAgreement=agreement?{sym,...agreement}:null;
  if(qualified.length!==1 || eligible.length!==1) return null;
  const groupVotes=eligible[0][1], d=groupVotes[0].decision;
  return {...d,win:Math.min(...groupVotes.map(v=>v.score)),reason:`Unified agreement: ${groupVotes.length} distinct logic groups; ${groupVotes.flatMap(v=>v.strategies).join(', ')}. Not a forecast.`};
}
// The score is a historical frequency, not expected value or a profit forecast.
// Replay passes a cutoff so the scanner cannot examine later observations.
function scanMarkets(markets,cutoff=null){
  let best=null;
  for(const market of SYMBOLS){
    const series=markets[market.sym];
    if(!Array.isArray(series)) continue;
    const available=cutoff==null?series:series.slice(0,cutoff+1);
    if(available.length<100) continue;
    const decision=autoDecision(market.sym,'over1_under8',available);
    if(decision && Number.isFinite(decision.win) && (!best || decision.win>best.win)) best={...decision,symbol:market.sym,reason:`Multi-market frequency scan: ${market.sym} ${decision.reason}; not a forecast`};
  }
  return best;
}
function alignedSimulationMarkets(markets,counts){
  const first=markets[SYMBOLS[0].sym];
  if(!Array.isArray(first) || first.length<101) return false;
  const count=counts[SYMBOLS[0].sym]||0;
  return SYMBOLS.every(m=>Array.isArray(markets[m.sym]) && markets[m.sym].length===first.length && (counts[m.sym]||0)===count);
}
function evalBuilder(st, blocks=S.builderBlocks, ticks=S.ticks[S.selected]||[]){
  if(!validHandoffBlocks(blocks)) return null;
  const d=st.digits[st.digits.length-1]; let cond=true, action=null;
  for(const k of blocks){
    if(k==='digit_over'&&!(d>5)) cond=false; if(k==='digit_under'&&!(d<5)) cond=false;
    if(k==='even'&&d%2!==0) cond=false; if(k==='odd'&&d%2===0) cond=false;
    if(k==='streak'&&!(st.streaks[d]>=3)) cond=false;
    if(k==='rsi'){ const value=rsi(ticks); if(value==null || (value>=30 && value<=70)) cond=false; }
    if(k==='buy_over') action='DIGITOVER'; if(k==='buy_under') action='DIGITUNDER';
    if(k==='buy_even') action='DIGITEVEN'; if(k==='buy_odd') action='DIGITODD';
  }
  if(cond&&action){ const scores={DIGITOVER:st.over[5],DIGITUNDER:st.under[5],DIGITEVEN:st.evenPct,DIGITODD:st.oddPct}; return {type:action,barrier:5,win:scores[action],reason:'Builder conditions met; score is observed frequency'}; }
  return null;
}
// One wording for the loss-streak stop, shared by the tick loop, the settlement
// path, the settings summary and both confirmations, so none of them can promise
// a streak the session is not actually using. Risk Manager can make the limit
// stricter than two; it can never make it looser (audit 157).
function consecutiveLossLimit(){
  const risk=Number(S.risk?.maxLossStreak);
  const limit=Number.isFinite(risk)&&risk>0?Math.min(AUTO_MAX_CONSECUTIVE_LOSSES,risk):AUTO_MAX_CONSECUTIVE_LOSSES;
  return limit;
}
function streakStopWords(limit){
  const n=Number(limit);
  const count=Number.isFinite(n)&&n>0?n:AUTO_MAX_CONSECUTIVE_LOSSES;
  return `${count} settled loss${count===1?'':'es'} in a row`;
}
function consecutiveLossReason(){
  const limit=consecutiveLossLimit();
  // The count is printed, so it is spelled in full: the line that ends a session read
  // "2 loss(es) in a row against the limit of 2" (audit 186).
  return S.auto.lossStreak>=limit?`Consecutive loss limit reached — ${S.auto.lossStreak} ${S.auto.lossStreak===1?'loss':'losses'} in a row against the limit of ${limit}.`:'';
}
// A short relative age for status lines; the exact timestamp stays in the report.
function ageText(ms){
  const n=Number(ms);
  if(!Number.isFinite(n) || n<0) return '';
  const s=Math.floor(n/1000);
  if(s<60) return `${s}s`;
  const m=Math.floor(s/60);
  return m<60?`${m}m`:`${Math.floor(m/60)}h`;
}
// Name what is holding the next order — a request still waiting on Deriv, an
// unconfirmed send, or a contract that has not settled — instead of saying that
// "an order is pending or a locally tracked contract is open".
function autoHoldStatus(){
  const pending=S.manualOrder;
  if(pending){
    const terms=autoOrderTerms(pending)||'an unnamed contract';
    const phase={offerings:'contract durations',proposal:'a quote',locking:'the purchase',buy:'the purchase'}[pending.phase]||`a ${pending.phase||'pending'} request`;
    const age=Number.isFinite(pending.createdAt)?` (asked ${ageText(Date.now()-pending.createdAt)} ago)`:'';
    return `Waiting: ${terms} is still waiting on Deriv for ${phase}${age}; no order is sent until that answer arrives.`;
  }
  if(S.uncertainOrder){
    const u=S.uncertainOrder, terms=autoOrderTerms(u)||'an earlier order';
    const age=Number.isFinite(u.createdAt)?` (${ageText(Date.now()-u.createdAt)} ago)`:'';
    return `Waiting: ${terms}${age} was sent without a confirmed answer; check it on Deriv and clear the marker before the next order.`;
  }
  const acc=(Array.isArray(S.accountContracts)?S.accountContracts:[]).find(c=>c.accountId===S.accountId && c.status==='OPEN');
  if(acc){
    const age=Number.isFinite(acc.createdAt)?` (opened ${ageText(Date.now()-acc.createdAt)} ago)`:'';
    return `Waiting: contract ${acc.id} (${autoOrderTerms(acc)||acc.symbol||'this account'}) is still open${age}; the next order waits until it settles.`;
  }
  return '';
}
function checkAccountBotRisk(stake){
  const accountFloor=autoProfitFloor();
  if(S.currency!=='USD' || !Number.isFinite(stake) || stake<DEMO_MIN_USD_STAKE || !Number.isFinite(S.auto.minProfit) || S.auto.minProfit<accountFloor) return `Bot requires USD stake of at least 1.00 and minimum quoted profit of at least ${accountFloor.toFixed(2)}.`;
  if(!autoAccountValid()) return 'Account connection or session changed.';
  // Five different session limits used to share one sentence, so a session that
  // stopped on its take-profit looked exactly like one that ran out of trades.
  const maxLossStreak=consecutiveLossLimit();
  if(S.auto.pnl>=S.auto.tp) return `Bot session limit reached: profit USD ${fmtAccountAmount(S.auto.pnl)} met your USD ${fmtAccountAmount(S.auto.tp)} take-profit target for this session.`;
  if(S.auto.pnl<=-S.auto.sl) return `Bot session limit reached: loss USD ${fmtCents(-S.auto.pnl)} reached your USD ${fmtAccountAmount(S.auto.sl)} stop-loss for this session.`;
  if(S.auto.lossStreak>=maxLossStreak) return `Bot session limit reached: ${S.auto.lossStreak} ${S.auto.lossStreak===1?'loss':'losses'} in a row reached the ${maxLossStreak}-loss streak limit; no further order is placed in this session.`;
  if(S.auto.guard && S.auto.pnl<=-S.auto.startBalance*0.1) return `Bot session limit reached: loss USD ${fmtCents(-S.auto.pnl)} crossed the 10% guard on a starting balance of USD ${fmtAccountAmount(S.auto.startBalance)}.`;
  if(!validRiskSettings(S.risk) || !Number.isFinite(stake) || stake<=0 || !Number.isFinite(S.balance) || stake>S.balance || (stake>S.balance*S.risk.maxStakePct/100 && !(S.auto.confirmedReal===true && S.auto.realOneDollarOverride===true && stake===1))) return 'Account stake exceeds the configured balance or percentage limit.';
  const stopRemaining=S.auto.sl+S.auto.pnl, riskRemaining=S.risk.dailyLoss+Math.min(0,S.auto.pnl);
  if(stake>stopRemaining || stake>riskRemaining){
    const limit=stopRemaining<=riskRemaining?'session stop-loss':'Risk Manager session loss limit';
    const remaining=Math.max(0,Math.min(stopRemaining,riskRemaining));
    return `Next stake USD ${fmtApproxAmount(stake)} exceeds the remaining ${limit} budget of USD ${fmtApproxAmount(remaining)}.`;
  }
  return null;
}
// A fresh read-only contracts_for request precedes each unified account proposal.
// Missing or ambiguous ranges require an exact-term broker quote; no duration is invented.
// Every auto-bot log line about a contract names it the same way: symbol, type, a
// barrier only for the digit contracts that have one, and the duration. The
// below-minimum skip used to name only the amounts, so a log with several refusals
// interleaved could not be read back to the contract each one refused. The three
// refusals that print a failed check — Not quoted, Not quoted after the duration
// check, Not bought — take the same terms, because they repeat once per market in
// a scan and their reasons are otherwise identical from one market to the next.
// The contract a failed request was for, in the same terms the quote lines use.
// A record without a usable symbol says so rather than printing "undefined".
function brokerFailureTerms(order){
  const symbol=order && typeof order.symbol==='string'?order.symbol:'';
  if(!/^[A-Za-z0-9_.-]{1,32}$/.test(symbol) || typeof order.type!=='string' || !order.type) return 'this contract';
  return autoOrderTerms(order);
}
function autoOrderTerms(order){
  // A barrier of 0 is a barrier, so it is tested for wholeness, not truthiness. A
  // record written before these terms were stored has neither field and simply
  // omits them rather than printing undefined.
  const barrier=['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(order.type)&&Number.isInteger(order.barrier)?` barrier ${order.barrier}`:'';
  const dur=Number.isInteger(order.dur)?` · ${order.dur} ticks`:'';
  return `${order.symbol} ${order.type}${barrier}${dur}`;
}
function classifyAutoTickOffering(rows,order){
  if(!Array.isArray(rows) || rows.length>1000 || rows.some(r=>!r || typeof r!=='object' || r.underlying_symbol!==order.symbol || typeof r.contract_type!=='string' || typeof r.expiry_type!=='string')) return 'unknown';
  const matching=rows.filter(r=>r.contract_type===order.type && r.expiry_type==='tick');
  // Only a nonempty, well-formed listing can show an absent type. Unknown
  // expiry categories on unrelated contract types cannot make this type
  // appear; an unknown category on the requested type remains ambiguous.
  if(!matching.length){
    if(!rows.length || rows.some(r=>!/^[A-Z0-9_]{2,30}$/.test(r.contract_type) || !r.expiry_type.trim())) return 'unknown';
    const sameType=rows.filter(r=>r.contract_type===order.type);
    return sameType.every(r=>['intraday','daily'].includes(r.expiry_type))?'unlisted':'unknown';
  }
  let ambiguous=false;
  for(const r of matching){
    const min=typeof r.min_contract_duration==='string' && /^([1-9]\d{0,5})t$/.exec(r.min_contract_duration);
    const max=typeof r.max_contract_duration==='string' && /^([1-9]\d{0,5})t$/.exec(r.max_contract_duration);
    if(!min || !max || Number(min[1])>Number(max[1])){ambiguous=true;continue;}
    if(order.dur>=Number(min[1]) && order.dur<=Number(max[1])) return 'within';
  }
  return ambiguous?'unknown':'outside';
}
// Fixed, non-sensitive categories help explain why a fallback quote was sent.
// They are diagnostic only and do not assert broker eligibility.
function autoOfferingsDiagnostic(rows,order,decision){
  if(!Array.isArray(rows) || !rows.length || rows.some(r=>!r || typeof r!=='object' || Array.isArray(r) || r.underlying_symbol!==order.symbol || typeof r.contract_type!=='string' || typeof r.expiry_type!=='string')) return 'empty or incomplete listing';
  if(!rows.some(r=>r.contract_type===order.type && r.expiry_type==='tick')) return 'no matching tick type listed';
  return decision==='within'?'tick range included requested duration':'tick range unclear';
}
function handleAutoOfferingsMessage(d,ws){
  const order=S.manualOrder;
  if(!order || order.kind!=='auto' || order.phase!=='offerings' || ws!==S.ws || d.req_id!==order.req || (!d.error && !d.contracts_for)) return false;
  if(!autoAccountValid() || S.ws!==ws || ws.readyState!==1 || S.accountId!==order.accountId || S.currency!==order.currency || !S.auto.running || S.auto.sessionId!==order.botSessionId || !timestampWithin(order.createdAt,10000) || !S.activeMarkets?.includes(order.symbol) || (S.auto.scanTrade && (!S.auto.scanSymbols.includes(order.symbol) || !Object.values(S.tickRequests||{}).includes(order.symbol)))) {failManualOrder('Account, session or market changed during duration check; no purchase sent.');return true;}
  if(d.error){recordAutoBrokerError(order,d.error);failManualOrder('Duration check failed: '+safeBrokerErrorCode(d.error)+'. No purchase sent.',false,true);return true;}
  if(d.echo_req && (typeof d.echo_req!=='object' || Array.isArray(d.echo_req) || d.echo_req.contracts_for!==order.symbol || (d.echo_req.req_id!==undefined && d.echo_req.req_id!==order.req))) {failManualOrder('Duration check response mismatch; no purchase sent.');return true;}
  const rows=d.contracts_for?.available;
  // Only a structurally valid correlated response may exclude this exact tuple.
  // Malformed data remains a stop; missing or ambiguous ranges are not approval.
  if(!Array.isArray(rows) || rows.length>1000 || rows.some(r=>!r || typeof r!=='object' || Array.isArray(r) || (r.underlying_symbol!==undefined && r.underlying_symbol!==order.symbol))){failManualOrder('Invalid duration check response; no purchase sent.');return true;}
  const decision=classifyAutoTickOffering(rows,order);
  if(decision==='outside' || (decision==='unlisted' && d.echo_req && d.echo_req.contracts_for===order.symbol)){
    if(!rememberRejectedDuration(order,ws,decision==='unlisted'?'unlisted':'offerings')){failManualOrder('Could not safely track the unavailable duration; no purchase sent.');return true;}
    // A correlated listing that omits the tick type is evidence about the whole
    // market/type pair, not only this barrier: skip it there for this connection
    // instead of paying for one rejected offerings request per barrier.
    if(decision==='unlisted'){try{rememberUnlistedContractType(order,ws);}catch(e){ /* Diagnostics must not decide the order. */ }
      try{rememberUnlistedCatalogue(order,rows);}catch(e){ /* Diagnostics must not decide the order. */ }}
    recordDemoScanMetric('unavailable',order.botSessionId);
    // Use only our validated request tuple; never interpolate broker-provided text.
    const terms=autoOrderTerms(order);
    skipDemoBotQuote(order,decision==='unlisted'?`${terms}: This tick contract type was not listed in Deriv’s offerings; skipping this exact contract for this connection.${droppedAlternatesNote(order)}`:`${terms}: This contract duration is outside the currently reported tick ranges; skipping it for this connection.${droppedAlternatesNote(order)}`);return true;
  }
  // Absence without a matching request echo is not reliable evidence.
  const approval=decision==='unlisted'?'unknown':decision;
  const risk=checkAccountBotRisk(order.stake);
  if(risk){failManualOrder(risk);return true;}
  const durationIssue=demoOrderSignalIssue(order);
  // Why a contract stops after the duration check varies: the ticks moved, the
  // selection moved, the duration changed, the score fell under the filter, or the
  // barrier became too certain to pay the minimum. The counter is therefore named
  // for the act, not for one of its causes (audit 175).
  if(durationIssue){recordDemoScanMetric('offeringsChanged',order.botSessionId);skipDemoBotQuote(order,`${autoOrderTerms(order)}: Not quoted after the duration check: ${durationIssue}.${droppedAlternatesNote(order)}`);return true;}
  const {candidate,remainingCandidates,scanStartedAt,symbol}=order;
  const offeringsInfo=autoOfferingsDiagnostic(rows,order,decision);
  S.manualOrder=null; renderAccountTracking();
  requestDemoBotOrder(candidate,symbol,remainingCandidates,scanStartedAt,approval==='unknown'?'require-echo':true,offeringsInfo);
  return true;
}
// A pass may have promised the contracts behind the one it asks for first ("up to N
// other contract(s) … will be quoted next", "up to N wider-payout barrier(s) … will be
// quoted next"), and two refusals end the whole pass: a duration check that finds the
// type unlisted, and one that finds the selection itself gone. The 06:12 session
// promised two wider barriers for BOOM300N, JD100, BOOM1000 and 1HZ75V and logged only
// "waiting for new observations" each time — four promises withdrawn in silence in
// seven minutes (audit 179). The refusal now says so.
function droppedAlternatesNote(order){
  const rest=Array.isArray(order&&order.remainingCandidates)?order.remainingCandidates.length:0;
  if(!rest) return '';
  const subject=rest===1?'The one alternative this pass promised is not asked':`The ${rest} alternatives this pass promised are not asked`;
  return ` ${subject}: a pass ends when the contract it leads with cannot be quoted at all.`;
}
function requestDemoBotOrder(dec,sym,remainingCandidates=[],scanStartedAt=null,offeringsApproved=false,offeringsInfo=''){
  if(S.manualOrder || S.uncertainOrder || !S.auto.running) return;
  if(!autoAccountValid()){autoLog('Account connection changed.','warn'); stopAutoTrader('Account connection changed.');return;}
  // Stop before asking for a quote the server must refuse: the budget is a hard
  // daily cap, so nothing can be routed until it resets at 00:00 UTC.
  // An uncapped connection reports no order count at all (orders:null, unlimited),
  // and null < 1 is true, so this guard used to fire on every no-cap account: the
  // refusal copy for that budget is empty, and the session logged a bare timestamp,
  // stopped with "Stopped: " and no reason, and never asked for a quote. Only a
  // numeric zero is a refusal, and a stop is never recorded without a reason.
  const orderBudget=oauthBudgetOrders(S.auto.curStake);
  if(orderBudget && orderBudget.unlimited!==true && orderBudget.orders===0){
    const message=oauthBudgetRefusal(orderBudget);
    if(message){ autoLog(message,'warn'); stopAutoTrader(message); return; }
  }
  if(REAL_DATA_ONLY && !autoMarketTickCurrent(sym)){setAutoRunStatus('Waiting: broker tick timestamp is missing or stale, or device clock differs. No order sent.');return;}
  if(contractTypeUnlisted(sym,dec?.type)){setAutoRunStatus(`Waiting: Deriv did not list ${dec.type} for ${sym} in this connection; that market and type are skipped until reconnect. No order sent.`);return;}
  if(durationPreviouslyRejected(sym,dec)){setAutoRunStatus('Waiting: this exact contract duration was previously rejected, not listed, outside reported ranges or unverified in this connection. No order sent.');return;}
  if(S.auto.strategy==='unified' && !offeringsApproved){
    const ws=S.ws, req=++S.orderSeq, order={kind:'auto',phase:'offerings',req,symbol:sym,type:dec.type,barrier:dec.barrier,dur:dec.duration||5,stake:S.auto.curStake,currency:S.currency,accountId:S.accountId,botSessionId:S.auto.sessionId,createdAt:Date.now(),candidate:{...dec},remainingCandidates,scanStartedAt,wider:dec.wider===true,stakeAtQuote:S.auto.curStake};
    S.manualOrder=order;
    try{ws.send(JSON.stringify({contracts_for:sym,req_id:req}));recordDemoScanMetric('offerings',order.botSessionId);}catch(e){failManualOrder('Could not request contract durations; no purchase sent.',false,true);return;}
    setAutoRunStatus(`Checking ${sym} contract durations with Deriv; no purchase sent.`);
    setTimeout(()=>{if(S.manualOrder===order && order.phase==='offerings') failManualOrder('Contract duration check timed out; no purchase sent.',false,true);},10000);
    return;
  }
  const req=++S.orderSeq, ws=S.ws, stake=S.auto.curStake, dur=dec.duration||5, sessionId=S.auto.sessionId;
  S.manualOrder={kind:'auto',phase:'proposal',req,symbol:sym,accountId:S.accountId,currency:S.currency,type:dec.type,barrier:dec.barrier,stake,dur,botSessionId:S.auto.sessionId,createdAt:Date.now(),remainingCandidates,scanStartedAt,requireCompleteEcho:offeringsApproved==='require-echo',offeringsInfo,wider:dec.wider===true,stakeAtQuote:stake};
  try{ ws.send(JSON.stringify({proposal:1,amount:stake,basis:'stake',contract_type:dec.type,currency:S.currency,duration:dur,duration_unit:'t',underlying_symbol:sym,...(['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(dec.type)?{barrier:String(dec.barrier)}:{}),req_id:req})); recordDemoScanMetric('requests',sessionId); }
  catch(e){ failManualOrder('Could not request bot quote.',false,true); return; }
  setTimeout(()=>{ if(S.manualOrder && S.manualOrder.kind==='auto' && S.manualOrder.phase==='proposal' && S.manualOrder.req===req) failManualOrder('Bot quote timed out; no purchase sent.',false,true); },15000);
  // The request names its contract the way the quote that answers it will: type,
  // labelled barrier and duration in one shape. It used to read "DIGITOVER 0 R_75",
  // a bare zero with no barrier label and no duration to match the reply against.
  renderAccountTracking(); autoLog(`${offeringsApproved==='require-echo'?'Unclear tick range; requesting exact-term broker quote':'Account quote requested'}: ${autoOrderTerms({symbol:sym,type:dec.type,barrier:dec.barrier,dur})} — stake ${S.currency} ${fmtAccountAmount(stake)}.`, 'info');
}
// This is a condition check, not a forecast or guarantee. Quote search may
// choose any currently score-qualified barrier; ordinary mode must still match
// the configured strategy's current decision.
// Why a selection can no longer be bought, in the words the log shows. The three
// refusals used to say "market condition or score changed", which names two causes
// and may be neither: a stale feed, an unknown precision, a short window, an
// unusable filter, a different contract and a barrier that fell below the filter
// all produced that one sentence, so a session that never buys could not be
// explained from its own log.
// Every order this is asked about exists because a contract was selected, so a
// recheck that now finds nothing must name what changed instead of denying a
// selection the same log records two lines up (audit 154). The stage decides how
// the change is described: 'quoted' when a broker quote the user can already see
// produced it, 'selected' when the offerings check runs before any quote. The
// duration check used to answer "no contract is selected from the current ticks"
// directly under "Scan selected R_100: Unified agreement: 2 distinct logic
// groups", which read as a bot contradicting itself (audit 172).
// A count is printed in the sentence beside its noun, so the noun is spelled for the
// count that was just computed: "1,899 ticks", "15 points", "1 quote". The session
// report, the stop sentences and the waiting lines all said "(s)" after the number
// they had already worked out, and a report is read as arithmetic, not as a form
// (audit 187).
function countedNoun(n,one,many){
  // A count can arrive already formatted ("5,752"): strip separators before
  // deciding singular or plural or the count itself is read as unusable and lost.
  const text=n===null||n===undefined?'':String(n);
  const value=Number(text.replace(/,/g,''));
  const noun=Number.isFinite(value)&&Math.abs(value-1)<1e-9?one:(many||one+'s');
  return text?`${text} ${noun}`:noun;
}
// A rate printed to one decimal can round up to the very filter it failed, and the
// refusal then contradicts itself: "barrier 7 now scores 70.0%, below your 70% filter".
// The 5:24 session logged exactly that, for a barrier that scored 69.96% (audit 185).
// One more decimal is printed whenever rounding would tie with the bar it is measured
// against, so the number and the claim agree.
function fmtScoreNear(rate,bar){
  if(!Number.isFinite(rate)) return 'nothing usable';
  for(const places of [1,2,3]){
    const shown=Number(rate.toFixed(places));
    if(!(Number.isFinite(bar) && Math.abs(shown-bar)<1e-9)) return `${shown.toFixed(places)}%`;
  }
  return `${Number(rate.toFixed(4))}%`;
}
function demoOrderSignalIssue(order,stage='selected'){
  const ticks=S.ticks[order.symbol]||[];
  if(!autoMarketTickCurrent(order.symbol)) return 'the market feed is stale';
  if(S.precisionKnown[order.symbol]===undefined) return 'the market precision is not known yet';
  if(ticks.length<50) return `only ${ticks.length} of the 50 ticks needed are held`;
  if(!Number.isFinite(S.auto.conf)) return 'the score filter is not a usable number';
  if(S.auto.quoteSearch){
    return overUnderQuoteCandidates(order.symbol,ticks,S.auto.conf).some(c=>c.type===order.type && c.barrier===order.barrier)
      ? '':'the selected contract is no longer among the candidates';
  }
  // A wider-payout alternative is not the strategy's selection, so judging it as
  // though it were refused every one of them with "no contract is selected from the
  // current ticks" — the list was asked about and the answer was thrown away
  // (audit 168). It is judged by the band that produced it, on the ticks held now.
  if(order.wider===true){
    const stake=S.auto.curStake||S.auto.stake, band=payoutBand(S.auto.conf,S.auto.minProfit,stake);
    if(!band) return 'the wider-payout band cannot be computed from the current settings';
    const win=barrierFrequency(digitStats(order.symbol,ticks),order.type,order.barrier);
    if(!Number.isFinite(win)) return `barrier ${order.barrier} has no observed rate for ${order.type}`;
    if(win<band.floorWin) return `barrier ${order.barrier} now scores ${fmtScoreNear(win,S.auto.conf)}, below your ${S.auto.conf}% filter`;
    if(win>band.cap) return `barrier ${order.barrier} now scores ${fmtScoreNear(win,band.cap)}, too certain to pay ${S.currency||'USD'} ${fmtAccountAmount(S.auto.minProfit)} on a ${S.currency||'USD'} ${fmtAccountAmount(stake)} stake`;
    return '';
  }
  const decision=autoDecision(order.symbol,S.auto.strategy,ticks,S.auto.blocks||[]);
  if(!decision || !Number.isFinite(decision.win)) return stage==='quoted'?'the ticks moved after this quote and now select no contract':'the ticks moved after this contract was selected and now select no contract';
  if(decision.win<S.auto.conf) return `the strategy score is ${fmtScoreNear(decision.win,S.auto.conf)}, below your ${S.auto.conf}% filter`;
  if(decision.type!==order.type) return `the selection moved from ${order.type} to ${decision.type}`;
  if((decision.duration||5)!==order.dur) return `the duration moved from ${order.dur} to ${decision.duration||5} ticks`;
  if(!['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(order.type)) return '';
  if(decision.barrier===order.barrier) return '';
  // A same-type alternate barrier quoted after a low payout must still meet the
  // user's own score filter on fresh ticks, or no purchase is sent.
  const win=barrierFrequency(digitStats(order.symbol,ticks),order.type,order.barrier);
  if(Number.isFinite(win) && win>=S.auto.conf) return '';
  return `barrier ${order.barrier} now scores ${fmtScoreNear(win,S.auto.conf)}, below your ${S.auto.conf}% filter`;
}
// Rank a bounded set by observed digit frequency, never as a forecast or edge.
function overUnderQuoteCandidates(sym,ticks,minScore){
  const st=digitStats(sym,ticks);
  if(st.n<50) return [];
  const candidates=[];
  for(let barrier=0;barrier<=8;barrier++) candidates.push({type:'DIGITOVER',barrier,win:st.over[barrier]});
  for(let barrier=1;barrier<=9;barrier++) candidates.push({type:'DIGITUNDER',barrier,win:st.under[barrier]});
  return candidates.filter(c=>c.win>=minScore).sort((a,b)=>b.win-a.win || a.barrier-b.barrier || a.type.localeCompare(b.type)).slice(0,18);
}
// The observed frequency of one exact barrier, from the same digit histogram the
// strategies use. Null when the type has no such barrier.
function barrierFrequency(stats,type,barrier){
  if(!stats || !Number.isInteger(barrier) || barrier<0 || barrier>9) return null;
  if(type==='DIGITOVER') return barrier<=8?stats.over[barrier]:null;
  if(type==='DIGITUNDER') return barrier>=1?stats.under[barrier]:null;
  if(type==='DIGITMATCH') return stats.match[barrier];
  if(type==='DIGITDIFF') return 100-stats.match[barrier];
  return null;
}
// ---- Evidence behind a score -------------------------------------------------
// A strategy score is a count of past ticks — "OVER 5 held on 92% of the last 50"
// — which describes the window and says nothing about the next tick. A 50-tick
// count cannot separate a 92% contract from a coin, and taking the best of a
// fourteen-market scan makes an uncorrected "95%" bar meaningless. These helpers
// turn the count into the weakest rate still consistent with it, so the score
// filter reads as evidence instead of as a forecast.
const EDGE_CONFIDENCE=0.95; // one-sided; a stricter bar needs more ticks, not more wishes
// How long a session may keep collecting ticks when the only thing missing is sample
// size. Bounded, and named in the log with the count it is waiting for (audit 142).
const EVIDENCE_COLLECT_MS=5*60*1000, EVIDENCE_COLLECT_MAX_TICKS=100000;
// Inverse standard normal, Acklam's rational approximation (|error| < 1.5e-9).
function normalQuantile(p){
  if(!(p>0 && p<1)) return null;
  const a=[-3.969683028665376e+01,2.209460984245205e+02,-2.759285104469687e+02,1.383577518672690e+02,-3.066479806614716e+01,2.506628277459239e+00];
  const b=[-5.447609879822406e+01,1.615858368580409e+02,-1.556989798598866e+02,6.680131188771972e+01,-1.328068155288572e+01];
  const c=[-7.784894002430293e-03,-3.223964580411365e-01,-2.400758277161838e+00,-2.549732539343734e+00,4.374664141464968e+00,2.938163982698783e+00];
  const d=[7.784695709041462e-03,3.224671290700398e-01,2.445134137142996e+00,3.754408661907416e+00];
  const low=0.02425; let q,r;
  if(p<low){ q=Math.sqrt(-2*Math.log(p)); return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  if(p>1-low){ q=Math.sqrt(-2*Math.log(1-p)); return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  q=p-0.5; r=q*q;
  return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}
// Wilson score interval, lower end: the smallest proportion that a count of
// hits out of n still supports at the given z. Zero hits gives zero, and a small
// n pulls the bound toward the middle rather than letting it sit on the sample.
function wilsonLowerBound(hits,n,z){
  if(!Number.isFinite(hits)||!Number.isFinite(n)||!Number.isFinite(z)||n<=0||hits<0||hits>n||z<0) return null;
  const rate=hits/n, z2=z*z;
  const centre=rate+z2/(2*n);
  const margin=z*Math.sqrt(rate*(1-rate)/n+z2/(4*n*n));
  return Math.max(0,(centre-margin)/(1+z2/n));
}
// The contract's own definition, counted over the ticks that are held now. A
// contract type with no tick-level definition returns null, so a caller must
// treat "cannot count it" as "no evidence" rather than as a pass.
function contractEvidence(sym,ticks,decision){
  if(!Array.isArray(ticks) || ticks.length<2 || !decision || typeof decision.type!=='string') return null;
  const type=decision.type, barrier=decision.barrier;
  const digits=ticks.map(p=>lastDigit(p,sym));
  let n=digits.length,hits=0;
  if(type==='DIGITOVER'||type==='DIGITUNDER'||type==='DIGITMATCH'||type==='DIGITDIFF'){
    if(!Number.isInteger(barrier)||barrier<0||barrier>9) return null;
    for(const d of digits) hits+=type==='DIGITOVER'?(d>barrier?1:0):type==='DIGITUNDER'?(d<barrier?1:0):type==='DIGITMATCH'?(d===barrier?1:0):(d!==barrier?1:0);
  }else if(type==='DIGITEVEN'||type==='DIGITODD'){
    for(const d of digits) hits+=type==='DIGITEVEN'?(d%2===0?1:0):(d%2===1?1:0);
  }else if(type==='CALL'||type==='PUT'){
    n=ticks.length-1; hits=0;
    for(let i=1;i<ticks.length;i++){
      if(ticks[i]>ticks[i-1]) hits+=type==='CALL'?1:0;
      else if(ticks[i]<ticks[i-1]) hits+=type==='PUT'?1:0;
    }
  }else return null;
  if(n<=0) return null;
  return {n,hits,rate:hits/n*100};
}
// How many contracts the strategy's own ranking chose among. The winner of a
// maximum is not one test, so its score is judged against that many.
function autoHypothesisCount(strategy){
  if(strategy==='over_under'||strategy==='titan_ai') return 20;
  if(strategy==='matches'||strategy==='dcircles') return 10;
  if(strategy==='even_odd') return 2;
  if(strategy==='unified'){ try{ return UNIFIED_GROUPS.flat().length; }catch(e){ return 1; } }
  return 1;
}
// The bar for one pass: the stated confidence, divided over the contracts that
// were actually examined, so a scan cannot find a "95%" winner by luck alone.
function evidenceZ(tests){
  const count=Number.isFinite(tests)?Math.max(1,Math.floor(tests)):1;
  const p=1-(1-EDGE_CONFIDENCE)/count;
  return normalQuantile(p>0.5?Math.min(p,0.999999):0.5);
}
// A payout that misses the minimum on one barrier says nothing about the next
// barrier, and a 30-second pause spends the observation for nothing. Offer up to
// three other barriers of the SAME contract type that meet the same score
// filter, so one pass can ask several prices. Quoting is free; only a bought
// contract spends money, and a buy still needs its own quote to clear the
// minimum. Excluded: paused contracts, contracts this connection already
// rejected, and anything under the score filter.
const AUTO_ALTERNATE_LIMIT=3;// A contract can pay a minimum only if it wins rarely enough: at a USD 1.00 stake a
// USD 0.25 minimum needs a win rate at or below 80%, while the 5-tick DIGITDIFF
// contracts this engine quotes win about 91% of the time and pay 9%. When the score
// filter sits below that bound, the barriers of every digit type inside the band are
// worth asking about — they are the only contracts that could pay the minimum at all.
// Nothing is bought on the strength of this list: each quote is refused by the price
// gate unless the held ticks still support its break-even (audit 167).
const WIDER_PAYOUT_LIMIT=6;
// The band a contract has to sit in to pay a minimum: rare enough that its payout
// can reach it, common enough that the score filter still accepts it. Both the list
// and the check that clears a listed contract for a quote read this one function, so
// what is asked and what is allowed cannot drift apart (audit 168).
function payoutBand(conf,minimum,stake){
  const s=Number(stake), m=Number(minimum), f=Number(conf);
  if(!(s>0) || !Number.isFinite(m) || m<=0 || !Number.isFinite(f) || f<0 || f>100) return null;
  return {cap:s/(s+m)*100,floorWin:Math.max(f,50),stake:s,minimum:m,conf:f};
}
// The best below-minimum payout this tab has actually been quoted: this session's
// counters first, then the price a reload kept. Null when nothing has been measured.
function bandMeasuredBelowMinimum(){
  const m=S.auto.mode==='account'?S.auto.scanMetrics:null;
  const session=m?Number(m.bestBelowProfit):NaN;
  if(Number.isFinite(session) && session>0) return session;
  try{
    const stored=readQuoteEvidence();
    if(quoteEvidenceMatches(stored) && Number(stored.bestBelowProfit)>0) return Number(stored.bestBelowProfit);
  }catch(e){ /* Storage is a convenience, never a condition. */ }
  return null;
}
// The band's ceiling is the fair break-even for the minimum, but Deriv prices above
// fair. A payout of 0.22 where the minimum needs 0.25 says the house put that
// contract at 1/1.22 = 81.97%, nearly two points over the 80% a fair 0.25 implies —
// so a band contract sitting that close to the cap is one this connection has
// already measured as unpayable. The 09:49-09:58 session spent six quotes proving
// it: every 80% lead answered 0.22 and not one could be bought, while the two 70%
// leads answered 0.39 and were bought (audit 192).
function bandHouseRoom(stake,minimum,below){
  const s=Number(stake), m=Number(minimum), b=Number(below);
  if(!(s>0) || !(m>0) || !(b>0) || b>=m) return 0;
  // Only a quote near the minimum prices the band's ceiling: a 0.09 payout came from
  // a contract winning nine times in ten, and its 91.7% house break-even says nothing
  // about the 80% end. Three quarters of the minimum is the line — 0.22 qualifies,
  // 0.15 does not.
  if(b<m*0.75) return 0;
  const room=Math.ceil(s/(s+b)*100-s/(s+m)*100-1e-9);
  return Number.isFinite(room) && room>0 ? Math.min(room,5) : 0;
}
// Said once per session per market, so a narrowed band is stated rather than
// silently narrower than the promise it replaced.
function noteBandNarrowed(sym,room,below,cap){
  const note=S.auto.bandNoted && S.auto.bandNoted.sessionId===S.auto.sessionId?S.auto.bandNoted:{sessionId:S.auto.sessionId,symbols:[]};
  S.auto.bandNoted=note;
  if(note.symbols.includes(sym)) return;
  note.symbols.push(sym);
  const cur=S.currency||'USD';
  autoLog(`${sym}: the wider-payout band stops ${countedNoun(room,'point','points')} short of its ${fmtPercent(cap)}% ceiling — a quote on this connection paid ${cur} ${fmtApproxAmount(below)} against your ${cur} ${fmtAccountAmount(Number(S.auto.minProfit))} minimum, so a barrier that close to ${fmtPercent(cap)}% cannot pay it either. The scan's own contract is still quoted.`, 'info');
}
function widerPayoutCandidates(sym,dec,conf,minimum,stake){
  const band=payoutBand(conf,minimum,stake);
  if(!band) return [];
  const cap=band.cap, f=band.conf;
  if(!(cap>f+1e-9)) return [];
  const stats=digitStats(sym,S.ticks[sym]||[]);
  if(stats.n<50) return [];
  // Only a contract that cannot pay the minimum needs an alternative: 5-tick
  // DIGITDIFF wins nine times in ten and pays 0.09, so it is the case this exists
  // for. An Even/Odd contract at 50% pays well over the minimum already, and
  // widening there would only multiply quotes (audit 167).
  const decided=dec?barrierFrequency(stats,dec.type,dec.barrier):null;
  if(!Number.isFinite(decided) || decided<=cap) return [];
  const duration=(dec && (dec.duration||dec.dur))||5, out=[];
  // A score filter of zero is not a licence to quote contracts that never won: the
  // band's lower bound is the filter, and half the ticks when nothing is set.
  const floorWin=band.floorWin;
  // Only the room this connection has measured, never an assumed margin: with no
  // below-minimum quote on record the ceiling is the fair break-even and the band
  // is exactly what it was before (audit 192).
  const below=bandMeasuredBelowMinimum();
  const room=bandHouseRoom(band.stake,band.minimum,below);
  const ceiling=cap-room;
  let closedByRoom=0;
  const consider=(type,barrier,win)=>{
    if(!Number.isFinite(win) || win<floorWin) return;
    if(win>ceiling){ if(room>0 && win<=cap) closedByRoom++; return; }
    if(dec && dec.type===type && dec.barrier===barrier) return;
    const candidate={type,barrier,win,duration,wider:true,reason:`${fmtPercent(win)} observed, inside the payout band for the minimum`};
    try{ if(durationPreviouslyRejected(sym,candidate) || quoteCooldownReason(sym,candidate)) return; }catch(e){ return; }
    out.push(candidate);
  };
  for(let b=0;b<=8;b++) consider('DIGITOVER',b,stats.over[b]);
  for(let b=1;b<=9;b++) consider('DIGITUNDER',b,stats.under[b]);
  for(let b=0;b<=9;b++) consider('DIGITDIFF',b,100-stats.match[b]);
  // A payout falls as the win rate rises, so the band's two ends are opposites: on a
  // 10-digit market, DIGITOVER 1 / DIGITUNDER 8 win 80% and pay about 0.22 after the
  // house margin — under the minimum they were chosen for — while DIGITOVER 2 /
  // DIGITUNDER 7 win 70% and pay about 0.39. Ordered by win rate descending the pass
  // asked the smallest payout first: the 8:35-8:40 session spent eight quotes on 0.22
  // answers, and the 70% contract behind each of them answered 0.39 and was bought.
  // The widest payout is the lowest win rate the band allows, so ask that first and
  // keep the rest behind it: the set of quotes is unchanged, only their order
  // (audit 190).
  if(closedByRoom){
    try{ noteBandNarrowed(sym,room,below,cap); }catch(e){ /* Diagnostics must never affect order flow. */ }
  }
  return out.sort((x,y)=>x.win-y.win || x.barrier-y.barrier || x.type.localeCompare(y.type)).slice(0,WIDER_PAYOUT_LIMIT);
}
// One list for the pass, so the log and the quotes describe the same thing.
function quoteAlternates(sym,dec){
  const same=S.auto.strategy==='over_under'?sameTypeAlternates(sym,dec,S.auto.conf):[];
  const wider=Number(S.auto.minProfit)>0?widerPayoutCandidates(sym,dec,S.auto.conf,S.auto.minProfit,S.auto.curStake||S.auto.stake):[];
  const seen=new Set(same.map(c=>`${c.type}:${c.barrier}`));
  return [...same,...wider.filter(c=>!seen.has(`${c.type}:${c.barrier}`))].slice(0,AUTO_ALTERNATE_LIMIT+WIDER_PAYOUT_LIMIT);
}

// The band only builds wider-payout alternatives for a contract whose observed win
// rate is above the rate the minimum needs, so the pass already believes its first ask
// cannot reach the minimum — and still spends that quote first. In the 06:12 session ten
// of fourteen quotes were contracts the pass had itself computed could not pay
// (DIGITDIFF at 0.09, DIGITUNDER 8 at 0.22), and each purchase needed three round
// trips instead of one (audit 180). When the ticks say it at the pessimistic end as
// well — the Wilson floor of the decided contract's own rate is still above the band's
// cap — and the pass holds a wider-payout contract to ask, that one is asked first and
// the decided contract keeps its place at the back of the same list. Nothing is
// dropped: the worst case is the same quotes in a different order, and a quote that
// pays is still the only thing that can be bought.
// The phrase after "If this quote pays less than the minimum, …". A rotated pass leads
// with a wider-payout contract, so the decided contract sits behind it rather than beside
// it, and the count has to describe what is actually left: the 6:44 session logged
// "up to 1 other contract(s) will be quoted next — 0 wider-payout barrier(s) … and the
// contract the scan decided on last", where the only contract behind the lead was that
// decided one, and the 6:45 pass repeated it (audit 181).
function passPromiseList(behind,rotated,why){
  const list=Array.isArray(behind)?behind:[], wider=list.filter(c=>c&&c.wider).length, same=list.length-wider;
  if(rotated){
    if(!list.length) return '';
    if(!wider) return 'the contract the scan decided on will be quoted next, last in this pass';
    return `up to ${list.length} other contract${list.length===1?'':'s'} will be quoted next — ${wider} wider-payout barrier${wider===1?'':'s'} ${why}, and the contract the scan decided on last`;
  }
  const contracts=n=>`${n} other contract${n===1?'':'s'}`, barriers=n=>`${n} wider-payout barrier${n===1?'':'s'}`;
  return same&&wider?`up to ${contracts(list.length)} will be quoted next — ${same} of the same type and ${barriers(wider)} ${why}`
    :wider?`up to ${barriers(wider)} ${why} will be quoted next`
    :`up to ${same} other barrier${same===1?'':'s'} of the same contract type will be quoted next`;
}
function leadWithWiderPayout(sym,dec,alternates){
  const list=Array.isArray(alternates)?alternates:[], plain={first:dec,rest:list,rotated:false,note:''};
  if(!dec || !list.some(c=>c&&c.wider)) return plain;
  const stake=Number(S.auto.curStake||S.auto.stake), minimum=Number(S.auto.minProfit);
  const band=payoutBand(S.auto.conf,minimum,stake);
  if(!band) return plain;
  const evidence=contractEvidence(sym,S.ticks[sym]||[],dec);
  const lower=evidence?wilsonLowerBound(evidence.hits,evidence.n,evidenceZ(autoHypothesisCount(S.auto.strategy))):null;
  if(!Number.isFinite(lower) || !(lower*100>band.cap+1e-9)) return plain;
  const [lead,...rest]=list, currency=S.currency||'USD';
  const note=`Leading with ${autoOrderTerms({symbol:sym,type:lead.type,barrier:lead.barrier,dur:lead.duration})} instead of ${autoOrderTerms({symbol:sym,type:dec.type,barrier:dec.barrier,dur:dec.duration||dec.dur||5})}: even at ${Math.round(EDGE_CONFIDENCE*100)}% confidence the decided contract's observed ${fmtPercent(evidence.rate)}% on ${evidence.n} ticks has a ${fmtPercent(lower*100)}% one-sided floor, above the ${fmtPercent(band.cap)}% break-even a ${currency} ${fmtAccountAmount(minimum)} payout needs — a contract that wins that often is priced below that payout, so its quote cannot reach your ${currency} ${fmtAccountAmount(minimum)} minimum. It stays in this pass, last.`;
  return {first:lead,rest:[...rest,dec],rotated:true,note};
}
// The ordering audit 190 built has a second consequence: the band's quotes are asked
// widest payout first, so the payout a band quote returns is the most any band
// contract still queued behind it can pay. A below-minimum answer therefore settles
// the rest of the band without asking them. The 9:24 session's R_50 pass asked the
// band's first contract (DIGITUNDER 8, the 80% end), was told 0.23, asked the second
// (DIGITOVER 1, the same end) one second later, was told 0.23 again, and then lost the
// decided contract to the duration check: three requests, no buy. Only band contracts
// are dropped — the decided contract stays last, and a pass whose refused quote was
// not a band contract (a same-type alternate, or the decided contract itself) keeps
// its whole queue, because nothing about that answer orders the ones behind it.
function pruneWorsePayoutBand(order){
  const list=Array.isArray(order&&order.remainingCandidates)?order.remainingCandidates:[];
  if(!order || order.wider!==true) return {queue:list.slice(),dropped:0};
  const queue=list.filter(c=>!(c&&c.wider));
  return {queue,dropped:list.length-queue.length};
}
function sameTypeAlternates(sym,dec,conf){
  if(!dec || !['DIGITOVER','DIGITUNDER','DIGITMATCH','DIGITDIFF'].includes(dec.type)) return [];
  if(!Number.isFinite(conf) || conf<0 || conf>100) return [];
  const ticks=S.ticks[sym]||[], stats=digitStats(sym,ticks);
  if(stats.n<50) return [];
  const duration=dec.duration||dec.dur||5, out=[];
  for(let barrier=0;barrier<=9;barrier++){
    if(barrier===dec.barrier) continue;
    const win=barrierFrequency(stats,dec.type,barrier);
    if(!Number.isFinite(win) || win<conf) continue;
    const candidate={type:dec.type,barrier,win,duration,reason:`same contract type, barrier ${barrier}`};
    if(durationPreviouslyRejected(sym,candidate) || quoteCooldownReason(sym,candidate)) continue;
    out.push(candidate);
  }
  return out.sort((x,y)=>y.win-x.win || x.barrier-y.barrier).slice(0,AUTO_ALTERNATE_LIMIT);
}
// Read-only research: quotes are real, but observed ticks are not contract settlements.
// This path sends proposals only; it never sends buy requests or records hypothetical P/L.
function monitorQuoteBreakEven(record){
  if(!record || typeof record.ask!=='number' || !Number.isFinite(record.ask) || record.ask<=0 || typeof record.payout!=='number' || !Number.isFinite(record.payout) || record.payout<=0) return null;
  const rate=record.ask/record.payout*100;
  return Number.isFinite(rate)?rate:null;
}
function monitorObservationSummary(records){
  if(!Array.isArray(records) || records.some(r=>!r || typeof r.matched!=='boolean')) return null;
  const n=records.length, hits=records.filter(r=>r.matched).length, rates=records.map(monitorQuoteBreakEven);
  return {n,hits,rate:n?100*hits/n:null,minBreakEven:n && rates.every(v=>v!==null)?Math.min(...rates):null,maxBreakEven:n && rates.every(v=>v!==null)?Math.max(...rates):null};
}
function recentBrowserTime(time,maxAge){
  const age=Date.now()-time;
  return Number.isFinite(time) && Number.isFinite(age) && age>=0 && age<=maxAge;
}
function renderQuoteMonitor(){
  const m=S.monitor, badge=$('monitorBadge'), status=$('monitorStatus'), summary=$('monitorSummary'), list=$('monitorRows');
  if(badge) badge.textContent=m.running?'MONITORING':'STOPPED';
  if(status) status.textContent=m.status;
  if(summary){
    const stats=monitorObservationSummary(m.records);
    if(!stats) summary.textContent='Observation summary unavailable; verify the records.';
    else if(!stats.n) summary.textContent='No observations.';
    else{
      const quoteRange=stats.minBreakEven===null?'Quote break-even unavailable.':`Individual quoted break-even range ${stats.minBreakEven.toFixed(1)}%–${stats.maxBreakEven.toFixed(1)}% (not a pooled threshold).`;
      summary.textContent=`${stats.n} browser observations; ${stats.hits} conditions met (${stats.rate.toFixed(1)}%). ${quoteRange} Assumes full loss or quoted payout, excluding refunds and adjustments. Skipped quotes excluded. Not contract results, P/L, or a forecast.`;
    }
  }
  if(!list) return;
  list.textContent='';
  for(const r of [...m.records].reverse()){
    const row=document.createElement('div');
    const breakeven=monitorQuoteBreakEven(r);
    row.textContent=`${new Date(r.quoteTime).toLocaleTimeString()} · ${r.symbol} ${r.type}${r.barrier===null?'':' '+r.barrier} · historical score ${r.score.toFixed(1)}% · quote ${r.currency} ${fmtAccountAmount(r.ask)} / payout ${fmtAccountAmount(r.payout)} · quoted break-even ${breakeven===null?'unavailable':breakeven.toFixed(1)+'%'} · fifth observed digit ${r.digit} · ${r.matched?'condition met':'condition not met'} (not a trade)`;
    list.appendChild(row);
  }
}
function stopQuoteMonitor(reason='Stopped.'){
  const m=S.monitor; if(!m || !m.running) return;
  m.running=false; m.sessionId++; m.pending=null; m.observation=null; m.status=reason; renderQuoteMonitor();
}
function startQuoteMonitor(){
  const m=S.monitor;
  if(m.running) return toast('Monitor is already running.');
  if(!S.connected || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || !S.accountId) return toast('Connect to Deriv before monitoring.');
  if(S.auto.running || S.manualOrder || S.uncertainOrder || readDemoAutoStart() || (S.accountContracts||[]).some(c=>c.accountId===S.accountId && c.status==='OPEN')) return toast('Stop the bot, cancel auto-start and resolve local orders before monitoring.');
  const strategy=$('autoStrategy').value;
  if(!['over_under','even_odd'].includes(strategy)) return toast('Read-only monitoring supports Over/Under Sniper and Even/Odd Hunter.');
  if(strategy==='even_odd' && $('autoQuoteSearch').checked) return toast('Turn off Over/Under quote search to monitor Even/Odd Hunter.');
  const sym=$('autoSymbol').value, stake=Number($('autoStake').value), minProfit=Number($('autoMinProfit').value), conf=Number($('autoConf').value), search=!!$('autoQuoteSearch').checked;
  if(!Array.isArray(S.activeMarkets) || !S.activeMarkets.includes(sym) || !Number.isFinite(stake) || stake<=0 || !Number.isFinite(minProfit) || minProfit<0 || !Number.isFinite(conf) || conf<0 || conf>100 || (search && minProfit<=0)) return toast('Check market, stake, minimum profit and score. Quote search requires a positive minimum profit.');
  if(m.records.length) return toast('Export or clear the previous observations before starting a new monitoring session.');
  if(!subscribeLiveSymbol(sym)) return toast('Could not subscribe to the selected market.');
  Object.assign(m,{running:true,sessionId:m.sessionId+1,ws:S.ws,accountId:S.accountId,currency:S.currency,symbol:sym,strategy,stake,minProfit,conf,search,pending:null,observation:null,lastTick:-1,status:'Monitoring: waiting for at least 50 verified ticks. No orders will be placed.'});
  renderQuoteMonitor();
}
function clearQuoteMonitor(){
  if(S.monitor.running) return toast('Stop monitoring before clearing observations.');
  S.monitor.records=[]; S.monitor.status='Observations cleared.'; renderQuoteMonitor();
}
function requestQuoteMonitorCandidate(candidate,remaining,scanStarted){
  const m=S.monitor, ws=m.ws;
  if(!m.running || S.ws!==ws || ws.readyState!==1 || !S.connected || S.accountId!==m.accountId || S.currency!==m.currency || S.feed!=='deriv') return stopQuoteMonitor('Connection or account changed; monitoring stopped.');
  if(!recentBrowserTime(scanStarted,10000) || !marketHasRecentTick(m.symbol) || S.precisionKnown[m.symbol]===undefined) return stopQuoteMonitor('Market data or quote search became stale; monitoring stopped.');
  const req=++S.orderSeq;
  m.pending={req,sessionId:m.sessionId,candidate,remaining,scanStarted,requestedAt:Date.now()};
  try{ws.send(JSON.stringify({proposal:1,amount:m.stake,basis:'stake',contract_type:candidate.type,currency:m.currency,duration:5,duration_unit:'t',underlying_symbol:m.symbol,...(['DIGITOVER','DIGITUNDER'].includes(candidate.type)?{barrier:String(candidate.barrier)}:{}),req_id:req}));}
  catch(e){return stopQuoteMonitor('Could not request a quote; monitoring stopped.');}
  m.status=`Requesting read-only quote: ${candidate.type}${['DIGITOVER','DIGITUNDER'].includes(candidate.type)?' '+candidate.barrier:''}.`; renderQuoteMonitor();
  const sid=m.sessionId;
  setTimeout(()=>{if(m.running && m.sessionId===sid && m.pending?.req===req) stopQuoteMonitor('Quote request timed out; monitoring stopped.');},15000);
}
function handleQuoteMonitorMessage(d,ws){
  const m=S.monitor, pending=m.pending;
  if(!m.running || !pending || ws!==m.ws || ws!==S.ws || pending.sessionId!==m.sessionId || d.req_id!==pending.req) return false;
  if(!d.error && !d.proposal) return false;
  if(!S.connected || S.accountId!==m.accountId || S.currency!==m.currency || S.feed!=='deriv') {stopQuoteMonitor('Connection or account changed; monitoring stopped.'); return true;}
  if(d.error){stopQuoteMonitor('Deriv quote error: '+safeBrokerErrorCode(d.error)+'. Check Deriv.'); return true;}
  if(!proposalEchoMatches(d,{type:pending.candidate.type,barrier:pending.candidate.barrier,stake:m.stake,currency:m.currency,symbol:m.symbol,dur:5})){stopQuoteMonitor('Quote request details mismatch; monitoring stopped.'); return true;}
  const p=d.proposal, numeric=v=>(typeof v==='number' || (typeof v==='string' && v.trim()!=='')) && Number.isFinite(Number(v));
  if(typeof p.id!=='string' || !p.id.trim() || !numeric(p.ask_price) || !numeric(p.payout) || Number(p.ask_price)<=0 || Number(p.ask_price)>m.stake || Number(p.payout)<=0) {stopQuoteMonitor('Invalid quote; monitoring stopped.'); return true;}
  const ask=Number(p.ask_price), payout=Number(p.payout);
  if(!recentBrowserTime(pending.requestedAt,10000) || !recentBrowserTime(pending.scanStarted,10000) || !marketHasRecentTick(m.symbol) || S.precisionKnown[m.symbol]===undefined){stopQuoteMonitor('Market data or quote expired; monitoring stopped.'); return true;}
  if(payout-ask+amountTolerance(payout,ask,m.minProfit)<m.minProfit){
    if(pending.remaining.length){const [next,...rest]=pending.remaining; m.pending=null; requestQuoteMonitorCandidate(next,rest,pending.scanStarted); return true;}
    stopQuoteMonitor('No checked quote met the minimum profit; no order was placed.'); return true;
  }
  m.pending=null;
  m.observation={symbol:m.symbol,type:pending.candidate.type,barrier:['DIGITOVER','DIGITUNDER'].includes(pending.candidate.type)?pending.candidate.barrier:null,score:pending.candidate.win,ask,payout,currency:m.currency,quoteTime:Date.now(),precision:S.precisionKnown[m.symbol],ticks:0};
  m.status='Quote received; observing the next five ticks. No contract was bought.'; renderQuoteMonitor();
  const sid=m.sessionId, observation=m.observation;
  setTimeout(()=>{if(m.running && m.sessionId===sid && m.observation===observation) stopQuoteMonitor('Tick observation timed out; no result recorded.');},30000);
  return true;
}
function monitorObservedTick(sym,price){
  const m=S.monitor; if(!m.running || sym!==m.symbol) return;
  if(S.ws!==m.ws || !S.connected || S.accountId!==m.accountId || S.currency!==m.currency) return stopQuoteMonitor('Connection or account changed; monitoring stopped.');
  if(m.observation){
    const o=m.observation;
    if(!recentBrowserTime(o.quoteTime,30000)) return stopQuoteMonitor('Tick observation timed out or clock changed; no result recorded.');
    if(S.precisionKnown[sym]!==o.precision) return stopQuoteMonitor('Market precision changed; no result recorded.');
    o.ticks++;
    if(o.ticks===5){
      const digit=lastDigit(price,sym), matched=o.type==='DIGITOVER'?digit>o.barrier:o.type==='DIGITUNDER'?digit<o.barrier:o.type==='DIGITEVEN'?digit%2===0:digit%2===1;
      m.records.push({quoteTime:o.quoteTime,observedTime:Date.now(),symbol:o.symbol,type:o.type,barrier:o.barrier,score:o.score,ask:o.ask,payout:o.payout,currency:o.currency,exitPrice:price,digit,matched});
      m.observation=null; m.lastTick=S.tickCounts[sym]; m.status='Observation recorded; waiting for the next tick.'; renderQuoteMonitor();
      if(m.records.length>=100) stopQuoteMonitor('Reached 100 observations. Export or clear before continuing.');
    }
    return;
  }
  if(m.pending || S.auto.running || S.manualOrder || S.uncertainOrder || readDemoAutoStart() || S.precisionKnown[sym]===undefined || (S.ticks[sym]||[]).length<50 || S.tickCounts[sym]===m.lastTick) return;
  m.lastTick=S.tickCounts[sym];
  let candidates=m.strategy==='over_under' && m.search?overUnderQuoteCandidates(sym,S.ticks[sym],m.conf):[];
  if(!m.search){const d=autoDecision(sym,m.strategy,S.ticks[sym]); candidates=d && d.win>=m.conf?[d]:[];}
  if(!candidates.length){m.status='Waiting for a signal meeting the score filter; no orders will be placed.'; renderQuoteMonitor(); return;}
  const [first,...rest]=candidates;
  requestQuoteMonitorCandidate(first,rest,Date.now());
}
function exportQuoteMonitor(){
  if(!S.monitor.records.length) return toast('No observations to export.');
  const rows=[['Quote time UTC','Observed time UTC','Symbol','Contract type','Barrier','Historical score percent','Currency','Quoted ask','Quoted payout','Fifth observed price','Fifth observed digit','Condition met (not settlement)','Quoted break-even % (full-loss model)'],...S.monitor.records.map(r=>[new Date(r.quoteTime).toISOString(),new Date(r.observedTime).toISOString(),r.symbol,r.type,r.barrier,r.score,r.currency,r.ask,r.payout,r.exitPrice,r.digit,r.matched?'yes':'no',monitorQuoteBreakEven(r)??''])];
  const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n'), a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'})); a.href=url; a.download='derivbot-observations.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function autoTick(){
  if(!S.auto.running) return;
  checkAutoTimer(); if(!S.auto.running) return;
  const accountMode=S.auto.mode==='account';
  if(accountMode) requestBrokerClock();
  if(accountMode && !autoAccountValid()){ autoLog('Account connection or authorization changed.','warn'); stopAutoTrader('Account connection or authorization changed.'); return; }
  if(!accountMode && S.connected){ stopAutoTrader('Account connection changed.'); return; }
  const configuredSym=S.auto.symbol;
  if(S.auto.strategy==='multi_market' && (S.feed!=='simulation' || !alignedSimulationMarkets(S.ticks,S.tickCounts))){ autoLog('Multi-market scanner requires aligned simulated ticks.','warn'); return stopAutoTrader('Multi-market scanner requires aligned simulated ticks.'); }
  // Wait for settlement before evaluating session limits or placing another trade,
  // and say which contract is being waited on rather than freezing the last line.
  const openAuto=(S.openContracts||[]).find(c=>c.auto);
  if(openAuto){ setAutoRunStatus(`Waiting: simulated contract ${openAuto.id} (${autoOrderTerms(openAuto)}) is still open; the next order waits until it settles.`); return; }
  if(accountMode && (S.manualOrder || S.uncertainOrder || (Array.isArray(S.accountContracts) && S.accountContracts.some(c=>c.accountId===S.accountId && c.status==='OPEN')))){ setAutoRunStatus(autoHoldStatus()||'Waiting: an order is pending or a locally tracked contract is open; verify in Deriv.'); return; }
  // guards
  // No trade cap: a session runs until a limit below, two settled losses in a row,
  // or the user stops it (audit 156).
  if(S.auto.pnl>=S.auto.tp){ playBeep(1046,0.15); const why=`Take profit hit — profit USD ${fmtAccountAmount(S.auto.pnl)} against your USD ${fmtAccountAmount(S.auto.tp)} target.`; autoLog(why,'win'); return stopAutoTrader(why); }
  const streakStop=consecutiveLossReason();
  if(streakStop){ autoLog(streakStop,'warn'); return stopAutoTrader(streakStop); }
  if(S.auto.pnl<=-S.auto.sl){ playBeep(330,0.25); const why=`Stop loss hit — loss USD ${fmtCents(-S.auto.pnl)} against your USD ${fmtAccountAmount(S.auto.sl)} limit.`; autoLog(why,'loss'); return stopAutoTrader(why); }
  if(S.auto.guard && S.auto.pnl <= -S.auto.startBalance*0.1){ autoLog('Drawdown guard triggered — the session lost 10% of its starting balance.','warn'); return stopAutoTrader('Drawdown guard triggered — the session lost 10% of its starting balance.'); }
  // A session cannot place its next fixed-stake order if it exceeds either
  // remaining loss budget. Report that immediately rather than appearing to
  // scan indefinitely until the next signal. Keep all pre-buy checks too.
  if(accountMode && Number.isFinite(S.auto.curStake) && (S.auto.curStake>S.auto.sl+S.auto.pnl || S.auto.curStake>S.risk.dailyLoss+Math.min(0,S.auto.pnl))){
    const reason=checkAccountBotRisk(S.auto.curStake);
    if(reason){autoLog(reason,'warn');return stopAutoTrader(reason);}
  }
  if(accountMode && !S.auto.scanTrade){
    const count=S.tickCounts[configuredSym]||0;
    if(REAL_DATA_ONLY && S.precisionKnown[configuredSym]===undefined){ setAutoRunStatus('Waiting: Deriv tick precision has not been received.'); return; }
    const age=Date.now()-S.tickTimes[configuredSym];
    if(!Number.isFinite(age) || age<0 || age>MARKET_FRESH_MS || (REAL_DATA_ONLY && !autoMarketTickCurrent(configuredSym))){ setAutoRunStatus('Waiting: tick or broker timestamp is stale or unavailable.'+autoBrokerTimeDiagnostic([configuredSym])+' No order sent.'); return; }
    if(count===S.auto.lastDecisionTick) return;
    S.auto.lastDecisionTick=count;
  }
  const ticks=S.ticks[configuredSym]||[];
  if(accountMode && !S.auto.scanTrade && ticks.length<50){setAutoRunStatus(`Waiting: collecting verified ticks for ${configuredSym} (${ticks.length}/50). No order sent.`);return;}
  let dec;
  lastUnifiedEvaluation=null; lastUnifiedAgreement=null;
  if(accountMode && S.auto.scanTrade){
    let best=null, eligible=0, brokerStaleSymbols=[], durationBlockedCount=0, cooldownCount=0, unlistedTypeCount=0, agreementCount=0;
    // Rotate priority after every selected market, including a preflight skip.
    // The approved set is unchanged; all candidates are freshly evaluated.
    const approved=S.auto.scanSymbols, prior=approved.indexOf(S.auto.lastScanSymbol);
    const start=S.auto.strategy==='unified' && prior>=0?(prior+1)%approved.length:0;
    const scanOrder=start?[...approved.slice(start),...approved.slice(0,start)]:approved;
    const examined=[];
    for(const symbol of scanOrder){
      if(!S.activeMarkets?.includes(symbol) || !Object.values(S.tickRequests||{}).includes(symbol) || !marketHasRecentTick(symbol) || S.precisionKnown[symbol]===undefined || (S.ticks[symbol]||[]).length<50) continue;
      if(!autoMarketTickCurrent(symbol)){brokerStaleSymbols.push(symbol);continue;}
      eligible++;
      const count=S.tickCounts[symbol]||0;
      if(count===S.auto.scanCounts[symbol]) continue;
      lastUnifiedEvaluation=null; lastUnifiedAgreement=null;
      const candidate=autoDecision(symbol,S.auto.strategy==='unified'?'unified':'over_under',S.ticks[symbol],S.auto.blocks||[]);
      const diagnostic=S.auto.strategy==='unified' && lastUnifiedEvaluation?.sym===symbol?lastUnifiedEvaluation:null;
      const miss=!candidate && lastUnifiedAgreement?.sym===symbol?lastUnifiedAgreement:null;
      if(miss){
        const a=miss;
        agreementCount++;
        recordAgreementRefusal({symbol,type:a.type,barrier:a.barrier,dur:a.duration},a.groups,a.required,S.auto.sessionId,a.other?{terms:autoOrderTerms({symbol,type:a.other.type,barrier:a.other.barrier,dur:a.other.duration}),sameFamily:a.other.sameFamily}:null);
        recordDemoScanMetric('agreement',S.auto.sessionId);
      }
      recordDemoScanMetric('evaluations',S.auto.sessionId);
      // Deriv already said this type is not listed on this market. Skip the pair
      // instead of spending an offerings request on every barrier of it.
      if(candidate && contractTypeUnlisted(symbol,candidate.type)){ unlistedTypeCount++; S.auto.scanCounts[symbol]=count; continue; }
      const durationBlocked=!!candidate && !S.auto.quoteSearch && durationPreviouslyRejected(symbol,candidate);
      const cooldown=!!candidate && quoteCooldownReason(symbol,candidate);
      if(durationBlocked) durationBlockedCount++;
      if(cooldown) cooldownCount++;
      examined.push({symbol,count,candidate,diagnostic,durationBlocked,cooldown,evidence:candidate?contractEvidence(symbol,S.ticks[symbol],candidate):null});
    }
    // A pass that examines many contracts and keeps the best of them cannot use
    // an uncorrected bar: chance alone produces winners. The bar is the stated
    // confidence divided over the contracts this pass actually examined, so the
    // score is judged on the count behind it and not on how it looks.
    const tests=Math.max(1,examined.length*autoHypothesisCount(S.auto.strategy));
    const z=evidenceZ(tests);
    let evidenceRefused=0, evidenceSample=0;
    for(const row of examined){
      const {symbol,candidate,durationBlocked,cooldown,evidence}=row;
      const lower=evidence?wilsonLowerBound(evidence.hits,evidence.n,z):null;
      const certain=Number.isFinite(lower);
      // Retain only the latest actual evaluation for this session; never infer
      // a trade or a quote from the historical score.
      if(certain && Number.isFinite(lower)){
        const stored=readQuoteEvidence();
        if(!stored || !stored.bestLower || lower*100>stored.bestLower+1e-9)
          writeQuoteEvidence({bestLower:Math.round(lower*1000)/10,bestLowerTerms:`${candidate.type}${Number.isInteger(candidate.barrier)?` barrier ${candidate.barrier}`:''} on ${symbol}`,bestLowerSample:evidence?evidence.n:0});
      }
      S.auto.scanEvaluations[symbol]=candidate && Number.isFinite(candidate.win) && typeof candidate.type==='string'
        ?{type:candidate.type,barrier:candidate.barrier,score:candidate.win,lower:certain?Math.round(lower*1000)/10:null,rate:evidence?Math.round(evidence.rate*1000)/10:null,sample:evidence?evidence.n:S.ticks[symbol].length,at:Date.now(),passed:certain && lower*100>=S.auto.conf && !durationBlocked && !cooldown,durationBlocked,cooldown}
        :{at:Date.now(),sample:S.ticks[symbol].length,passed:false,explanation:row.diagnostic?.explanation||'',below:row.diagnostic?.below,minimum:row.diagnostic?.minimum};
      const eligibleCandidate=!!candidate && !durationBlocked && !cooldown && Number.isFinite(candidate.win) && candidate.win>=S.auto.conf && certain && lower*100>=S.auto.conf;
      if(candidate && !durationBlocked && !cooldown && Number.isFinite(candidate.win) && candidate.win>=S.auto.conf && !(certain && lower*100>=S.auto.conf)){
        evidenceRefused++; evidenceSample=evidence?evidence.n:0;
        // The pass reported this refusal in a status line that the next pass
        // overwrites; count it, and keep the closest one for the panel.
        recordEvidenceRefusal({symbol,type:candidate.type,barrier:candidate.barrier,dur:Number.isInteger(candidate.duration)?candidate.duration:(Number.isInteger(candidate.dur)?candidate.dur:null)},certain?lower*100:null,S.auto.conf,tests,S.auto.sessionId,evidence?evidence.n:0,evidence?evidence.rate*100:null);
        recordDemoScanMetric('evidence',S.auto.sessionId);
      }
      // Do not consume a competing qualified observation until it is selected.
      // Re-evaluate it against current data after another market's preflight;
      // no decision or quote is cached, and freshness checks still apply.
      if(!eligibleCandidate || S.auto.strategy!=='unified') S.auto.scanCounts[symbol]=row.count;
      if(eligibleCandidate && (!best || (S.auto.strategy!=='unified' && lower>best.lower))) best={...candidate,symbol,lower};
    }
    if(!best){setAutoRunStatus(`Scanning ${eligible}/${S.auto.scanSymbols.length} ready markets; waiting for a qualifying new observation.${autoBrokerTimeDiagnostic(brokerStaleSymbols)}${durationBlockedCount?` ${countedNoun(durationBlockedCount,'exact contract','exact contracts')} skipped after a duration or barrier rejection or offerings check.`:''}${cooldownCount?` ${cooldownCount} temporarily paused after a quote result.`:''}${unlistedTypeCount?` ${countedNoun(unlistedTypeCount,'market/type pair','market/type pairs')} skipped because Deriv did not list that tick contract type there.`:''}${evidenceRefused?` ${countedNoun(evidenceRefused,'observed score','observed scores')} did not survive the ${S.auto.conf}% evidence bar once ${countedNoun(tests,'check','checks')} ${Number(tests)===1?'was':'were'} counted (${evidenceSample} ticks held; ${EDGE_CONFIDENCE*100}% one-sided).`:''}${agreementCount?` ${countedNoun(agreementCount,'market','markets')} had a qualifying contract but fewer than 2 distinct groups on it.`:''} No order sent.`);return;}
    dec=best; S.auto.scanCounts[best.symbol]=S.tickCounts[best.symbol]||0; S.auto.lastScanSymbol=best.symbol;
    autoLog(`Scan selected ${best.symbol}: ${S.auto.strategy==='unified'?best.reason:'observed score '+best.win.toFixed(1)+'%; not a forecast.'}`, 'info');
  }else {
    dec=S.auto.strategy==='multi_market'?scanMarkets(S.ticks):autoDecision(configuredSym,S.auto.strategy,ticks,S.auto.blocks||[]);
    if(accountMode) recordDemoScanMetric('evaluations',S.auto.sessionId);
  }
  if(!dec){
    const u=accountMode && !S.auto.scanTrade && S.auto.strategy==='unified' && lastUnifiedEvaluation?.sym===configuredSym?lastUnifiedEvaluation:null;
    if(u){
      if(lastUnifiedAgreement?.sym===u.sym){const a=lastUnifiedAgreement; recordAgreementRefusal({symbol:u.sym,type:a.type,barrier:a.barrier,dur:a.duration},a.groups,a.required,S.auto.sessionId,a.other?{terms:autoOrderTerms({symbol:u.sym,type:a.other.type,barrier:a.other.barrier,dur:a.other.duration}),sameFamily:a.other.sameFamily}:null); recordDemoScanMetric('agreement',S.auto.sessionId);}
      setAutoRunStatus(`Waiting: ${u.explanation} ${countedNoun(u.below,'group','groups')} below the ${u.minimum}% score filter; ${u.inactive} without a usable signal; ${u.conflicting} with internal conflicts. ${u.sample} observed ticks. Scores are not probabilities. No order sent.`);}
    else setAutoRunStatus(`Waiting: strategy conditions not met or additional history needed (${ticks.length} observed ticks). No order sent.`);
    return;
  }
  const sym=dec.symbol||configuredSym;
  if(accountMode && !S.auto.quoteSearch && durationPreviouslyRejected(sym,dec)){ setAutoRunStatus('Waiting: this exact contract duration was previously rejected, not listed, outside reported ranges or unverified in this connection. No order sent.'); return; }
  if(accountMode && quoteCooldownReason(sym,dec)){setAutoRunStatus('Waiting: this exact contract is paused briefly after a below-minimum quote; other contracts or markets can still qualify. No order sent.');return;}
  // Outside the scan each strategy picks its own winner, so the count behind that
  // winner is judged against the number of contracts it chose among. The score
  // filter is a statement about the past; this is the weakest statement about the
  // past that the same ticks still support.
  if(accountMode && !S.auto.scanTrade && !S.auto.quoteSearch){
    const evidence=contractEvidence(sym,S.ticks[sym]||[],dec);
    const tests=autoHypothesisCount(S.auto.strategy);
    const lower=evidence?wilsonLowerBound(evidence.hits,evidence.n,evidenceZ(tests)):null;
    if(!Number.isFinite(lower) || lower*100<S.auto.conf){
      recordEvidenceRefusal({symbol:sym,type:dec.type,barrier:dec.barrier,dur:Number.isInteger(dec.duration)?dec.duration:(Number.isInteger(dec.dur)?dec.dur:null)},Number.isFinite(lower)?lower*100:null,S.auto.conf,tests,S.auto.sessionId,evidence?evidence.n:0,evidence?evidence.rate*100:null);
      recordDemoScanMetric('evidence',S.auto.sessionId);
      const observed=evidence?`${evidence.rate.toFixed(1)}% on ${evidence.n} ticks is ${(lower*100).toFixed(1)}% at ${Math.round(EDGE_CONFIDENCE*100)}% confidence`:'not countable from the ticks held';
      setAutoRunStatus(`Waiting: ${dec.type}${Number.isInteger(dec.barrier)?' barrier '+dec.barrier:''} observed ${observed}, once ${countedNoun(tests,'check','checks')} are counted; below your ${S.auto.conf}% bar. No order sent.`);
      return;
    }
  }
  if(S.openContracts.some(c=>c.symbol===sym)) return; // one at a time per symbol
  if(dec.win < S.auto.conf){ autoLog(`Skipped — strategy score ${fmtScoreNear(dec.win,S.auto.conf)} < ${S.auto.conf}% (${dec.reason})`); return; }
  if(S.auto.recovery==='kelly'){
    const stake=simulatedKellyStake(S.balance,S.auto.stake,dec.win,dec.type);
    if(stake===null || stake<=0){ autoLog('Skipped — no positive simulated half-Kelly stake under these assumptions.'); return; }
    S.auto.curStake=stake;
  }
  const riskError=accountMode?checkAccountBotRisk(S.auto.curStake):checkSimulationRisk(S.auto.curStake);
  if(riskError){ autoLog(riskError,'warn'); return stopAutoTrader(riskError); }
  if(S.auto.curStake>S.auto.sl+S.auto.pnl+1e-9){ autoLog('Next stake exceeds the remaining session stop-loss budget','warn'); return stopAutoTrader('Next stake exceeds the remaining session stop-loss budget'); }
  if(accountMode){
    if(S.auto.quoteSearch){
      const candidates=overUnderQuoteCandidates(sym,S.ticks[sym]||[],S.auto.conf).filter(candidate=>!durationPreviouslyRejected(sym,candidate));
      if(!candidates.length){ autoLog('No Over/Under candidates meet the score filter; no quote sent.','warn'); return; }
      const [first,...remaining]=candidates;
      autoLog(`Checking up to ${candidates.length} quotes in observed-frequency order; not a win forecast.`, 'info');
      requestDemoBotOrder(first,sym,remaining,Date.now());
    }else{
      // Quote several alternatives in one pass instead of waiting out a pause after
      // the first low payout: same-type barriers where the strategy ranks them, and
      // the wider-payout barriers that could pay this minimum at all. The agreed
      // contract is still the first ask; an alternative replaces it only when the
      // quote is refused for paying less than the minimum, and each one still needs
      // its own quote and its own pass through the price gate (audit 167).
      // A promise is only made for quotes this connection can ask for. Three
      // markets in the 04:01 session (CRASH500, CRASH300N, JD100) logged "up to 2
      // wider-payout barrier(s) … will be quoted next" and then abandoned the market
      // because the type the strategy picked is not listed there, so nothing at all
      // followed the promise. A candidate whose type this connection already found
      // unlisted is not offered, and a pass whose own type is unlisted promises
      // nothing — the refusal that follows names the reason instead.
      // A market whose listing named no tick contract type at all cannot be quoted here,
      // whatever the strategy selected: say so once and stop spending a request per type.
      if(ticklessMarketSkip(sym)) return;
      const quotable=candidate=>!contractTypeUnlisted(sym,candidate.type);
      const alternates=contractTypeUnlisted(sym,dec.type)?[]:quoteAlternates(sym,dec).filter(quotable);
      const pass=leadWithWiderPayout(sym,dec,alternates);
      if(pass.rotated) autoLog(pass.note,'info');
      const behind=pass.rest;
      if(behind.length){
        // "Could pay" was a claim the quotes kept disproving: the band admits a barrier
        // because its observed win rate is below the rate the minimum's payout needs, and
        // whether the broker's price actually reaches it is what the quote answers. Three
        // of the 05:35 run's promised barriers came back at 0.22/0.23 against a 0.25
        // minimum (audit 177).
        const why=`whose observed win rate is below the rate a ${S.currency||'USD'} ${fmtAccountAmount(S.auto.minProfit)} payout needs`;
        const list=passPromiseList(behind,pass.rotated,why);
        if(list) autoLog(`If this quote pays less than the minimum, ${list}. Each buy still needs its own quote to clear the minimum.`, 'info');
      }
      requestDemoBotOrder(pass.first,sym,behind,behind.length?Date.now():null);
    }
    return;
  }
  const id='AUTO-'+Math.floor(rand(100000,999999));
  // The simulated contract and the line that records it share one duration, so the
  // log cannot describe a different contract from the one being tracked.
  const dur=dec.duration||5;
  S.openContracts.push({id,type:dec.type,symbol:sym,stake:S.auto.curStake,barrier:dec.barrier,dur,entryTick:S.tickCounts[sym]||0,entryPrice:S.ticks[sym][S.ticks[sym].length-1],status:'OPEN',auto:true});
  S.auto.trades++; S.auto.totalStake=(S.auto.totalStake||0)+S.auto.curStake;
  autoLog(`▶ BUY ${autoOrderTerms({symbol:sym,type:dec.type,barrier:dec.barrier,dur})} · USD ${fmtAccountAmount(S.auto.curStake)} — ${dec.reason} (score ${dec.win.toFixed(1)}%)`,'info');
  renderOpenContracts(); renderAutoStats();
}
function onAutoSettle(entry){
  S.auto.pnl+=entry.profit; S.auto.totalPayout=(S.auto.totalPayout||0)+Math.max(0,entry.stake+entry.profit); if(entry.win){S.auto.wins++; S.auto.grossWins=(S.auto.grossWins||0)+entry.profit; S.auto.lossStreak=0;} else {S.auto.losses++; S.auto.grossLosses=(S.auto.grossLosses||0)-entry.profit; S.auto.lossStreak++;} S.auto.curStake=nextSimStake(entry.stake,S.auto.stake,S.auto.recovery,entry.win,S.auto.recoveryState||(S.auto.recoveryState={}),entry.profit);
  const currency=S.auto.mode==='account'?S.currency:'USD';
  // A session can settle several contracts of the same type on different barriers,
  // so the settlement names the contract — and, for an account contract, the ID the
  // broker statement uses — instead of only the type.
  autoLog(`${entry.win?'✅ WIN':'❌ LOSS'} ${autoOrderTerms(entry)}${S.auto.mode==='account'&&entry.id?` · contract ${entry.id}`:''} — ${signedPnl(entry.profit,currency,fmtAccountAmount)} · Session P/L ${signedPnl(S.auto.pnl,currency)} · ${S.auto.recovery==='kelly'?'Next stake recalculated from next score':`Next stake ${currency} ${fmtAccountAmount(S.auto.curStake)}`}`, entry.win?'win':'loss');
  if(S.auto.running && consecutiveLossReason()){const streakStop=consecutiveLossReason(); autoLog(streakStop,'warn'); stopAutoTrader(streakStop);renderAutoStats();return;}
  if(S.auto.strategy==='custom' && S.auto.lossStreak>=3 && (S.auto.blocks||[]).includes('stop')){ autoLog('Builder stop: 3 consecutive losses','warn'); stopAutoTrader('Builder stop: 3 consecutive losses'); }
  renderAutoStats();
}
function resetAutoStats(){
  if(S.auto.running || S.uncertainOrder || S.openContracts.some(c=>c.auto) || (S.manualOrder && S.manualOrder.kind==='auto') || (Array.isArray(S.accountContracts) && S.accountContracts.some(c=>c.botSessionId && c.botSessionId===S.auto.sessionId && c.status==='OPEN'))) return toast('Stop the bot and wait for settlement before resetting.');
  S.auto={...S.auto,trades:0,wins:0,losses:0,breakEven:0,grossWins:0,grossLosses:0,pnl:0,totalStake:0,totalPayout:0,recoveryState:{},scanMetrics:S.auto.mode==='account'?newDemoScanMetrics(S.auto.sessionId):null,lossStreak:0,startBalance:S.balance,curStake:S.auto.stake||0.35,statsResetAt:Date.now()};
  // Clearing the display without the list let the next log line paste the cleared
  // history back, so the reset now clears both and says that it did.
  clearAutoLog();
  autoLogDivider(`Counters reset · session ${autoSessionCount||'—'} ended; trades settled before the reset stay in the contract list`);
  renderAutoStats(); renderDemoScanMetrics(); renderSessionReport();
  toast('Auto-Trader stats reset');
}
// Session records are partial local data, never a broker statement.
function autoHistoryAccountValid(accountId,currency){
  return !!S.connected && S.accountId===accountId && S.currency===currency && (S.isDemo===true || (S.isDemo===false && verifiedRealConnection?.ws===S.ws && S.ws?.readyState===1 && verifiedRealConnection.accountId===accountId && verifiedRealConnection.currency===currency));
}
function autoSessionRecordsFor(sessionId,accountId,currency,allowReal=false){
  const realAllowed=allowReal && S.isDemo===false && verifiedRealConnection?.ws===S.ws && S.ws?.readyState===1 && verifiedRealConnection.accountId===accountId && verifiedRealConnection.currency===currency;
  if(!S.connected || (!S.isDemo && !realAllowed) || S.accountId!==accountId || S.currency!==currency) return {error:allowReal?'Connect the same verified account and currency to export history.':'Connect the same demo account and currency to view this session.'};
  if(!Array.isArray(S.accountContracts) || S.uncertainOrder?.trackingDamaged) return {error:'Local tracking is unavailable or damaged. Verify in Deriv.'};
  const records=S.accountContracts.filter(c=>c && c.accountId===accountId && (sessionId===null?typeof c.botSessionId==='string' && !!c.botSessionId:c.botSessionId===sessionId));
  const valid=c=>safeContractId(c.id) && typeof c.symbol==='string' && c.symbol.length>0 && typeof c.type==='string' && c.type.length>0 && c.currency===currency && Number.isFinite(c.stake) && c.stake>0 && Number.isFinite(c.createdAt) && c.createdAt>=0 && c.createdAt<=8640000000000000 && (c.status==='OPEN' || (c.status==='SETTLED' && Number.isFinite(c.profit)));
  if(records.some(c=>!valid(c)) || new Set(records.map(c=>Number(c.id))).size!==records.length) return {error:'Session records are invalid, duplicated or have a different currency. Verify in Deriv.'};
  return {records,uncertain:!!S.uncertainOrder || !!(S.manualOrder && S.manualOrder.kind==='auto' && S.manualOrder.phase==='buy')};
}
function autoSessionContractData(){
  const a=S.auto;
  if(!a || a.mode!=='account' || !a.sessionId || !a.accountId) return {error:'No account session is available in this tab.'};
  if((a.confirmedReal===true)!==(!S.isDemo)) return {error:'Connect the account used for this session.'};
  return autoSessionRecordsFor(a.sessionId,a.accountId,a.currency,true);
}
function renderAutoSessionContracts(){
  const status=$('autoSessionContractStatus'), list=$('autoSessionContracts'); if(!status || !list) return;
  const data=autoSessionContractData();
  if(data.error){status.textContent=data.error; list.textContent=''; return;}
  const open=data.records.filter(c=>c.status==='OPEN').length, settled=data.records.length-open;
  status.textContent=`${countedNoun(data.records.length,'local record','local records')}: ${open} open, ${settled} settled.${data.uncertain?' An order may be uncertain; check Deriv.':''} This list may be incomplete and is not account history. Counters may differ after reset or reload.`;
  list.textContent=data.records.length?data.records.map(c=>`${c.status} · ${c.type} ${c.symbol} · ID ${c.id} · Stake ${c.currency} ${fmtAccountAmount(c.stake)}${c.status==='SETTLED'?` · P/L ${c.currency} ${fmtAccountAmount(c.profit)}`:''}`).join('\n'):'No locally tracked contracts for this session.';
}
// Export only locally tracked bot contracts for the currently connected account.
// This may omit records and is not the broker statement. No socket request is sent.
function exportAllAutoContractHistory(){
  if(!S.connected || !S.accountId || !S.currency) return toast('Connect an account to export local bot history.');
  const data=autoSessionRecordsFor(null,S.accountId,S.currency,true);
  exportAutoSessionData(data,'derivbot-local-auto-history.csv');
}
function exportCurrentAutoContractHistory(){
  const a=S.auto;
  if(!a || a.mode!=='account' || !a.sessionId || !a.accountId) return toast('No current account session is available in this tab.');
  if(a.confirmedReal!==(!S.isDemo)) return toast('Connect the account used for this session.');
  exportAutoSessionData(autoSessionRecordsFor(a.sessionId,a.accountId,a.currency,true),'derivbot-current-auto-session.csv');
}
function exportAutoSessionContracts(){
  exportAutoSessionData(autoSessionContractData(),'derivbot-session-contracts.csv');
}
function exportAutoSessionData(data,filename){
  if(data.error || !data.records?.length) return toast(data.error || 'No locally tracked session contracts to export.');
  const rows=[['Browser recorded time UTC','Contract ID','Market','Contract type','Currency','Stake','Local status','Reported profit (settled only)','Coverage','Uncertain or pending buy'],...data.records.map(c=>[new Date(c.createdAt).toISOString(),String(c.id),c.symbol,c.type,c.currency,c.stake,c.status,c.status==='SETTLED'?c.profit:'','Local session records; may be incomplete',data.uncertain?'yes':'no'])];
  let url;
  try{
    const csv=rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
    const a=document.createElement('a');url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Exported local session records. Verify complete history in Deriv.');
  }catch(e){if(url) URL.revokeObjectURL(url);toast('Could not export session records in this browser.');}
}
// The user explicitly lists a bounded, tab-memory index from already tracked records.
let localAutoHistory=null;
function listLocalAutoSessions(){
  const status=$('autoHistoryStatus'), select=$('autoHistorySelect');
  if(!status || !select) return;
  localAutoHistory=null; select.innerHTML='<option value="">Choose a local session</option>'; select.value='';
  if(!S.accountId || !S.currency || !autoHistoryAccountValid(S.accountId,S.currency)){status.textContent='Connect the same verified account to review its local sessions; check local tracking in Deriv if unavailable.'; renderLocalAutoHistory(); return;}
  if(!Array.isArray(S.accountContracts) || S.uncertainOrder?.trackingDamaged){status.textContent='Local tracking is unavailable or damaged. Verify in Deriv.'; renderLocalAutoHistory(); return;}
  const grouped=new Map();
  for(const c of S.accountContracts){
    if(!c || c.accountId!==S.accountId || typeof c.botSessionId!=='string' || !c.botSessionId || c.botSessionId.length>200) continue;
    let item=grouped.get(c.botSessionId); if(!item){item={id:c.botSessionId,count:0,latest:null};grouped.set(c.botSessionId,item);}
    item.count++;
    if(Number.isFinite(c.createdAt) && c.createdAt>=0 && c.createdAt<=8640000000000000 && (item.latest===null || c.createdAt>item.latest)) item.latest=c.createdAt;
  }
  const groups=[...grouped.values()].sort((a,b)=>(b.latest??-1)-(a.latest??-1)).slice(0,20);
  localAutoHistory={accountId:S.accountId,currency:S.currency,isDemo:S.isDemo,groups};
  select.innerHTML='<option value="">Choose a local session</option>'+groups.map((g,i)=>`<option value="${i}">${htmlEscape(browserStamp(g.latest))} · ${countedNoun(g.count,'local record','local records')}</option>`).join('');
  select.value='';
  status.textContent=groups.length?`${countedNoun(groups.length,'local session group','local session groups')} available${grouped.size>20?' (newest 20 only)':''}. Select one. Local records may be incomplete.`:'No locally tracked sessions found for this account.';
  renderLocalAutoHistory();
}
function selectedLocalAutoHistory(){
  const h=localAutoHistory, raw=$('autoHistorySelect')?.value;
  if(!h || !/^(0|[1-9]\d*)$/.test(raw||'')) return {error:'List and select a local session first.'};
  if(S.isDemo!==h.isDemo || !autoHistoryAccountValid(h.accountId,h.currency)) return {error:'Account, currency or local tracking changed. List sessions again for the connected account.'};
  const group=h.groups[Number(raw)]; if(!group) return {error:'Session selection is unavailable. List sessions again.'};
  const data=autoSessionRecordsFor(group.id,h.accountId,h.currency,true);
  if(!data.error && !data.records.length) return {error:'Local session records are no longer available. List sessions again.'};
  return data;
}
// Describes only locally retained settled profits; it is not an account P/L or forecast.
function localSettlementSummary(data){
  const settled=data.records.filter(c=>c.status==='SETTLED'), open=data.records.length-settled.length;
  if(!settled.length) return `No local settlements to summarize. ${countedNoun(open,'open record','open records')} excluded.${data.uncertain?' An order may be uncertain.':''}`;
  let net=0, positive=0, negative=0, zero=0;
  for(const c of settled){ net+=c.profit; if(c.profit>0) positive++; else if(c.profit<0) negative++; else zero++; }
  const total=Number.isFinite(net)?`${settled[0].currency} ${fmtApproxAmount(net)}`:'unavailable (numeric limit)';
  return `${countedNoun(settled.length,'local settlement','local settlements')}: ${positive} positive P/L · ${negative} negative · ${zero} zero. ${countedNoun(open,'open record','open records')} excluded. Approximate sum of reported P/L: ${total}.${data.uncertain?' An order may be uncertain.':''} Partial local data, not complete account P/L or a forecast.`;
}
// Read-only comparison of the selected local group with explicitly loaded statement pages.
function localSessionStatementComparison(data){
  const cache=S.statementPages, snapshot=S.accountStatement;
  if(!snapshot || S.statementStatus!=='loaded' || !cache || cache.accountId!==S.accountId || cache.currency!==S.currency || snapshot.accountId!==S.accountId || snapshot.currency!==S.currency || snapshot.dateTo!==cache.dateTo || !cache.pages || cache.pages[snapshot.offset]!==snapshot) return {error:'Load account statement pages in Manual Trade to compare.'};
  if(data.records.length>200) return {error:'Too many local records to compare safely; verify in Deriv.'};
  const combined=loadedStatementComparison(cache,S.accountContracts,!!S.uncertainOrder?.trackingDamaged,1);
  if(combined.error) return {error:combined.error};
  const times=combined.pages.map(p=>p.receivedAt);
  if(times.some(t=>!Number.isFinite(t) || t<0 || t>8640000000000000)) return {error:'Statement receipt times are invalid; reload pages.'};
  const byId=new Map(combined.results.map(r=>[r.id,r.status]));
  const items=data.records.map(c=>({id:String(Number(c.id)),status:byId.get(String(Number(c.id)))||'no buy/sell entries seen in loaded pages'}));
  return {items,pages:combined.pages.length,first:Math.min(...times),last:Math.max(...times)};
}
function renderLocalSessionStatement(data){
  const out=$('autoHistoryStatement'); if(!out) return;
  if(!data || data.error){out.textContent=''; out.hidden=true; return;}
  out.hidden=false;
  const comparison=localSessionStatementComparison(data);
  if(comparison.error){out.textContent='Statement comparison unavailable: '+comparison.error; return;}
  const shown=comparison.items.slice(0,50);
  out.textContent=`${countedNoun(comparison.pages,'loaded statement page','loaded statement pages')}, received ${browserStamp(comparison.first)} to ${browserStamp(comparison.last)} (browser time). Amount comparison only; pages may shift or omit entries, and missing sell references do not prove linkage. No records or warnings are changed. Not complete history or settlement verification.${data.uncertain?' An order may be uncertain; check Deriv.':''}\n`+shown.map(r=>`Contract ${r.id} · ${r.status}`).join('\n')+(comparison.items.length>50?`\n${comparison.items.length-50} more local records not shown.`:'');
}
function renderLocalAutoHistory(){
  const out=$('autoHistoryRecords'), summary=$('autoHistorySummary'); if(!out) return;
  if(localAutoHistory && (S.isDemo!==localAutoHistory.isDemo || !autoHistoryAccountValid(localAutoHistory.accountId,localAutoHistory.currency))){
    localAutoHistory=null;
    if($('autoHistorySelect')){ $('autoHistorySelect').innerHTML='<option value="">Choose a local session</option>'; $('autoHistorySelect').value=''; }
    if($('autoHistoryStatus')) $('autoHistoryStatus').textContent='Account or currency changed. List sessions again for the connected account.';
  }
  const data=selectedLocalAutoHistory();
  if(data.error){out.textContent=data.error; if(summary){summary.textContent=''; summary.hidden=true;} renderLocalSessionStatement(null); return;}
  if(summary){summary.textContent=localSettlementSummary(data); summary.hidden=false;}
  renderLocalSessionStatement(data);
  out.textContent=`${countedNoun(data.records.length,'local record','local records')}${data.uncertain?' · an order may be uncertain':''}. Not complete account history.\n`+data.records.map(c=>`${c.status} · ${c.type} ${c.symbol} · ID ${c.id} · Stake ${c.currency} ${fmtAccountAmount(c.stake)}${c.status==='SETTLED'?` · P/L ${c.currency} ${fmtAccountAmount(c.profit)}`:''}`).join('\n');
}
function exportLocalAutoHistory(){ exportAutoSessionData(selectedLocalAutoHistory(),'derivbot-local-session.csv'); }

function renderAutoStats(){
  renderAutoSessionContracts();
  const a=S.auto;
  const totalStake=a.totalStake||0;
  const totalPayout=a.totalPayout||0, currency=a.mode==='account'?htmlEscape(S.currency):'USD';
  const settled=a.wins+a.losses+(a.breakEven||0), winRate=settled?`${(a.wins/settled*100).toFixed(1)}%`:'—';
  const profitFactor=(a.grossLosses||0)>0?((a.grossWins||0)/a.grossLosses).toFixed(2):'—';
  // Dividing a session's takings by its wins rarely lands on a whole cent, and
  // the card printed the raw quotient: "USD 0.393939393939" and "USD +0.0454545454545"
  // sat beside "USD 1.00" and "USD 44.00". A money cell shows money — two decimals.
  const averageWin=a.wins?`${currency} ${fmtCents((a.grossWins||0)/a.wins)}`:'—';
  const averageLoss=a.losses?`${currency} ${fmtCents((a.grossLosses||0)/a.losses)}`:'—';
  const averageResult=settled?signedPnl(a.pnl/settled,currency,fmtCents):'—';
  $('autoStats').innerHTML=`<div><b>${averageWin}</b><span>Average win (approx.)</span></div><div><b>${averageLoss}</b><span>Average loss (approx.)</span></div><div><b>${averageResult}</b><span>Average result / settlement (approx.)</span></div><div><b>${winRate}</b><span>Win rate (all settled)</span></div><div><b>${profitFactor}</b><span>Profit factor</span></div><div><b>${currency} ${fmtApproxAmount(totalStake)}</b><span>Total stake (approx.)</span></div><div><b>${currency} ${fmtApproxAmount(totalPayout)}</b><span>Implied return (approx.)</span></div><div><b>${a.trades}</b><span>No. of runs</span></div><div><b class="value-negative">${a.losses}</b><span>Contracts lost</span></div><div><b class="value-positive">${a.wins}</b><span>Contracts won</span></div><div><b>${a.breakEven||0}</b><span>Zero P/L</span></div><div><b class="${pnlClass(a.pnl)}">${signedPnl(a.pnl,currency)}</b><span>Total profit/loss (approx.)</span></div>`;
}

/* ================= COPY TRADING ================= */
/* ================= AI PREDICTION ================= */
const AI_MODEL_VERSION=3;
function saveAILog(){ try{localStorage.setItem('dbx_ai',JSON.stringify(S.aiLog));}catch(e){ /* evaluation continues in memory */ } }
function expirePendingPredictions(reason){
  if(!Array.isArray(S.aiLog)){ S.aiLog=[]; return; }
  let changed=false;
  S.aiLog.forEach(p=>{ if(p && p.resolved==null && !p.expired){ p.expired=reason; changed=true; } });
  if(changed) saveAILog();
}
function expireSymbolPredictions(sym,reason){
  if(!Array.isArray(S.aiLog)) return;
  let changed=false;
  S.aiLog.forEach(p=>{if(p && p.sym===sym && p.source===S.feed && p.feedGeneration===S.feedGeneration && p.resolved==null && !p.expired){p.expired=reason;changed=true;}});
  if(changed) saveAILog();
}
function predictDistribution(sym,ticks){
  if(!Array.isArray(ticks) || ticks.length<20) return null;
  const st=digitStats(sym,ticks);
  if(st.n<20) return null;
  const last=st.digits[st.n-1], counts=Array(10).fill(0);
  let transitions=0;
  for(let i=0;i<st.digits.length-1;i++){
    if(st.digits[i]===last){ counts[st.digits[i+1]]++; transitions++; }
  }
  // Smoothed frequency prior and 20 prior-weighted observations reduce
  // small-sample spikes. These are model assumptions, not calibrated odds.
  const prior=st.freq.map(count=>(count+1)/(st.n+10));
  const dist=counts.map((count,i)=>100*(count+20*prior[i])/(transitions+20));
  const digit=dist.indexOf(Math.max(...dist));
  return {digit,conf:dist[digit],dist,transitions,sample:st.n};
}
function aiPredict(manual){
  const sym=S.selected, ticks=S.ticks[sym]||[], currentTick=S.tickCounts[sym]||0;
  if(REAL_DATA_ONLY && (S.feed!=='deriv' || S.precisionKnown[sym]===undefined || !marketHasRecentTick(sym))){ if(manual) toast('Waiting for a recent Deriv tick with verified precision.'); return null; }
  if(!Array.isArray(S.aiLog)) S.aiLog=[];
  const existing=S.aiLog.find(p=>p && p.modelVersion===AI_MODEL_VERSION && p.source===S.feed && p.feedGeneration===S.feedGeneration && p.sym===sym && p.createdTick===currentTick && p.resolved==null && !p.expired);
  if(existing){ if(manual) toast('Prediction already recorded for this tick.'); return existing; }
  const model=predictDistribution(sym,ticks);
  if(!model){ if(manual) toast('At least 20 ticks are required for a prediction.'); return null; }
  const pred={sym,digit:model.digit,conf:model.conf,dist:model.dist,transitions:model.transitions,sample:model.sample,time:new Date().toLocaleTimeString(),source:S.feed,modelVersion:AI_MODEL_VERSION,createdTick:currentTick,feedGeneration:S.feedGeneration,resolved:null,actual:null};
  S.aiLog.unshift(pred); if(S.aiLog.length>200) S.aiLog.length=200; saveAILog();
  if(manual) toast(`Model selected digit ${model.digit}; the score is not a guarantee.`);
  return pred;
}
// Called once per accepted symbol tick, before rendering or making a new prediction.
function resolveAI(sym,quote){
  if(!Array.isArray(S.aiLog) || !Number.isFinite(quote)) return;
  let changed=false;
  const count=S.tickCounts[sym]||0;
  S.aiLog.forEach(p=>{
    if(!p || p.resolved!=null || p.expired || p.modelVersion!==AI_MODEL_VERSION || p.source!==S.feed || p.feedGeneration!==S.feedGeneration || p.sym!==sym || !Number.isInteger(p.createdTick)) return;
    if(count===p.createdTick+1){ p.actual=lastDigit(quote,sym); p.resolved=p.actual===p.digit; changed=true; }
    else if(count>p.createdTick+1){ p.expired='Next tick missed'; changed=true; }
  });
  if(changed) saveAILog();
}
function aiCalibration(log,sym,source){
  const valid=(Array.isArray(log)?log:[]).filter(p=>{
    if(!p || p.modelVersion!==AI_MODEL_VERSION || p.sym!==sym || p.source!==source || (p.resolved!==true && p.resolved!==false) || !Number.isInteger(p.actual) || p.actual<0 || p.actual>9 || !Number.isInteger(p.digit) || p.digit<0 || p.digit>9 || p.resolved!==(p.actual===p.digit) || !Array.isArray(p.dist) || p.dist.length!==10) return false;
    if(!p.dist.every(v=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=100)) return false;
    return Math.abs(p.dist.reduce((a,b)=>a+b,0)-100)<0.01 && p.dist[p.digit]===Math.max(...p.dist);
  });
  if(!valid.length) return {count:0,hits:0,hitRate:null,avgScore:null,brier:null,brierSkill:null};
  const hits=valid.filter(p=>p.resolved).length;
  const avgScore=valid.reduce((sum,p)=>sum+Math.max(...p.dist),0)/valid.length;
  const brier=valid.reduce((sum,p)=>sum+p.dist.reduce((v,prob,i)=>v+(prob/100-(i===p.actual?1:0))**2,0),0)/valid.length;
  return {count:valid.length,hits,hitRate:hits/valid.length*100,avgScore,brier,brierSkill:1-brier/0.9};
}
/* ================= BACKTESTER ================= */
// Decisions use only ticks available at entry; one contract at a time.
function simulateBacktest({ticks,sym,strategy,stake,confidence=55,recovery='none',maxTrades=20,tp=10,sl=10,blocks=[],maxStakePct=100,maxLossStreak=Infinity,markets=null}){
  let balance=10000, wins=0, losses=0, lossStreak=0, peak=balance, maxDD=0, curStake=stake;
  const equity=[balance], trades=[], recoveryState={};
  let stopReason='End of available ticks';
  if(strategy==='multi_market' && (!markets || !SYMBOLS.every(m=>Array.isArray(markets[m.sym]) && markets[m.sym].length===ticks.length))){
    return {trades,wins,losses,pnl:0,maxDD,equity,stopReason:'Aligned simulation markets required'};
  }
  for(let i=99;i+1<ticks.length;){
    if(trades.length>=maxTrades){ stopReason='Trade limit'; break; }
    if(balance-10000>=tp){ stopReason='Take profit'; break; }
    if(balance-10000<=-sl){ stopReason='Stop loss'; break; }
    if(lossStreak>=maxLossStreak || (strategy==='custom' && blocks.includes('stop') && lossStreak>=3)){ stopReason='Consecutive loss limit'; break; }
    const dec=strategy==='multi_market'?scanMarkets(markets,i):autoDecision(sym,strategy,ticks.slice(0,i+1),blocks);
    if(!dec || dec.win<confidence){ i++; continue; }
    if(recovery==='kelly'){
      const sized=simulatedKellyStake(balance,stake,dec.win,dec.type);
      if(sized===null || sized<=0){ i++; continue; }
      curStake=sized;
    }
    if(!Number.isFinite(curStake) || curStake<=0 || curStake>balance || curStake>balance*maxStakePct/100+1e-9 || curStake>sl+balance-10000+1e-9){ stopReason='Next stake exceeds a sizing or stop-loss limit'; break; }
    const duration=dec.duration||5;
    if(!Number.isInteger(duration) || duration<1 || duration>10){ stopReason='Invalid strategy duration'; break; }
    if(i+duration>=ticks.length){ stopReason='Not enough ticks to settle the next contract'; break; }
    const tradeSym=dec.symbol||sym, tradeTicks=strategy==='multi_market'?markets[tradeSym]:ticks;
    const contract={type:dec.type,barrier:dec.barrier,symbol:tradeSym,stake:curStake,entryPrice:tradeTicks[i],duration};
    const outcome=simulateSettlement(contract,tradeTicks[i+duration]);
    if(!outcome){ i++; continue; }
    balance+=outcome.profit;
    trades.push({entryIndex:i,exitIndex:i+duration,...contract,...outcome});
    if(outcome.win){ wins++; lossStreak=0; } else { losses++; lossStreak++; }
    curStake=nextSimStake(curStake,stake,recovery,outcome.win,recoveryState,outcome.profit);
    peak=Math.max(peak,balance); maxDD=Math.max(maxDD,(peak-balance)/peak*100); equity.push(balance);
    i+=duration;
  }
  return {trades,wins,losses,pnl:balance-10000,maxDD,equity,stopReason};
}
// Two independent chronological replays: each half has its own warm-up, balance
// and risk limits. This does not tune parameters or establish statistical significance.
function replayHoldout(options){
  const split=Math.floor(options.ticks.length/2);
  if(split<101 || options.ticks.length-split<101) return null;
  const part=(start,end)=>{
    const markets=options.markets?Object.fromEntries(Object.entries(options.markets).map(([key,values])=>[key,values.slice(start,end)])):null;
    return simulateBacktest({...options,ticks:options.ticks.slice(start,end),markets});
  };
  return {split,first:part(0,split),second:part(split,options.ticks.length)};
}
function replaySummary(result){
  const n=result.trades.length;
  return `${n} trades · ${n?(result.wins/n*100).toFixed(1)+'%':'—'} wins · P/L ${result.pnl>=0?'+':''}$${fmt(result.pnl)} · max drawdown ${result.maxDD.toFixed(2)}% · ${result.stopReason}`;
}
/* ================= RISK ================= */
// Do not offer the simulator-only scanner in the real-data trading selector.
function autoStrategyOptions(){
  const entries=Object.entries(STRATEGIES).filter(([key])=>!REAL_DATA_ONLY || key!=='multi_market');
  entries.sort(([a],[b])=>a==='unified'?-1:b==='unified'?1:0);
  return entries.map(([key,name])=>`<option value="${htmlEscape(key)}"${key==='unified'?'':' hidden'}>${htmlEscape(name)}</option>`).join('');
}
function localDay(now=new Date()){
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
function currentSimulationDay(){
  const day=localDay();
  if(!S.simDaily || S.simDaily.day!==day || !Number.isFinite(S.simDaily.pnl)) S.simDaily={day,pnl:0};
  return S.simDaily;
}
function recordSimulationResult(profit){
  if(!Number.isFinite(profit)) return;
  const day=currentSimulationDay(); day.pnl+=profit;
  try{ localStorage.setItem('dbx_sim_daily',JSON.stringify(day)); }catch(e){ /* This browser session still enforces the in-memory limit. */ }
}
// Reserve the entire open stake as potential loss. Applies only to local simulation.
function checkSimulationRisk(stake){
  if(!validRiskSettings(S.risk)) return 'Save valid risk settings before trading.';
  if(!Number.isFinite(stake) || stake<=0) return 'Enter a positive simulated stake.';
  const exposure=S.openContracts.reduce((sum,c)=>sum+(Number.isFinite(c.stake)?c.stake:0),0);
  if(!Number.isFinite(S.balance) || stake+exposure>S.balance+1e-9) return 'Insufficient simulated balance after open stakes.';
  if(stake>S.balance*S.risk.maxStakePct/100) return 'Stake exceeds the simulated maximum stake percentage.';
  const remaining=S.risk.dailyLoss+Math.min(0,currentSimulationDay().pnl)-exposure;
  if(stake>remaining+1e-9) return 'Stake and open exposure exceed the remaining simulated daily loss budget.';
  return null;
}
function applyRiskSettingsToForm(risk){
  const valid=validRiskSettings(risk);
  for(const [id,key] of [['riskDailyLoss','dailyLoss'],['riskMaxStakePct','maxStakePct'],['riskMaxLossStreak','maxLossStreak'],['riskTimer','timer']]){
    const field=$(id); if(field) field.value=valid?String(risk[key]):'';
  }
}
// Storage events synchronize participating same-origin tabs; re-read before a buy as
// events can be delayed. localStorage cannot atomically lock a risk write to a broker order.
function persistedRiskSettingsMatch(){
  const saved=readStoredRiskSettings();
  return saved.ok && sameRiskSettings(saved.risk,S.risk);
}
function syncRiskSettingsFromStorage(event){
  if(event && event.key!==null && event.key!=='dbx_risk') return {ok:true,changed:false,ignored:true};
  if(event?.storageArea){
    try{if(typeof localStorage!=='undefined' && event.storageArea!==localStorage) return {ok:true,changed:false,ignored:true};}
    catch(e){/* Storage access failure is handled below as unavailable risk state. */}
  }
  const saved=readStoredRiskSettings(), wasValid=validRiskSettings(S.risk);
  if(saved.ok && wasValid && sameRiskSettings(saved.risk,S.risk)) return {ok:true,changed:false};
  const armed=!!readDemoAutoStart(), active=S.auto.running || armed || !!S.manualOrder;
  if(!saved.ok && !wasValid && !active){applyRiskSettingsToForm({});return {ok:false,changed:false};}
  S.risk=saved.ok?saved.risk:{};
  applyRiskSettingsToForm(S.risk);
  const reason=saved.ok?'Risk settings changed in another tab; automation stopped. Review the new limits.':'Risk settings are invalid or unavailable in browser storage; automation stopped. Save valid limits before trading.';
  if(S.auto.running || armed) stopAutoTrader(reason);
  else autoIntentRevision++;
  if(S.manualOrder && S.manualOrder.phase!=='buy') failManualOrder(saved.ok?'Risk settings changed; pending quote cancelled. No purchase sent.':'Risk settings could not be verified; pending quote cancelled. No purchase sent.');
  renderRisk();
  toast(saved.ok?'Risk settings changed in another tab. This tab stopped automation; submitted or open contracts may still settle.':'Risk settings could not be verified. Automation stopped; save valid settings before trading.');
  return {ok:saved.ok,changed:true};
}
function ensureRiskSettingsCurrent(){
  const saved=readStoredRiskSettings();
  if(saved.ok && sameRiskSettings(saved.risk,S.risk)) return true;
  const active=S.auto.running || !!S.manualOrder || !!readDemoAutoStart();
  if(saved.ok || validRiskSettings(S.risk) || active) syncRiskSettingsFromStorage({key:'dbx_risk'});
  return false;
}
function handleRiskStorageChange(event){return syncRiskSettingsFromStorage(event);}
if(typeof window==='object' && typeof window.addEventListener==='function') window.addEventListener('storage',handleRiskStorageChange);
// Explicitly adjust the shared browser-local percentage, never start a trade.
function allowOneDollarStake(){
  if(S.auto.running || readDemoAutoStart()) return autoStartError('Stop the bot and cancel armed auto-start before changing risk settings.');
  if(!validRiskSettings(S.risk)) return autoStartError('Save valid Risk Manager settings first.');
  if(!S.connected || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || !S.accountId || S.currency!=='USD' || !balanceIsRecent() || !Number.isFinite(S.balance) || S.balance<1 || (!S.isDemo && (verifiedRealConnection?.ws!==S.ws || verifiedRealConnection.accountId!==S.accountId || verifiedRealConnection.currency!==S.currency))) return autoStartError('Connect a verified USD account with a recent balance of at least $1.');
  const account=S.accountId, ws=S.ws, balance=S.balance, mode=S.isDemo, risk=JSON.stringify(S.risk);
  let required=Math.ceil((100/balance)*100)/100;
  if(balance*required/100<1) required=Math.min(100,Math.round((required+0.01)*100)/100);
  if(required>100 || balance*required/100<1) return autoStartError('The current balance cannot support a $1 stake.');
  if(S.risk.maxStakePct>=required) return autoStartError('The current maximum stake percentage already allows $1 at the last received balance. Other limits still apply.');
  if(!window.confirm(`Change maximum stake from ${S.risk.maxStakePct}% to ${required}% of balance?\nAt the last received balance of USD ${fmtAccountAmount(balance)}, a $1 loss is about ${fmtPercent(100/balance)}% of the balance. This setting is shared by manual trades, bots, Demo and Real accounts in this browser. If the balance falls, $1 may exceed the limit again. Other limits remain in force. No trade will be placed. Continue?`)) return autoStartError('Risk setting was not changed.');
  if(S.auto.running || readDemoAutoStart() || !persistedRiskSettingsMatch() || !S.connected || S.feed!=='deriv' || S.accountId!==account || S.ws!==ws || ws.readyState!==1 || S.isDemo!==mode || S.currency!=='USD' || S.balance!==balance || !balanceIsRecent() || JSON.stringify(S.risk)!==risk || (!mode && (verifiedRealConnection?.ws!==ws || verifiedRealConnection.accountId!==account || verifiedRealConnection.currency!=='USD'))) return autoStartError('Account, balance or risk settings changed; no setting was saved.');
  const updated={...S.risk,maxStakePct:required};
  try{localStorage.setItem('dbx_risk',JSON.stringify(updated));}catch(e){return autoStartError('Could not save risk settings in this browser.');}
  S.risk=updated; if($('riskMaxStakePct')) $('riskMaxStakePct').value=String(required);
  setAutoRunStatus(`Maximum stake set to ${required}% for this browser. Other limits still apply; start separately.`);
  toast(`Maximum stake set to ${required}%. No trade placed.`);
}
function saveRisk(){
  if(S.auto.running || readDemoAutoStart()) return toast('Stop the demo bot and cancel armed auto-start before changing risk settings. Open contracts may still settle.');
  const risk={dailyLoss:+$('riskDailyLoss').value,maxStakePct:+$('riskMaxStakePct').value,maxLossStreak:+$('riskMaxLossStreak').value,timer:+$('riskTimer').value};
  if(!validRiskSettings(risk)) return toast('Use a positive daily loss and streak limit, stake percentage from 0 to 100, and non-negative timer.');
  const saved=readStoredRiskSettings();
  if(saved.ok && !sameRiskSettings(saved.risk,S.risk)){
    syncRiskSettingsFromStorage({key:'dbx_risk'});
    return toast('Risk settings changed in another tab. Review the current values and save again.');
  }
  try{localStorage.setItem('dbx_risk',JSON.stringify(risk));}catch(e){return toast('Could not save risk settings.');}
  S.risk=risk; applyRiskSettingsToForm(S.risk); renderRisk(); renderAutoStartSummary(); toast('🛡 Risk settings saved');
}
function renderRisk(){
  if(!validRiskSettings(S.risk)){
    $('riskStatus').textContent='Risk settings are invalid or unavailable. Save valid limits before trading. Limits are local and not account-wide.';
    $('riskStats').textContent='Risk statistics unavailable while limits are invalid.';
    return;
  }
  if(REAL_DATA_ONLY && !S.connected){ $('riskStatus').textContent='Connect to Deriv to use account trading. Limits are local and not account-wide.'; $('riskStats').textContent='No account statistics available.'; return; }
  if(S.connected){
    const server=S.connectionMethod==='oauth'&&validOAuthRisk(S.oauthRisk)
      ? ` The server also enforces ${S.oauthRisk.currency} ${S.oauthRisk.maxOrderStake} per order${oauthDailyCapEnforced()?` and ${S.oauthRisk.currency} ${S.oauthRisk.dailyLossCap} gross buy exposure per UTC day for orders routed through this service (${S.oauthRisk.currency} ${S.oauthRisk.dailyRemaining} remaining)`:', with no daily gross-buy cap on either account mode, for orders routed through this service'}. Those server limits do not track net profit, losses or trades placed elsewhere.`
      :'';
    // The sentence stated a limit and never printed it. The percentage is the one
    // this panel's own form saves, so it can name it instead of a placeholder.
    $('riskStatus').textContent=`Manual account orders check only the maximum stake limit (${fmtPercent(S.risk.maxStakePct)}% of the last received balance). A confirmed Real bot may use exactly $1 above that percentage; other bot limits still apply. Account-wide loss and other devices are not tracked.`+server;
    $('riskStats').textContent='Simulator statistics are unavailable while connected.'; return;
  }
  const day=currentSimulationDay();
  const exposure=S.openContracts.reduce((sum,c)=>sum+(Number.isFinite(c.stake)?c.stake:0),0);
  const remaining=Math.max(0,S.risk.dailyLoss+Math.min(0,day.pnl)-exposure);
  $('riskStatus').innerHTML=`<div class="big-stat"><span>Simulated daily P/L (${day.day})</span><b>${day.pnl>=0?'+':''}$${fmt(day.pnl)}</b></div><div class="big-stat"><span>Open stake at risk</span><b>$${fmt(exposure)}</b></div><div class="big-stat"><span>Remaining daily loss budget</span><b>$${fmt(remaining)}</b></div>`;
  $('riskStats').innerHTML=`<div class="big-stat"><span>Peak simulated equity</span><b>$${fmt(Math.max(...S.equity))}</b></div><div class="big-stat"><span>Trades (simulation journal)</span><b>${S.journal.length}</b></div><div class="big-stat"><span>Win rate</span><b>${S.journal.length? (S.journal.filter(j=>j.win).length/S.journal.length*100).toFixed(1)+'%':'—'}</b></div>`;
  drawLineChart($('riskEquity'), S.equity.slice(-100));
}
/* ================= JOURNAL ================= */
function saveJournal(){ localStorage.setItem('dbx_journal',JSON.stringify(S.journal.slice(0,200))); }
// Quote every cell and neutralize spreadsheet formulas from untrusted stored values.
function csvCell(value){
  let text=String(value??'');
  if (typeof value !== 'number' && /^[\s\x00-\x1f]*[=+\-@]/.test(text)) text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
}
/* ================= ACADEMY ================= */
/* ================= ALERTS ================= */
// Alerts are tab-local notices. They render in one place so the drawer, the
// count in the top bar and the empty state cannot disagree.
function renderAlerts(){
  const list=$('alertsList'), alerts=Array.isArray(S.alerts)?S.alerts:[];
  if(list) list.innerHTML=alerts.map(alert=>`<div class="alert-item"><b>${htmlEscape(alert.time)}</b><p>${htmlEscape(alert.msg)}</p></div>`).join('')||
    emptyStateMarkup({compact:true,icon:'🔔',title:'No alerts yet',hint:'Connection, quote and safety notices for this tab appear here.'});
  const summary=$('alertsSummary');
  if(summary) summary.textContent=alerts.length?`${alerts.length} in this tab`:'None in this tab';
  const count=$('alertCount'); if(count) count.textContent=String(alerts.length);
}
function addAlert(msg){ S.alerts.unshift({msg,time:new Date().toLocaleTimeString()}); if(S.alerts.length>30)S.alerts.pop(); renderAlerts(); }
function clearAlerts(){ S.alerts=[]; renderAlerts(); toast('Alerts cleared in this tab.'); }
function closeAlerts(restoreFocus=false){
  const drawer=$('alertsDrawer'); if(!drawer) return;
  drawer.classList.remove('open');
  $('alertsToggle')?.setAttribute('aria-expanded','false');
  if(restoreFocus) $('alertsToggle')?.focus?.({preventScroll:true});
}
function toggleAlerts(){
  const drawer=$('alertsDrawer'); if(!drawer) return;
  const open=drawer.classList.toggle('open');
  $('alertsToggle')?.setAttribute('aria-expanded',String(open));
  if(!open) return;
  // Opening moves focus to the close control so Escape and Tab behave for
  // keyboard users instead of leaving focus behind the panel.
  try{ drawer.querySelector?.('button[aria-label="Close alerts"]')?.focus?.({preventScroll:true}); }catch(e){ /* focus is optional */ }
}

/* ================= DEDICATED WORKSPACES ================= */
function digitWorkspaceData(sym){
  if(!marketHasRecentTick(sym) || S.feed!=='deriv' || S.precisionKnown[sym]===undefined) return null;
  const ticks=S.ticks[sym]||[];
  const allowed=[25,50,100,250,500];
  const sizes=[25,50,100].map((fallback,i)=>{const selected=Number($('dwSize'+(i+1))?.value); return allowed.includes(selected)?selected:fallback;});
  return sizes.map(size=>{
    const stats=digitStats(sym,ticks.slice(-size));
    const max=Math.max(...stats.freq), winners=stats.freq.map((n,d)=>n===max?d:-1).filter(d=>d>=0);
    return {size,stats,winner:stats.n===size && winners.length===1?winners[0]:null,tied:stats.n===size && winners.length>1};
  });
}
/* Opt-in, bounded browser-observed tick recording. Never sends orders or stores credentials. */
const digitRecorder={running:false,symbol:'',ws:null,accountId:'',generation:null,precision:null,records:[],status:'Not recording.'};
function renderDigitRecorder(){
  if($('digitRecorderStatus')) $('digitRecorderStatus').textContent=digitRecorder.status+(digitRecorder.records.length?` · ${digitRecorder.records.length} ticks retained in this tab`: '');
  renderDigitRecordingSplit();
}
// Describes two non-overlapping chronological halves, not an out-of-sample trading test.
function analyzeDigitRecording(records){
  if(!Array.isArray(records) || records.length<40 || records.length>1000 || records.some(r=>!r || !Number.isInteger(r.digit) || r.digit<0 || r.digit>9)) return null;
  const split=Math.floor(records.length/2), first=Array(10).fill(0), second=Array(10).fill(0);
  records.forEach((r,i)=>{(i<split?first:second)[r.digit]++;});
  const firstN=split, secondN=records.length-split;
  const firstPct=first.map(n=>100*n/firstN), secondPct=second.map(n=>100*n/secondN);
  const distance=Math.min(100,firstPct.reduce((sum,p,i)=>sum+Math.abs(p-secondPct[i]),0)/2);
  const winners=counts=>{const max=Math.max(...counts); return counts.map((n,d)=>n===max?d:-1).filter(d=>d>=0);};
  return {first,second,firstN,secondN,firstPct,secondPct,distance,firstWinners:winners(first),secondWinners:winners(second)};
}
function renderDigitRecordingSplit(){
  const status=$('digitSplitStatus'), table=$('digitSplitTable'); if(!status || !table) return;
  table.innerHTML='';
  if(digitRecorder.running){status.textContent='Stop the recording before comparing its halves.'; return;}
  const records=digitRecorder.records, result=analyzeDigitRecording(records);
  if(!result){status.textContent=records.length<40?`At least 40 valid recorded ticks are needed; ${records.length} retained.`:'Recording contains invalid data; comparison unavailable.'; return;}
  const leaders=digits=>digits.length===1?`digit ${digits[0]}`:`tie: ${digits.join(', ')}`;
  status.textContent=`${digitRecorder.symbol} · first ${result.firstN} ticks: ${leaders(result.firstWinners)} most frequent; next ${result.secondN}: ${leaders(result.secondWinners)}. Distribution difference: ${result.distance.toFixed(1)}% (half the sum of absolute frequency differences).`;
  table.innerHTML='<table class="table"><thead><tr><th scope="col">Digit</th><th scope="col">First half · count (%)</th><th scope="col">Second half · count (%)</th><th scope="col">Change · percentage points</th></tr></thead><tbody>'+result.first.map((n,d)=>{
    const delta=result.secondPct[d]-result.firstPct[d];
    return `<tr><th scope="row">${d}</th><td>${n} (${result.firstPct[d].toFixed(1)}%)</td><td>${result.second[d]} (${result.secondPct[d].toFixed(1)}%)</td><td>${delta>=0?'+':''}${delta.toFixed(1)}</td></tr>`;
  }).join('')+'</tbody></table>';
}
function startDigitRecorder(){
  const r=digitRecorder, sym=S.selected;
  if(r.running) return toast('Recording is already running.');
  if(r.records.length) return toast('Export if needed, then clear the retained ticks before a new recording.');
  if(!S.connected || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || !S.accountId || !marketHasRecentTick(sym) || S.precisionKnown[sym]===undefined) return toast('Connect to Deriv and wait for a recent tick with verified precision.');
  Object.assign(r,{running:true,symbol:sym,ws:S.ws,accountId:S.accountId,generation:S.feedGeneration,precision:S.precisionKnown[sym],status:`Recording ${sym}; waiting for the next accepted tick.`});
  renderDigitRecorder();
}
function stopDigitRecorder(reason='Stopped.'){
  const r=digitRecorder; if(!r.running) return;
  r.running=false; r.ws=null; r.accountId=''; r.status=reason; renderDigitRecorder();
}
function refreshDigitRecorder(){
  const r=digitRecorder; if(!r.running) return;
  if(!S.connected || S.feed!=='deriv' || S.ws!==r.ws || r.ws.readyState!==1 || S.accountId!==r.accountId || S.feedGeneration!==r.generation || S.precisionKnown[r.symbol]!==r.precision || !marketHasRecentTick(r.symbol)) stopDigitRecorder('Connection, precision or tick freshness changed; recording ended.');
}
function recordDigitTick(sym,quote,epoch,ws){
  const r=digitRecorder; if(!r.running || sym!==r.symbol) return;
  if(!S.connected || S.feed!=='deriv' || ws!==S.ws || ws!==r.ws || S.accountId!==r.accountId || S.feedGeneration!==r.generation || S.precisionKnown[sym]!==r.precision || !marketHasRecentTick(sym)){stopDigitRecorder('Connection, precision or tick freshness changed; recording ended.'); return;}
  const receivedAt=S.tickTimes[sym]; if(!Number.isFinite(new Date(receivedAt).getTime())){stopDigitRecorder('Invalid browser clock; recording ended.'); return;}
  r.records.push({receivedAt,epoch,quote,precision:r.precision,digit:lastDigit(quote,sym)});
  r.status=`Recording ${sym}.`;
  if(r.records.length>=1000) stopDigitRecorder('Reached 1,000 ticks; recording ended.'); else renderDigitRecorder();
}
function clearDigitRecorder(){
  const r=digitRecorder; if(r.running) return toast('Stop recording before clearing ticks.');
  if(r.records.length && !window.confirm('Clear recorded ticks from this tab? Export them first if you want to keep them.')) return;
  r.records=[]; r.symbol=''; r.status='Recording cleared.'; renderDigitRecorder();
}
function exportDigitRecorder(){
  const r=digitRecorder; if(r.running) return toast('Stop recording before exporting.');
  if(!r.records.length) return toast('No recorded ticks to export.');
  const rows=[['sequence','symbol','browser_receipt_time_utc','broker_epoch_seconds_if_provided','parsed_quote','verified_pip_size','digit','recording_end_reason'],...r.records.map((t,i)=>[i+1,r.symbol,new Date(t.receivedAt).toISOString(),t.epoch??'',t.quote,t.precision,t.digit,r.status])];
  let url;
  try{const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n'), a=document.createElement('a'); url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})); a.href=url; a.download='derivbot-observed-ticks.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); toast('Observed ticks exported.');}
  catch(e){if(url) URL.revokeObjectURL(url); toast('Could not export recorded ticks in this browser.');}
}

function digitTransitionCounts(digits){
  const counts=Array.from({length:10},()=>Array(10).fill(0));
  for(let i=1;i<digits.length;i++) counts[digits[i-1]][digits[i]]++;
  return counts;
}
// A snapshot is derived only from the current browser buffer, not broker history or settlements.
function digitWorkspaceSnapshotRows(){
  const sym=S.selected, data=digitWorkspaceData(sym), receipt=S.tickTimes[sym], now=Date.now();
  if(!data || !data[2].stats.n || !Number.isFinite(receipt) || !Number.isFinite(now)) return null;
  const snapshotDate=new Date(now), receiptDate=new Date(receipt);
  if(!Number.isFinite(snapshotDate.getTime()) || !Number.isFinite(receiptDate.getTime())) return null;
  const snapshot=snapshotDate.toISOString(), lastReceipt=receiptDate.toISOString();
  const rows=[['record_type','symbol','snapshot_time_utc','last_tick_browser_receipt_utc','window','requested_ticks','observed_ticks','digit_from','digit_to','count','percent_of_observed_ticks']];
  data.forEach(({size,stats},index)=>stats.freq.forEach((count,digit)=>{
    rows.push(['frequency',sym,snapshot,lastReceipt,index+1,size,stats.n,'',digit,count,stats.n?Number((100*count/stats.n).toFixed(8)):'']);
  }));
  const stats=data[2].stats, transitions=digitTransitionCounts(stats.digits);
  transitions.forEach((row,from)=>row.forEach((count,to)=>rows.push(['transition',sym,snapshot,lastReceipt,3,data[2].size,stats.n,from,to,count,''])));
  return rows;
}
function exportDigitWorkspace(){
  const rows=digitWorkspaceSnapshotRows();
  if(!rows) return toast('A recent Deriv tick with verified precision is required to export a snapshot.');
  let url;
  try{
    const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
    const a=document.createElement('a'); url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.href=url; a.download='derivbot-digit-snapshot.csv'; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000); toast('Digit snapshot exported. Browser observations only.');
  }catch(e){ if(url) URL.revokeObjectURL(url); toast('Could not export the digit snapshot in this browser.'); }
}
function renderDigitWorkspace(){
  if(!$('dwStatus')) return;
  renderDigitRecorder();
  const sym=S.selected, data=digitWorkspaceData(sym);
  if(!data){
    $('dwStatus').textContent='Waiting for a recent tick and verified precision';
    $('dwWindows').innerHTML=''; $('dwBubbles').innerHTML=''; $('dwMesh').innerHTML='';
    if($('dwFrequencySample')) $('dwFrequencySample').textContent='Window 3 observations';
    if($('dwTransitionSample')) $('dwTransitionSample').textContent='Window 3 observations · counts';
    $('dwAgreement').textContent='Waiting for three complete windows.'; return;
  }
  $('dwStatus').textContent=sym+' · recent browser tick';
  $('dwWindows').innerHTML=data.map(({size,stats,winner,tied})=>`<div class="workspace-window"><span class="muted">LAST ${size} TICKS</span><strong>${winner===null?'—':'Digit '+winner}</strong><span class="muted">${stats.n<size?`${stats.n}/${size} observations`:tied?'Frequency tie':`${stats.freq[winner]} of ${size} observations`}</span></div>`).join('');
  const stats=data[2].stats;
  if($('dwFrequencySample')) $('dwFrequencySample').textContent=`Window 3 · ${stats.n} of ${data[2].size} ticks`;
  if($('dwTransitionSample')) $('dwTransitionSample').textContent=`Window 3 · ${Math.max(0,stats.n-1)} observed transitions`;
  $('dwBubbles').innerHTML=stats.n?stats.freq.map((count,d)=>`<div class="workspace-bubble"><b>${d}</b><span>${(count/stats.n*100).toFixed(1)}%</span></div>`).join(''):'Waiting for observations.';
  const counts=digitTransitionCounts(stats.digits);
  $('dwMesh').innerHTML=stats.n>1?'<table><caption>Previous digit by next digit</caption><thead><tr><th scope="col">→</th>'+Array.from({length:10},(_,i)=>`<th scope="col">${i}</th>`).join('')+'</tr></thead><tbody>'+counts.map((row,i)=>`<tr><th scope="row">${i}</th>${row.map(n=>`<td class="${n?'active':''}">${n}</td>`).join('')}</tr>`).join('')+'</tbody></table>':'Waiting for transitions.';
  const winners=data.map(x=>x.winner);
  $('dwAgreement').textContent=winners.every(x=>x!==null) && winners.every(x=>x===winners[0])?`All three windows: digit ${winners[0]} (observed frequency only)`:'No agreement: windows incomplete, tied, or different.';
}
/* Read-only, request-correlated pair quotes. A quote cannot be bought from this tool. */
let pairQuote=null;
const pairQuoteRequests=new Set();
function invalidatePairQuote(reason){
  pairQuote=null;
  if($('pairStatus')) $('pairStatus').textContent=reason;
  if($('pairResult')) $('pairResult').textContent='';
}
function pairInputs(){
  const over=Number($('pairOver')?.value), under=Number($('pairUnder')?.value), stake=Number($('pairStake')?.value), duration=Number($('pairDuration')?.value);
  if(!Number.isInteger(over) || over<0 || over>9 || !Number.isInteger(under) || under<0 || under>9 || !Number.isFinite(stake) || stake<=0 || ![1,5,10,15].includes(duration) || $('pairOver')?.value==='' || $('pairUnder')?.value==='') return null;
  return {over,under,stake,duration};
}
function pairQuoteValid(q){
  const input=pairInputs(), age=Date.now()-q.startedAt;
  return !!input && q.ws===S.ws && q.ws.readyState===1 && S.connected && S.feed==='deriv' && S.accountId===q.accountId && S.currency===q.currency && S.selected===q.symbol && marketHasRecentTick(q.symbol) && S.precisionKnown[q.symbol]===q.precision && !S.auto.running && !S.monitor.running && !S.manualOrder && !S.uncertainOrder && Number.isFinite(age) && age>=0 && age<=10000 && input.over===q.over && input.under===q.under && input.stake===q.stake && input.duration===q.duration;
}
function refreshPairQuote(){
  if(pairQuote && !pairQuoteValid(pairQuote)) invalidatePairQuote('Quotes expired or context changed; request new quotes.');
}
function requestPairQuotes(){
  invalidatePairQuote('');
  const input=pairInputs(), ws=S.ws;
  if(!input) return invalidatePairQuote('Enter two barriers from 0–9, a positive stake and a supported duration.');
  if(!S.connected || !ws || ws.readyState!==1 || !S.accountId || !S.currency || !marketHasRecentTick(S.selected) || S.precisionKnown[S.selected]===undefined) return invalidatePairQuote('Connect an account and wait for a recent verified market tick.');
  if(S.auto.running || S.monitor.running || S.manualOrder || S.uncertainOrder) return invalidatePairQuote('Stop the bot or monitor and resolve pending or uncertain orders first.');
  const q=pairQuote={...input,ws,accountId:S.accountId,currency:S.currency,symbol:S.selected,precision:S.precisionKnown[S.selected],startedAt:Date.now(),reqs:{},quotes:{}};
  try{
    for(const [leg,type,barrier] of [['over','DIGITOVER',q.over],['under','DIGITUNDER',q.under]]){
      const req=++S.orderSeq; q.reqs[req]=leg; pairQuoteRequests.add(req);
      if(pairQuoteRequests.size>200) pairQuoteRequests.delete(pairQuoteRequests.values().next().value);
      ws.send(JSON.stringify({proposal:1,amount:q.stake,basis:'stake',contract_type:type,currency:q.currency,duration:q.duration,duration_unit:'t',underlying_symbol:q.symbol,barrier:String(barrier),req_id:req}));
    }
  }catch(e){return invalidatePairQuote('Could not request both quotes; no order was placed.');}
  $('pairStatus').textContent='Requesting two independent proposals; no order has been placed.';
  setTimeout(()=>{if(pairQuote===q) invalidatePairQuote('Pair quotes timed out or expired; no order was placed.');},10000);
}
function handlePairQuoteMessage(d,ws){
  if(!pairQuoteRequests.has(d.req_id)) return false;
  const q=pairQuote, leg=q?.reqs[d.req_id];
  if(!q || !leg || ws!==q.ws) return true;
  if(!pairQuoteValid(q)){invalidatePairQuote('Quotes expired or context changed; request new quotes.'); return true;}
  if(d.error){invalidatePairQuote('Deriv rejected a pair quote; no order was placed. Request another or check the contract settings.'); return true;}
  if(!d.proposal) return true;
  if(!proposalEchoMatches(d,{type:leg==='over'?'DIGITOVER':'DIGITUNDER',barrier:q[leg],stake:q.stake,currency:q.currency,symbol:q.symbol,dur:q.duration})){invalidatePairQuote('Quote request details mismatch; no order was placed.');return true;}
  const p=d.proposal, validNumber=x=>(typeof x==='number' || (typeof x==='string' && x.trim()!=='')) && Number.isFinite(Number(x));
  if(!p || typeof p.id!=='string' || !p.id || !validNumber(p.ask_price) || !validNumber(p.payout) || Number(p.ask_price)<=0 || Number(p.ask_price)>q.stake || Number(p.payout)<=0){invalidatePairQuote('Invalid pair quote; no order was placed.'); return true;}
  q.quotes[leg]={ask:Number(p.ask_price),payout:Number(p.payout)}; delete q.reqs[d.req_id];
  if(!q.quotes.over || !q.quotes.under) return true;
  const cost=q.quotes.over.ask+q.quotes.under.ask;
  if(!Number.isFinite(cost) || !Number.isFinite(q.quotes.over.payout+q.quotes.under.payout)){invalidatePairQuote('Invalid pair quote amounts; no order was placed.'); return true;}
  const lines=Array.from({length:10},(_,digit)=>{
    const payoff=(digit>q.over?q.quotes.over.payout:0)+(digit<q.under?q.quotes.under.payout:0);
    return `Digit ${digit}: ${q.currency} ${fmtApproxAmount(payoff-cost)}`;
  });
  $('pairStatus').textContent=`Quotes received for ${q.symbol}, ${q.duration} ticks. No order placed. Browser quote window: up to 10 seconds from request.`;
  $('pairResult').textContent=`Over ${q.over}: ask ${q.currency} ${fmtAccountAmount(q.quotes.over.ask)}, payout ${q.currency} ${fmtAccountAmount(q.quotes.over.payout)}. Under ${q.under}: ask ${q.currency} ${fmtAccountAmount(q.quotes.under.ask)}, payout ${q.currency} ${fmtAccountAmount(q.quotes.under.payout)}. Combined ask ${q.currency} ${fmtApproxAmount(cost)}.\nConditional net if both legs settled on the same digit (approximate; not actual results):\n${lines.join('\n')}`;
  return true;
}

function builderFlowDiagnostics(blocks){
  const actions=blocks.filter(k=>BLOCKS[k]?.type==='act');
  const conditions=blocks.filter(k=>BLOCKS[k]?.type==='cond');
  const possible=Array.from({length:10},(_,d)=>d).filter(d=>
    (!blocks.includes('even') || d%2===0) && (!blocks.includes('odd') || d%2===1) &&
    (!blocks.includes('digit_over') || d>5) && (!blocks.includes('digit_under') || d<5));
  const notes=[];
  if(actions.length!==1) notes.push(`Choose exactly one buy action (currently ${actions.length}).`);
  if(!conditions.length && actions.length===1) notes.push('No conditions: the action can qualify on every evaluated tick.');
  if(!possible.length) notes.push('Digit conditions contradict each other; no digit can satisfy them.');
  else if(conditions.some(k=>['even','odd','digit_over','digit_under'].includes(k))) notes.push('Digits satisfying the digit conditions: '+possible.join(', ')+'.');
  if(blocks.includes('streak') || blocks.includes('rsi')) notes.push('Streak and RSI conditions are additional filters; they are not evaluated in this check.');
  if(blocks.includes('streak')) notes.push('Streak means the same last digit on at least three consecutive observed ticks, not a win or loss streak.');
  if(blocks.includes('rsi')) notes.push('RSI uses simple averages of the last 14 price changes; only values strictly below 30 or above 70 qualify. Either extreme permits the selected action.');
  if(blocks.includes('martingale')) notes.push('Martingale increases the next stake after losses and can amplify losses; session limits still apply.');
  if(blocks.includes('stop')) notes.push('The builder stop rule stops after three consecutive losses.');
  if(actions.length===1 && conditions.length && possible.length) notes.push('This check does not validate performance, quotes or profitability.');
  return notes;
}
function renderBotFlowCheck(){
  const el=$('bwFlowCheck'); if(!el) return;
  const notes=builderFlowDiagnostics(S.builderBlocks);
  el.textContent=notes.length?notes.join('\n'):'Add blocks to inspect the flow.';
}
// Descriptive digit-condition counts only; this is not a strategy replay or settlement.
function renderBotObservedConditions(){
  const out=$('bwObservedConditions'); if(!out) return;
  const blocks=S.builderBlocks, sym=S.selected;
  if(!Array.isArray(blocks) || blocks.some(k=>typeof k!=='string' || !Object.hasOwn(BLOCKS,k))){out.textContent='Flow contains unsupported blocks; no observation count is available.'; return;}
  const conditions=blocks.filter(k=>['even','odd','digit_over','digit_under'].includes(k));
  if(!conditions.length){out.textContent='Add a digit condition to compare it with observed ticks.'; return;}
  if(!S.connected || S.feed!=='deriv' || !marketHasRecentTick(sym) || S.precisionKnown[sym]===undefined){out.textContent='Waiting for a recent Deriv tick with verified precision.'; return;}
  const wanted=Number($('bwObservedSize')?.value), size=[25,50,100,250,500].includes(wanted)?wanted:100;
  const ticks=(S.ticks[sym]||[]).slice(-size);
  if(!ticks.length || ticks.some(t=>!Number.isFinite(t) || t<=0)){out.textContent='No valid recent tick sample is available.'; return;}
  const matches=ticks.reduce((n,t)=>{const d=lastDigit(t,sym);return n+Number(conditions.every(k=>k==='even'?d%2===0:k==='odd'?d%2===1:k==='digit_over'?d>5:d<5));},0);
  const extra=blocks.includes('rsi') || blocks.includes('streak')?' Streak and RSI filters are not evaluated.':'';
  out.textContent=`${sym} · ${matches} of ${ticks.length} observed ticks (${(matches/ticks.length*100).toFixed(1)}%) matched all digit conditions${ticks.length<size?` · partial ${ticks.length}/${size} window`:''}.${extra} This is not a signal count, trade result, win rate or forecast.`;
}
function renderBotWorkspace(){
  renderBotObservedConditions();
  const out=$('bwPreflight'); if(!out || !$('bwStrategy') || !$('bwStake')) return;
  const strategy=$('bwStrategy').value, stake=Number($('bwStake').value);
  const value=id=>$(id)?.value??'';
  const blockMartingale=strategy==='custom' && S.builderBlocks.includes('martingale');
  const c={strategy,symbol:S.selected,stake,tp:Number(value('autoTP')),sl:Number(value('autoSL')),conf:Number(value('autoConf')),minProfit:Number(value('autoMinProfit')),edgeMargin:edgeMarginPoints(value('autoEdgeMargin')),recovery:blockMartingale?'martingale':value('autoRecovery'),quoteSearch:false};
  const messages=[];
  if(S.auto.running) messages.push('Stop the running bot before preparing another.');
  if(_autoStartBlocked) messages.push('Auto-start consent storage is blocked; close the tab or clear site data.');
  else if(readDemoAutoStart()) messages.push('Cancel the armed session before changing settings.');
  if(!S.connected || S.feed!=='deriv' || !S.ws || S.ws.readyState!==1 || (!S.isDemo && (verifiedRealConnection?.ws!==S.ws || verifiedRealConnection?.accountId!==S.accountId || verifiedRealConnection?.currency!==S.currency))) messages.push('Connect and authorize a verified Deriv account.');
  if(S.connected && (!Number.isFinite(S.balance) || !balanceIsRecent())) messages.push('Balance is stale or unavailable; a refresh is required before purchase.');
  if(S.uncertainOrder || S.manualOrder || (S.accountContracts||[]).some(x=>x.accountId===S.accountId && x.status==='OPEN')) messages.push('Pending, uncertain or locally tracked open contract: verify in Deriv.');
  if(S.feed==='deriv' && !S.activeMarkets?.includes(S.selected)) messages.push('Selected market is unavailable.');
  else if(!marketHasRecentTick(S.selected) || S.precisionKnown[S.selected]===undefined) messages.push('Waiting for a recent tick and verified precision.');
  else if((S.ticks[S.selected]||[]).length<50) messages.push(`Collecting ticks: ${(S.ticks[S.selected]||[]).length}/50.`);
  if(strategy==='custom' && !validHandoffBlocks(S.builderBlocks)) messages.push('Custom flow requires supported blocks and exactly one buy action.');
  const settingsError=demoAutoStartSettingsError(c,true); if(settingsError) messages.push(settingsError);
  if(S.connected){const minimumError=demoUsdMinimumError(c,S.currency,S.isDemo===true); if(minimumError) messages.push(minimumError);}
  if(!validRiskSettings(S.risk)) messages.push('Save valid Risk Manager settings.');
  else if(Number.isFinite(stake) && Number.isFinite(S.balance) && (stake>S.balance || (stake>S.balance*S.risk.maxStakePct/100 && !(S.isDemo===false && stake===1 && verifiedRealConnection?.ws===S.ws && verifiedRealConnection.accountId===S.accountId && verifiedRealConnection.currency===S.currency)) || stake>c.sl || stake>S.risk.dailyLoss)) messages.push('Stake exceeds a balance, maximum stake or loss limit.');
  const show=id=>value(id)||'not set';
  const lines=[`Market: ${S.selected} · stake: ${Number.isFinite(stake)&&stake>0?stake:'invalid'} ${S.connected&&S.currency?S.currency:'account currency'}`,
    `Carried over: take profit ${show('autoTP')}, stop loss ${show('autoSL')}, score ${show('autoConf')}%, minimum win profit ${show('autoMinProfit')}.`,
    `Recovery: ${c.recovery||'not set'}${blockMartingale?' (builder block)':''}; drawdown guard: ${$('autoGuard')?.checked?'on':'off'}. Quote search will be turned off.`,
    messages.length?'Check: '+messages.join(' '):'Basic checks passed; review the full settings before confirmation.'];
  out.textContent=lines.join('\n');
}
// All built-in bot-settings writes share one same-origin lock where supported.
// Unsupported browsers retain stale-data checks but cannot prevent simultaneous writes.
function withBotSettingsLock(work,report){
  if(typeof navigator==='undefined' || !navigator.locks || typeof navigator.locks.request!=='function'){ work(); return; }
  try{
    const request=navigator.locks.request('dbx-bot-settings-v1',{mode:'exclusive',ifAvailable:true},lock=>{
      if(!lock) return report('Another tab is changing bot settings. Try again after reviewing.');
      work();
    });
    Promise.resolve(request).catch(()=>report('Could not coordinate bot settings; check settings before retrying.'));
  }catch(e){ report('Could not coordinate bot settings; check settings before retrying.'); }
}
// Recheck browser storage while holding the bot-settings lock when available.
function workspaceBotStorageError(existing){
  let raw;
  try{raw=localStorage.getItem('dbx_bots');}catch(e){return 'Browser storage is unavailable; no settings were saved.';}
  if(raw===null) return existing.some(b=>b.strategy==='custom' || b.installed)?'Saved bot settings differ from this tab; refresh Bot Library and review before saving.':null;
  let shared; try{shared=JSON.parse(raw);}catch(e){return 'Saved bot settings are unreadable; no settings were saved.';}
  if(!Array.isArray(shared)) return 'Saved bot settings are unreadable; no settings were saved.';
  if(JSON.stringify(normalizeBots(shared))!==JSON.stringify(existing)) return 'Saved bot settings differ from this tab; refresh Bot Library and review before saving.';
  return null;
}
// Refreshes only this tab's library view; never modifies persisted settings or the current flow.
function refreshSavedBots(){
  const report=message=>{if($('botLibraryStatus')) $('botLibraryStatus').textContent=message;};
  withBotSettingsLock(()=>{
    let raw; try{raw=localStorage.getItem('dbx_bots');}catch(e){return report('Browser storage is unavailable. Library was not refreshed.');}
    if(raw!==null && raw.length>1000000) return report('Saved bot settings are too large to refresh. Library was not changed.');
    let saved=[];
    if(raw!==null){try{saved=JSON.parse(raw);}catch(e){return report('Saved bot settings are unreadable. Library was not changed; restore a backup from Connect.');}}
    if(!Array.isArray(saved)) return report('Saved bot settings are unreadable. Library was not changed; restore a backup from Connect.');
    const bots=normalizeBots(saved);
    S.bots=bots; renderBots();
    report(raw===null?'No saved bot settings found; showing the default library. Current flow and session were not changed.':'Library refreshed from this browser. Only supported settings are shown; current flow and session were not changed.');
  },report);
}
// Both editors save through the same validation and persistence path. Saving is not execution.
function saveCustomFlow(rawName,rawStake,symbol,blocks,report){
  const name=String(rawName||'').trim().slice(0,80), stake=Number(rawStake);
  if(!name) return report('Enter a flow name.');
  if(!Array.isArray(blocks) || !blocks.length || blocks.length>50 || blocks.some(k=>typeof k!=='string' || !Object.hasOwn(BLOCKS,k))) return report('Add 1–50 supported blocks before saving.');
  if(!Number.isFinite(stake) || stake<=0 || stake>1000000) return report('Enter a stake greater than zero and at most 1,000,000.');
  if(!SYMBOLS.some(s=>s.sym===symbol)) return report('Choose a valid market.');
  const snapshot=[...blocks];
  withBotSettingsLock(()=>{
    const existing=normalizeBots(S.bots||[]);
    if(existing.filter(b=>b.strategy==='custom').length>=200) return report('Bot Library is full. Delete a custom flow before saving another.');
    const storageError=workspaceBotStorageError(existing); if(storageError) return report(storageError);
    let n=Date.now(); if(!Number.isSafeInteger(n) || n<0 || n>Number.MAX_SAFE_INTEGER-201) return report('Browser clock is invalid; flow was not saved.');
    const ids=new Set(existing.map(b=>b.id)); while(ids.has('custom-'+n)) n++;
    const bot={id:'custom-'+n,strategy:'custom',name,installed:true,symbol,stake,blocks:snapshot};
    const bots=normalizeBots([bot,...existing]);
    try{localStorage.setItem('dbx_bots',JSON.stringify(bots));}catch(e){return report('Browser storage is unavailable; flow was not saved.');}
    S.bots=bots; renderBots(); report(`Saved “${name}” to Bot Library. No bot was started.`);
  },report);
}
function saveWorkspaceBot(){
  const report=message=>{if($('bwSaveStatus')) $('bwSaveStatus').textContent=message;};
  saveCustomFlow($('bwName')?.value,$('bwStake')?.value,S.selected,S.builderBlocks,report);
}
function editWorkspaceBot(id){
  if(S.auto.running || readDemoAutoStart()) return toast('Stop the bot and cancel armed auto-start before editing a saved flow.');
  const bot=(S.bots||[]).find(b=>b && b.id===id && b.strategy==='custom' && /^custom-\d+$/.test(b.id));
  if(!bot || typeof bot.name!=='string' || !Number.isFinite(bot.stake) || bot.stake<=0 || !Array.isArray(bot.blocks) || bot.blocks.length>50 || bot.blocks.some(k=>!Object.hasOwn(BLOCKS,k))) return toast('Saved flow is unavailable or invalid.');
  const snapshot=snapshotBotHandoff(bot), available=snapshot.available;
  if(S.builderBlocks?.length){
    if(!window.confirm('Replace the current visual flow with this saved flow? Unsaved changes will be lost.')) return;
    if(botHandoffChanged(id,snapshot)) return;
  }
  if(!available){
    if(!window.confirm(`Saved market ${bot.symbol} is unavailable. Load this flow using the currently selected market ${S.selected} instead?`)) return;
    if(botHandoffChanged(id,snapshot)) return;
  }
  S.builderBlocks=[...bot.blocks]; $('bwName').value=bot.name; $('bwStake').value=String(bot.stake); $('bwStrategy').value='custom';
  if(available) selectSymbol(bot.symbol);
  showView('bot-workspace');
  if($('bwStatus')) $('bwStatus').textContent=available?'Saved flow loaded. Review it before preparing a demo session.':`Saved market was unavailable; ${S.selected} is selected instead. Review before preparing.`;
}
function deleteWorkspaceBot(id){
  if(S.auto.running || readDemoAutoStart()) return toast('Stop the bot and cancel armed auto-start before deleting a saved flow.');
  const bot=normalizeBots(S.bots||[]).find(b=>b.id===id && b.strategy==='custom');
  if(!bot) return toast('Saved flow not found.');
  if(!window.confirm(`Delete “${bot.name}” from this browser? This cannot be undone unless you exported your settings.`)) return;
  withBotSettingsLock(()=>{
    if(S.auto.running || readDemoAutoStart()) return toast('Stop the bot and cancel armed auto-start before deleting a saved flow.');
    const existing=normalizeBots(S.bots||[]), current=existing.find(b=>b.id===id && b.strategy==='custom');
    if(!current || JSON.stringify(current)!==JSON.stringify(bot)) return toast('Saved flow changed; refresh Bot Library and review before deleting.');
    const error=workspaceBotStorageError(existing); if(error) return toast(error);
    const bots=existing.filter(b=>b.id!==id);
    try{localStorage.setItem('dbx_bots',JSON.stringify(bots));}catch(e){return toast('Browser storage is unavailable; flow was not deleted.');}
    S.bots=bots; renderBots(); toast('Saved flow deleted. No active order was changed.');
  },toast);
}

function prepareBotWorkspace(){
  const status=$('bwStatus'), strategy=$('bwStrategy').value, stake=Number($('bwStake').value);
  const error=message=>{if(status) status.textContent=message;};
  if(S.auto.running) return error('Stop the current bot before preparing another strategy.');
  if(readDemoAutoStart()) return error('Cancel the armed session before changing settings.');
  if(!['over_under','even_odd','rise_fall','ai_recovery','custom'].includes(strategy)) return error('Choose a supported strategy.');
  if(!Number.isFinite(stake) || stake<=0) return error('Enter a positive stake.');
  if(strategy==='custom' && !validHandoffBlocks(S.builderBlocks)) return error('Custom flow needs supported blocks and exactly one buy action.');
  if(REAL_DATA_ONLY && S.feed==='deriv' && !S.activeMarkets?.includes(S.selected)) return error('Choose an available market.');
  $('autoStrategy').value=strategy; $('autoSymbol').value=S.selected; $('autoStake').value=String(stake);
  $('autoQuoteSearch').checked=false;
  if(status) status.textContent='Prepared. Review all settings in Auto-Trader; nothing has started.';
  showView('autotrader');
  setAutoRunStatus('Prepared from Bot Workspace. Review every setting before starting or arming.');
}

/* ================= VIEWS / NAV ================= */
const VIEW_META={'digit-workspace':['Digit Workspace','Observed digit windows and transitions.'],'bot-workspace':['Bot Workspace','Prepare and review a demo strategy.'],dashboard:['Overview','Your trading workspace'],markets:['Market Monitor','Deriv ticks and tick-grouped charts; not time-based candles.'],digits:['Digit Analysis','Frequency, transitions, streaks, D-Circles & distributions.'],signals:['Observed Frequencies','Past tick frequencies, not future win rates.'],trade:['Manual Trade','Place digit & Rise/Fall contracts on your Deriv account.'],bots:['Bot Library','Experimental strategies using observed data.'],builder:['Bot Builder','Select blocks to prepare a demo strategy.'],autotrader:['Auto-Trader','Experimental automation with session guards and logging.'],risk:['Risk Manager','Browser-local session and stake controls.'],connect:['Connect Deriv','Official Deriv API — your token, your account.']};
function setMobileNavigation(open,restoreFocus=false){
  const sidebar=$('sidebar'),toggle=$('navToggle'),backdrop=$('sidebarBackdrop'),main=document.querySelector?.('.main');
  if(!sidebar) return false;
  const wasOpen=sidebar.classList.contains('open');
  const isOpen=Boolean(open)&&window.innerWidth<=820;
  sidebar.classList.toggle('open',isOpen);
  if(main) main.inert=isOpen;
  if(toggle){toggle.setAttribute('aria-expanded',String(isOpen));toggle.setAttribute('aria-label',isOpen?'Close navigation menu':'Open navigation menu');}
  if(backdrop) backdrop.hidden=!isOpen;
  document.body.classList.toggle('mobile-nav-open',isOpen);
  if(isOpen&&!wasOpen) sidebar.querySelector('#mainNav .nav-item:not([hidden])')?.focus({preventScroll:true});
  else if(!isOpen&&wasOpen&&restoreFocus) toggle?.focus({preventScroll:true});
  return isOpen;
}
function toggleMobileNavigation(){setMobileNavigation(!$('sidebar')?.classList.contains('open'));}
$('navToggle')?.addEventListener?.('click',toggleMobileNavigation);
$('sidebarBackdrop')?.addEventListener?.('click',()=>setMobileNavigation(false,true));
document.addEventListener?.('keydown',event=>{
  if(event.key!=='Escape') return;
  if($('alertsDrawer')?.classList.contains('open')){event.preventDefault();closeAlerts(true);return;}
  if($('sidebar')?.classList.contains('open')){event.preventDefault();setMobileNavigation(false,true);}
});
window.addEventListener?.('resize',()=>{if(window.innerWidth>820&&$('sidebar')?.classList.contains('open'))setMobileNavigation(false);});
// The current section is said out loud, not only coloured: the nav item is
// marked aria-current, the tab title names the view and a polite live region
// announces it. Every lookup is guarded so a minimal DOM cannot break routing.
const ADVANCED_VIEWS=['signals','digits','digit-workspace','bot-workspace','bots','builder'];
function syncViewIdentity(v){
  // An advanced section is never a dead end: opening one reveals the group.
  const advanced=$('navAdvanced');
  if(advanced && advanced.tagName==='DETAILS' && ADVANCED_VIEWS.includes(v)) advanced.open=true;
  const navs=document.querySelectorAll?.('.nav-item');
  if(navs) navs.forEach(el=>{
    const isCurrent=el.dataset?.view===v;
    el.classList?.toggle?.('active',isCurrent);
    if(isCurrent) el.setAttribute?.('aria-current','page');
    else el.removeAttribute?.('aria-current');
  });
  const viewName=VIEW_META[v]?.[0]||v, viewSub=VIEW_META[v]?.[1]||'';
  const title=$('viewTitle'), sub=$('viewSub');
  if(title) title.textContent=viewName;
  if(sub) sub.textContent=viewSub;
  try{ document.title=`${viewName} · DerivBot Pro X`; }catch(e){ /* no document title */ }
  const announcer=$('viewAnnouncer');
  if(announcer) announcer.textContent=`${viewName} view. ${viewSub}`.trim();
}
function showView(v){
  if(window.__DERIV_OAUTH_STAGING_MODE===true && v!=='connect') return toast('The legacy terminal is hidden during the demo-only staging test.');
  if(!Object.prototype.hasOwnProperty.call(VIEW_META,v)) return;
  const navigationWasOpen=$('sidebar')?.classList.contains('open');
  document.querySelectorAll('.view').forEach(el=>el.classList.remove('active'));
  $('view-'+v)?.classList.add('active');
  syncViewIdentity(v);
  setMobileNavigation(false);
  // refresh view
  if(v==='dashboard'){ renderSnapshot(); renderSignals(); renderSession(); try{ renderStartGuide(); }catch(e){ /* guide only */ } }
  if(v==='markets'){ renderWatchlist(); renderMainChart(); renderIndicators(); }
  if(v==='digits') renderDigits();
  if(v==='digit-workspace') renderDigitWorkspace();
  if(v==='bot-workspace'){ renderBuilder(); renderBotWorkspace(); }
  if(v==='signals') renderSignals();
  if(v==='trade'){ updateProposal(); renderOpenContracts(); }
  if(v==='bots') renderBots();
  if(v==='builder') renderBuilder();
  if(v==='autotrader'){ renderAutoStats(); renderDemoScanMetrics(); renderAutoVisualScanner(); try{ renderAutoStartSummary(); }catch(e){ /* summary only */ } }
  if(v==='risk') renderRisk();
  if(v==='connect') renderTickDiagnostics();
  if(navigationWasOpen) $('viewTitle')?.focus({preventScroll:true});
  window.scrollTo({top:0,behavior:'smooth'});
}
function selectSymbol(sym){
  if(sym!==S.selected) invalidatePairQuote('Market changed; request new quotes.');
  if(REAL_DATA_ONLY && S.feed==='deriv' && (!S.activeMarkets || !S.activeMarkets.includes(sym))) return toast('Market is unavailable.');
  S.selected=sym;
  if(REAL_DATA_ONLY && S.feed==='deriv'){ subscribeLiveSymbol(sym); refreshFeedStatus(); }
  $('symbolSelect').value=sym; $('heroSymbol').textContent=symByCode(sym).name;
  ['heroDigit','heroEdge','heroParity','heroAI'].forEach(id=>{ if($(id)) $(id).textContent='—'; });
  drawLineChart($('heroChart'),(S.ticks[sym]||[]).slice(-60));
  renderMainChart(); renderIndicators(); renderDigits(); renderDigitWorkspace(); renderBotWorkspace(); updateProposal(); updatePriceChip();
}
function changeTF(tf){ S.tf=+tf; buildCandles(S.selected,S.tf); renderMainChart(); renderIndicators(); }
function changeChartType(t){ S.chartType=t; renderMainChart(); }

/* ================= RENDER: MARKET ================= */
// Change is measured over ten accepted browser ticks, not a daily change.
function observedTenTickChange(ticks){
  if(!Array.isArray(ticks) || ticks.length<11) return null;
  const from=ticks[ticks.length-11], to=ticks[ticks.length-1];
  if(!Number.isFinite(from) || from<=0 || !Number.isFinite(to) || to<=0) return null;
  const change=(to-from)/from*100;
  return Number.isFinite(change)?change:null;
}
function formatTenTickChange(ticks){
  const change=observedTenTickChange(ticks);
  if(change===null) return '<span class="muted">10-tick change unavailable</span>';
  const rounded=Math.abs(change)<0.005 && change!==0?'&lt;0.01':Math.abs(change).toFixed(2);
  return `<span class="${change>=0?'up':'down'}">${change>0?'+':change<0?'−':''}${rounded}%</span> <span class="muted">/ 10 ticks</span>`;
}
// The typed search text is read back from the box, so a tick-driven or
// view-switch re-render cannot silently show unfiltered markets under a filter.
// One shape for "nothing here yet", so an empty panel explains itself
// instead of collapsing to blank space. Markup only; no data is implied.
function emptyStateMarkup({icon='⌁',title='',hint='',action='',compact=false}={}){
  const hintHtml=hint?`<span>${htmlEscape(String(hint))}</span>`:'';
  return `<div class="empty-state${compact?' compact':''}">`+
    `<div class="empty-icon" aria-hidden="true">${htmlEscape(String(icon))}</div>`+
    `<b>${htmlEscape(String(title))}</b>${hintHtml}${action||''}</div>`;
}
function clearMarketSearch(){ const box=$('marketSearch'); if(box) box.value=''; renderWatchlist(''); }
function marketSearchFilter(){ const el=$('marketSearch'); return el && typeof el.value==='string' ? el.value : ''; }
function renderWatchlist(filter=null){
  const grid=$('watchlistGrid'); if(!grid) return;
  const query=filter===null?marketSearchFilter():filter;
  const visible=REAL_DATA_ONLY && S.feed==='deriv' && Array.isArray(S.activeMarkets)?SYMBOLS.filter(s=>S.activeMarkets.includes(s.sym)):SYMBOLS;
  const list=visible.filter(s=>!query||s.name.toLowerCase().includes(query.toLowerCase())||s.sym.toLowerCase().includes(query.toLowerCase()));
  if(!list.length){
    grid.innerHTML=visible.length
      ? emptyStateMarkup({icon:'⌁',title:'No markets match that search',hint:`Nothing in the current list contains “${query}”. Clear the search to see every market.`,action:`<button class="btn btn-outline btn-sm" type="button" data-csp-click="clearMarketSearch()">Clear search</button>`})
      : emptyStateMarkup({title:'No markets are available yet',hint:'Connect to Deriv to load the markets this account can see.',action:`<button class="btn btn-outline btn-sm" type="button" data-csp-click="showView('connect')">Open Connect <span aria-hidden="true">↗</span></button>`});
    return;
  }
  grid.innerHTML=list.map(s=>{
    const ticks=S.ticks[s.sym]||[]; const last=ticks[ticks.length-1]; if(last==null) return REAL_DATA_ONLY && S.feed==='deriv' && S.activeMarkets?.includes(s.sym) ? `<button class="sym-card" data-csp-click="selectSymbol('${s.sym}')"><div class="name">${htmlEscape(s.name)}</div><div class="muted">Select to load ticks</div></button>` : `<div class="sym-card"><div class="name">${htmlEscape(s.name)}</div><div class="muted">Waiting for tick</div></div>`;
    return `<button class="sym-card ${S.selected===s.sym?'sel':''}" data-csp-click="selectSymbol('${s.sym}')"><div class="market-card-header"><span class="name">${htmlEscape(s.name)}</span><span class="sym">${htmlEscape(s.sym)}</span></div><div class="price">${displayMarketPrice(last,s.sym)}</div><div class="chg">${formatTenTickChange(ticks)}${REAL_DATA_ONLY && !marketHasRecentTick(s.sym)?' · stale':''} · Digit ${REAL_DATA_ONLY && S.feed==='deriv' && S.precisionKnown[s.sym]===undefined?'unavailable':lastDigit(last,s.sym)}</div><canvas data-spark="${s.sym}" height="36"></canvas></button>`;
  }).join('');
  grid.querySelectorAll('canvas[data-spark]').forEach(cv=> drawSpark(cv,(S.ticks[cv.dataset.spark]||[]).slice(-40)));
}
function renderSnapshot(){
  const grid=$('snapshotGrid'); if(!grid) return;
  const visible=REAL_DATA_ONLY && S.feed==='deriv' && Array.isArray(S.activeMarkets)?SYMBOLS.filter(s=>S.activeMarkets.includes(s.sym)):SYMBOLS;
  if(!visible.length){
    grid.innerHTML=emptyStateMarkup({title:'No markets to show yet',hint:'Connect to Deriv to see the markets this account can trade.',action:`<button class="btn btn-outline btn-sm" type="button" data-csp-click="showView('connect')">Connect account <span aria-hidden="true">↗</span></button>`});
    return;
  }
  grid.innerHTML=visible.slice(0,8).map(s=>{
    const ticks=S.ticks[s.sym]||[]; const last=ticks[ticks.length-1]; if(last==null) return REAL_DATA_ONLY && S.feed==='deriv' && S.activeMarkets?.includes(s.sym) ? `<button class="sym-card" data-csp-click="selectSymbol('${s.sym}');showView('markets')"><div class="name">${htmlEscape(s.name)}</div><div class="muted">Select to load ticks</div></button>` : `<div class="sym-card"><div class="name">${htmlEscape(s.name)}</div><div class="muted">Waiting for tick</div></div>`;
    return `<button class="sym-card ${S.selected===s.sym?'sel':''}" data-csp-click="selectSymbol('${s.sym}');showView('markets')"><div class="name">${s.name}</div><div class="price">${displayMarketPrice(last,s.sym)}</div><div class="chg">${formatTenTickChange(ticks)}${REAL_DATA_ONLY && !marketHasRecentTick(s.sym)?' · stale':''}</div></button>`;
  }).join('');
}
function renderMainChart(){
  const cv=$('mainChart'); if(!cv) return;
  $('chartTitle').textContent=symByCode(S.selected).name+' — Tick-grouped chart ('+(S.feed==='deriv'?(marketHasRecentTick(S.selected)?'Deriv':'last observed; stale'):(REAL_DATA_ONLY?'disconnected':'simulated'))+')';
  drawCandles(cv,S.candles[S.selected]||[],S.chartType);
  const c=(S.candles[S.selected]||[]).slice(-1)[0];
  if(!c) $('ohlcInfo').textContent='Waiting for ticks';
  if(c) $('ohlcInfo').textContent=`O ${displayMarketPrice(c.o,S.selected)} H ${displayMarketPrice(c.h,S.selected)} L ${displayMarketPrice(c.l,S.selected)} C ${displayMarketPrice(c.c,S.selected)}`;
  const inds=computeIndicators(S.selected);
  $('indicatorStrip').innerHTML=inds.slice(0,8).map(([n,v])=>`<span class="ind-chip">${n}: <b>${v}</b></span>`).join('');
}
function renderIndicators(){
  const inds=computeIndicators(S.selected), status=$('indicatorFreshness');
  if(status) status.textContent=S.feed!=='deriv'?'Waiting for Deriv data.':!(S.ticks[S.selected]||[]).length?'Waiting for observed market ticks.':marketHasRecentTick(S.selected)?'Recent browser tick · approximate local calculations.':'Last observed data is stale; values are historical.';
  $('indicatorTable').innerHTML=inds.map(([n,v])=>`<div class="ind-cell"><span class="muted">${htmlEscape(n)}</span><b>${htmlEscape(v)}</b></div>`).join('');
}
function updateHeroChartAccessibleText(){
  const sym=S.selected, name=symByCode(sym).name, recent=(S.ticks[sym]||[]).slice(-60), canvas=$('heroChart'), summary=$('heroChartSummary');
  const valid=recent.filter(Number.isFinite);
  let label=`${name} tick chart. No observed ticks yet.`;
  if(valid.length){
    const last=valid.at(-1), low=Math.min(...valid), high=Math.max(...valid);
    const freshness=REAL_DATA_ONLY && S.feed==='deriv' && !marketHasRecentTick(sym)?' The latest browser-observed tick is stale.':'';
    label=`${name} tick chart. ${valid.length} recent browser-observed ticks; latest ${displayMarketPrice(last,sym)}, low ${displayMarketPrice(low,sym)}, high ${displayMarketPrice(high,sym)}.${freshness}`;
  }
  if(canvas?.setAttribute) canvas.setAttribute('aria-label',label);
  if(summary) summary.textContent=label;
}
// The hero's empty state is the first thing a new tab shows. It must not tell a
// connected account to connect, and must not offer a button that is already done.
function renderMarketEmpty(hasTicks){
  const box=$('marketEmpty'); if(!box) return;
  box.hidden=hasTicks;
  if(hasTicks) return;
  const connected=S.connected && S.feed==='deriv';
  const hint=$('marketEmptyHint');
  if(hint) hint.textContent=connected?'No ticks from this market yet in this tab. If it stays empty, choose another market.':'Connect your Deriv account to see live ticks.';
  const action=$('marketEmptyConnect');
  if(action) action.hidden=connected;
}
function updatePriceChip(){
  updateHeroChartAccessibleText();
  const ticks=S.ticks[S.selected]||[]; const last=ticks[ticks.length-1]; renderMarketEmpty(last!=null); if($('marketIndicator')){ const fresh=last!=null && marketHasRecentTick(S.selected); $('marketIndicator').classList.toggle('has-ticks',fresh); $('marketIndicator').innerHTML=last==null?'<i></i> Awaiting feed':fresh?'<i></i> Tick received':'<i></i> Last tick stale'; } if(last==null){ $('priceChip').textContent='Waiting for price…'; return; }
  $('priceChip').innerHTML=`${S.selected}${REAL_DATA_ONLY && !marketHasRecentTick(S.selected)?' · stale':''} ${S.feed==='deriv' && S.precisionKnown[S.selected]===undefined?htmlEscape(String(last)):fmtPrice(last,displayPips(S.selected))} ${formatTenTickChange(ticks)}`;
  $('heroSymbol').textContent=symByCode(S.selected).name;
}
function renderSession(){
  const j=S.journal; const pnl=S.balance-10000;
  if(REAL_DATA_ONLY && !S.connected){ $('sessionStats').textContent='Connect to Deriv to see your account balance.'; $('statTicks').textContent='0'; return; }
  if(S.connected){ $('sessionStats').innerHTML=`<div><b>${htmlEscape(S.currency)} ${Number.isFinite(S.balance)?fmtAccountAmount(S.balance):'—'}</b><span>${Number.isFinite(S.balance) && balanceIsRecent()?'Balance · recently received':'Balance · stale or unavailable'}</span></div><div><b>—</b><span>Account P/L not tracked</span></div>`; $('statTicks').textContent=S.tickCount.toLocaleString(); return; }
  $('sessionStats').innerHTML=`<div><b>$${fmtAccountAmount(S.balance)}</b><span>Balance</span></div><div><b>${j.length}</b><span>Trades</span></div><div><b>${j.length?(j.filter(x=>x.win).length/j.length*100).toFixed(0)+'%':'—'}</b><span>Win Rate</span></div><div><b class="${pnlClass(pnl)}">${pnl>=0?'+':''}$${fmt(pnl)}</b><span>Session P/L</span></div>`;
  drawLineChart($('equityChart'), S.equity.slice(-80));
  $('statTicks').textContent=S.tickCount.toLocaleString();
}
function renderTicker(){
  const items=SYMBOLS.map(s=>{ const t=S.ticks[s.sym]||[]; const last=t[t.length-1]; if(last==null) return `<span><b>${s.short}</b> waiting for tick</span>`; return `<span><b>${s.short}</b> ${displayMarketPrice(last,s.sym)}${REAL_DATA_ONLY && !marketHasRecentTick(s.sym)?' (stale)':''} ${formatTenTickChange(t)}</span>`; }).join('');
  $('tickerTrack').innerHTML=items+items;
}

/* ================= TICK LOOP ================= */
let lastRender=0;
function onTick(sym){
  // hero + chip (cheap). The model only scores ticks it is allowed to trust.
  const freshTick=!REAL_DATA_ONLY || marketHasRecentTick(sym);
  if(sym===S.selected && freshTick) aiPredict();
  if(sym===S.selected){ updatePriceChip(); $('heroAI').textContent='—'; }
  // Settlement and the bot's own decision run on every tick, ahead of the display.
  // They used to sit inside the 1.2 s repaint block below, so a qualifying signal
  // waited for the next repaint and then for that repaint's own work — the chart,
  // the ticker and every digit count — to finish first. Each market is still
  // evaluated only when it has a new tick, and every pre-trade check is unchanged.
  settleMock(); autoTick();
  const now=Date.now();
  if(now-lastRender>1200){
    lastRender=now;
    renderTicker(); renderSession();
    // hero panel
    const ticks=S.ticks[S.selected]||[], fresh=!REAL_DATA_ONLY || marketHasRecentTick(S.selected);
    const st=digitStats(S.selected,fresh?ticks:[]);
    drawLineChart($('heroChart'), ticks.slice(-60));
    $('heroDigit').textContent=st.digits[st.digits.length-1]??'—';
    let best={win:-1,label:'—'}; for(let b=0;b<10;b++){ if(st.over[b]>best.win)best={win:st.over[b],label:`OVER ${b}`}; if(st.under[b]>best.win)best={win:st.under[b],label:`UNDER ${b}`}; }
    $('heroEdge').textContent=st.n?best.label+' '+best.win.toFixed(0)+'%':'—';
    $('heroParity').textContent=st.n?st.evenPct.toFixed(0)+'% / '+st.oddPct.toFixed(0)+'%':'—';
    $('heroClock').textContent=S.tickTimes[S.selected]?new Date(S.tickTimes[S.selected]).toLocaleTimeString():'--:--:--';
    const pred=fresh && Array.isArray(S.aiLog) && S.aiLog.find(p=>p && p.modelVersion===AI_MODEL_VERSION && p.sym===S.selected && p.source===S.feed && p.feedGeneration===S.feedGeneration && p.createdTick===(S.tickCounts[S.selected]||0) && p.resolved==null && !p.expired && Number.isInteger(p.digit) && p.digit>=0 && p.digit<=9 && Number.isFinite(p.conf) && p.conf>=0 && p.conf<=100 && Array.isArray(p.dist) && p.dist.length===10 && p.dist.every(v=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=100) && Math.abs(p.dist.reduce((a,b)=>a+b,0)-100)<0.01 && Math.abs(p.conf-Math.max(...p.dist))<0.01 && p.dist[p.digit]===Math.max(...p.dist));
    $('heroAI').textContent=pred?pred.digit+' ('+pred.conf.toFixed(1)+'%)':'—';
    // view-specific refresh
    const active=document.querySelector('.view.active')?.id;
    if(active==='view-markets'){ renderWatchlist(); renderMainChart(); renderIndicators(); }
    if(active==='view-digits') renderDigits();
    if(active==='view-digit-workspace') renderDigitWorkspace();
    if(active==='view-dashboard'){ renderSnapshot(); }
    if(active==='view-risk') renderRisk();
    if(active==='view-autotrader') renderAutoVisualScanner();
  }
}

/* ================= INIT ================= */
// The head bootstrap strips callback credentials before any external asset loads.
// The initial document request itself can still be visible to hosting/proxy logs.
function prepareCredentialSession(){
  try{ localStorage.removeItem('dbx_token'); localStorage.removeItem('dbx_followers'); }catch(e){}
  const callback=typeof window==='object'?window.__derivOAuthReturn:null;
  if(typeof window==='object') try{delete window.__derivOAuthReturn;}catch(e){}
  if(callback?.failed) toast('A browser-token OAuth return is no longer accepted. Use the secure Sign in with Deriv button instead.');
  if(callback?.hadSync) toast('Old sync links can expose credentials. Revoke any token shared this way.');
}
function init(){
  prepareCredentialSession();
  expirePendingPredictions('Page reloaded');
  if(REAL_DATA_ONLY){ SYMBOLS.forEach(s=>{S.ticks[s.sym]=[]; S.candles[s.sym]=[];}); updateFeedUI(); } else initMock();
  // restore
  const savedApp=readLocalValue('dbx_appid'); if(savedApp && savedApp!=='1089' && validAppIdFormat(savedApp) && (!/^[0-9]+$/.test(savedApp) || validDerivAppId(savedApp))){ $('appIdInput').value=savedApp; S.appId=savedApp; } else if(savedApp){ $('appIdInput').value=''; try{localStorage.removeItem('dbx_appid');}catch(e){} toast(savedApp==='1089'?'Saved App ID 1089 is the shared default; enter the App ID registered for this site.':'Invalid saved App ID ignored; enter the App ID registered for this site.'); }
  const savedDemo=readLocalValue('dbx_isdemo'); if(savedDemo!==null) S.isDemo=(savedDemo==='1');
  if($('derivOAuthRedirectUri')) $('derivOAuthRedirectUri').textContent=derivOAuthRedirectURI();
  if(window.__DERIV_OAUTH_STAGING_MODE!==true){restoreTabConnection();renderDemoAutoStart();}
  if($('btnDemoAcc')) $('btnDemoAcc').className='btn '+(S.isDemo?'btn-outline':'btn-ghost')+' btn-sm'; if($('btnRealAcc')) $('btnRealAcc').className='btn '+(!S.isDemo?'btn-red':'btn-ghost')+' btn-sm';
  // selects
  const opts=SYMBOLS.map(s=>`<option value="${s.sym}">${s.name} (${s.sym})</option>`).join('');
  $('symbolSelect').innerHTML=opts; $('symbolSelect').value=S.selected;
  $('builderSymbol').innerHTML=opts; $('autoSymbol').innerHTML=opts;
  $('autoStrategy').innerHTML=autoStrategyOptions();
  // Risk limits fail closed when persisted data is damaged or invalid.
  applyRiskSettingsToForm(S.risk);
  restoreAutoSettings();
  installAutoStartSummary();
  try{ applyAutoScope(); }catch(e){ /* scope only */ }
  try{ renderStartGuide(); }catch(e){ /* guide only */ }
  try{ renderAlerts(); }catch(e){ /* alerts only */ }
  S.bots=normalizeBots(S.bots);
  syncViewIdentity('dashboard');
  renderAccountTracking(); renderBots(); renderBuilder(); renderAutoStats(); renderOpenContracts(); updateConnUI(); updateProposal(); updateHeroChartAccessibleText(); renderTicker(); renderSnapshot(); renderSession(); renderSignals(); renderRisk();
  addAlert('Connect to Deriv for market data and account trading.');
  // mock feed loop (2s ticks, like Deriv synthetic indices)
  if(!REAL_DATA_ONLY) setInterval(mockTick, 2000);
  feedHeartbeat();
  setInterval(feedHeartbeat, 1000);
  setInterval(checkAutoTimer, 1000);
  setInterval(renderAutoStatusAge, 1000);
  setInterval(()=>{ refreshMarketFreshness(); try{ renderStartGuide(); }catch(e){ /* guide only */ } }, 5000);
  setInterval(()=>{ if(S.ws&&S.ws.readyState===1){ try{S.ws.send(JSON.stringify({ping:1}));}catch(e){} } }, 25000);
  window.addEventListener('resize',()=>{ renderMainChart(); });
  // Leaving or reloading the page must not leave a recovery timer running: the
  // reloading page reopens the account through its own path instead.
  window.addEventListener('pagehide',()=>{ cancelOAuthReconnect(); });
  // Remember bot setting edits, so a reload does not silently bring the
  // shipped defaults back over values the user had already reviewed.
  document.addEventListener('change',(e)=>{ if(e?.target?.id && Object.values(AUTO_SETTINGS_FIELDS).includes(e.target.id)) saveAutoSettings(); });
  // Keyboard shortcuts (1-9 switch views)
  const shortcutViews=['dashboard','markets','digits','signals','trade','bots','autotrader','ai','connect'];
  document.addEventListener('keydown',(e)=>{
    if(['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)) return;
    const n=parseInt(e.key,10);
    if(n>=1 && n<=shortcutViews.length) showView(shortcutViews[n-1]);
  });
}
function playBeep(freq=880,dur=0.08){
  try{ const ctx=new (window.AudioContext||window.webkitAudioContext)(); const o=ctx.createOscillator(),g=ctx.createGain(); o.frequency.value=freq; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.05,ctx.currentTime); o.start(); o.stop(ctx.currentTime+dur); }catch(e){}
}
// Share only bot configurations, never account tokens, follower data or orders.
function exportBotSettings(){
  const source=normalizeBots(S.bots||[]);
  const bots=source.map(b=>b.strategy==='custom'?{id:b.id,strategy:'custom',name:b.name,installed:b.installed,symbol:b.symbol,stake:b.stake,blocks:b.blocks}:{id:b.id,installed:b.installed});
  $('botConfigText').value=JSON.stringify({version:1,bots},null,2);
  toast('Bot settings exported below. Review before sharing.');
}
function importBotSettings(){
  const raw=$('botConfigText').value;
  if(!raw || raw.length>200000) return toast('Paste bot settings JSON under 200 KB.');
  let data; try{data=JSON.parse(raw);}catch(e){return toast('Invalid JSON.');}
  if(!data || data.version!==1 || !Array.isArray(data.bots) || data.bots.length>250) return toast('Unsupported bot settings format.');
  if(S.auto.running || readDemoAutoStart()) return toast('Stop the bot and cancel armed auto-start before importing settings.');
  if(!window.confirm('Replace local bot settings with this file? Existing custom bots will be replaced.')) return;
  const bots=normalizeBots(data.bots);
  let priorRaw; try{priorRaw=localStorage.getItem('dbx_bots');}catch(e){return toast('Browser storage is unavailable; no settings were saved.');}
  const stateError=workspaceBotStorageError(normalizeBots(S.bots||[]));
  const damaged=stateError==='Saved bot settings are unreadable; no settings were saved.';
  if(stateError && !damaged) return toast(stateError);
  if(damaged && !window.confirm('Saved bot settings are unreadable. Replace the damaged settings with this import?')) return;
  withBotSettingsLock(()=>{
    if(S.auto.running || readDemoAutoStart()) return toast('Stop the bot and cancel armed auto-start before importing settings.');
    let current; try{current=localStorage.getItem('dbx_bots');}catch(e){return toast('Browser storage is unavailable; no settings were saved.');}
    if(current!==priorRaw) return toast('Saved bot settings changed; refresh Bot Library and review before importing.');
    if(!damaged){const error=workspaceBotStorageError(normalizeBots(S.bots||[])); if(error) return toast(error);}
    try{localStorage.setItem('dbx_bots',JSON.stringify(bots));}catch(e){return toast('Could not save imported settings.');}
    S.bots=bots; renderBots(); toast('Bot settings imported. Account credentials were not imported.');
  },toast);
}
function enterDemoMode(){
  try{localStorage.setItem('dbx_entered','1');}catch(e){/* entry remains available for this page */}
  if($('loginGate')) $('loginGate').hidden=true;
}
function loginWithToken(){
  if(window.__DERIV_OAUTH_STAGING_MODE===true) return toast('API-token trading login is disabled in staging mode.');
  const tok=($('gateTokenInput')?$('gateTokenInput').value:'').trim();
  if(!tok){ toast('Paste your Deriv API token first'); return; }
  S.token=tok; $('gateTokenInput').value=''; try{localStorage.setItem('dbx_entered','1');}catch(e){/* token stays in memory */}
  if($('loginGate')) $('loginGate').hidden=true;
  connectDeriv();
}
document.addEventListener('DOMContentLoaded',()=>{
  renderPageBuild();
  init();
  initSharedAccountPanel();
  if(readLocalValue('dbx_entered')==='1' || S.token){
    if($('loginGate')) $('loginGate').hidden=true;
  }
  if(S.token && window.__DERIV_OAUTH_STAGING_MODE!==true){ logConn('Restoring saved connection; waiting for Deriv authorization.'); connectDeriv(); }
});
// Keep identity initialization independent of the legacy trading-app startup.
// A trading UI initialization failure must not suppress this separate feature.
document.addEventListener('DOMContentLoaded',initGoogleIdentityPanel);

// Optional Google identity UI for an isolated same-origin backend candidate.
// The static app keeps this panel disabled. This session never connects Deriv,
// reads or changes browser trading state, stores identity data, or enables orders.
function initGoogleIdentityPanel(){
  const panel=document.getElementById('googleIdentityPanel');
  if(!panel||panel.dataset?.enabled!=='true')return;
  const get=id=>document.getElementById(id);
  const status=get('googleIdentityStatus'),message=get('googleIdentityMessage');
  const signin=get('googleIdentitySignin'),signout=get('googleIdentitySignout'),refresh=get('googleIdentityRefresh'),signinForm=get('googleIdentitySigninForm');
  if([status,message,signin,signout,refresh,signinForm].some(x=>!x))return;
  let state='unknown',busy=false;
  function controls(){
    signin.disabled=busy||state!=='signed-out';
    signout.disabled=busy||state!=='signed-in';
    refresh.disabled=busy;
  }
  const request=(url,method='GET')=>fetch(url,{method,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'origin',headers:{Accept:'application/json'}});
  async function check(preserveMessage=false){
    if(busy)return;
    busy=true;state='unknown';if(!preserveMessage)message.textContent='';
    status.textContent='Checking Google sign-in…';controls();
    try{
      const response=await request('/login/session');if(!response.ok)throw Error('Unavailable');
      const result=await response.json();if(typeof result?.authenticated!=='boolean')throw Error('Invalid session');
      if(result.authenticated){
        state='signed-in';status.textContent='Google identity signed in on this device. This does not connect Deriv or authorize trading.';
      }else{
        state='signed-out';status.textContent='No Google identity is signed in on this device. Deriv login remains separate.';
      }
    }catch{
      state='unknown';status.textContent='Google sign-in status is unavailable. Do not assume this device is signed out.';
    }finally{busy=false;controls();}
  }
  signinForm.addEventListener('submit',event=>{
    if(busy||state!=='signed-out'){event.preventDefault();return;}
    busy=true;controls();message.textContent='Opening Google sign-in…';
  });
  signout.addEventListener('click',async()=>{
    if(busy||state!=='signed-in')return;
    busy=true;controls();message.textContent='Signing out this device…';
    let confirmed=false;
    try{
      const response=await request('/login/logout','POST');if(!response.ok)throw Error('Unavailable');
      const result=await response.json();if(result?.authenticated!==false)throw Error('Unconfirmed');
      confirmed=true;
    }catch{}
    busy=false;await check(true);
    message.textContent=confirmed?'Signed out on this device.':'Sign-out could not be confirmed; the session may remain active.';
  });
  refresh.addEventListener('click',()=>{if(!busy)void check();});
  panel.hidden=false;controls();void check();
  if(window.location?.hash==='#google-identity'){
    showView('connect');
    try{window.history.replaceState(null,'',window.location.pathname+window.location.search);}catch(e){}
  }
}

// Test-only shared account UI. The panel stays disabled in the static site.
// Its separate market-data socket is read-only and never touches S.ws, S.token,
// S.connected, order handlers, the bot, or the current account selection.
function initSharedAccountPanel(){
  const panel=document.getElementById('sharedAccountPanel');
  if(!panel || panel.dataset?.enabled!=='true') return;
  const get=id=>document.getElementById(id);
  const status=get('sharedAccountStatus'),message=get('sharedAccountMessage'),list=get('sharedAccountList');
  const signin=get('sharedSignin'),link=get('sharedLink'),unlink=get('sharedUnlink'),signout=get('sharedSignout'),refresh=get('sharedRefresh');
  const signinForm=get('sharedSigninForm'),linkForm=get('sharedLinkForm');
  const streamAccount=get('sharedStreamAccount'),streamOpen=get('sharedStreamOpen'),streamClose=get('sharedStreamClose'),streamStatus=get('sharedStreamStatus');
  const historyFrom=get('sharedHistoryFrom'),historyTo=get('sharedHistoryTo'),historyLoad=get('sharedHistoryLoad'),historyNewer=get('sharedHistoryNewer'),historyOlder=get('sharedHistoryOlder'),historyExport=get('sharedHistoryExport'),historyStatus=get('sharedHistoryStatus'),historyList=get('sharedHistoryList');
  if([status,message,list,signin,link,unlink,signout,refresh,signinForm,linkForm,streamAccount,streamOpen,streamClose,streamStatus,historyFrom,historyTo,historyLoad,historyNewer,historyOlder,historyExport,historyStatus,historyList].some(x=>!x)) return;
  let state='unknown',busy=false,accounts=[],socket=null,streamReady=false,streamStaleTimer=null,historyTimeout=null,activeStreamAccount=null,historyPending=null,historyPage=null,historySequence=1;
  function controls(){
    signin.disabled=busy||state!=='signed-out';
    link.disabled=busy||state!=='reauthorize';
    unlink.disabled=busy||!['reauthorize','linked'].includes(state);
    signout.disabled=busy||!['reauthorize','linked'].includes(state);
    refresh.disabled=busy;
    const selected=streamAccount.value!==''&&Number.isSafeInteger(Number(streamAccount.value))&&!!accounts[Number(streamAccount.value)];
    streamAccount.disabled=busy||state!=='linked'||!!socket||!accounts.length;
    streamOpen.disabled=busy||state!=='linked'||!!socket||!selected;
    streamClose.disabled=!socket;
    historyFrom.disabled=busy||state!=='linked'||!!historyPending;
    historyTo.disabled=busy||state!=='linked'||!!historyPending;
    historyLoad.disabled=busy||state!=='linked'||!socket||!streamReady||!!historyPending;
    historyNewer.disabled=busy||!socket||!streamReady||!!historyPending||!historyPage||historyPage.offset<=0;
    historyOlder.disabled=busy||!socket||!streamReady||!!historyPending||!historyPage||historyPage.transactions.length<DERIV_STATEMENT_LIMIT||historyPage.offset>=DERIV_STATEMENT_MAX_OFFSET;
    historyExport.disabled=busy||state!=='linked'||!!historyPending||!historyPage;
  }
  function clearAccounts(){
    accounts=[];streamAccount.replaceChildren();
    const option=document.createElement('option');option.value='';option.textContent='No shared account available';streamAccount.appendChild(option);
  }
  function clearStreamStaleTimer(){
    if(streamStaleTimer!==null){clearTimeout(streamStaleTimer);streamStaleTimer=null;}
  }
  function clearSharedHistory(note='No statement page loaded. Open the read-only connection to request one.'){
    if(historyTimeout!==null){clearTimeout(historyTimeout);historyTimeout=null;}
    historyPending=null;historyPage=null;historyList.replaceChildren();historyStatus.textContent=note;
  }
  function closeStream(note='Read-only market stream is closed.',preserveHistory=false){
    clearStreamStaleTimer();
    const active=socket;socket=null;streamReady=false;activeStreamAccount=null;
    if(preserveHistory){
      if(historyTimeout!==null){clearTimeout(historyTimeout);historyTimeout=null;}
      const wasPending=!!historyPending;historyPending=null;
      historyStatus.textContent=historyPage?'Read-only connection closed. The loaded statement page remains available locally in this tab; CSV export is available.':wasPending?'Connection closed before the statement response arrived. Reconnect to retry.':'No statement page loaded. Reopen the read-only connection to request one.';
    }else clearSharedHistory(active?'Read-only connection closed; history cleared. Reopen it to request a statement page.':'No statement page loaded. Open the read-only connection to request one.');
    if(active)try{active.close(1000,'User closed stream');}catch{}
    streamStatus.textContent=note;controls();
  }
  function armStreamStaleTimer(ws){
    clearStreamStaleTimer();
    streamStaleTimer=setTimeout(()=>{
      if(socket===ws&&streamReady){streamStaleTimer=null;closeStream('No fresh R_75 tick for 10 seconds. The last price is stale; no orders were sent.',true);}
    },10000);
  }
  function historyDateUtc(value,endOfDay=false){
    if(value==='')return null;
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
    const milliseconds=Date.parse(`${value}T00:00:00.000Z`);
    if(!Number.isSafeInteger(milliseconds)||new Date(milliseconds).toISOString().slice(0,10)!==value)return NaN;
    const seconds=Math.floor(milliseconds/1000)+(endOfDay?86399:0);
    return Number.isSafeInteger(seconds)&&seconds>=1&&seconds<=9999999999?seconds:NaN;
  }
  function selectedHistoryRange(){
    const now=Math.floor(Date.now()/1000),today=new Date(now*1000).toISOString().slice(0,10),fromValue=historyFrom.value,toValue=historyTo.value;
    if(toValue&&(!/^\d{4}-\d{2}-\d{2}$/.test(toValue)||toValue>today))return {error:'Choose a valid end date on or before today (UTC).'};
    const dateFrom=historyDateUtc(fromValue),dateTo=toValue?(toValue===today?now:historyDateUtc(toValue,true)):now;
    if(Number.isNaN(dateFrom)||Number.isNaN(dateTo))return {error:'Choose valid UTC calendar dates.'};
    if(dateFrom!==null&&dateFrom>dateTo)return {error:'Start date must be on or before the end date (UTC).'};
    return {dateFrom,dateTo};
  }
  function requestSharedHistory(offset=0,dateTo=Math.floor(Date.now()/1000),dateFrom=null){
    if(!socket||socket.readyState!==1||!streamReady||!activeStreamAccount||historyPending||!Number.isSafeInteger(offset)||offset<0||offset>DERIV_STATEMENT_MAX_OFFSET||offset%DERIV_STATEMENT_LIMIT!==0||!Number.isSafeInteger(dateTo)||dateTo<1||dateTo>9999999999||(dateFrom!==null&&(!Number.isSafeInteger(dateFrom)||dateFrom<1||dateFrom>dateTo)))return;
    const req=++historySequence;
    historyPending={req,offset,dateTo,dateFrom,accountId:activeStreamAccount.accountId,mode:activeStreamAccount.mode,currency:activeStreamAccount.currency,ws:socket};
    historyPage=null;historyList.replaceChildren();historyStatus.textContent=`Loading ${activeStreamAccount.mode==='demo'?'Demo':'Real'} account statement page…`;controls();
    const request={statement:1,limit:DERIV_STATEMENT_LIMIT,offset,date_to:dateTo,req_id:req};if(dateFrom!==null)request.date_from=dateFrom;
    try{socket.send(JSON.stringify(request));}
    catch{clearSharedHistory('Deriv history request could not be sent. No history page was loaded.');controls();return;}
    const pending=historyPending;
    historyTimeout=setTimeout(()=>{
      if(historyPending===pending){historyTimeout=null;historyPending=null;closeStream('Deriv history request timed out; read-only connection closed. No orders were sent.');historyStatus.textContent='History request timed out. Reopen the read-only connection before retrying; no complete-history claim is made.';}
    },12000);
  }
  function loadSharedHistory(){
    const range=selectedHistoryRange();
    if(range.error){historyPage=null;historyList.replaceChildren();historyStatus.textContent=range.error;controls();return;}
    requestSharedHistory(0,range.dateTo,range.dateFrom);
  }
  function handleSharedHistoryMessage(data,ws){
    const pending=historyPending;
    if(!pending||pending.ws!==ws||socket!==ws||data?.req_id!==pending.req)return false;
    if(historyTimeout!==null){clearTimeout(historyTimeout);historyTimeout=null;}
    historyPending=null;
    if(data.error){historyPage=null;historyList.replaceChildren();historyStatus.textContent='Deriv did not return this history page. No transaction was classified as manual or automated.';controls();return true;}
    const rows=data.statement?.transactions;
    if(!data.statement||!Array.isArray(rows)||rows.length>100||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||typeof row.action!=='string'||row.action.length>40||!(row.amount===null||typeof row.amount==='number'&&Number.isFinite(row.amount))||!(row.time===null||Number.isSafeInteger(row.time)&&row.time>=0&&row.time<=9999999999)||!(row.contractId===''||typeof row.contractId==='string'&&/^\d{1,16}$/.test(row.contractId))||!(row.transactionId===''||typeof row.transactionId==='string'&&/^\d{1,16}$/.test(row.transactionId)))){
      closeStream('Invalid Deriv history response; no order was sent.');historyStatus.textContent='History response was invalid. No transaction was classified.';return true;
    }
    const selected=activeStreamAccount;
    if(!selected||selected.accountId!==pending.accountId||selected.mode!==pending.mode||selected.currency!==pending.currency){closeStream('Shared account selection changed; history was cleared.');return true;}
    const trades=rows.filter(row=>['buy','sell'].includes(row.action.toLowerCase()));
    historyPage={offset:pending.offset,dateFrom:pending.dateFrom,dateTo:pending.dateTo,accountId:pending.accountId,mode:pending.mode,currency:pending.currency,transactions:rows};
    for(const row of rows){
      const time=row.time===null?'time unavailable':new Date(row.time*1000).toLocaleString();
      const amount=row.amount===null?'amount unavailable':`${selected.currency} ${String(row.amount)}`;
      const item=document.createElement('li');item.textContent=`${time} · ${row.action.toLowerCase()} · ${amount}${row.contractId?' · contract '+row.contractId:''}${row.transactionId?' · transaction '+row.transactionId:''}`;historyList.appendChild(item);
    }
    const mode=selected.mode==='demo'?'Demo':'Real',received=new Date().toLocaleTimeString(),dateLabel=seconds=>new Date(seconds*1000).toISOString().slice(0,10);
    const rangeLabel=`${pending.dateFrom===null?'start date not set':dateLabel(pending.dateFrom)} to ${dateLabel(pending.dateTo)} UTC`;
    historyStatus.textContent=`${mode} · Deriv statement (${rangeLabel}) page starting at transaction ${pending.offset+1}, ${countedNoun(rows.length,'record','records')} received ${received} local time · ${countedNoun(trades.length,'buy/sell transaction','buy/sell transactions')}. The page may be incomplete; broker data does not identify manual versus automated trades.`;
    if(!trades.length)historyStatus.textContent+=` No buy/sell transactions on this page; this does not prove there was no activity.`;
    controls();return true;
  }
  function exportSharedHistoryPage(){
    const page=historyPage;
    if(historyExport.disabled||!page||!Array.isArray(page.transactions))return;
    const selected={mode:page.mode,accountId:page.accountId,currency:page.currency};
    const csvCell=value=>`"${String(value??'').replace(/"/g,'""')}"`;
    const header=['account_mode','account_id','currency','transaction_time_utc','action','amount','contract_id','transaction_id'];
    const rows=page.transactions.map(row=>[
      selected.mode,selected.accountId,selected.currency,row.time===null?'':new Date(row.time*1000).toISOString(),row.action.toLowerCase(),row.amount===null?'':String(row.amount),row.contractId,row.transactionId
    ]);
    const csv=[header,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
    let href='';
    try{
      const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});href=URL.createObjectURL(blob);
      const anchor=document.createElement('a'),dateFrom=page.dateFrom===null?'open':new Date(page.dateFrom*1000).toISOString().slice(0,10),dateTo=new Date(page.dateTo*1000).toISOString().slice(0,10);
      anchor.href=href;anchor.download=`deriv-${selected.mode}-statement-${dateFrom}-to-${dateTo}-page-${page.offset+1}.csv`;anchor.rel='noopener';document.body.appendChild(anchor);anchor.click();anchor.remove();
      setTimeout(()=>{try{URL.revokeObjectURL(href);}catch{}},0);
      const base=historyStatus.textContent.replace(/\s*CSV exported locally; this download contains only the loaded page\.$/,'');
      historyStatus.textContent=`${base} CSV exported locally; this download contains only the loaded page.`;
    }catch{
      if(href)try{URL.revokeObjectURL(href);}catch{}
      historyStatus.textContent='CSV export unavailable. The loaded page remains in this view; no data was sent to the server.';
    }
  }
  // Send at most the origin on these fixed same-origin requests. This preserves
  // Origin validation without exposing a legacy callback URL in the referrer.
  const request=(url,method='GET')=>fetch(url,{method,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'origin',headers:{Accept:'application/json'}});
  async function check(){
    if(busy)return;
    closeStream('Checking shared account; read-only stream closed.');
    busy=true;state='unknown';clearAccounts();controls();list.replaceChildren();status.textContent='Checking shared account…';
    try{
      const response=await request('/login/session');if(!response.ok)throw Error('Unavailable');
      const session=await response.json();if(typeof session?.authenticated!=='boolean')throw Error('Invalid session');
      if(!session.authenticated){state='signed-out';status.textContent='Sign in with Google on this device.';return;}
      const accountsResponse=await request('/linked-deriv/accounts');
      if(accountsResponse.status===401){
        const result=await accountsResponse.json();
        if(result?.error==='Sign in required.'){state='signed-out';status.textContent='Sign in with Google on this device.';return;}
        if(result?.error==='Deriv authorization required.'){state='reauthorize';status.textContent='Deriv authorization is needed or has expired.';return;}
        throw Error('Unknown authorization status');
      }
      if(!accountsResponse.ok)throw Error('Unavailable');
      const result=await accountsResponse.json();
      if(!Array.isArray(result?.accounts)||result.accounts.length>100||result.accounts.some(a=>!a||typeof a.accountId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(a.accountId)||!['demo','real'].includes(a.mode)||typeof a.currency!=='string'||!/^[A-Z0-9]{2,12}$/.test(a.currency)||typeof a.balance!=='number'||!Number.isFinite(a.balance)))throw Error('Invalid accounts');
      accounts=result.accounts.map(a=>({accountId:a.accountId,mode:a.mode,currency:a.currency,balance:a.balance}));
      for(const [index,account] of accounts.entries()){
        const identity=`${account.mode==='demo'?'Demo':'Real'} · ${account.accountId}`;
        const item=document.createElement('li');item.textContent=`${identity} · balance ${account.currency} ${String(account.balance)}`;list.appendChild(item);
        const option=document.createElement('option');option.value=String(index);option.textContent=`${identity} · ${account.currency}`;streamAccount.appendChild(option);
      }
      if(accounts.length)streamAccount.value='0';
      state='linked';status.textContent=result.accounts.length?`Deriv account snapshot received ${new Date().toLocaleTimeString()} local time. Balances are read-only; the trading terminal is not connected through shared sign-in.`:'Shared Deriv authorization found; no active accounts returned.';
    }catch{state='unknown';clearAccounts();list.replaceChildren();status.textContent='Shared account status unavailable. Do not assume it is disconnected.';}
    finally{busy=false;controls();}
  }
  signinForm.addEventListener('submit',event=>{if(busy||state!=='signed-out'){event.preventDefault();return;}busy=true;controls();message.textContent='Opening Google sign-in…';});
  linkForm.addEventListener('submit',event=>{if(busy||state!=='reauthorize'){event.preventDefault();return;}busy=true;controls();message.textContent='Opening Deriv authorization…';});
  async function mutate(path,expected,success,failure){
    busy=true;controls();message.textContent='Please wait…';
    try{const response=await request(path,'POST');if(!response.ok||!(await expected(await response.json())))throw Error('Unconfirmed');message.textContent=success;}
    catch{message.textContent=failure;}
    busy=false;await check();
  }
  function openStream(){
    if(streamOpen.disabled||socket)return;
    const account=accounts[Number(streamAccount.value)];if(!account)return;
    if(typeof WebSocket!=='function'){streamStatus.textContent='Read-only stream unavailable; no order was sent.';return;}
    const target=new URL('/shared/stream',window.location.href);target.protocol=target.protocol==='https:'?'wss:':'ws:';
    let ws;try{ws=new WebSocket(target.href);}catch{streamStatus.textContent='Read-only stream unavailable; no order was sent.';return;}
    socket=ws;streamReady=false;controls();streamStatus.textContent='Opening read-only market stream…';
    ws.addEventListener('open',()=>{
      if(socket!==ws)return;
      try{ws.send(JSON.stringify({accountId:account.accountId,mode:account.mode}));}
      catch{closeStream('Read-only stream unavailable; no order was sent.');}
    });
    ws.addEventListener('message',event=>{
      if(socket!==ws||typeof event.data!=='string'||event.data.length>262144){if(socket===ws)closeStream('Invalid stream response; no order was sent.');return;}
      let data;try{data=JSON.parse(event.data);}catch{closeStream('Invalid stream response; no order was sent.');return;}
      if(!streamReady){
        if(data?.type!=='ready'||data.account?.accountId!==account.accountId||data.account?.mode!==account.mode||data.account?.currency!==account.currency||typeof data.account?.balance!=='number'||!Number.isFinite(data.account.balance)){closeStream('Read-only stream account mismatch; no order was sent.');return;}
        activeStreamAccount=account;streamReady=true;armStreamStaleTimer(ws);streamStatus.textContent='Read-only stream connected; requesting an R_75 market price. No orders are sent.';historyStatus.textContent='Read-only connection ready. Load a Deriv statement page; it cannot identify manual versus automated trades.';controls();
        try{ws.send(JSON.stringify({ticks:'R_75',subscribe:1,req_id:1}));}catch{closeStream('Read-only stream unavailable; no order was sent.');}
        return;
      }
      if(handleSharedHistoryMessage(data,ws))return;
      if(data?.req_id===1&&data.tick?.symbol==='R_75'&&typeof data.tick.quote==='number'&&Number.isFinite(data.tick.quote)){
        armStreamStaleTimer(ws);
        streamStatus.textContent=`Read-only market price · R_75 · ${String(data.tick.quote)} · received ${new Date().toLocaleTimeString()} local time. No orders sent.`;
      }else if(data?.error?.code==='RequestRejected')streamStatus.textContent='Read-only request rejected; no order was sent.';
      else if(data?.error)closeStream('Market stream returned an error. No orders were sent.');
    });
    ws.addEventListener('error',()=>{if(socket===ws)streamStatus.textContent='Read-only stream unavailable; no order was sent.';});
    ws.addEventListener('close',()=>{
      if(socket!==ws)return;
      const wasReady=streamReady;clearStreamStaleTimer();socket=null;streamReady=false;activeStreamAccount=null;clearSharedHistory('Read-only connection closed. Open it again to request a statement page.');
      streamStatus.textContent=wasReady?'Read-only stream closed. No orders were sent.':'Read-only stream unavailable; no order was sent.';controls();
    });
  }
  streamAccount.addEventListener('change',()=>{if(historyPage||historyPending)clearSharedHistory('Account selection changed. Load a new statement page for the selected account.');controls();});
  streamOpen.addEventListener('click',openStream);
  streamClose.addEventListener('click',()=>closeStream('Read-only stream closed. No orders were sent.',true));
  const historyRangeChanged=()=>{if(historyPending)return;clearSharedHistory('Date range changed. Load a new Deriv statement page.');controls();};
  historyFrom.addEventListener('change',historyRangeChanged);historyTo.addEventListener('change',historyRangeChanged);
  historyLoad.addEventListener('click',loadSharedHistory);
  historyOlder.addEventListener('click',()=>{if(historyPage&&historyPage.transactions.length===DERIV_STATEMENT_LIMIT&&historyPage.offset<DERIV_STATEMENT_MAX_OFFSET)requestSharedHistory(historyPage.offset+100,historyPage.dateTo,historyPage.dateFrom);});
  historyNewer.addEventListener('click',()=>{if(historyPage&&historyPage.offset>=100)requestSharedHistory(historyPage.offset-100,historyPage.dateTo,historyPage.dateFrom);});
  historyExport.addEventListener('click',exportSharedHistoryPage);
  signout.addEventListener('click',()=>{if(!busy&&['linked','reauthorize'].includes(state)){closeStream('Signed out; read-only stream closed.');mutate('/login/logout',x=>x?.authenticated===false,'Signed out on this device.','Sign-out could not be confirmed; the session may remain active.');}});
  unlink.addEventListener('click',()=>{if(!busy&&['linked','reauthorize'].includes(state)&&window.confirm('Disconnect shared Deriv authorization for all devices? This does not disconnect the current terminal.')){closeStream('Deriv authorization changed; read-only stream closed.');mutate('/linked-deriv/unlink',x=>x?.linked===false,'Shared Deriv disconnected.','Disconnect could not be confirmed; authorization may remain active.');}});
  refresh.addEventListener('click',()=>{message.textContent='';check();});
  window.addEventListener?.('pagehide',()=>closeStream('Page closed; read-only stream closed.'));
  panel.hidden=false;controls();check();
  // Result pages use a fixed, token-free fragment; never consume arbitrary URLs.
  if(window.location?.hash==='#shared-account'){
    showView('connect');
    try{window.history.replaceState(null,'',window.location.pathname+window.location.search);}catch(e){}
  }
}
