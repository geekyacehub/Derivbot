'use strict';
// Isolated Bot Workspace phone layout with synthetic in-memory ticks only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Bot Workspace controls and custom-flow actions remain touch-friendly at phone width',async({page})=>{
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
  S.ticks.R_75=Array.from({length:50},(_,i)=>100+(i%10)/100);S.builderBlocks=['even','buy_even'];
  renderBuilder();showView('bot-workspace');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const controls=[...document.querySelectorAll('#view-bot-workspace .input,#view-bot-workspace .select')].map(rect);
  const actions=[...document.querySelectorAll('#view-bot-workspace button.btn')].map(rect);
  const blocks=[...document.querySelectorAll('#view-bot-workspace .block-palette button')].map(rect);
  const remove=[...document.querySelectorAll('#view-bot-workspace #bwFlow .flow-item button')].map(rect);
  const summaries=[...document.querySelectorAll('#view-bot-workspace .workspace-preflight,#view-bot-workspace .workspace-pair-results')].map(element=>({clientWidth:element.clientWidth,scrollWidth:element.scrollWidth}));
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,controls,actions,blocks,remove,summaries};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.controls).toHaveLength(8);expect(layout.controls.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.actions.length).toBeGreaterThanOrEqual(6);expect(layout.actions.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.blocks).toHaveLength(12);expect(layout.blocks.every(item=>item.height>=48&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.remove).toHaveLength(2);expect(layout.remove.every(item=>item.width>=44&&item.height>=44)).toBe(true);
 expect(layout.summaries.every(box=>box.scrollWidth<=box.clientWidth+1)).toBe(true);
 await expect(page.getByRole('group',{name:'Custom flow blocks'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Remove block 1'})).toBeVisible();
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
