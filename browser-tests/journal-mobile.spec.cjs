'use strict';
// Test-only local journal fixture. No broker connection, requests, or trades.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const appSource=fs.readFileSync(path.join(root,'app.js'),'utf8');
const simulatedAppSource=appSource.replace('const REAL_DATA_ONLY=true;','const REAL_DATA_ONLY=false;');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Trading Journal metrics and settled-contract table fit a narrow phone viewport',async({page})=>{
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
  S.journal=Array.from({length:12},(_,i)=>({time:`12:00:${String(i).padStart(2,'0')}`,type:i%2?'DIGITODD':'DIGITEVEN',symbol:'R_75',stake:1,entry:100.01+i/100,exit:100.02+i/100,digit:i%10,win:i%2===0,profit:i%2===0?.9:-1}));
  showView('journal');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const wrap=document.querySelector('#view-journal .journal-results-wrap'),stats=document.getElementById('journalStats');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,toolbar:rect(document.querySelector('#view-journal .toolbar')),actions:[...document.querySelectorAll('#view-journal .toolbar>.btn')].map(rect),stats:rect(stats),cards:[...stats.children].map(card=>({box:rect(card),children:[...card.children].map(rect)})),wrap:{clientWidth:wrap.clientWidth,scrollWidth:wrap.scrollWidth,...rect(wrap)}};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.actions).toHaveLength(2);
 expect(layout.actions.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.cards).toHaveLength(4);
 expect(layout.cards.every(card=>card.children.every(child=>child.left>=card.box.left-1&&child.right<=card.box.right+1))).toBe(true);
 expect(layout.wrap.scrollWidth).toBeGreaterThan(layout.wrap.clientWidth);
 expect(layout.wrap.left).toBeGreaterThanOrEqual(0);expect(layout.wrap.right).toBeLessThanOrEqual(layout.width+1);
 await expect(page.getByRole('region',{name:/Settled contracts journal/})).toHaveAttribute('tabindex','0');
 await expect(page.locator('.journal-scroll-hint')).toBeVisible();
 await expect(page.locator('#journalTable tr')).toHaveCount(13);
 await expect(page.locator('#journalStats')).toContainText('Total Trades');
 await expect(page.locator('#journalStats')).toContainText('Win Rate');
 await expect(page.locator('#journalStats')).toContainText('Net P/L');
 await expect(page.locator('#journalStats')).toContainText('Best Win');
 await expect(page.getByRole('button',{name:/Export CSV/})).toBeVisible();
 await expect(page.getByRole('button',{name:'Clear Journal'})).toBeVisible();
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
