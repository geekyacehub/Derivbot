'use strict';
// Isolated phone layout checks with synthetic in-memory ticks. No broker or orders.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('dashboard phone layout keeps important actions touch-sized and within the viewport',async({page})=>{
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
  S.activeMarkets=['R_75'];S.selected='R_75';S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);
  showView('dashboard');
 });
 const layout=await page.evaluate(()=>{
  const controls=[...new Set([...document.querySelectorAll('.topbar-right>.select,.topbar-right>button,#view-dashboard .dashboard-intro>button,#view-dashboard .text-link,#view-dashboard .quick-action,#view-dashboard .chart-empty .btn')])].filter(element=>!element.hidden&&element.getClientRects().length);
  const snapshotButtons=[...document.querySelectorAll('#snapshotGrid>button.sym-card')];
  // Chromium reports fractional rects, so a 44px touch target can measure 43.96.
  // Compare the value at one decimal instead of a raw float, or the check flakes.
  const height=element=>Math.round(element.getBoundingClientRect().height*10)/10;
  return {width:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,short:controls.filter(element=>height(element)<44).map(element=>({label:element.textContent.trim()||element.id,height:height(element),classes:element.className,minHeight:getComputedStyle(element).minHeight})),offscreen:controls.filter(element=>{const box=element.getBoundingClientRect();return box.left<0||box.right>window.innerWidth+1;}).map(element=>element.textContent.trim()||element.id),snapshotButtons:snapshotButtons.length,snapshotButtonHeights:snapshotButtons.map(element=>element.getBoundingClientRect().height)};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);expect(layout.short).toEqual([]);expect(layout.offscreen).toEqual([]);
 expect(layout.snapshotButtons).toBeGreaterThan(0);expect(layout.snapshotButtonHeights.every(height=>height>=44)).toBe(true);
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
