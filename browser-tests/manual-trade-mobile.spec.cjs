'use strict';
// Isolated Manual Trade phone layout with synthetic account state only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Manual Trade fields, quote preview and snapshots disclosure fit a narrow phone',async({page})=>{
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
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);showView('trade');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const form=document.querySelector('#view-trade > .grid-2 > .card');
  const controls=[...form.querySelectorAll('.select,.input')].map(rect);
  const actions=[...form.children].filter(element=>element.matches('button.btn')).map(rect);
  const summary=rect(form.querySelector('details>summary'));
  const proposal=document.getElementById('proposalBox');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,form:rect(form),controls,actions,summary,proposal:{clientWidth:proposal.clientWidth,scrollWidth:proposal.scrollWidth}};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.form.left).toBeGreaterThanOrEqual(0);expect(layout.form.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.controls).toHaveLength(4);expect(layout.controls.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.controls[1].top).toBeLessThan(layout.controls[2].top);expect(layout.controls[2].top).toBeLessThan(layout.controls[3].top);
 expect(layout.actions).toHaveLength(2);expect(layout.actions.every(item=>item.height>=48&&item.left>=layout.form.left&&item.right<=layout.form.right)).toBe(true);
 expect(layout.summary.height).toBeGreaterThanOrEqual(44);
 expect(layout.proposal.scrollWidth).toBeLessThanOrEqual(layout.proposal.clientWidth+1);
 await expect(page.getByLabel('Contract Type')).toBeVisible();
 await expect(page.getByLabel('Barrier / Digit (0–9)')).toBeVisible();
 await expect(page.getByRole('button',{name:'Preview quote without buying'})).toBeVisible();
 await expect(page.locator('#buyBtn')).toBeVisible();
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
