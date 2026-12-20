'use strict';
// Isolated Digit Analysis phone layout with synthetic in-memory ticks only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Digit Analysis wraps long summaries and keeps wide tables phone-scrollable',async({page})=>{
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
  showView('digits');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,height:box.height};};
  const barrier=document.getElementById('overUnderTable'),matrix=document.getElementById('transitionMatrix');
  const rows=[...document.querySelectorAll('#parityPanel .big-stat,#streakPanel .streak-row')];
  const values=rows.flatMap(row=>[...row.children].map(element=>({box:rect(element),container:rect(row)})));
  const buttons=[...barrier.querySelectorAll('.digit-barrier-action')].map(rect);
  return {width:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,barrier:{clientWidth:barrier.clientWidth,scrollWidth:barrier.scrollWidth,...rect(barrier)},matrix:{clientWidth:matrix.clientWidth,scrollWidth:matrix.scrollWidth,...rect(matrix)},values,buttons};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.barrier.scrollWidth).toBeGreaterThan(layout.barrier.clientWidth);expect(layout.matrix.scrollWidth).toBeGreaterThan(layout.matrix.clientWidth);
 expect(layout.barrier.left).toBeGreaterThanOrEqual(0);expect(layout.barrier.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.matrix.left).toBeGreaterThanOrEqual(0);expect(layout.matrix.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.values.every(({box,container})=>box.left>=container.left-1&&box.right<=container.right+1)).toBe(true);
 expect(layout.buttons).toHaveLength(20);expect(layout.buttons.every(button=>button.height>=44)).toBe(true);
 await expect(page.getByRole('region',{name:/Digit transition matrix/})).toHaveAttribute('tabindex','0');
 await expect(page.getByRole('region',{name:/Observed over, equal, and under counts/})).toHaveAttribute('tabindex','0');
 await expect(page.getByRole('img',{name:/Observed frequency for each last digit/})).toBeVisible();
 await expect(page.locator('.digit-scroll-hint').first()).toBeVisible();
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
