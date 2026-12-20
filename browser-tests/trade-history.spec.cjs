'use strict';
// Isolated synthetic account and statement responses. No real broker or trades.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
test.beforeEach(async({page})=>{
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),asset=url.origin==='http://127.0.0.1:43199'&&assets[url.pathname];
  if(!asset)return route.abort();
  await route.fulfill({status:200,contentType:asset[1],body:fs.readFileSync(path.join(root,asset[0]))});
 });
 await page.addInitScript(()=>localStorage.setItem('dbx_entered','1'));
 await page.goto('http://127.0.0.1:43199/');
 await page.evaluate(()=>{
  window.testMessages=[];S.connected=true;S.isDemo=true;S.feed='deriv';S.accountId='TEST_DEMO';S.currency='USD';
  S.ws={readyState:1,send(data){window.testMessages.push(JSON.parse(data));}};
  S.accountContracts=[{id:'101',accountId:'TEST_DEMO',currency:'USD',symbol:'R_75',type:'DIGITODD',stake:1,status:'SETTLED',profit:0.5,createdAt:1000,botSessionId:null},
   {id:'102',accountId:'TEST_DEMO',currency:'USD',symbol:'R_50',type:'DIGITEVEN',stake:1,status:'OPEN',createdAt:2000,botSessionId:'test-session'},
   {id:'103',accountId:'TEST_REAL',currency:'USD',symbol:'R_25',type:'CALL',stake:1,status:'OPEN',createdAt:3000,botSessionId:null}];
  showView('trade');renderTradeHistory();
 });
});
test('phone navigation can be dismissed and returns focus without changing the view',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const toggle=page.locator('#navToggle'),sidebar=page.locator('#sidebar'),backdrop=page.locator('#sidebarBackdrop');
 await expect(toggle).toBeVisible();await expect(toggle).toHaveAttribute('aria-controls','mainNav');await expect(toggle).toHaveAttribute('aria-expanded','false');
 await toggle.click();
 await expect(sidebar).toHaveClass(/open/);await expect(backdrop).toBeVisible();await expect(toggle).toHaveAttribute('aria-expanded','true');
 await expect(page.locator('body')).toHaveClass(/mobile-nav-open/);expect(await page.locator('.main').evaluate(element=>element.inert)).toBe(true);
 await backdrop.click({position:{x:300,y:300}});
 await expect(sidebar).not.toHaveClass(/open/);await expect(backdrop).toBeHidden();await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(toggle).toBeFocused();expect(await page.locator('.main').evaluate(element=>element.inert)).toBe(false);
 await expect(page.locator('#view-trade')).toHaveClass(/active/);
 await toggle.click();await page.keyboard.press('Escape');
 await expect(sidebar).not.toHaveClass(/open/);await expect(toggle).toBeFocused();
 await toggle.click();await page.locator('#mainNav').getByRole('button',{name:'Connect Deriv'}).click();
 await expect(page.locator('#view-connect')).toHaveClass(/active/);await expect(backdrop).toBeHidden();await expect(page.locator('#viewTitle')).toBeFocused();
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.proposal)).toBe(false);
});
test('phone trade view brings history forward and keeps its controls on-screen',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const layout=await page.evaluate(()=>{
  const rect=element=>{const box=element.getBoundingClientRect();return {top:box.top,bottom:box.bottom,left:box.left,right:box.right};};
  const history=document.getElementById('tradeHistoryPanel'),form=document.querySelector('#view-trade > .grid-2 > .card'),open=document.getElementById('openContracts').closest('.card');
  const controls=[...history.querySelectorAll('button')].filter(button=>!button.hidden&&button.getClientRects().length);
  return {viewport:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,form:rect(form),history:rect(history),open:rect(open),offscreenControls:controls.filter(button=>{const box=button.getBoundingClientRect();return box.left<0||box.right>window.innerWidth+1;}).map(button=>button.textContent.trim())};
 });
 expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewport);
 expect(layout.history.top).toBeGreaterThanOrEqual(layout.form.bottom);
 expect(layout.history.top).toBeLessThan(layout.open.top);
 expect(layout.history.left).toBeGreaterThanOrEqual(0);expect(layout.history.right).toBeLessThanOrEqual(layout.viewport);
 expect(layout.offscreenControls).toEqual([]);
 const panel=page.locator('#tradeHistoryPanel');
 await expect(panel.getByRole('button',{name:'Load Deriv transactions'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'Load all available history'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'Download loaded history CSV'})).toBeVisible();
});
test('history separates local records and pages through read-only Deriv data',async({page})=>{
 const panel=page.locator('#tradeHistoryPanel');
 await expect(panel.locator('#tradeHistoryStatus')).toContainText('DEMO account');
 await expect(panel.locator('#tradeHistoryManual')).toContainText('ID 101');
 await expect(panel.locator('#tradeHistoryAuto')).toContainText('ID 102');
 await expect(panel).not.toContainText('ID 103');
 await panel.getByRole('button',{name:'Load Deriv transactions'}).click();
 const request=await page.evaluate(()=>window.testMessages.at(-1));expect(request).toMatchObject({statement:1,limit:100,offset:0});
 await page.evaluate(req=>{
  const rows=[{action_type:'buy',amount:-1,contract_id:101,transaction_id:201,transaction_time:100},{action_type:'sell',amount:1.5,contract_id:999,transaction_id:202,transaction_time:101}];
  while(rows.length<100)rows.push({action_type:'deposit',amount:1,transaction_id:300+rows.length,transaction_time:100});
  handleStatementMessage({req_id:req,statement:{transactions:rows}},S.ws);
 },request.req_id);
 await expect(panel.locator('#tradeHistoryAllBroker')).toContainText('contract 101');
 await expect(panel.locator('#tradeHistoryAllBroker')).toContainText('contract 999');
 await panel.locator('details').filter({hasText:'Unmatched Deriv trade transactions'}).locator('summary').click();
 await expect(panel.locator('#tradeHistoryBroker')).toContainText('contract 999');
 await expect(panel.locator('#tradeHistoryBroker')).not.toContainText('contract 101');
 const downloadPromise=page.waitForEvent('download');await panel.getByRole('button',{name:'Download this page CSV'}).click();
 const download=await downloadPromise;expect(download.suggestedFilename()).toBe('derivbot-deriv-transactions-page.csv');
 const csv=fs.readFileSync(await download.path(),'utf8');expect(csv).toContain('"101"');expect(csv).toContain('"999"');expect(csv).not.toContain('TEST_DEMO');
 await panel.getByRole('button',{name:'Older',exact:true}).click();
 const next=await page.evaluate(()=>window.testMessages.at(-1));expect(next).toMatchObject({statement:1,offset:100,date_to:request.date_to});
 await page.evaluate(req=>handleStatementMessage({req_id:req,statement:{transactions:[{action_type:'buy',amount:-2,contract_id:888,transaction_id:900,transaction_time:90}]}},S.ws),next.req_id);
 await expect(panel.locator('#tradeHistoryAllBroker')).toContainText('contract 888');await expect(panel.locator('#tradeHistoryAllBroker')).not.toContainText('contract 101');
 await panel.locator('#tradeHistoryDate').fill('2024-02-29');await panel.getByRole('button',{name:'Go to date'}).click();
 const dated=await page.evaluate(()=>window.testMessages.at(-1));expect(dated).toMatchObject({statement:1,offset:0,date_to:1709251199});
 expect((await page.evaluate(()=>window.testMessages)).some(x=>x.buy||x.proposal)).toBe(false);
});
test('all-history scan walks pages, shows every loaded trade, and exports the full scan',async({page})=>{
 const panel=page.locator('#tradeHistoryPanel');
 await panel.getByRole('button',{name:'Load all available history'}).click();
 const first=await page.evaluate(()=>window.testMessages.at(-1));
 expect(first).toMatchObject({statement:1,limit:100,offset:0});
 const rows=[{action_type:'buy',amount:-1,contract_id:501,transaction_id:601,transaction_time:1700000000},{action_type:'sell',amount:1.5,contract_id:501,transaction_id:602,transaction_time:1700000010}];
 while(rows.length<100)rows.push({action_type:'deposit',amount:1,transaction_id:700+rows.length,transaction_time:1699999900});
 await page.evaluate(({req,rows})=>handleStatementMessage({req_id:req,statement:{transactions:rows}},S.ws),{req:first.req_id,rows});
 await expect.poll(()=>page.evaluate(()=>window.testMessages.filter(message=>message.statement===1).length)).toBe(2);
 const second=await page.evaluate(()=>window.testMessages.filter(message=>message.statement===1).at(-1));
 expect(second).toMatchObject({statement:1,offset:100,date_to:first.date_to});
 await page.evaluate(req=>handleStatementMessage({req_id:req,statement:{transactions:[{action_type:'buy',amount:-2,contract_id:502,transaction_id:603,transaction_time:1699999800}]}},S.ws),second.req_id);
 await expect(panel.locator('#tradeHistoryScanStatus')).toContainText('Reached the end of the statement pages');
 await expect(panel.locator('#tradeHistoryAllBroker')).toContainText('contract 501');
 await expect(panel.locator('#tradeHistoryAllBroker')).toContainText('contract 502');
 await expect(panel.locator('#tradeHistoryAllBroker')).not.toContainText('deposit');
 const [download]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Download loaded history CSV'}).click()]);
 expect(download.suggestedFilename()).toBe('derivbot-deriv-trade-history.csv');
 const csv=fs.readFileSync(await download.path(),'utf8');expect(csv).toContain('"501"');expect(csv).toContain('"502"');expect(csv).not.toContain('deposit');
 expect((await page.evaluate(()=>window.testMessages)).some(message=>message.buy||message.sell||message.proposal)).toBe(false);
});
test('switching account removes previous account data',async({page})=>{
 const panel=page.locator('#tradeHistoryPanel');
 await page.evaluate(()=>{S.isDemo=false;S.accountId='TEST_REAL';verifiedRealConnection={ws:S.ws,accountId:'TEST_REAL',currency:'USD'};invalidatePortfolio();renderAccountTracking();});
 await expect(panel.locator('#tradeHistoryStatus')).toContainText('REAL account');
 await expect(panel.locator('#tradeHistoryManual')).toContainText('ID 103');
 await expect(panel).not.toContainText('ID 101');await expect(panel).not.toContainText('ID 102');
 await page.evaluate(()=>{S.connected=false;renderTradeHistory();});
 await expect(panel.locator('#tradeHistoryStatus')).toContainText('Connect a verified');
 await expect(panel.locator('#tradeHistoryManual')).toBeEmpty();
});
