'use strict';
// Isolated Risk Manager phone layout with synthetic local data and no broker connection.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};

test('Risk Manager controls and summaries fit a narrow phone viewport',async({page})=>{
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
  showView('risk');
  // Populate display-only rows to exercise long summaries without account data.
  $('riskStatus').innerHTML='<div class="big-stat"><span>Synthetic session P/L sample</span><b>+USD 1234.56</b></div><div class="big-stat"><span>Synthetic remaining loss budget sample</span><b>USD 9876.54</b></div>';
  $('riskStats').innerHTML='<div class="big-stat"><span>Synthetic peak equity sample</span><b>USD 12345.67</b></div><div class="big-stat"><span>Synthetic simulation journal count</span><b>123</b></div>';
 });
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,height:box.height};};
  const rows=[...document.querySelectorAll('#view-risk .big-stat')].map(row=>({box:rect(row),children:[...row.children].map(rect)}));
  const controls=[...document.querySelectorAll('#view-risk input[type="number"]')].filter(element=>element.getClientRects().length).map(rect);
  const buttons=[...document.querySelectorAll('#view-risk button')].filter(element=>element.getClientRects().length).map(rect);
  const card=document.querySelector('#view-risk>.grid-3>.card:first-child');
  return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,card:rect(card),controls,buttons,rows,chartHidden:document.getElementById('riskEquity').hidden};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
 expect(layout.card.left).toBeGreaterThanOrEqual(0);expect(layout.card.right).toBeLessThanOrEqual(layout.width+1);
 expect(layout.controls).toHaveLength(4);
 expect(layout.controls.every(item=>item.height>=44&&item.left>=layout.card.left&&item.right<=layout.card.right+1)).toBe(true);
 expect(layout.controls.map(item=>item.top)).toEqual([...layout.controls.map(item=>item.top)].sort((a,b)=>a-b));
 expect(layout.buttons).toHaveLength(1);expect(layout.buttons[0].height).toBeGreaterThanOrEqual(48);
 expect(layout.buttons[0].left).toBeGreaterThanOrEqual(layout.card.left);expect(layout.buttons[0].right).toBeLessThanOrEqual(layout.card.right+1);
 expect(layout.rows).toHaveLength(4);
 expect(layout.rows.every(row=>row.children.every(child=>child.left>=row.box.left-1&&child.right<=row.box.right+1))).toBe(true);
 expect(layout.chartHidden).toBe(true);
 for(const [id,label] of [['riskDailyLoss','Bot session loss limit'],['riskMaxStakePct','Max Stake % of Balance'],['riskMaxLossStreak','Max Consecutive Losses'],['riskTimer','Session Timer (minutes, 0 = off)']])
  await expect(page.locator(`#${id}`)).toHaveAccessibleName(label);
 await expect(page.locator('#riskEquity')).toBeHidden();
 await page.locator('#riskDailyLoss').fill('24');await page.locator('#riskMaxStakePct').fill('4');
 await page.locator('#riskMaxLossStreak').fill('7');await page.locator('#riskTimer').fill('30');
 await page.getByRole('button',{name:/Save Risk Settings/}).click();
 const saved=await page.evaluate(()=>({risk:{...S.risk},stored:JSON.parse(localStorage.getItem('dbx_risk')),messages:window.testMessages}));
 expect(saved.risk).toEqual({dailyLoss:24,maxStakePct:4,maxLossStreak:7,timer:30});
 expect(saved.stored).toEqual(saved.risk);
 expect(saved.messages.some(message=>message.buy||message.proposal)).toBe(false);
});
