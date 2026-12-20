'use strict';
// Isolated overlays with local assets, synthetic text and a fake socket only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Alerts drawer and trade confirmation fit a narrow phone without sending orders',async({page})=>{
 await page.setViewportSize({width:320,height:520});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=false;S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  const item=document.createElement('div');item.className='alert-item';item.textContent='Synthetic local alert with a long diagnostic explanation: '+('SyntheticDiagnostic'.repeat(10));
  $('alertsList').replaceChildren(item);
 });
 await page.getByRole('button',{name:'Toggle alerts'}).click();
 const drawer=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const panel=document.getElementById('alertsDrawer'),item=panel.querySelector('.alert-item'),close=panel.querySelector('button');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,panel:{clientWidth:panel.clientWidth,scrollWidth:panel.scrollWidth,...rect(panel)},item:{clientWidth:item.clientWidth,scrollWidth:item.scrollWidth,...rect(item)},close:rect(close)};
 });
 expect(drawer.scrollWidth).toBeLessThanOrEqual(drawer.width);
 expect(drawer.panel.left).toBeGreaterThanOrEqual(0);expect(drawer.panel.right).toBeLessThanOrEqual(drawer.width+1);
 expect(drawer.panel.scrollWidth).toBeLessThanOrEqual(drawer.panel.clientWidth+1);
 expect(drawer.item.scrollWidth).toBeLessThanOrEqual(drawer.item.clientWidth+1);
 expect(drawer.close.height).toBeGreaterThanOrEqual(44);expect(drawer.close.left).toBeGreaterThanOrEqual(0);expect(drawer.close.right).toBeLessThanOrEqual(drawer.width+1);
 await expect(page.getByRole('region',{name:'Alerts'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Close alerts'})).toBeVisible();
 await expect(page.locator('#alertsToggle')).toHaveAttribute('aria-expanded','true');
 await page.getByRole('button',{name:'Close alerts'}).click();
 await expect(page.locator('#alertsDrawer')).toBeHidden();await expect(page.locator('#alertsToggle')).toHaveAttribute('aria-expanded','false');
 await page.evaluate(()=>{
  $('tradeConfirmTerms').textContent='DEMO account · DIGITOVER on R_75\nBarrier: 5; duration: 5 ticks\nQuote cost: USD 1.00; payout: USD 1.90';
  $('tradeConfirmMarket').textContent='Synthetic market price: 1450.12. Execution price may differ.';
  $('tradeConfirmCondition').hidden=false;$('tradeConfirmCondition').textContent='Synthetic prepared condition. '.repeat(18);
  $('tradeConfirmDialog').showModal();
 });
 const dialog=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const panel=document.getElementById('tradeConfirmDialog');
  return {width:document.documentElement.clientWidth,height:document.documentElement.clientHeight,scrollWidth:document.documentElement.scrollWidth,panel:{clientWidth:panel.clientWidth,scrollWidth:panel.scrollWidth,clientHeight:panel.clientHeight,scrollHeight:panel.scrollHeight,...rect(panel)},paragraphs:[...panel.querySelectorAll('p')].filter(item=>!item.hidden).map(rect),buttons:[...panel.querySelectorAll('button')].map(rect)};
 });
 expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.width);
 expect(dialog.panel.left).toBeGreaterThanOrEqual(0);expect(dialog.panel.right).toBeLessThanOrEqual(dialog.width+1);
 expect(dialog.panel.top).toBeGreaterThanOrEqual(0);expect(dialog.panel.bottom).toBeLessThanOrEqual(dialog.height+1);
 expect(dialog.panel.scrollWidth).toBeLessThanOrEqual(dialog.panel.clientWidth+1);
 expect(dialog.panel.scrollHeight).toBeGreaterThan(dialog.panel.clientHeight);
 expect(dialog.paragraphs.every(item=>item.left>=dialog.panel.left&&item.right<=dialog.panel.right)).toBe(true);
 expect(dialog.buttons).toHaveLength(2);expect(dialog.buttons.every(item=>item.height>=48&&item.left>=dialog.panel.left&&item.right<=dialog.panel.right)).toBe(true);
 await expect(page.getByRole('dialog',{name:'Confirm account trade'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Cancel'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Confirm purchase'})).toBeVisible();
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
