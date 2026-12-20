'use strict';
// Isolated Digit Workspace phone layout using synthetic in-memory ticks only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Digit Workspace keeps phone controls tappable and wide matrices locally scrollable',async({page})=>{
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
  S.ticks.R_75=Array.from({length:100},(_,i)=>100+(i%10)/100);
  digitRecorder.records=Array.from({length:41},(_,i)=>({digit:i%10}));digitRecorder.symbol='R_75';digitRecorder.status='Stopped by test.';
  showView('digit-workspace');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,height:box.height};};
  const wrap=id=>{const element=document.getElementById(id);return {clientWidth:element.clientWidth,scrollWidth:element.scrollWidth,...rect(element)};};
  const controls=document.querySelector('#view-digit-workspace .workspace-window-controls');
  const labels=[...controls.querySelectorAll('label')].map(rect),selects=[...controls.querySelectorAll('select')].map(rect);
  const actions=[...document.querySelectorAll('#view-digit-workspace .btn-row button')].map(rect);
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,controls:rect(controls),labels,selects,actions,mesh:wrap('dwMesh'),split:wrap('digitSplitTable')};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.controls.left).toBeGreaterThanOrEqual(0);expect(layout.controls.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.labels).toHaveLength(3);expect(layout.labels.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.selects).toHaveLength(3);expect(layout.selects.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.actions.length).toBeGreaterThanOrEqual(5);expect(layout.actions.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 for(const area of [layout.mesh,layout.split]){
  expect(area.scrollWidth).toBeGreaterThan(area.clientWidth);
  expect(area.left).toBeGreaterThanOrEqual(0);expect(area.right).toBeLessThanOrEqual(layout.width+1);
 }
 await expect(page.getByRole('group',{name:'Observation windows'})).toBeVisible();
 await expect(page.getByRole('region',{name:/Digit transition mesh/})).toHaveAttribute('tabindex','0');
 await expect(page.getByRole('region',{name:/Chronological digit recording comparison/})).toHaveAttribute('tabindex','0');
 await expect(page.locator('.digit-workspace-scroll-hint')).toHaveCount(2);
 await expect(page.locator('.digit-workspace-scroll-hint').first()).toBeVisible();
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
