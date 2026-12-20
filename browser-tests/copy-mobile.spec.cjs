'use strict';
// Isolated Copy Trading empty-state layout. Local app assets only; no account or network actions.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Copy Trading not-implemented notice fits a narrow phone viewport without implying controls',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];
  document.querySelectorAll('.view').forEach(view=>view.classList.remove('active'));
  document.getElementById('view-copy').classList.add('active');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const card=document.querySelector('#view-copy>.card'),heading=card.querySelector('.card-head h4'),status=card.querySelector('.card-head span'),message=document.getElementById('followerList');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,card:rect(card),heading:rect(heading),status:rect(status),message:{...rect(message),clientWidth:message.clientWidth,scrollWidth:message.scrollWidth},controls:[...card.querySelectorAll('button,a,input,select,textarea')].filter(element=>element.getClientRects().length).length};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 for(const item of [layout.card,layout.heading,layout.status,layout.message]){
  expect(item.left).toBeGreaterThanOrEqual(0);expect(item.right).toBeLessThanOrEqual(layout.width+1);
 }
 expect(layout.message.scrollWidth).toBeLessThanOrEqual(layout.message.clientWidth+1);
 expect(layout.controls).toBe(0);
 await expect(page.getByRole('heading',{name:/Copy Trading/})).toBeVisible();
 await expect(page.locator('#view-copy .card-head span')).toHaveText('Not implemented');
 await expect(page.locator('#followerList')).toContainText('Copy trading is not implemented');
 await expect(page.locator('#followerList')).toContainText('Do not share follower tokens');
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
