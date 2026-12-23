'use strict';
// Isolated Observed Frequencies phone layout with synthetic ticks only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Observed Frequencies controls remain tappable and the results table scrolls locally',async({page})=>{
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
  showView('signals');
 });
 // The ranked table starts folded; open it so its local scrolling is still measured.
 await page.locator('#view-signals details.card > summary').click();
 await expect(page.locator('#signalTable')).toBeVisible();
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,height:box.height};};
  const actions=[...document.querySelectorAll('#view-signals .toolbar>.btn,#view-signals .toolbar .check,#view-signals .signal-card .btn')].map(rect);
  const wrap=document.querySelector('#view-signals .table-wrap');
  const cards=[...document.querySelectorAll('#signalCards .signal-card')].map(rect);
  return {width:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,actions,wrap:{clientWidth:wrap.clientWidth,scrollWidth:wrap.scrollWidth,...rect(wrap)},cards};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.actions.length).toBe(4);expect(layout.actions.every(action=>action.height>=44&&action.left>=0&&action.right<=layout.width+1)).toBe(true);
 expect(layout.cards).toHaveLength(1);expect(layout.cards.every(card=>card.left>=0&&card.right<=layout.width+1)).toBe(true);
 expect(layout.wrap.scrollWidth).toBeGreaterThan(layout.wrap.clientWidth);
 expect(layout.wrap.left).toBeGreaterThanOrEqual(0);expect(layout.wrap.right).toBeLessThanOrEqual(layout.width+1);
 await expect(page.getByRole('region',{name:/Observed frequencies table/})).toHaveAttribute('tabindex','0');
 await expect(page.getByRole('checkbox',{name:/Only observed frequency above 55%/})).toBeVisible();
 await expect(page.locator('.signal-scroll-hint')).toBeVisible();
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
