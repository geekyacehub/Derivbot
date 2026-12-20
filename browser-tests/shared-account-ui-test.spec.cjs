'use strict';
// Isolated mocked UI: no real provider, user account, credentials or trades.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'..');
test('mock shared account status distinguishes sign-in, reauthorization and outages',async({page})=>{
 let signedIn=false,mode='unlinked',unlinkFails=false;const requests=[];
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!=='http://127.0.0.1:43199')return route.abort();
  requests.push({path:url.pathname,method:req.method()});
  const assets={'/account-test':['shared-account-ui-test.html','text/html'],'/shared-account-ui-test.js':['shared-account-ui-test.js','text/javascript'],'/shared-login-test.css':['shared-login-test.css','text/css']};
  if(assets[url.pathname]){const [file,type]=assets[url.pathname];return route.fulfill({status:200,contentType:type,body:fs.readFileSync(path.join(root,'server',file))});}
  if(url.pathname==='/login/session')return route.fulfill({status:200,json:{authenticated:signedIn}});
  if(url.pathname==='/linked-deriv/accounts'){
   if(mode==='unlinked')return route.fulfill({status:401,json:{error:'Deriv authorization required.'}});
   if(mode==='unavailable')return route.fulfill({status:503,json:{error:'Account information unavailable.'}});
   if(mode==='invalid')return route.fulfill({status:200,json:{accounts:[{accountId:'<script>',mode:'real',currency:'USD'}]}});
   return route.fulfill({status:200,json:{accounts:[{accountId:'DEMO-TEST',mode:'demo',currency:'USD',balance:100}]}});
  }
  if(url.pathname==='/linked-deriv/unlink'&&req.method()==='POST'){
   if(unlinkFails)return route.fulfill({status:503,json:{error:'Unavailable'}});
   mode='unlinked';return route.fulfill({status:200,json:{linked:false}});
  }
  return route.abort();
 });
 await page.goto('http://127.0.0.1:43199/account-test');
 await expect(page.locator('#connection-status')).toHaveText('Sign in to this test device first.');
 await expect(page.locator('#link')).toBeDisabled();await expect(page.locator('#unlink')).toBeDisabled();
 await expect(page.locator('#open-stream')).toBeDisabled();await expect(page.locator('#mock-account')).toBeDisabled();
 signedIn=true;await page.locator('#refresh-link').click();
 await expect(page.locator('#connection-status')).toHaveText('Simulated Deriv connection needed or expired.');
 await expect(page.locator('#link')).toBeEnabled();await expect(page.locator('#unlink')).toBeDisabled();
 await expect(page.locator('#link-form')).toHaveAttribute('action','/linked-deriv/start');
 mode='linked';await page.locator('#refresh-link').click();
 await expect(page.locator('#connection-status')).toHaveText('Simulated Deriv connected.');
 await expect(page.locator('#account-list')).toHaveText('Demo · DEMO-TEST · USD');
 await expect(page.locator('#open-stream')).toBeDisabled();await page.locator('#mock-account').selectOption('0');await expect(page.locator('#open-stream')).toBeEnabled();
 await expect(page.locator('#link')).toBeDisabled();await expect(page.locator('#unlink')).toBeEnabled();
 unlinkFails=true;page.once('dialog',d=>d.accept());await page.locator('#unlink').click();
 await expect(page.locator('#link-action-status')).toContainText('could not be confirmed');
 await expect(page.locator('#connection-status')).toHaveText('Simulated Deriv connected.');
 mode='invalid';await page.locator('#refresh-link').click();
 await expect(page.locator('#connection-status')).toContainText('unavailable');await expect(page.locator('#account-list li')).toHaveCount(0);
 await expect(page.locator('#link')).toBeDisabled();await expect(page.locator('#unlink')).toBeDisabled();
 mode='unavailable';await page.locator('#refresh-link').click();await expect(page.locator('#connection-status')).toContainText('unavailable');
 mode='linked';unlinkFails=false;await page.locator('#refresh-link').click();await expect(page.locator('#unlink')).toBeEnabled();
 page.once('dialog',d=>d.accept());await page.locator('#unlink').click();
 await expect(page.locator('#link-action-status')).toHaveText('Simulated disconnect confirmed.');
 await expect(page.locator('#connection-status')).toHaveText('Simulated Deriv connection needed or expired.');
 expect(requests.filter(r=>r.path==='/linked-deriv/unlink')).toEqual([{path:'/linked-deriv/unlink',method:'POST'},{path:'/linked-deriv/unlink',method:'POST'}]);
});
