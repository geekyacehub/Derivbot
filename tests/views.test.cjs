'use strict';
// Every view must open without throwing and leave exactly one view active.
// A view that throws leaves a blank screen with no error the user can act on,
// so this guards the navigation surface rather than any trading logic.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('index.html','utf8');
const navViews=[...new Set([...html.matchAll(/data-view="([a-z-]+)"/g)].map(match=>match[1]))].sort();
const coreSections=['dashboard','markets','trade','autotrader','risk','connect'];
const advancedSections=['signals','digits','digit-workspace','bot-workspace','bots','builder'];
assert.ok(navViews.length>=12,`expected the navigation to list every view, found ${navViews.length}`);
// Core sections stay one click away; everything secondary lives behind Advanced.
const advancedStart=html.indexOf('<details class="nav-advanced"');
assert.ok(advancedStart>0,'the secondary sections must be grouped in one collapsible Advanced block');
const advancedBlock=html.slice(advancedStart,html.indexOf('</details>',advancedStart));
const advancedViews=[...advancedBlock.matchAll(/data-view="([a-z-]+)"/g)].map(match=>match[1]).sort();
assert.deepEqual(advancedViews,advancedSections.slice().sort(),'Advanced groups exactly the secondary sections');
const mainBlock=html.slice(html.indexOf('id="mainNav"'),advancedStart);
const mainViews=[...mainBlock.matchAll(/data-view="([a-z-]+)"/g)].map(match=>match[1]);
assert.deepEqual(mainViews,coreSections,'the main navigation is the six core sections, in workflow order');

function makeElement(id){
  return {
    id,value:'',textContent:'',innerHTML:'',checked:false,hidden:false,disabled:false,dataset:{},style:{},children:[],
    classList:{set:new Set(),add(c){this.set.add(c)},remove(c){this.set.delete(c)},toggle(c,force){force?this.set.add(c):this.set.delete(c)},contains(c){return this.set.has(c)}},
    appendChild(node){this.children.push(node);return node},
    replaceChildren(){this.children.length=0},
    removeChild(node){const index=this.children.indexOf(node);if(index>=0)this.children.splice(index,1)},
    querySelectorAll(){return[]},querySelector(){return null},
    addEventListener(){},removeEventListener(){},focus(){},
    attributes:{},getAttribute(name){return this.attributes[name]??null},setAttribute(name,value){this.attributes[name]=String(value)},removeAttribute(name){delete this.attributes[name]},remove(){},click(){},
    getBoundingClientRect(){return{width:600,height:300,top:0,left:0}},
    getContext(){return new Proxy({},{get:(target,key)=>key==='measureText'?()=>({width:10}):key==='createLinearGradient'||key==='createRadialGradient'?()=>({addColorStop(){}}):()=>{}})},
    width:600,height:300
  };
}
const elements=new Map(),store=new Map(),viewElements=[],navElements=[];
function el(id){ if(!elements.has(id))elements.set(id,makeElement(id)); return elements.get(id); }
for(const id of navViews){ const view=el('view-'+id); viewElements.push(view); const nav=el('nav-'+id); nav.dataset.view=id; navElements.push(nav); }
const storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
const document={
  getElementById:el,
  createElement:()=>makeElement('created'),
  querySelectorAll:selector=>selector==='.view'?viewElements:selector==='.nav-item'?navElements:[],
  querySelector:()=>null,addEventListener(){},removeEventListener(){},readyState:'complete',
  body:makeElement('body'),documentElement:makeElement('html')
};
const window={confirm:()=>false,scrollTo(){},addEventListener(){},removeEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),
  location:{href:'https://derivbot.geekyacedigitalhub.com/',origin:'https://derivbot.geekyacedigitalhub.com',pathname:'/',search:''}};
const ctx=vm.createContext({console,URL,URLSearchParams,localStorage:storage,sessionStorage:storage,document,window,
  location:window.location,history:{replaceState(){},pushState(){}},navigator:{},
  requestAnimationFrame:()=>0,cancelAnimationFrame(){},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},
  ResizeObserver:class{observe(){}disconnect(){}},getComputedStyle:()=>({getPropertyValue:()=>''})});
vm.runInContext(src,ctx);
const run=code=>vm.runInContext(code,ctx);
const VIEW_TITLE=vm.runInContext("VIEW_META.markets[0]",ctx);

const allowed=navViews;
assert.ok(allowed.length>=12,`expected every listed section to open, found ${allowed.length}`);

for(const view of allowed){
  assert.ok(elements.has('view-'+view),`the navigation offers '${view}' but no view-${view} element exists`);
  assert.doesNotThrow(()=>run(`showView('${view}')`),`view '${view}' threw while opening`);
  const active=viewElements.filter(element=>element.classList.contains('active'));
  assert.deepEqual(active.map(element=>element.id),[`view-${view}`],`opening '${view}' must leave exactly that view active`);
  assert.equal(el('viewTitle').textContent,run(`VIEW_META['${view}']?.[0]||'${view}'`),`'${view}' must show its title`);
  const current=navElements.filter(element=>element.getAttribute('aria-current')==='page');
  assert.deepEqual(current.map(element=>element.dataset.view),[view],`only '${view}' is marked as the current section`);
  assert.equal(el('viewAnnouncer').textContent,`${el('viewTitle').textContent} view. ${el('viewSub').textContent}`,`the live region names '${view}' with its description`);
  assert.ok(document.title.startsWith(el('viewTitle').textContent+' · '),`the tab title names '${view}'`);
  assert.doesNotThrow(()=>run(`showView('${view}')`),`reopening '${view}' must be harmless`);
}

// Retired views are deleted, not hidden: an old bookmark must be a no-op that
// keeps the current section intact instead of painting a blank screen.
const retired=['backtest','copy','journal','academy','ai'];
run("showView('markets')");
for(const view of retired){
  assert.equal(navViews.includes(view),false,`the retired ${view} view must not appear in the navigation`);
  assert.equal(html.includes(`id="view-${view}"`),false,`no markup may remain for the retired ${view} view`);
  assert.doesNotThrow(()=>run(`showView('${view}')`),`a stale link to ${view} must not throw`);
  assert.equal(el('viewTitle').textContent,VIEW_TITLE,`a stale link to ${view} must not rename the current section`);
  const activeNow=viewElements.filter(element=>element.classList.contains('active'));
  assert.deepEqual(activeNow.map(element=>element.id),['view-markets'],'a stale link leaves the previous view in place');
  const markedNow=navElements.filter(element=>element.getAttribute('aria-current')==='page');
  assert.deepEqual(markedNow.map(element=>element.dataset.view),['markets'],'a stale link does not steal the current-section marker');
}

// Every literal showView('…') target in app.js is a known view, so no button
// can navigate to a screen that does not exist.
const targets=[...new Set([...src.matchAll(/showView\('([a-z-]+)'\)/g)].map(match=>match[1]))].sort();
for(const target of targets)assert.ok(navViews.includes(target),`showView('${target}') has no matching view element`);
// A view that writes to an id no markup declares throws at startup, and the
// stub elements used above would hide it, so the ids are checked directly.
const declaredIds=new Set([...html.matchAll(/id="([A-Za-z0-9_-]+)/g)].map(match=>match[1])
  .concat([...src.matchAll(/id="([A-Za-z0-9_-]+)/g)].map(match=>match[1]))
  .concat([...src.matchAll(/id='([A-Za-z0-9_-]+)'/g)].map(match=>match[1])));
const directWrites=[...new Set([...src.matchAll(/\$\('([A-Za-z0-9_-]+)'\)\./g)].map(match=>match[1]))];
const orphanIds=directWrites.filter(id=>!declaredIds.has(id));
assert.deepEqual(orphanIds,[],`app.js writes to ids that no markup creates: ${orphanIds.join(', ')}`);
// The Manual Trade page ends with one read-only disclosure instead of two open panels.
const tradeStart=html.indexOf('id="view-trade"');
const tradeView=html.slice(tradeStart,html.indexOf('<section class="view',tradeStart+10));
const extrasAt=tradeView.indexOf('<details class="card space-top-16">');
assert.ok(extrasAt>0,'the statement and tracking panels share one disclosure card');
const extrasEnd=tradeView.indexOf('</details>',extrasAt);
for(const id of ['accountStatement','accountContracts','accountOrderStatus','orderCoordination','recoveryStatus','ackOrderBtn']){
  const at=tradeView.indexOf(`id="${id}"`);
  assert.ok(at>extrasAt&&at<extrasEnd,`${id} must stay reachable inside the shared disclosure`);
}
assert.equal(tradeView.includes('<h4>Recent account transactions</h4></div>'),false,'the statement is no longer its own always-open card');

// The landing page names itself, and its empty state does not assume disconnection.
const ovStart=html.indexOf('id="view-dashboard"');
const ovView=html.slice(ovStart,html.indexOf('<section class="view',ovStart+10));
assert.ok(ovView.indexOf('<h2>Overview<span class="accent-dot">.</span></h2>')>0,'the landing page is headed by its own name');
assert.ok(ovView.indexOf('Trade with clarity')>0,'the tagline survives as the subtitle');
assert.equal(ovView.includes('Connected account'),false,'a quick action may not claim an account state');
assert.ok(ovView.indexOf('id="marketEmptyHint"')>0,'the empty state copy is addressable');
assert.ok(ovView.indexOf('id="marketEmptyConnect"')>0,'its connect action is addressable');
assert.ok(src.includes('function renderMarketEmpty('),'one renderer owns the empty state');
assert.ok(src.indexOf('renderMarketEmpty(last!=null)')>0,'the price path drives it');

// Derived analysis starts collapsed on the two most-visited pages.
const dashStart=html.indexOf('id="view-dashboard"');
const dashView=html.slice(dashStart,html.indexOf('<section class="view',dashStart+10));
const freqAt=dashView.indexOf('<details class="panel-fold">');
assert.ok(freqAt>0,'the Overview frequency table must sit behind a disclosure');
assert.ok(dashView.indexOf('id="dashSignals"')>freqAt,'the frequency table stays reachable inside it');
assert.ok(dashView.indexOf('Show observed frequencies')>0,'the disclosure says what it opens');

const marketsStart=html.indexOf('id="view-markets"');
const marketsView=html.slice(marketsStart,html.indexOf('<section class="view',marketsStart+10));
const indicatorsAt=marketsView.indexOf('<details class="card">');
assert.ok(indicatorsAt>0,'the experimental indicator card must be a disclosure');
assert.ok(marketsView.indexOf('id="indicatorTable"')>indicatorsAt,'the indicator table stays reachable inside it');
assert.ok(marketsView.indexOf('id="indicatorStrip"')>0,'the always-visible indicator strip above the chart stays');
assert.ok(marketsView.indexOf('<h2>Market Monitor</h2>')>0,'the page names itself');
assert.ok(marketsView.indexOf('tick-grouped chart for the one you pick')>0,'it says what the page shows');
assert.equal(marketsView.includes('data-csp-click="renderWatchlist()"'),false,'the inert refresh button is gone; the list re-renders on every tick');
const mkRules=marketsView.indexOf('<details class="rules-fold">');
assert.ok(mkRules>marketsView.indexOf('id="chartTypeSel"'),'the availability caveat no longer sits between the toolbar and the list');
assert.ok(marketsView.indexOf('missing status does not prove availability')>mkRules,'its text is kept, one click away');
assert.ok(marketsView.indexOf('id="watchlistGrid"')>mkRules,'the market list follows the disclosure');

// Auto-Trader: one rule line beside the selectors, mechanics behind a disclosure.
const atvAt=html.indexOf('id="view-autotrader"');
const atvView=html.slice(atvAt,html.indexOf('<section class="view',atvAt+10));
const selectorBlock=atvView.slice(atvView.indexOf('<div class="auto-selectors">'),atvView.indexOf('<div class="auto-market-head">'));
const firstCaption=selectorBlock.indexOf('<p class="scan-caption">');
const mechanicsFold=selectorBlock.indexOf('<details class="panel-fold">');
assert.ok(firstCaption>0&&mechanicsFold>firstCaption,'the visible rule comes before the mechanics disclosure');
assert.ok(selectorBlock.indexOf('Conflicts within a contract family wait')<mechanicsFold,'the agreement rule stays in the visible line');
assert.ok(selectorBlock.indexOf('How samples, pauses and cooldowns work')>mechanicsFold,'the mechanics disclosure is labelled');
assert.ok(selectorBlock.length<2400,`the selector block stays short (${selectorBlock.length} chars)`);
assert.ok(atvView.indexOf('data-csp-click="fitAutoSettingsToAccount()"')>atvView.indexOf('id="autoSettingsPanel"'),'the settings helpers live inside the Bot settings fold');
assert.ok(atvView.indexOf('Set risk limit for $1 stake')>atvView.indexOf('id="autoSettingsPanel"'),'the $1 helper lives inside the Bot settings fold');

// Risk Manager: the safety notes and the dead calculator card are gone from the page.
const riskStart=html.indexOf('id="view-risk"');
const riskView=html.slice(riskStart,html.indexOf('<section class="view',riskStart+10));
assert.equal(riskView.includes('calcBalance'),false,'the hidden position size calculator is gone');
assert.equal(src.includes('calcPosition'),false,'no handler still targets the removed calculator');
const guardsAt=riskView.indexOf('<details class="rules-fold">');
const guardsEnd=riskView.indexOf('</details>',guardsAt);
assert.ok(guardsAt>0,'the session guard rules stay behind one disclosure');
for(const id of ['riskDailyLoss','riskMaxStakePct','riskMaxLossStreak','riskTimer']){
  const at=riskView.indexOf(`id="${id}"`);
  assert.ok(at>guardsEnd,`${id} stays in the always-visible body so the four-limit form is unchanged`);
}
assert.ok(riskView.indexOf('Stop the bot and cancel armed auto-start')<guardsEnd,'the long caution sits inside the rules disclosure');
assert.ok(riskView.indexOf('Stop the bot and cancel armed auto-start')>guardsAt,'the caution stays reachable when the rules are opened');

// Digit Workspace: the three observation windows come first, the specialist
// recorder last, and its caveats sit in one disclosure instead of three lines.
const dwStart=html.indexOf('id="view-digit-workspace"');
const dwView=html.slice(dwStart,html.indexOf('<section class="view',dwStart+10));
const recorderAt=dwView.indexOf('<div class="card workspace-recorder">');
assert.ok(recorderAt>0,'the tick recorder card still exists');
assert.ok(dwView.indexOf('aria-label="Observation windows"')<recorderAt,'the windows come before the recorder');
assert.ok(dwView.indexOf('id="dwWindows"')<recorderAt,'the window cards come before the recorder');
assert.ok(dwView.indexOf('id="dwAgreement"')<recorderAt,'the recorder follows the page\'s analysis, not precedes it');
const recFold=dwView.indexOf('<details class="panel-fold">',recorderAt);
assert.ok(recFold>recorderAt,'the recorder caveats live in one disclosure');
assert.ok(dwView.indexOf('What these recordings can and cannot show')>recFold,'the disclosure is labelled');
assert.ok(dwView.indexOf('Export before refresh; it is not complete broker history')>recFold,'the export caveat is inside it');
assert.ok(dwView.indexOf('Descriptive comparison of recorded digits only')>recFold,'the split caveat is inside it');
assert.ok(dwView.indexOf('Records accepted ticks only while this tab runs. Stops on feed interruption or precision change.')<recFold,'the rule stays visible above the disclosure');
assert.equal(dwView.indexOf('Export before refresh; it is not complete broker history')<recFold,false,'the export caveat is no longer inline');
for(const action of ['startDigitRecorder()','stopDigitRecorder(','exportDigitRecorder()','clearDigitRecorder()','exportDigitWorkspace()'])
  assert.ok(dwView.indexOf(`data-csp-click="${action}`)>0,`${action} stays available`);
assert.equal(dwView.split('digit-workspace-scroll-hint').length-1,2,'both scroll hints stay');
assert.ok(dwView.indexOf('id="digitSplitTable"')<recFold,'the split table stays outside the disclosure so it still lays out and scrolls');

// Bot Workspace: the live check leads, the checklist folds, saving has a heading.
const bwStart=html.indexOf('id="view-bot-workspace"');
const bwView=html.slice(bwStart,html.indexOf('<section class="view',bwStart+10));
const preflightAt=bwView.indexOf('id="bwPreflight"');
assert.ok(preflightAt>0,'the preparation readout stays');
const stepsFold=bwView.indexOf('<details class="panel-fold">',preflightAt);
assert.ok(stepsFold>preflightAt,'the onboarding checklist folds below the live readout');
assert.ok(bwView.indexOf('Before you run')>stepsFold,'the checklist keeps its label');
assert.ok(bwView.indexOf('Choose a strategy and market')>stepsFold,'the three steps live inside the disclosure');
assert.ok(bwView.indexOf('Strategy scores are not win probabilities')<stepsFold,'the caveat about the check stays visible above it');
const saveHead=bwView.indexOf('<h4>Save this flow</h4>');
assert.ok(saveHead>bwView.indexOf('<h4>Visual flow</h4>'),'saving gets its own card heading');
assert.ok(bwView.indexOf('id="bwName"')>saveHead,'the flow name sits in the save card');
assert.ok(bwView.indexOf('data-csp-click="saveWorkspaceBot()"')>saveHead,'the save button sits in the save card');
assert.ok(bwView.indexOf('id="bwSaveStatus"')>saveHead,'the save status sits in the save card');
assert.ok(bwView.indexOf('id="bwObservedSize"')<saveHead,'the observed window stays with the flow it inspects');
assert.equal((bwView.match(/class="input|class="select/g)||[]).length,8,'the eight controls are all still here');
assert.equal((bwView.match(/class="btn /g)||[]).length,6,'no action was lost');
assert.equal((bwView.match(/class="block /g)||[]).length,12,'the twelve palette blocks stay');

// Bot Builder: it says what it is, the save caveat precedes the button, and the
// pseudo-code repeats the flow list above it, so it starts folded.
const bldStart=html.indexOf('id="view-builder"');
const bldView=html.slice(bldStart,html.indexOf('<section class="view',bldStart+10));
assert.ok(bldView.indexOf('<h2>Bot Builder</h2>')>0,'the page names itself');
assert.ok(bldView.indexOf('the block flow the Bot Workspace reviews')>0,'it states the flow is the Workspace\'s');
assert.equal((bldView.match(/class="block /g)||[]).length,12,'the twelve palette blocks stay');
assert.equal((bldView.match(/class="input|class="select/g)||[]).length,3,'the three identity controls stay');
const saveNote=bldView.indexOf('Saving creates a new local flow');
const saveBtn=bldView.indexOf('data-csp-click="saveBuilderBot()"');
assert.ok(saveNote>0&&saveNote<saveBtn,'the caveat about saving precedes the Save button');
const codeFold=bldView.indexOf('<details class="panel-fold space-top-16">');
assert.ok(codeFold>0,'the pseudo-code starts folded');
assert.ok(bldView.indexOf('Generated logic (pseudo-code)')>codeFold,'the disclosure is labelled');
assert.ok(bldView.indexOf('id="builderCode"')>codeFold,'the pseudo-code stays reachable');
assert.ok(bldView.indexOf('id="builderFlow"')<codeFold,'the flow list stays open');
assert.ok(bldView.indexOf('id="builderFlowCheck"')<codeFold,'the flow check stays open');

// Bot Library: saved flows and shipped presets are labelled apart, and an empty
// library says where a flow comes from instead of showing presets unexplained.
const libStart=html.indexOf('id="view-bots"');
const libView=html.slice(libStart,html.indexOf('<section class="view',libStart+10));
assert.ok(libView.indexOf('<h2>Bot Library</h2>')>0,'the page names itself');
assert.ok(libView.indexOf('id="botGrid"')>0,'the grid stays');
const rendering=src.slice(src.indexOf('function renderBots(){'));
const renderingEnd=rendering.indexOf('function installBot');
const renderer=rendering.slice(0,renderingEnd);
assert.ok(renderer.includes('Saved flows <span>'),'saved flows get their own labelled section');
assert.ok(renderer.includes('Built-in presets <span>'),'presets are labelled apart from saved flows');
assert.ok(renderer.indexOf('Saved flows <span>')<renderer.indexOf('Built-in presets <span>'),'saved flows come first');
assert.ok(renderer.includes("'No saved flows yet'"),'an empty library explains itself');
assert.ok(renderer.includes("data-csp-click=\"showView('builder')\""),'the empty state points at the Bot Builder');
assert.ok(renderer.includes('pinnedFirst(saved).map(botCardMarkup)'),'saved flows render through the shared card');
assert.equal(renderer.includes('.join(\'\')+bots'),false,'no flat ungrouped grid remains');
assert.ok(renderer.includes('pinnedFirst('),'pinned bots are ordered first');
assert.ok(src.includes('aria-pressed="${b.installed?'),'the card toggle exposes its pressed state');
assert.equal(renderer.includes("'Install Bot'"),false,'the button no longer claims to install something');
assert.equal(src.includes("'Install Bot'"),false,'no renderer still offers an install action');

// Observed Frequencies: the ranked table repeated the cards above it, so it folds.
const sigStart=html.indexOf('id="view-signals"');
const sigView=html.slice(sigStart,html.indexOf('<section class="view',sigStart+10));
assert.ok(sigView.indexOf('<h2>Observed Frequencies</h2>')>0,'the page names itself, matching the navigation label');
assert.ok(sigView.indexOf('Not a forecast, a payout or a win rate')>0,'it says what the numbers are not');
assert.ok(sigView.indexOf('id="signalCards"')>0,'the actionable cards stay on the page');
const scannerFold=sigView.indexOf('<details class="card"><summary class="card-head"><h4>Scanner');
assert.ok(scannerFold>0,'the ranked table starts collapsed');
assert.ok(sigView.indexOf('id="signalTable"')>scannerFold,'the table stays reachable inside the disclosure');
assert.ok(sigView.indexOf('Swipe horizontally to review all result columns')>scannerFold,'its scroll hint travels with it');
assert.ok(sigView.indexOf('data-csp-click="scanSignals(true)"')<scannerFold,'the scan control stays open above it');

// Manual Trade: named page, the buy rules come before the buy button, and the
// statement controls are no longer printed twice on one screen.
const trStart=html.indexOf('id="view-trade"');
const trView=html.slice(trStart,html.indexOf('<section class="view',trStart+10));
assert.ok(trView.indexOf('<h2>Manual Trade</h2>')>0,'the page names itself');
const buyAt=trView.indexOf('id="buyBtn"');
const buyRules=trView.indexOf('<details class="rules-fold">');
assert.ok(buyRules>0&&buyRules<buyAt,'the buy rules precede the buy button');
assert.ok(trView.indexOf('Real-account trades can lose the full stake')<buyAt,'the stake warning is read before the button');
assert.ok(trView.indexOf('data-csp-click="requestManualQuotePreview()"')<buyAt,'the preview stays above the buy button');
assert.equal(trView.split('data-csp-click="fetchStatement()"').length-1,1,'the statement load control appears once');
assert.equal(trView.split('data-csp-click="pageStatement(-1)"').length-1,1,'Newer appears once');
assert.equal(trView.split('data-csp-click="pageStatement(1)"').length-1,1,'Older appears once');
assert.ok(trView.indexOf('id="accountStatement"')>0,'the statement readout stays');
assert.ok(trView.indexOf('Load pages with')>0,'the collapsed panel says where those controls are');

// Digit Analysis draws the observed frequency once: the second chart of the same
// numbers was removed, and its percentages live in the legend beside the first.
const digitsStart=html.indexOf('id="view-digits"');
const digitsView=html.slice(digitsStart,html.indexOf('<section class="view',digitsStart+10));
assert.equal(digitsView.includes('id="distChart"'),false,'the duplicate distribution chart is gone');
assert.equal(src.includes('distChart'),false,'no renderer still targets the removed chart');
assert.ok(digitsView.includes('id="digitFreqChart"'),'the frequency chart stays');
assert.ok(digitsView.includes('id="digitLegend"'),'the per-digit percentages stay beside it');
assert.ok(digitsView.includes('id="dcircles"'),'the circle-size view stays');

// Every risk disclosure names its subject: a screen reader listing a page's
// disclosures must never show two identical entries, or the bare label.
assert.equal(html.includes('<summary>Rules &amp; limits</summary>'),false,'no disclosure keeps the bare label');
const sectionStarts=[...html.matchAll(/<section class="view" id="([a-z-]+)">/g)].map(match=>({view:match[1],at:match.index}));
sectionStarts.push({view:'end',at:html.length});
for(let index=0;index<sectionStarts.length-1;index++){
  const from=sectionStarts[index].at, to=sectionStarts[index+1].at;
  const names=[...html.slice(from,to).matchAll(/<summary>(Rules &amp; limits[^<]*)<\/summary>/g)].map(match=>match[1]);
  assert.equal(new Set(names).size,names.length,`${sectionStarts[index].view} repeats a disclosure name`);
  assert.ok(names.every(name=>name.startsWith('Rules &amp; limits')),`${sectionStarts[index].view} keeps the disclosure convention`);
}

// Two optional panels on Connect can offer the same three button names at once.
// Each button says which panel it belongs to, and the name itself is unchanged so
// every existing role-based lookup still resolves.
for(const [titleId,ids] of [
  ['googleIdentityPanelTitle',['googleIdentitySignin','googleIdentitySignout','googleIdentityRefresh']],
  ['sharedAccountPanelTitle',['sharedSignin','sharedSignout','sharedRefresh']]
]){
  assert.ok(html.indexOf(`<h4 id="${titleId}"`)>0,`${titleId} names its panel`);
  for(const id of ids) assert.ok(html.indexOf(`id="${id}"`)<html.indexOf(`aria-describedby="${titleId}"`,html.indexOf(`id="${id}"`)) ,`${id} is described by its panel title`);
}

// The Connect page's disclosures must be tellable apart, its retry must not wait
// on screen before anything failed, and nothing else may be called "Bot settings".
const cnAt=html.indexOf('id="view-connect"');
const cnView=html.slice(cnAt,html.indexOf('<dialog',cnAt));
for(const kind of ['trade permission','reconnect','App ID &amp; callback','local settings']){
  assert.ok(cnView.indexOf(`<summary>Rules &amp; limits — ${kind}</summary>`)>0,`the ${kind} disclosure names what it covers`);
}
assert.ok(cnView.indexOf('<h4>Settings export &amp; import</h4>')>0,'export and import are named for what they move');
assert.equal(cnView.includes('<h4>Bot settings</h4>'),false,'the live bot settings live on Auto-Trader');
assert.ok(cnView.indexOf('id="retryDiscoveryBtn" class="btn btn-outline btn-sm" data-csp-click="retryMarketDiscovery()" hidden')>0,'the retry waits until a discovery has failed');
assert.ok(src.includes("if($('retryDiscoveryBtn')) $('retryDiscoveryBtn').hidden=false;"),'the failure path reveals the retry');

// Manual Trade's order rule names the path this session uses, so it cannot claim
// browser-direct buying while a verified terminal routes every order.
const mtoAt=html.indexOf('id="view-trade"');
const mtoView=html.slice(mtoAt,html.indexOf('<section class="view',mtoAt+10));
assert.ok(mtoView.indexOf('id="manualOrderScope"')>0,'the order rule is addressable');
assert.ok(mtoView.indexOf('The static app sends proposal and purchase requests directly from this browser')>0,'the static default is browser-direct');
assert.ok(src.indexOf('function renderManualOrderScope(')>0,'one renderer owns the wording');
assert.ok(src.indexOf('through the server, which caps each routed order')>0,'the routed path is described with its caps');

// The Auto-Trader page must not head a panel with its own name, and its three
// disclosures must be tellable apart when a screen reader lists them.
const bsAt=html.indexOf('id="view-autotrader"');
const bsView=html.slice(bsAt,html.indexOf('<section class="view',bsAt+10));
assert.equal(bsView.includes('<h3>Auto-Trader</h3>'),false,'the BOT STATUS panel is not headed with the page name');
assert.ok(bsView.indexOf('<h3>Run state</h3>')>0,'the panel says what it shows');
assert.equal(html.includes('Connected account'),false,'no label claims an account state in every state');
assert.ok(bsView.indexOf('id="autoStatusNote"')>0&&src.includes('renderAutoStatusNote()'),'the note is rendered from state');
assert.ok(bsView.indexOf('id="autoStartSummary" class="auto-start-summary" role="group"')>0,'the labelled summary is a group, not a bare div');
const autoRules=[...bsView.matchAll(/<summary>(Rules &amp; limits[^<]*)<\/summary>/g)].map(match=>match[1]);
assert.equal(autoRules.length,3,'the Auto-Trader keeps its three disclosures');
assert.equal(new Set(autoRules).size,3,'each disclosure has its own accessible name');
assert.ok(autoRules.every(name=>name.startsWith('Rules &amp; limits')),'the disclosure convention still holds');

// Every view opens with its own name, so the page heading agrees with the
// navigation label, the tab title and the screen-reader announcement.
const viewMeta=JSON.parse(run('JSON.stringify(VIEW_META)'));
for(const [view,[title]] of Object.entries(viewMeta)){
  const at=html.indexOf(`id="view-${view}"`);
  assert.ok(at>0,`view-${view} must exist`);
  const slice=html.slice(at,html.indexOf('<section class="view',at+10));
  const heading=slice.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
  assert.ok(heading,`${view} must open with its own heading`);
  const text=heading[1].replace(/<[^>]+>/g,'').trim();
  assert.ok(text.startsWith(title),`${view} is headed "${text}" but announced as "${title}"`);
}

// A control is named by a label, a wrapping label or an aria-label. A placeholder
// is not a name: it is not announced as one and it disappears as soon as the field
// has text, and a bare select announces nothing at all.
{
 const forLabels=new Set([...html.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map(match=>match[1]));
 const wrapped=new Set();
 for(const block of html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)) for(const id of block[1].matchAll(/\sid="([^"]+)"/g)) wrapped.add(id[1]);
 const unnamed=[];
 for(const [,tag,attrs] of html.matchAll(/<(input|select|textarea)([^>]*)>/g)){
  if(/\btype="(hidden|submit|button)"/.test(attrs)) continue;
  if(/\baria-label=|\baria-labelledby=/.test(attrs)) continue;
  const id=(attrs.match(/\sid="([^"]+)"/)||[])[1];
  if(id && (forLabels.has(id)||wrapped.has(id))) continue;
  unnamed.push(id||`<${tag}>`);
 }
 assert.deepEqual(unnamed,[],`every control needs an accessible name; these have none: ${unnamed.join(', ')}`);
 assert.match(html,/<select id="symbolSelect"[^>]*aria-label="[^"]+"/,'the market selector is named, not left as a bare combobox');
}
// A sentence that says "browser time" must print the browser's clock. A UTC ISO
// stamp is for exports, whose column headers say UTC; putting one beside the
// words "browser time" is wrong by an hour in Lagos and ten in Sydney.
{
 const marked=src.split('\n').map((line,i)=>({line,i})).filter(x=>/browser time/.test(x.line));
 assert.ok(marked.length>0,'the app still says which clock it shows');
 for(const {line,i} of marked) assert.doesNotMatch(line,/toISOString/,`line ${i+1} says "browser time" and prints a UTC ISO stamp: ${line.trim().slice(0,160)}`);
 const stamps=[...src.matchAll(/function browserStamp[\s\S]{0,400}/g)];
 assert.equal(stamps.length,1,'there is one browser-time formatter');
 assert.match(stamps[0][0],/toLocaleString\(\)/,'and it renders in the browser locale');
 assert.match(stamps[0][0],/toLocaleString\(\):[^;\n]*'Time unavailable'/,'and degrades without throwing on a missing time');
 assert.match(stamps[0][0],/milliseconds===null/,'and treats a missing timestamp as missing, not as midnight 1970');
}
// The Risk panel states the limit manual account orders are checked against. It
// read "Manual orders check maximum stake %.", so the one number the sentence
// existed to give was missing, and the figure must follow the saved setting.
{
 run("S.connected=true; S.risk={dailyLoss:20,maxStakePct:18.91,maxLossStreak:5,timer:0}; renderRisk()");
 const risk=el('riskStatus').textContent;
 assert.match(risk,/maximum stake limit \(18\.9% of the last received balance\)/,'the panel names the limit it enforces: '+risk);
 run("S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0}; renderRisk()");
 assert.match(el('riskStatus').textContent,/\(5% of the last received balance\)/,'the figure follows the saved limit');
 run("S.connected=false; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0}; renderRisk()"); // The OAuth sentence under it repeated the server's daily cap unconditionally, so a
 // deployment with no cap reported "0 gross buy exposure per UTC day … 0 remaining"
 // — the day described as spent when no day limit exists (audit 150).
 const oauthRisk=extra=>JSON.stringify({currency:'USD',maxOrderStake:'1',dailyLossCap:'0',dailyUsed:'6',dailyRemaining:'0',unit:'account-currency gross stake at risk',budgetLimited:false,...extra});
 run(`S.connected=true; S.connectionMethod='oauth'; S.accountId='DEMO1'; S.oauthRisk=${oauthRisk({})}; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0}; renderRisk()`);
 assert.match(el('riskStatus').textContent,/no daily gross-buy cap on either account mode/,'an uncapped server says so: '+el('riskStatus').textContent);
 assert.doesNotMatch(el('riskStatus').textContent,/0 gross buy exposure per UTC day/,'no day total is invented');
 run(`S.oauthRisk=${oauthRisk({dailyLossCap:'10',dailyRemaining:'4',budgetLimited:true})}; renderRisk()`);
 assert.match(el('riskStatus').textContent,/USD 10 gross buy exposure per UTC day[^.]*USD 4 remaining/,'an operator-set cap is stated with its remainder');
 run("S.connected=false; S.connectionMethod=''; S.oauthRisk=null; S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:5,timer:0}; renderRisk()");
}
// A "%" standing alone in a sentence is a value that never arrived. Every other
// percentage in the interface is either a digit or an interpolation.
for(const [file,text] of [['app.js',src],['index.html',html]]){
 text.split('\n').forEach((line,index)=>{
  if(line.trim().startsWith('//')) return;
  assert.doesNotMatch(line,/\s%(?=[.,;:)])/,`${file}:${index+1} prints a percentage with no number: ${line.trim().slice(0,140)}`);
 });
}
// Startup runs once, so a throw here is a blank screen for every new user.
assert.doesNotThrow(()=>run('init()'),'the app must finish starting up without throwing');
console.log('View navigation, core/advanced grouping, current-section and title checks passed');
