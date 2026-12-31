'use strict';
// Isolated Auto-Trader phone layout with synthetic ticks and a fake socket only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Auto-Trader selectors, settings and movement rings fit a narrow phone',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=true;S.feed='deriv';S.isDemo=true;S.accountId='TEST_DEMO';S.currency='USD';S.balance=100;S.balanceReceivedAt=Date.now();
  S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  S.activeMarkets=['R_75'];S.tickRequests={123:'R_75'};S.selected='R_75';S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);
  renderMarketSelectors();$('autoSymbol').value='R_75';$('autoStrategy').value='over_under';showView('autotrader');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const selectors=[document.getElementById('autoSymbol'),document.getElementById('autoStrategy')].map(rect);
  const caption=document.querySelector('#view-autotrader .auto-selectors .scan-caption');
  const rings=document.getElementById('autoScanRings'),ringBox=rect(rings);
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,selectors,caption:{...rect(caption),clientWidth:caption.clientWidth,scrollWidth:caption.scrollWidth},ringBox,rings:[...rings.children].map(rect),start:rect(document.getElementById('autoStartBtn')),settingsSummary:rect(document.querySelector('#autoSettingsPanel>summary'))};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.selectors).toHaveLength(2);expect(layout.selectors.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.selectors[0].top).toBeLessThan(layout.selectors[1].top);
 expect(layout.caption.left).toBeGreaterThanOrEqual(0);expect(layout.caption.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.caption.scrollWidth).toBeLessThanOrEqual(layout.caption.clientWidth+1);
 expect(layout.rings).toHaveLength(3);expect(layout.rings.every(ring=>ring.left>=layout.ringBox.left-1&&ring.right<=layout.ringBox.right+1)).toBe(true);
 expect(layout.start.height).toBeGreaterThanOrEqual(52);expect(layout.settingsSummary.height).toBeGreaterThanOrEqual(48);
 await page.locator('#autoSettingsPanel>summary').click();
 const settings=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  return {controls:[...document.querySelectorAll('#autoSettingsPanel .form-grid .input,#autoSettingsPanel .form-grid .select')].map(rect),checks:[...document.querySelectorAll('#autoSettingsPanel label.check')].filter(element=>element.getClientRects().length).map(rect),summary:rect(document.querySelector('#autoSettingsPanel>summary'))};
 });
 expect(settings.controls).toHaveLength(7);expect(settings.controls.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(settings.checks).toHaveLength(2);expect(settings.checks.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(settings.summary.height).toBeGreaterThanOrEqual(48);
 // The demo edge margin is the last control; on a phone it still has to be a
 // full 44px touch target inside the panel rather than a squeezed remainder.
 // There is no Max Trades field: a session has no trade cap (audit 156), and the
 // note that replaces the field says what does end one.
 await expect(page.locator('#autoMaxTrades')).toHaveCount(0);
 await expect(page.locator('#autoTradeCapNote')).toContainText('No trade cap');
 await expect(page.locator('#autoTradeCapNote')).toContainText('two settled losses in a row');
 await expect(page.locator('#autoEdgeMargin')).toHaveValue('0');
 expect(await page.evaluate(()=>{const r=document.getElementById('autoEdgeMargin').getBoundingClientRect();return r.width>=200&&r.height>=44&&r.left>=0;})).toBe(true);
 await expect(page.locator('#autoStartBtn')).toBeVisible();
 await expect(page.locator('#autoRunStatus')).toBeVisible();
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});

// The start button becomes the stop button, and the stop state has to look like
// one. Colours come from the stylesheet, so this reads the computed value rather
// than the class alone: a theme that styled both classes the same would pass a
// class check and still show a green stop control.
test('the running session shows a stop control in the danger style',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{S.connected=true;S.isDemo=true;S.feed='deriv';showView('autotrader');});
 // .btn carries a 150 ms transition on every property, so the painted colour
 // reaches its new value one frame later; reading it in the same tick would see
 // the previous colour and prove nothing either way.
 const read=async(wait)=>{
  if(wait)await page.waitForTimeout(400);
  return page.evaluate(()=>{
   const button=document.getElementById('autoStartBtn'),style=getComputedStyle(button);
   return {text:button.textContent,green:button.classList.contains('btn-green'),red:button.classList.contains('btn-red'),background:style.backgroundColor,color:style.color};
  });
 };
 const idle=await read();
 expect(idle.text).toBe('▶ START AUTO-TRADER');
 expect(idle.green).toBe(true);expect(idle.red).toBe(false);
 await page.evaluate(()=>setAutoStartAffordance(true));
 const running=await read(true);
 expect(running.text).toBe('■ STOP AUTO-TRADER');
 expect(running.red).toBe(true);expect(running.green).toBe(false);
 expect(running.background).not.toBe(idle.background);
 expect(running.color).not.toBe(idle.color);
 await page.evaluate(()=>setAutoStartAffordance(false));
 const back=await read(true);
 expect(back).toEqual(idle);
});
