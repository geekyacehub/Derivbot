'use strict';
// Isolated Market Monitor phone layout with synthetic in-memory ticks only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Market Monitor controls and chart fit a narrow phone viewport',async({page})=>{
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
  S.activeMarkets=['R_75','R_50'];S.selected='R_75';
  for(const sym of S.activeMarkets){S.precisionKnown[sym]=2;S.tickTimes[sym]=Date.now();S.ticks[sym]=Array.from({length:50},(_,i)=>100+(i%10)/100);}
  showView('markets');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {top:box.top,bottom:box.bottom,left:box.left,right:box.right,height:box.height};};
  const controls=['.toolbar .search','#tfSelect','#chartTypeSel'].map(selector=>rect(document.querySelector('#view-markets '+selector)));
  const rules=rect(document.querySelector('#view-markets details.rules-fold>summary'));
  const cards=[...document.querySelectorAll('#watchlistGrid>.sym-card')].map(rect);
  return {width:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,controls,rules,cards,chart:rect(document.getElementById('mainChart')),title:rect(document.getElementById('chartTitle'))};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.controls.every(control=>control.height>=44&&control.left>=0&&control.right<=layout.width+1)).toBe(true);
 expect(layout.controls[0].top).toBeLessThan(layout.controls[1].top);
 expect(layout.controls[1].top).toBe(layout.controls[2].top);
 expect(layout.rules.height).toBeGreaterThanOrEqual(44);
 expect(layout.rules.top).toBeGreaterThan(layout.controls[2].bottom);
 expect(layout.cards).toHaveLength(2);expect(layout.cards.every(card=>card.left>=0&&card.right<=layout.width+1)).toBe(true);
 expect(layout.chart.left).toBeGreaterThanOrEqual(0);expect(layout.chart.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.title.right).toBeLessThanOrEqual(layout.width+1);
 await expect(page.getByRole('searchbox',{name:'Search markets by name or symbol'})).toBeVisible();
 await expect(page.getByLabel('Tick grouping')).toBeVisible();await expect(page.getByLabel('Chart type')).toBeVisible();
 await page.getByLabel('Tick grouping').selectOption('900');await page.getByLabel('Chart type').selectOption('line');
 await expect(page.getByLabel('Tick grouping')).toHaveValue('900');await expect(page.getByLabel('Chart type')).toHaveValue('line');
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
