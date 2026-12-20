'use strict';
// Isolated AI Prediction phone layout with synthetic ticks and predictions only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('AI Prediction summaries and log remain readable at phone width',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=true;S.feed='deriv';S.isDemo=true;S.accountId='TEST_DEMO';S.currency='USD';S.balance=100;
  S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  S.activeMarkets=['R_75'];S.selected='R_75';S.precisionKnown.R_75=2;S.tickTimes.R_75=Date.now();
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);S.tickCounts.R_75=50;
  const dist=[20,15,10,10,10,10,10,5,5,5],base={sym:'R_75',digit:0,conf:20,dist,transitions:49,sample:50,time:'12:34:56',source:'deriv',modelVersion:3,feedGeneration:S.feedGeneration};
  S.aiLog=[{...base,createdTick:49,resolved:true,actual:0},{...base,createdTick:50,resolved:null,actual:null}];
  showView('ai');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const wrap=document.querySelector('#view-ai .table-wrap'),metrics=document.getElementById('aiCalibration');
  const features=[...document.querySelectorAll('#aiFeatures .big-stat')].map(row=>({box:rect(row),children:[...row.children].map(rect)}));
  const actions=[...document.querySelectorAll('#view-ai > .card:last-child .card-head>.btn-row>.btn')].map(rect);
  const canvas=document.getElementById('aiDistChart');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,wrap:{clientWidth:wrap.clientWidth,scrollWidth:wrap.scrollWidth,...rect(wrap)},metrics:{clientWidth:metrics.clientWidth,scrollWidth:metrics.scrollWidth,...rect(metrics)},features,actions,canvas:rect(canvas)};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.wrap.scrollWidth).toBeGreaterThan(layout.wrap.clientWidth);
 expect(layout.wrap.left).toBeGreaterThanOrEqual(0);expect(layout.wrap.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.metrics.scrollWidth).toBeLessThanOrEqual(layout.metrics.clientWidth+1);
 expect(layout.features).toHaveLength(5);
 expect(layout.features.every(row=>row.children.every(child=>child.left>=row.box.left-1&&child.right<=row.box.right+1))).toBe(true);
 expect(layout.actions).toHaveLength(2);expect(layout.actions.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.canvas.left).toBeGreaterThanOrEqual(0);expect(layout.canvas.right).toBeLessThanOrEqual(layout.width+1);
 await expect(page.getByRole('region',{name:/Next-tick prediction log/})).toHaveAttribute('tabindex','0');
 await expect(page.getByRole('img',{name:/AI model score distribution/})).toBeVisible();
 await expect(page.locator('.ai-log-scroll-hint')).toBeVisible();
 await expect(page.locator('#aiLogTable tr')).toHaveCount(3);
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
