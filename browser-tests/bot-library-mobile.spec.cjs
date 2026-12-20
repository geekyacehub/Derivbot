'use strict';
// Isolated Bot Library phone layout using a synthetic saved flow only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Bot Library cards wrap saved-flow details and keep actions touch-friendly',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=true;S.feed='deriv';S.isDemo=true;S.accountId='TEST_DEMO';S.currency='USD';
  S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  S.activeMarkets=['R_75'];S.selected='R_75';
  S.bots=normalizeBots([{id:'custom-320',strategy:'custom',name:'Saved phone draft with a deliberately long title',symbol:'R_75',stake:2.5,blocks:['even','streak','buy_even']}]);
  showView('bots');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const cards=[...document.querySelectorAll('#botGrid .bot-card')].map(rect);
  const actions=[...document.querySelectorAll('#view-bots .btn-row>.btn')].map(rect);
  const custom=[...document.querySelectorAll('#botGrid .bot-card')].find(card=>card.querySelector('h4')?.textContent==='Saved phone draft with a deliberately long title');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,cards,actions,custom:custom?rect(custom):null,summary:custom?rect(custom.querySelector('.saved-flow-preview summary')):null};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.cards.length).toBeGreaterThan(0);expect(layout.cards.every(card=>card.left>=0&&card.right<=layout.width+1)).toBe(true);
 expect(layout.actions.length).toBeGreaterThan(0);expect(layout.actions.every(action=>action.height>=44&&action.left>=0&&action.right<=layout.width+1)).toBe(true);
 expect(layout.custom).not.toBeNull();expect(layout.custom.left).toBeGreaterThanOrEqual(0);expect(layout.custom.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.summary.height).toBeGreaterThanOrEqual(44);
 const custom=page.locator('#botGrid .bot-card').filter({hasText:'Saved phone draft with a deliberately long title'});
 await expect(custom).toHaveCount(1);
 await expect(custom.getByRole('button',{name:'Edit flow'})).toBeVisible();
 await expect(custom.getByRole('button',{name:'Delete flow'})).toBeVisible();
 await custom.locator('.saved-flow-preview summary').click();
 await expect(custom.locator('.saved-flow-body')).toBeVisible();
 const detail=await custom.locator('.saved-flow-body').evaluate(element=>({clientWidth:element.clientWidth,scrollWidth:element.scrollWidth,left:element.getBoundingClientRect().left,right:element.getBoundingClientRect().right}));
 expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth+1);
 expect(detail.left).toBeGreaterThanOrEqual(0);expect(detail.right).toBeLessThanOrEqual(layout.width+1);
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
