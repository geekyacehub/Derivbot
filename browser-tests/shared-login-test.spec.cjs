'use strict';
// Browser-only UI test; every route is mocked and no real identity is used.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
test('isolated login UI shows mock session, sign-out and failure honestly',async({page})=>{
 let active=false,failLogout=false,failSession=false;const requests=[];
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!=='http://127.0.0.1:43199')return route.abort();
  requests.push({path:url.pathname,method:req.method()});
  const assets={'/':['shared-login-test.html','text/html'],'/login/result':['shared-login-test.html','text/html'],'/shared-login-test.js':['shared-login-test.js','text/javascript'],'/shared-login-test.css':['shared-login-test.css','text/css']};
  if(assets[url.pathname]){const [name,type]=assets[url.pathname];return route.fulfill({status:200,contentType:type,body:fs.readFileSync(path.join(root,'server',name))});}
  if(url.pathname==='/login/session'&&req.method()==='GET')return route.fulfill({status:failSession?503:200,contentType:'application/json',body:JSON.stringify({authenticated:active})});
  if(url.pathname==='/login/start'&&req.method()==='POST'){active=true;return route.fulfill({status:303,headers:{location:'/login/result?status=complete'},body:''});}
  if(url.pathname==='/login/logout'&&req.method()==='POST'){if(failLogout)return route.fulfill({status:503,body:''});active=false;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({authenticated:false})});}
  return route.abort();
 });
 await page.goto('http://127.0.0.1:43199/');
 await expect(page.getByText('ISOLATED TEST INTERFACE')).toBeVisible();
 await expect(page.locator('#session-status')).toHaveText('No test session is active on this device.');
 await expect(page.locator('#signout')).toBeDisabled();
 await expect(page.locator('#signin-form')).toHaveAttribute('method','post');
 await expect(page.locator('#signin-form')).toHaveAttribute('action','/login/start');
 // Simulate the callback result and session response independently; this UI
 // test does not verify the provider redirect or server-side login flow.
 active=true;await page.goto('http://127.0.0.1:43199/login/result?status=complete');
 await expect(page.locator('#session-status')).toHaveText('A test session is active on this device.');
 await expect(page.locator('#action-status')).toContainText('checking this device');
 failLogout=true;await page.getByRole('button',{name:'Sign out this device'}).click();
 await expect(page.locator('#action-status')).toContainText('could not be confirmed');
 await expect(page.locator('#session-status')).toHaveText('A test session is active on this device.');
 failLogout=false;await page.getByRole('button',{name:'Sign out this device'}).click();
 await expect(page.locator('#session-status')).toHaveText('No test session is active on this device.');
 failSession=true;await page.getByRole('button',{name:'Check session again'}).click();
 await expect(page.locator('#session-status')).toContainText('unavailable');
 await expect(page.locator('#signin')).toBeDisabled();await expect(page.locator('#signout')).toBeDisabled();
 expect(requests.some(x=>x.path.includes('deriv')||x.path.includes('oauth'))).toBe(false);
});
