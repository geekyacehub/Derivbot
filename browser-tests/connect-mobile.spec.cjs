'use strict';
// Isolated Connect Deriv phone layout. All non-app assets are blocked; no login or connection is started.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/oauth-return-bootstrap.js':['oauth-return-bootstrap.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Connect Deriv phone layout and laptop-width header stay usable',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=false;S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  showView('connect');
  const line=document.createElement('div');line.textContent='Synthetic offline diagnostics only; no Deriv connection or request was made.';$('connectLog').appendChild(line);
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const grid=document.querySelector('#view-connect>.grid-2'),log=document.getElementById('connectLog');
  const controls=[...document.querySelectorAll('#view-connect input:not([type="checkbox"]),#view-connect textarea,#view-connect select')].filter(element=>element.getClientRects().length).map(rect);
  const check=document.querySelector('#rememberTab').closest('label');
  const actions=[...document.querySelectorAll('#view-connect button.btn,#view-connect a.btn')].filter(element=>element.getClientRects().length).map(rect);
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,grid:rect(grid),columns:[...grid.children].map(rect),controls,check:rect(check),actions,connect:rect(document.getElementById('connectBtn')),oauth:rect(document.getElementById('oauthLink')),log:{clientWidth:log.clientWidth,scrollWidth:log.scrollWidth,...rect(log)}};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.grid.left).toBeGreaterThanOrEqual(0);expect(layout.grid.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.columns).toHaveLength(2);expect(layout.columns.every(item=>item.left>=layout.grid.left-1&&item.right<=layout.grid.right+1)).toBe(true);
 expect(layout.columns[1].top).toBeGreaterThan(layout.columns[0].top);
 expect(layout.controls).toHaveLength(3);
 expect(layout.controls.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.check.height).toBeGreaterThanOrEqual(44);expect(layout.check.left).toBeGreaterThanOrEqual(0);expect(layout.check.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.actions.length).toBeGreaterThanOrEqual(6);
 expect(layout.actions.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.connect.height).toBeGreaterThanOrEqual(48);expect(layout.oauth.height).toBeGreaterThanOrEqual(48);
 expect(layout.log.scrollWidth).toBeLessThanOrEqual(layout.log.clientWidth+1);
 await expect(page.getByLabel('Deriv App ID')).toBeVisible();
 await expect(page.getByLabel(/Deriv API Token/)).toBeVisible();
 await expect(page.getByRole('checkbox',{name:/Reconnect after refresh or connection loss/})).toBeVisible();
 await expect(page.getByRole('link',{name:'Sign in with Deriv'})).toHaveAttribute('href',/https:\/\/app\.deriv\.com\/oauth2\/authorize/);
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);

 await page.setViewportSize({width:1366,height:900});
 await page.evaluate(()=>{
  document.getElementById('viewTitle').textContent='Connect Deriv';
  document.getElementById('viewSub').textContent='Official Deriv API — your token, your account.';
  document.getElementById('feedStatus').textContent='DATA: DERIV LIVE';
  document.getElementById('priceChip').textContent='R_75 42,888.6768 10-tick change unavailable';
  document.getElementById('topConnectBtn').textContent='✓ Connected';
 });
 const header=await page.evaluate(()=>{
  const topbar=document.querySelector('.topbar'),controls=['symbolSelect','feedStatus','priceChip','alertsToggle','topConnectBtn'].map(id=>document.getElementById(id).getBoundingClientRect());
  return {width:topbar.clientWidth,scrollWidth:topbar.scrollWidth,controls:controls.map(rect=>({left:rect.left,right:rect.right,centerY:rect.top+rect.height/2}))};
 });
 expect(header.scrollWidth).toBeLessThanOrEqual(header.width+1);
 expect(header.controls.every(item=>item.left>=0&&item.right<=1366)).toBe(true);
 expect(Math.max(...header.controls.map(item=>item.centerY))-Math.min(...header.controls.map(item=>item.centerY))).toBeLessThanOrEqual(2);
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
