'use strict';
// Test-only simulator view: local synthetic ticks, no broker connection or orders.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const appSource=fs.readFileSync(path.join(root,'app.js'),'utf8');
const simulatedAppSource=appSource.replace('const REAL_DATA_ONLY=true;','const REAL_DATA_ONLY=false;');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Backtester controls, local results and chart fit a narrow phone viewport',async({page})=>{
 expect(simulatedAppSource).not.toBe(appSource);
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  const body=asset[0]==='app.js'?simulatedAppSource:fs.readFileSync(path.join(root,asset[0]));
  await route.fulfill({status:200,contentType:asset[1],body});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=false;S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  $('btBot').value='even_odd';$('btSymbol').value='R_75';$('btStake').value='1';showView('backtest');
 });
 await page.getByRole('button',{name:/Run Replay/}).click();
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const wrap=document.querySelector('#btResults .backtest-results-wrap'),grid=document.querySelector('#view-backtest .toolbar');
  const summary=document.querySelector('#btResults .bt-grid'),chart=document.getElementById('btChart');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,toolbar:rect(grid),controls:['#btBot','#btSymbol','#btStake','#view-backtest .toolbar>.btn'].map(selector=>rect(document.querySelector(selector))),holdout:rect(document.querySelector('#btHoldout').closest('label')),button:rect(document.querySelector('#view-backtest .toolbar>.btn')),summary:rect(summary),summaryItems:[...summary.children].map(rect),wrap:{clientWidth:wrap.clientWidth,scrollWidth:wrap.scrollWidth,...rect(wrap)},chart:rect(chart)};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.controls.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.controls.map(item=>item.top)).toEqual([...layout.controls.map(item=>item.top)].sort((a,b)=>a-b));
 expect(layout.holdout.height).toBeGreaterThanOrEqual(44);
 expect(layout.button.height).toBeGreaterThanOrEqual(48);
 expect(layout.summaryItems).toHaveLength(4);
 expect(layout.summaryItems.every(item=>item.left>=layout.summary.left-1&&item.right<=layout.summary.right+1)).toBe(true);
 expect(layout.wrap.scrollWidth).toBeGreaterThan(layout.wrap.clientWidth);
 expect(layout.wrap.left).toBeGreaterThanOrEqual(0);expect(layout.wrap.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.chart.left).toBeGreaterThanOrEqual(0);expect(layout.chart.right).toBeLessThanOrEqual(layout.width+1);
 await expect(page.getByLabel('Backtest strategy')).toBeVisible();
 await expect(page.getByLabel('Backtest market')).toBeVisible();
 await expect(page.getByLabel('Illustrative backtest stake in USD')).toBeVisible();
 await expect(page.getByRole('checkbox',{name:'Compare chronological halves'})).toBeVisible();
 await expect(page.getByRole('region',{name:/Backtest trade results/})).toHaveAttribute('tabindex','0');
 await expect(page.getByRole('img',{name:/Equity curve for the local backtest replay/})).toBeVisible();
 await expect(page.locator('.backtest-scroll-hint')).toBeVisible();
 expect(await page.locator('#btResults .backtest-results-wrap tr').count()).toBeGreaterThanOrEqual(2);
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
