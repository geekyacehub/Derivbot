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
