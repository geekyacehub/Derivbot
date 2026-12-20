'use strict';
// Test-only Academy layout with local static assets and synthetic course progress.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const appSource=fs.readFileSync(path.join(root,'app.js'),'utf8');
const simulatedAppSource=appSource.replace('const REAL_DATA_ONLY=true;','const REAL_DATA_ONLY=false;');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Academy progress, chapter titles and lesson targets fit a narrow phone viewport',async({page})=>{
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
  S.courseDone=[0,4,19];showView('academy');
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const hero=document.querySelector('#view-academy>.hero'),headers=[...document.querySelectorAll('#courseList .course-head')];
  const expanded=document.querySelector('#courseList .course-item.open .course-body'),lessonButton=expanded?.querySelector('.btn');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,hero:rect(hero),heroChildren:[...hero.children].map(rect),headers:headers.map(rect),titles:[...document.querySelectorAll('#courseList .course-title')].map(rect),progress:rect(document.querySelector('#coursePct')),bar:rect(document.querySelector('#courseBar')),lesson:expanded?rect(expanded):null,lessonButton:lessonButton?rect(lessonButton):null};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.hero.left).toBeGreaterThanOrEqual(0);expect(layout.hero.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.heroChildren).toHaveLength(2);expect(layout.heroChildren[1].top).toBeGreaterThan(layout.heroChildren[0].top);
 expect(layout.heroChildren.every(item=>item.left>=layout.hero.left-1&&item.right<=layout.hero.right+1)).toBe(true);
 expect(layout.progress.left).toBeGreaterThanOrEqual(layout.hero.left);expect(layout.progress.right).toBeLessThanOrEqual(layout.hero.right+1);
 expect(layout.headers).toHaveLength(30);
 expect(layout.headers.every(item=>item.height>=48&&item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.titles.every(item=>item.left>=0&&item.right<=layout.width+1)).toBe(true);
 expect(layout.lessonButton.height).toBeGreaterThanOrEqual(44);
 await expect(page.locator('#coursePct')).toHaveText('10%');
 await expect(page.locator('#courseCount')).toHaveText('3 / 30 chapters');
 await expect(page.getByRole('button',{name:/CH 01.*What is Deriv/})).toBeVisible();
 await expect(page.locator('#courseList .course-title').nth(20)).toHaveText('Money Management & Kelly Criterion');
 expect(await page.evaluate(()=>window.testMessages)).toEqual([]);
});
