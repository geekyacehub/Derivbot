'use strict';
// Test-only in-memory observations and fake socket. No broker or credentials.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'], '/app.js':['app.js','text/javascript'], '/style.css':['style.css','text/css']};

test.beforeEach(async({page})=>{
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199' && assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];
  S.connected=true;S.feed='deriv';S.isDemo=true;S.accountId='TEST_DEMO';S.currency='USD';S.balance=100;S.balanceReceivedAt=Date.now();
  S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  S.activeMarkets=['R_75'];S.selected='R_75';S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);S.risk.maxStakePct=5;
  showView('digits');
 });
});

test('barrier preview and confirmation follow the chosen observations without a purchase',async({page})=>{
 const button=page.getByRole('button',{name:'Prepare over 5 read-only quote'});
 await expect(button).toBeEnabled();await button.focus();await expect(button).toBeFocused();await page.keyboard.press('Enter');
 await expect(page.locator('#view-trade')).toHaveClass(/active/);
 await expect(page.locator('#contractType')).toHaveValue('DIGITOVER');await expect(page.locator('#barrier')).toHaveValue('5');await expect(page.locator('#duration')).toHaveValue('1');
 await expect(page.locator('#observedTradeNotice')).toContainText('20/50 (40.0%)');
 await expect(page.locator('#observedTradeCurrent')).toContainText('Latest browser-received R_75 price: 100.09');
 await expect(page.locator('#observedTradeCurrent')).toContainText('OVER 5 now: 20/50 observations (40.0%)');
 await page.evaluate(()=>receiveDerivTick({symbol:'R_75',quote:100.08,pip_size:2},S.ws));
 await expect(page.locator('#observedTradeCurrent')).toContainText('price: 100.08');
 await expect(page.locator('#observedTradeCurrent')).toContainText('OVER 5 now: 21/51 observations (41.2%)');
 let sent=await page.evaluate(()=>window.testMessages);let preview=sent.filter(x=>x.proposal).at(-1);
 expect(preview).toMatchObject({proposal:1,contract_type:'DIGITOVER',barrier:'5',duration:1,underlying_symbol:'R_75'});expect(sent.some(x=>x.buy)).toBe(false);
 await page.evaluate(req=>handleManualQuotePreviewMessage({req_id:req,proposal:{id:'preview-test',ask_price:1,payout:1.8}},S.ws),preview.req_id);
 await expect(page.locator('#manualPreviewStatus')).toContainText('No order was placed');
 await page.locator('#buyBtn').click();
 sent=await page.evaluate(()=>window.testMessages);const quote=sent.filter(x=>x.proposal).at(-1);expect(quote.req_id).not.toBe(preview.req_id);expect(sent.some(x=>x.buy)).toBe(false);
 await page.evaluate(req=>handleManualOrderMessage({req_id:req,proposal:{id:'confirm-test',ask_price:1,payout:1.8}},S.ws),quote.req_id);
 await expect(page.locator('#tradeConfirmDialog')).toBeVisible();
 await expect(page.locator('#tradeConfirmTerms')).toContainText('Quote cost: USD 1.00');
 await expect(page.locator('#tradeConfirmMarket')).toContainText('100.08');
 await expect(page.locator('#tradeConfirmCondition')).toContainText('Current observations: 21/51 (41.2%)');
 await page.evaluate(()=>receiveDerivTick({symbol:'R_75',quote:100.07,pip_size:2},S.ws));
 await expect(page.locator('#tradeConfirmMarket')).toContainText('100.07');
 await expect(page.locator('#tradeConfirmCondition')).toContainText('Current observations: 22/52 (42.3%)');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(page.locator('#tradeConfirmDialog')).toBeHidden();expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
});

test('barrier shortcuts are disabled for stale and insufficient observations',async({page})=>{
 const button=page.getByRole('button',{name:'Prepare under 4 read-only quote'});await expect(button).toBeEnabled();
 await page.evaluate(()=>{S.tickTimes.R_75=Date.now()-11000;renderDigits();});await expect(button).toBeDisabled();
 await page.evaluate(()=>{S.tickTimes.R_75=Date.now();S.ticks.R_75.length=49;renderDigits();});await expect(button).toBeDisabled();
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('tick refresh preserves focus and an in-progress barrier click',async({page})=>{
 const button=page.getByRole('button',{name:'Prepare over 5 read-only quote'});
 await button.focus();await expect(button).toBeFocused();
 await page.evaluate(()=>{window.savedBarrierButton=document.activeElement;S.ticks.R_75.push(100.08);S.tickTimes.R_75=Date.now();renderDigits();});
 expect(await page.evaluate(()=>window.savedBarrierButton===document.activeElement)).toBe(true);
 await expect(button).toContainText('21');await expect(button).toContainText('41.2%');
 const count=button.locator('[data-count]');await count.scrollIntoViewIfNeeded();const box=await count.boundingBox();expect(box).not.toBeNull();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await page.evaluate(()=>{S.ticks.R_75.push(100.09);S.tickTimes.R_75=Date.now();renderDigits();});
 expect(await page.evaluate(()=>window.savedBarrierButton===document.activeElement)).toBe(true);
 await page.mouse.up();
 await expect(page.locator('#view-trade')).toHaveClass(/active/);await expect(page.locator('#observedTradeNotice')).toContainText('22/52 (42.3%)');
 const sent=await page.evaluate(()=>window.testMessages);expect(sent.filter(x=>x.proposal)).toHaveLength(1);expect(sent.some(x=>x.buy)).toBe(false);
});

test('visual auto scanner shows observed movement and excludes stale data without trading',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{
  S.tickRequests={123:'R_75'};S.ticks.R_75=[100,101,101,100];S.tickTimes.R_75=Date.now();
  renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');
 });
 await expect(page.locator('#autoScanRings')).toContainText('33.3%');
 await expect(page.locator('#autoScanSample')).toContainText('4 / 50 ticks · 3 observed moves');
 await expect(page.locator('#autoScanSymbol')).toHaveText('R_75');
 await page.locator('#autoScanDetails > summary').click();
 await expect(page.locator('#autoScanCoverage')).toHaveText('1 / 1');
 await expect(page.locator('#autoScanMarkets')).toContainText('Volatility 75');
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
 expect(overflow).toBe(false);
 await page.evaluate(()=>{S.tickTimes.R_75=Date.now()-11000;renderAutoVisualScanner()});
 await expect(page.locator('#autoScanCoverage')).toHaveText('0 / 1');
 await expect(page.locator('#autoScanMarkets')).toContainText('WAITING / STALE');
 await expect(page.locator('#autoScanRings')).not.toContainText('33.3%');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});


test('auto trader settings and safeguards remain accessible in redesigned mobile view',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader')});
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');
 await expect(page.locator('#autoRunStatus')).toBeVisible();await expect(page.locator('#autoStartStatus')).toBeVisible();
 await expect(page.locator('#autoStartBtn')).toBeVisible();
 await expect(page.locator('#autoSettingsPanel')).not.toHaveAttribute('open','');
 await page.locator('#autoSettingsPanel > summary').click();
 await expect(page.locator('#autoStake')).toBeVisible();await expect(page.locator('#autoGuard')).toBeChecked();
 await page.locator('#autoSettingsPanel > summary').click();
 await expect(page.locator('#autoStake')).toBeHidden();
 await expect(page.locator('#autoStartBtn')).toBeVisible();
 await page.locator('#autoScanDetails > summary').click();
 await expect(page.locator('#autoScanMarkets')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth)).toBe(false);
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('multi-market demo scan is opt-in and discloses its frozen markets before starting',async({page})=>{
 await page.evaluate(()=>{
  S.tickRequests={123:'R_75'};S.activeMarkets=['R_75'];S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();
  renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='over_under';showView('autotrader');
 });
 await page.locator('#autoSettingsPanel > summary').click();
 await expect(page.locator('#autoScanTrade')).toBeChecked();
 let prompt='';page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.dismiss()});
 await page.locator('#autoStartBtn').click();
 expect(prompt).toContain('approved subscribed markets: R_75');expect(prompt).toContain('not a forecast');
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('movement rings count correlated ticks and selected-market freshness accurately',async({page})=>{
 await page.evaluate(()=>{
  S.activeMarkets=['R_75','R_50'];S.tickRequests={123:'R_75',124:'R_50'};S.tickSubscriptions=new Map();
  S.ticks.R_75=[];S.ticks.R_50=[];S.candles.R_75=[];S.candles.R_50=[];S.tickCounts.R_75=0;S.tickCounts.R_50=0;
  delete S.tickEpochs.R_75;delete S.tickEpochs.R_50;delete S.tickTimes.R_75;delete S.tickTimes.R_50;
  renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');
  [100,101,102,103,104,103,102,101,100,99,98,97,96].forEach((quote,i)=>handleTickMessage({req_id:123,tick:{symbol:'R_75',quote,pip_size:2,epoch:100+i}},S.ws));
  handleTickMessage({req_id:124,tick:{symbol:'R_50',quote:100,pip_size:2,epoch:200}},S.ws);
  renderAutoVisualScanner();
 });
 const rings=page.locator('#autoScanRings .scan-ring');
 await expect(rings.nth(0)).toContainText('33.3%');await expect(rings.nth(0)).toContainText('4 moves');
 await expect(rings.nth(1)).toContainText('0.0%');await expect(rings.nth(2)).toContainText('66.7%');await expect(rings.nth(2)).toContainText('8 moves');
 await expect(page.locator('#autoScanSample')).toContainText('13 / 50 ticks · 12 observed moves');
 await page.evaluate(()=>{S.tickTimes.R_75=Date.now()-11000;renderAutoVisualScanner()});
 await expect(page.locator('#autoScanFeed')).toHaveText('WAITING FOR DATA');await expect(rings.nth(2)).toContainText('No fresh data');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('Auto-Trader shows real digit counts and loads a newly selected market without trading',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{
  S.activeMarkets=['R_75','R_50'];S.tickRequests={123:'R_75'};S.tickTimes.R_75=Date.now();S.precisionKnown.R_75=2;
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);
  renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='over_under';showView('autotrader');
 });
 await expect(page.locator('#autoDigitSample')).toContainText('50 observed ticks');
 await expect(page.locator('#autoDigitChart [aria-label="Digit 0: 5 of 50"]')).toHaveCount(1);
 await expect(page.locator('#autoDecisionPreview')).toContainText('Over 0 · observed score 90.0%');
 await page.locator('#autoSymbol').selectOption('R_50');
 await expect(page.locator('#autoDigitSample')).toHaveText('No fresh verified digit data');
 const sent=await page.evaluate(()=>window.testMessages);
 expect(sent.filter(x=>x.ticks==='R_50')).toHaveLength(1);expect(sent.some(x=>x.proposal||x.buy)).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth)).toBe(false);
});

test('demo scanner shows only actual checks and does not invent a trade',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{
  S.activeMarkets=['R_75','R_50'];S.tickRequests={123:'R_75',124:'R_50'};
  S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();
  for(const sym of ['R_75','R_50']){symByCode(sym).pip=2;S.precisionKnown[sym]=2;S.tickTimes[sym]=Date.now();S.tickEpochs[sym]=Math.floor(Date.now()/1000);S.tickEpochPresent[sym]=true;S.tickCounts[sym]=50;S.ticks[sym]=Array.from({length:50},(_,i)=>100+(i%10)/100)}
  renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='over_under';showView('autotrader');
 });
 await page.locator('#autoSettingsPanel > summary').click();await page.locator('#autoScanTrade').check();await page.locator('#autoConf').fill('100');
 page.once('dialog',dialog=>dialog.accept());await page.locator('#autoStartBtn').click();
 await expect(page.locator('#autoScanEvaluated')).toContainText('0/2 approved markets');
 await page.evaluate(()=>{autoTick();renderAutoVisualScanner()});
 await expect(page.locator('#autoScanEvaluated')).toContainText('2/2 approved markets · 0 met');
 await expect(page.locator('#autoScanMarkets')).toContainText('Over 0 · 90.0%');
 await expect(page.locator('#autoScanMarkets')).toContainText('BELOW FILTER');
 await expect(page.locator('#autoStartBtn')).toHaveText('■ STOP AUTO-TRADER');
 await page.locator('#autoStartBtn').click();
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');
 await expect(page.locator('#autoStartBtn')).toHaveText('▶ START AUTO-TRADER');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('demo bot defaults to requested USD floors and keeps looking after a small quote without a buy',async({page})=>{
 await page.evaluate(()=>{
  S.tickRequests={123:'R_75'};S.activeMarkets=['R_75'];S.tickCounts.R_75=50;S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;
  S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();
  document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='over_under';showView('autotrader');
 });
 await page.locator('#autoSettingsPanel > summary').click();
 await expect(page.locator('#autoStake')).toHaveValue('1');await expect(page.locator('#autoMinProfit')).toHaveValue('0.50');
 await page.locator('#autoScanTrade').uncheck();
 page.once('dialog',dialog=>dialog.accept());await page.locator('#autoStartBtn').click();
 await page.evaluate(()=>autoTick());
 const sent=await page.evaluate(()=>window.testMessages);const proposal=sent.find(x=>x.proposal);expect(proposal.amount).toBe(1);
 // A payout under the minimum does not end the pass on the spot: other
 // barriers of the same contract type are quoted next, and none of those low
 // payouts may be bought.
 for(let i=0;i<10;i++){
  const pending=await page.evaluate(()=>S.manualOrder&&S.manualOrder.phase==='proposal'?S.manualOrder.req:null);
  if(pending===null) break;
  await page.evaluate(req=>handleManualOrderMessage({req_id:req,proposal:{id:'fake-small-'+req,ask_price:1,payout:1.02}},S.ws),pending);
 }
 const asked=(await page.evaluate(()=>window.testMessages)).filter(x=>x.proposal).length;
 expect(asked).toBeGreaterThan(1);
 await expect(page.locator('#autoBadge')).toHaveText('DEMO ACCOUNT RUNNING');
 await expect(page.locator('#autoRunStatus')).toContainText('below your minimum');
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Strategy checks'}).locator('strong')).toHaveText('1');
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Quote requests'}).locator('strong')).toHaveText(String(asked));
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Below minimum'}).locator('strong')).toHaveText(String(asked));
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Met profit minimum'}).locator('strong')).toHaveText('0');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
});


test('Unified Strategy Bot is the visible default and discloses fixed subscribed markets',async({page})=>{
 await page.evaluate(()=>{S.tickRequests={123:'R_75',124:'R_50'};S.activeMarkets=['R_75','R_50'];S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');});
 await expect(page.locator('#autoStrategy')).toHaveValue('unified');
 expect(await page.locator('#autoStrategy option:not([hidden])').count()).toBe(1);
 await page.locator('#autoSettingsPanel > summary').click();await expect(page.locator('#autoScanTrade')).toBeChecked();
 let prompt='';page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.dismiss()});await page.locator('#autoStartBtn').click();
 expect(prompt).toContain('Unified Strategy Bot');expect(prompt).toContain('approved subscribed markets:');expect(prompt).toContain('Custom signal blocks: none');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('selected market contract check is read-only and displays broker response',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader')});
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();
 await expect(page.locator('#autoAvailabilityLast')).toBeHidden();
 await page.getByRole('button',{name:'Check selected market',exact:true}).click();
 const request=(await page.evaluate(()=>window.testMessages)).find(x=>x.contracts_for==='R_75');expect(request).toBeTruthy();
 await page.evaluate(req=>handleContractAvailability({req_id:req,echo_req:{contracts_for:'R_75',req_id:req},contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'tick',min_contract_duration:'1t',max_contract_duration:'10t'}]}},S.ws),request.req_id);
 await expect(page.locator('#autoAvailabilityStatus')).toContainText('PUT: 1t–10t');
 await expect(page.locator('#autoAvailabilityStatus')).toContainText('Snapshot only');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('failed demo quote offers a read-only check of the rejected market',async({page})=>{
 await page.evaluate(()=>{
  S.activeMarkets=['R_75','R_50'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_50';showView('autotrader');
  S.manualOrder={kind:'auto',phase:'proposal',req:555,symbol:'R_75',accountId:S.accountId,currency:'USD',type:'PUT',dur:5,stake:1};
  handleManualOrderMessage({req_id:555,error:{code:'InvalidContractProposal'}},S.ws);
 });
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();
 await expect(page.locator('#autoAvailabilityLastInfo')).toContainText('PUT R_75 · 5 ticks');
 await page.getByRole('button',{name:'Check last rejected market'}).click();
 const sent=await page.evaluate(()=>window.testMessages);expect(sent.find(x=>x.contracts_for)).toMatchObject({contracts_for:'R_75'});
 expect(sent.some(x=>x.proposal||x.buy)).toBe(false);await expect(page.locator('#autoSymbol')).toHaveValue('R_50');
 const req=sent.find(x=>x.contracts_for).req_id;
 await page.evaluate(id=>handleContractAvailability({req_id:id,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'tick',min_contract_duration:'6t',max_contract_duration:'10t'}]}},S.ws),req);
 await expect(page.locator('#autoAvailabilityStatus')).toContainText('PUT at 5 ticks is outside the reported tick ranges');
});

test('recheck of a rejected demo quote is explicitly read-only',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');S.manualOrder={kind:'auto',phase:'proposal',req:555,symbol:'R_75',accountId:S.accountId,currency:'USD',type:'PUT',dur:5,stake:1};handleManualOrderMessage({req_id:555,error:{code:'InvalidContractProposal'}},S.ws)});
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();
 await page.getByRole('button',{name:'Recheck rejected quote (no buy)'}).click();
 const sent=await page.evaluate(()=>window.testMessages);const probe=sent.find(x=>x.proposal);expect(probe).toMatchObject({contract_type:'PUT',duration:5,underlying_symbol:'R_75',amount:1});
 await page.evaluate(req=>handleRejectedQuoteProbe({req_id:req,proposal:{id:'mock',ask_price:1,payout:1.75}},S.ws),probe.req_id);
 await expect(page.locator('#autoRejectedQuoteStatus')).toContainText('approximate profit if won USD 0.75');await expect(page.locator('#autoRejectedQuoteStatus')).toContainText('no purchase sent');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
});

test('selected market read-only five tick probe requires no bot start or buy',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['BOOM1000'];renderMarketSelectors();document.getElementById('autoSymbol').value='BOOM1000';showView('autotrader')});
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();
 await page.getByRole('button',{name:'Check selected market quote (no buy)'}).click();
 const request=(await page.evaluate(()=>window.testMessages)).find(x=>x.proposal);expect(request).toMatchObject({contract_type:'PUT',duration:5,amount:1,underlying_symbol:'BOOM1000'});
 await page.evaluate(req=>handleRejectedQuoteProbe({req_id:req,error:{code:'TradingDurationNotAllowed',message:'must-not-show'}},S.ws),request.req_id);
 await expect(page.locator('#autoRejectedQuoteStatus')).toContainText('TradingDurationNotAllowed');await expect(page.locator('#autoRejectedQuoteStatus')).not.toContainText('must-not-show');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);await expect(page.locator('#autoBadge')).toHaveText('STOPPED');
});

test('duration rejection is remembered without restarting or buying',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');
  Object.assign(S.auto,{running:true,mode:'account',sessionId:'session-1',accountId:S.accountId,currency:S.currency,confirmedWs:S.ws});
  S.manualOrder={kind:'auto',phase:'proposal',req:555,symbol:'R_75',accountId:S.accountId,currency:'USD',type:'DIGITUNDER',barrier:8,dur:5,stake:1,botSessionId:'session-1'};
  handleManualOrderMessage({req_id:555,error:{code:'TradingDurationNotAllowed'}},S.ws);
 });
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();
 // The panel names the excluded contract in the same terms shape as the log, with
 // the reason attached, so this exact line is what the user reads.
 await expect(page.locator('#autoDurationBlocks')).toContainText('1 exact contract skipped on this connection: R_75 DIGITUNDER barrier 8 · 5 ticks (rejected).');
 await expect(page.locator('#autoRunStatus')).toContainText('exact contract will be skipped');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('auto trader reflects the connected sidebar account without duplicate switches',async({page})=>{
 await page.evaluate(()=>{showView('autotrader');S.connected=true;S.isDemo=true;updateConnUI()});
 await expect(page.locator('#autoAccountMode')).toHaveText('DEMO ACCOUNT');
 await expect(page.getByRole('button',{name:'Switch to real'})).toHaveCount(0);
 await page.evaluate(()=>{S.isDemo=false;verifiedRealConnection={ws:S.ws,accountId:S.accountId,currency:S.currency};updateConnUI()});
 await expect(page.locator('#autoAccountMode')).toHaveText('REAL ACCOUNT');
 await page.evaluate(()=>{S.connected=false;updateConnUI()});
 await expect(page.locator('#autoAccountMode')).toHaveText('DISCONNECTED');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
});

test('unified bot checks duration offerings before requesting a demo quote',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];S.tickRequests={123:'R_75'};S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;S.tickCounts.R_75=50;S.ticks.R_75=Array.from({length:50},(_,i)=>100+(50-i)/100);S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='unified';document.getElementById('autoScanTrade').checked=false;autoDecision=()=>({type:'PUT',barrier:0,win:80,reason:'mock'});showView('autotrader')});
 page.once('dialog',dialog=>dialog.accept());await page.locator('#autoStartBtn').click();await page.evaluate(()=>autoTick());
 let sent=await page.evaluate(()=>window.testMessages);const check=sent.find(x=>x.contracts_for==='R_75');expect(check).toBeTruthy();expect(sent.some(x=>x.proposal||x.buy)).toBe(false);
 await page.evaluate(req=>handleAutoOfferingsMessage({req_id:req,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'tick',min_contract_duration:'10t',max_contract_duration:'20t'}]}},S.ws),check.req_id);
 await expect(page.locator('#autoRunStatus')).toContainText('outside the currently reported tick ranges');await expect(page.locator('#autoLog')).toContainText('R_75 PUT · 5 ticks');sent=await page.evaluate(()=>window.testMessages);expect(sent.some(x=>x.proposal||x.buy)).toBe(false);
});

test('unclear duration requests a quote without immediately buying',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];S.tickRequests={123:'R_75'};S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;S.tickCounts.R_75=50;S.ticks.R_75=Array.from({length:50},(_,i)=>100+(50-i)/100);S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='unified';document.getElementById('autoScanTrade').checked=false;autoDecision=()=>({type:'PUT',barrier:0,win:80});showView('autotrader')});
 page.once('dialog',dialog=>dialog.accept());await page.locator('#autoStartBtn').click();await page.evaluate(()=>autoTick());
 const check=(await page.evaluate(()=>window.testMessages)).find(x=>x.contracts_for==='R_75');expect(check).toBeTruthy();
 await page.evaluate(req=>handleAutoOfferingsMessage({req_id:req,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'PUT',expiry_type:'tick',min_contract_duration:'1',max_contract_duration:'10'}]}},S.ws),check.req_id);
 await expect(page.locator('#autoBadge')).toHaveText('DEMO ACCOUNT RUNNING');
 const messages=await page.evaluate(()=>window.testMessages);expect(messages.some(x=>x.proposal)).toBe(true);expect(messages.some(x=>x.buy)).toBe(false);
});

test('broker rejection details remain visible while the bot scans',async({page})=>{
 await page.evaluate(()=>{showView('autotrader');Object.assign(S.auto,{running:true,mode:'account',sessionId:'session-1',accountId:S.accountId,currency:S.currency,confirmedWs:S.ws});S.manualOrder={kind:'auto',phase:'proposal',req:555,symbol:'R_75',accountId:S.accountId,currency:S.currency,type:'DIGITUNDER',barrier:8,dur:5,stake:1,botSessionId:'session-1',requireCompleteEcho:true};const echo={proposal:1,req_id:555,amount:1,basis:'stake',contract_type:'DIGITUNDER',currency:'USD',duration:5,duration_unit:'t',underlying_symbol:'R_75',barrier:'8'};handleManualOrderMessage({req_id:555,echo_req:echo,error:{code:'TradingDurationNotAllowed',message:'secret-value'}},S.ws);autoLog('Scanning other markets.');});
 const panel=page.locator('#autoBrokerEvents');await expect(panel).toBeVisible();await expect(panel).toContainText('TradingDurationNotAllowed');await expect(panel).toContainText('R_75 DIGITUNDER 8');await expect(panel).toContainText('No purchase sent');await expect(panel).not.toContainText('secret-value');
 await panel.getByRole('button',{name:'Clear list'}).click();await expect(panel).toBeHidden();expect(await page.evaluate(()=>rejectedDemoDurations.length)).toBe(1);expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
});

test('rejected contract duration can be checked without buying',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');S.manualOrder={kind:'auto',phase:'proposal',req:555,symbol:'R_75',accountId:S.accountId,currency:'USD',type:'PUT',dur:5,stake:1};handleManualOrderMessage({req_id:555,error:{code:'TradingDurationNotAllowed'}},S.ws)});
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();await page.locator('#autoProbeDuration').selectOption('1');
 await page.getByRole('button',{name:'Recheck rejected quote (no buy)'}).click();
 const probe=(await page.evaluate(()=>window.testMessages)).find(x=>x.proposal);expect(probe).toMatchObject({contract_type:'PUT',duration:1,duration_unit:'t',underlying_symbol:'R_75'});
 await page.evaluate(req=>handleRejectedQuoteProbe({req_id:req,error:{code:'TradingDurationNotAllowed'}},S.ws),probe.req_id);
 await expect(page.locator('#autoRejectedQuoteStatus')).toContainText('1 ticks');await expect(page.locator('#autoRejectedQuoteStatus')).toContainText('No purchase sent');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
});

test('last rejected market check reports broker time ranges without buying',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');S.manualOrder={kind:'auto',phase:'proposal',req:555,symbol:'R_75',accountId:S.accountId,currency:'USD',type:'CALL',dur:5,stake:1};handleManualOrderMessage({req_id:555,error:{code:'TradingDurationNotAllowed'}},S.ws)});
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();await page.getByRole('button',{name:'Check last rejected market'}).click();
 const check=(await page.evaluate(()=>window.testMessages)).find(x=>x.contracts_for==='R_75');expect(check).toBeTruthy();
 await page.evaluate(req=>handleContractAvailability({req_id:req,contracts_for:{available:[{underlying_symbol:'R_75',contract_type:'CALL',expiry_type:'intraday',min_contract_duration:'1m',max_contract_duration:'1d'}]}},S.ws),check.req_id);
 await expect(page.locator('#autoAvailabilityStatus')).toContainText('CALL reported ranges: intraday: 1m–1d');await expect(page.locator('#autoAvailabilityStatus')).toContainText('do not infer tick support');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('unified bot shows why a single market is waiting without placing an order',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];S.tickRequests={123:'R_75'};S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;S.tickCounts.R_75=50;S.ticks.R_75=Array(50).fill(100.01);S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='unified';document.getElementById('autoConf').value='70';document.getElementById('autoScanTrade').checked=false;const original=autoDecision;autoDecision=(sym,strategy,ticks,blocks)=>strategy==='unified'?original(sym,strategy,ticks,blocks):strategy==='rsi'?{type:'CALL',win:60}:null;showView('autotrader')});
 page.once('dialog',dialog=>dialog.accept());await page.locator('#autoStartBtn').click();await page.evaluate(()=>autoTick());
 await expect(page.locator('#autoRunStatus')).toContainText('at least 2 distinct groups');await expect(page.locator('#autoRunStatus')).toContainText('below the 70% score filter');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('feed interruption remains stopped and provides persistent timing details',async({page})=>{
 await page.evaluate(()=>{showView('autotrader');Object.assign(S.auto,{running:true,mode:'account',sessionId:'test-session',accountId:S.accountId,currency:S.currency,symbol:'R_75',scanTrade:false});S.tickTimes.R_75=Date.now()-12000;handleTickFeedGap('R_75',100,112)});
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');await expect(page.locator('#autoFeedIncident')).toBeVisible();
 await expect(page.locator('#autoFeedIncidentText')).toContainText('R_75');await expect(page.locator('#autoFeedIncidentText')).toContainText('Broker timestamp difference: 12 seconds');await expect(page.locator('#autoFeedIncidentText')).toContainText('cause is unknown');
 await page.evaluate(()=>autoLog('Later activity'));await expect(page.locator('#autoFeedIncident')).toBeVisible();
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('unified agreement ignores unrelated lone signals and discloses same-family conflicts',async({page})=>{
 await page.evaluate(()=>showView('autotrader'));
 await expect(page.locator('#view-autotrader')).toContainText('Conflicts within a contract family wait');
 const result=await page.evaluate(()=>{const signals={rise_fall:{type:'CALL',win:80},rsi:{type:'CALL',win:75},over_under:{type:'DIGITOVER',barrier:1,win:90}};const evaluate=(_s,key)=>signals[key]||null;const first=unifiedStrategyDecision('R_75',Array(50).fill(100),70,evaluate);signals.bb_squeeze={type:'PUT',win:80};const opposed=unifiedStrategyDecision('R_75',Array(50).fill(100),70,evaluate);return {first:first?.type,opposed};});
 expect(result.first).toBe('CALL');expect(result.opposed).toBeNull();expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});

test('unified session discloses conditional method before confirmation',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];S.tickRequests={123:'R_75'};renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='unified';showView('autotrader')});
 await expect(page.locator('#view-autotrader')).toContainText('not independent evidence or a forecast');
 page.once('dialog',async dialog=>{expect(dialog.message()).toContain('overlapping observations from the same feed');await dialog.dismiss()});
 await page.locator('#autoStartBtn').click();await expect(page.locator('#autoBadge')).toHaveText('STOPPED');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('internal same-family dissent blocks a unified agreement',async({page})=>{
 await page.evaluate(()=>showView('autotrader'));
 const result=await page.evaluate(()=>{
  const signals={rise_fall:{type:'CALL',win:80},step:{type:'PUT',win:80},rsi:{type:'CALL',win:80},bb_squeeze:{type:'CALL',win:80}};
  const evaluate=(_s,key)=>signals[key]||null;
  const contested=unifiedStrategyDecision('R_75',Array(50).fill(100),70,evaluate);
  delete signals.step;const agreed=unifiedStrategyDecision('R_75',Array(50).fill(100),70,evaluate);
  return {contested,agreed:agreed?.type};
 });
 expect(result.contested).toBeNull();expect(result.agreed).toBe('CALL');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('unified page discloses correlated movement-conditioned observations',async({page})=>{
 await page.evaluate(()=>{renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='unified';showView('autotrader')});
 await expect(page.locator('#view-autotrader')).toContainText('Digit- and movement-conditioned methods');
 let prompt='';page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.dismiss()});await page.locator('#autoStartBtn').click();
 expect(prompt).toContain('samples conditioned on the last price movement');expect(prompt).toContain('not independent evidence or a forecast');
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('built site loads content-versioned script and stylesheet',async({page})=>{
 require('node:child_process').execFileSync('bash',['scripts/build-site.sh'],{cwd:root});
 const requested=[];
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());requested.push(url);
  const file=url.pathname==='/'?'index.html':url.pathname==='/app.js'?'app.js':url.pathname==='/style.css'?'style.css':null;
  if(!file)return route.abort();
  await route.fulfill({status:200,contentType:file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':'text/css',body:fs.readFileSync(path.join(root,'dist',file))});
 });
 await page.goto('http://127.0.0.1:43199/');
 expect(requested.find(x=>x.pathname==='/app.js')?.searchParams.get('v')).toMatch(/^[a-f0-9]{16}$/);
 expect(requested.find(x=>x.pathname==='/style.css')?.searchParams.get('v')).toMatch(/^[a-f0-9]{16}$/);
 expect(await page.evaluate(()=>typeof movementConditionalFifthTickSignal)).toBe('function');
});

test('nine-cent minimum is opt-in for demo and retains explicit risk confirmation',async({page})=>{
 await page.evaluate(()=>{
  S.tickRequests={123:'R_75'};S.activeMarkets=['R_75'];S.ticks.R_75=Array(100).fill(100.09);S.tickCounts.R_75=100;S.tickTimes.R_75=Date.now();S.tickEpochs.R_75=Math.floor(Date.now()/1000);S.tickEpochPresent.R_75=true;S.balanceReceivedAt=Date.now();
  S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';document.getElementById('autoStrategy').value='over_under';showView('autotrader');
 });
 await page.locator('#autoSettingsPanel > summary').click();await expect(page.locator('#autoMinProfit')).toHaveValue('0.50');await page.locator('#autoMinProfit').fill('0.09');await page.locator('#autoScanTrade').uncheck();
 let prompt='';page.once('dialog',async dialog=>{prompt=dialog.message();await dialog.accept()});await page.locator('#autoStartBtn').click();
 expect(prompt).toContain('Reduced DEMO profit minimum');expect(prompt).toContain('12 wins');
 await page.evaluate(()=>autoTick());const proposal=(await page.evaluate(()=>window.testMessages)).find(x=>x.proposal);expect(proposal.amount).toBe(1);
 await page.evaluate(req=>handleManualOrderMessage({req_id:req,proposal:{id:'fake-demo-nine',ask_price:1,payout:1.09}},S.ws),proposal.req_id);
 await expect.poll(()=>page.evaluate(()=>window.testMessages.filter(x=>x.buy).length)).toBe(1);
});

test('nine-cent demo setting is refused for verified real account automation',async({page})=>{
 await page.evaluate(()=>{
  S.isDemo=false;verifiedRealConnection={ws:S.ws,accountId:S.accountId,currency:S.currency};S.tickRequests={123:'R_75'};S.activeMarkets=['R_75'];S.risk={dailyLoss:20,maxStakePct:5,maxLossStreak:3,timer:0};applyRiskSettingsToForm(S.risk);saveRisk();renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader');
 });
 await page.locator('#autoSettingsPanel > summary').click();await page.locator('#autoMinProfit').fill('0.09');await page.locator('#autoStartBtn').click();
 await expect(page.locator('#autoBadge')).toHaveText('STOPPED');await expect(page.locator('#autoRunStatus')).toContainText('at least USD 0.50');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.proposal||x.buy)).toBe(false);
});

test('demo quote comparison sends eight sequential no-buy requests and reports quote economics',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{S.activeMarkets=['R_75'];renderMarketSelectors();document.getElementById('autoSymbol').value='R_75';showView('autotrader')});
 await page.locator('summary').filter({hasText:'Check market contracts'}).click();
 await page.getByRole('button',{name:'Compare quotes (no buy)'}).click();
 for(let i=0;i<8;i++){
  const messages=await page.evaluate(()=>window.testMessages.filter(x=>x.proposal));expect(messages).toHaveLength(i+1);const q=messages[i];expect(q).toMatchObject({amount:1,duration:5,underlying_symbol:'R_75'});
  await page.evaluate(q=>handleReadOnlyQuoteComparison({req_id:q.req_id,echo_req:q,proposal:{id:'mock-id',ask_price:1,payout:1.9}},S.ws),q);
 }
 await expect(page.locator('#autoCompareStatus')).toContainText('Comparison complete for R_75');
 await expect(page.locator('#autoCompareRows')).toContainText('break-even 52.63%');
 await expect(page.locator('#autoCompareRows')).toContainText('DIGITMATCH 5');
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy)).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth)).toBe(false);
});

test('aging account balance is refreshed read-only without changing bot settings',async({page})=>{
 await page.evaluate(()=>{S.balanceReceivedAt=Date.now()-26000;S.balanceSeen=new Set();S.balanceRequest=null;refreshStaleBalanceAutomatically()});
 const q=await page.evaluate(()=>window.testMessages.find(x=>x.balance===1&&!x.subscribe));expect(q).toBeTruthy();
 await page.evaluate(q=>handleBalanceMessage({req_id:q.req_id,balance:{balance:100,currency:'USD',loginid:'TEST_DEMO'}},S.ws),q);
 await expect(page.locator('#connBalance')).toContainText('recently received');
 expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
});

test('stopped scanner distinguishes live observations from active strategy checks',async({page})=>{
 await page.evaluate(()=>{S.auto.running=false;showView('autotrader');renderAutoVisualScanner()});
 await page.locator('#autoScanDetails > summary').click();
 await expect(page.locator('#autoScanEvaluated')).toContainText('Bot stopped');
 await expect(page.locator('#autoScanEvaluated')).toContainText('not strategy checks');
 await page.locator('#autoSettingsPanel > summary').click();
 await expect(page.locator('#autoSettingsPanel')).toContainText('Starting a new session resets session counters, not past losses');
});

test('unified scanner discloses wider low-Differs pause without changing profit minimum',async({page})=>{
 await page.evaluate(()=>showView('autotrader'));
 await expect(page.locator('#autoMinProfit')).toHaveValue('0.50');
 // The sampling mechanics are one click away from the strategy selectors, so the
 // wider low-Differs pause must still be explained once that disclosure is open.
 const mechanics=page.locator('#view-autotrader .auto-selectors details.panel-fold');
 expect(await mechanics.evaluate(node=>node.open)).toBe(false);
 await mechanics.locator('summary').click();
 await expect(mechanics.locator('p.scan-caption')).toBeVisible();
 await expect(mechanics.locator('p.scan-caption')).toContainText('Below-minimum Differs quotes pause');
 expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
});

test('scan activity distinguishes offerings checks from quote requests',async({page})=>{
 await page.evaluate(()=>{S.auto={...S.auto,running:false,mode:'account',sessionId:'test-session',scanMetrics:{...newDemoScanMetrics(),evaluations:3207,offerings:1,unavailable:1}};showView('autotrader');renderDemoScanMetrics()});
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Strategy checks'}).locator('strong')).toHaveText('3,207');
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Contract checks'}).locator('strong')).toHaveText('1');
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Contract unavailable'}).locator('strong')).toHaveText('1');
 await expect(page.locator('#autoScanMetrics > div').filter({hasText:'Quote requests'}).locator('strong')).toHaveText('0');
 expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
});

test('session results download current and local bot history without a buy',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{S.auto={...S.auto,mode:'account',accountId:'TEST_DEMO',currency:'USD',confirmedReal:false,sessionId:'current'};S.accountContracts=[{id:'901',accountId:'TEST_DEMO',botSessionId:'current',symbol:'R_75',type:'DIGITEVEN',currency:'USD',stake:1,status:'SETTLED',profit:0.95,createdAt:1000},{id:'902',accountId:'TEST_DEMO',botSessionId:'older',symbol:'R_75',type:'PUT',currency:'USD',stake:1,status:'OPEN',createdAt:2000}];showView('autotrader')});
 await page.locator('summary').filter({hasText:'Session results'}).click();
 const current=page.waitForEvent('download');await page.getByRole('button',{name:'Download this session CSV'}).click();const a=await current;expect(a.suggestedFilename()).toBe('derivbot-current-auto-session.csv');const currentCsv=fs.readFileSync(await a.path(),'utf8');expect(currentCsv).toContain('901');expect(currentCsv).not.toContain('902');
 const all=page.waitForEvent('download');await page.getByRole('button',{name:'Download local history CSV'}).click();const b=await all;expect(b.suggestedFilename()).toBe('derivbot-local-auto-history.csv');const allCsv=fs.readFileSync(await b.path(),'utf8');expect(allCsv).toContain('901');expect(allCsv).toContain('902');expect(allCsv).not.toContain('TEST_DEMO');
 expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth)).toBe(false);
});

test('auto trader shows ten dollar profit target and two-loss stop with cash safeguard',async({page})=>{
 await page.evaluate(()=>showView('autotrader'));await page.locator('#autoSettingsPanel > summary').click();
 await expect(page.locator('#autoTP')).toHaveValue('10.00');await expect(page.locator('#autoSL')).toHaveValue('2.00');
 await expect(page.locator('#autoSettingsPanel')).toContainText('stops after 2 consecutive settled losses');
 expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
});

test('scanner explains actual unified no-signal checks for each market',async({page})=>{
 await page.evaluate(()=>{S.activeMarkets=['R_75'];S.tickRequests={123:'R_75'};S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();S.ticks.R_75=Array(50).fill(100.01);S.auto={...S.auto,running:true,mode:'account',strategy:'unified',scanTrade:true,scanSymbols:['R_75'],scanEvaluations:{R_75:{at:Date.now(),sample:50,passed:false,explanation:'At most 1 group(s) agree; at least 2 distinct groups must agree.',below:3,minimum:70}}};showView('autotrader');renderAutoVisualScanner()});
 await page.locator('#autoScanDetails > summary').click();await expect(page.locator('#autoScanMarkets')).toContainText('At most 1 group(s) agree');await expect(page.locator('#autoScanMarkets')).toContainText('3 group(s) below 70% filter');
 expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
});

test('scanner reports real sample resets without calling them trades',async({page})=>{
 await page.evaluate(()=>{S.auto={...S.auto,running:true,mode:'account',scanTrade:true,scanSymbols:['R_75'],scanResets:[]};S.tickTimes.R_75=Date.now()-12000;recordAutoScanReset('R_75','gap');showView('autotrader')});
 await page.locator('#autoScanDetails > summary').click();await expect(page.locator('#autoScanResetDetails')).toContainText('R_75');await expect(page.locator('#autoScanResetDetails')).toContainText('Tick arrival gap or clock change');
 await expect(page.locator('#autoScanDetails')).toContainText('they cannot prove the cause');await expect(page.locator('#autoScanResetDetails')).toContainText('callback timing is not network arrival');expect(await page.evaluate(()=>window.testMessages.some(x=>x.buy||x.proposal))).toBe(false);
});
