'use strict';
// Isolated Bot Builder phone layout with an in-memory draft only.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Bot Builder palette, controls and generated logic stay usable at phone width',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.builderBlocks=['even','streak','buy_even'];
  $('builderName').value='Phone draft '+ 'X'.repeat(120);$('builderStake').value='1';
  renderBuilder();showView('builder');
 });
 // The pseudo-code starts folded; open it so its wrapping is still measured below.
 await page.locator('#view-builder details.panel-fold > summary').click();
 await expect(page.locator('#builderCode')).toBeVisible();
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const controls=[...document.querySelectorAll('#view-builder .input,#view-builder .select')].map(rect);
  const blocks=[...document.querySelectorAll('#view-builder .block-palette button')].map(rect);
  const actions=[...document.querySelectorAll('#view-builder .btn-row>.btn')].map(rect);
  const remove=[...document.querySelectorAll('#view-builder #builderFlow .flow-item button')].map(rect);
  const code=document.querySelector('#builderCode');
  const cards=[...document.querySelectorAll('#view-builder > .grid-2 > .card')].map(rect);
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,controls,blocks,actions,remove,cards,code:{clientWidth:code.clientWidth,scrollWidth:code.scrollWidth,left:rect(code).left,right:rect(code).right}};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.controls).toHaveLength(3);expect(layout.controls.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.blocks).toHaveLength(12);expect(layout.blocks.every(item=>item.height>=48&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.actions).toHaveLength(3);expect(layout.actions.every(item=>item.height>=44&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.remove).toHaveLength(3);expect(layout.remove.every(item=>item.width>=44&&item.height>=44)).toBe(true);
 expect(layout.cards).toHaveLength(2);expect(layout.cards.every(card=>card.left>=0&&card.right<=layout.width+1)).toBe(true);
 expect(layout.code.scrollWidth).toBeLessThanOrEqual(layout.code.clientWidth+1);
 expect(layout.code.left).toBeGreaterThanOrEqual(0);expect(layout.code.right).toBeLessThanOrEqual(layout.width+1);
 await expect(page.getByRole('group',{name:'Strategy builder blocks'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Remove block 1'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Remove block 3'})).toBeVisible();
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
