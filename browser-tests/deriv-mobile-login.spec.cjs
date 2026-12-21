'use strict';
// Mobile UI smoke test. The production OAuth client deliberately refuses to
// operate on this local test origin; all provider/backend calls are mocked out.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');

test('phone viewport shows the backend callback and never launches browser-token OAuth locally',async({browser})=>{
 const root=process.cwd();
 const files={
  '/':'index.html','/index.html':'index.html','/app.js':'app.js','/main-oauth-client.js':'main-oauth-client.js',
  '/oauth-main-client.js':'oauth-main-client.js','/oauth-return-bootstrap.js':'oauth-return-bootstrap.js','/style.css':'style.css'
 };
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname,file=files[pathname];
  if(!file){res.writeHead(404);res.end();return;}
  const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8';
  res.writeHead(200,{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':type});
  res.end(fs.readFileSync(path.join(root,file)));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`,context=await browser.newContext({viewport:{width:390,height:844}});
 const externalRequests=[];
 try{
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))return route.fulfill({status:200,contentType:'text/css',body:''});
   externalRequests.push(url.href);return route.abort();
  });
  const page=await context.newPage();await page.goto(origin+'/');
  await page.getByRole('button',{name:'Open navigation menu'}).click();
  await page.locator('#mainNav [data-view="connect"]').click();
  const signIn=page.locator('#oauthLink');
  await expect(signIn).toBeVisible();
  await expect(page.locator('#mainOAuthConsent')).not.toBeChecked();
  await expect(page.locator('#derivOAuthRedirectUri')).toHaveText('https://oauth.derivbot.geekyacedigitalhub.com/auth/callback');
  await expect(page.locator('#mainOAuthStatus')).toContainText('Secure Deriv sign-in has not been checked');
  await page.locator('#mainOAuthConsent').check();await signIn.click();
  await expect(page.locator('#toast')).toContainText('Secure Deriv sign-in is unavailable');
  await expect(page).toHaveURL(origin+'/');
  expect(externalRequests).toEqual([],'local testing must not contact Deriv or the production backend');
  expect(await page.evaluate(()=>[...Array(localStorage.length)].map((_,i)=>localStorage.getItem(localStorage.key(i))).join('|'))).not.toMatch(/token|client.?id/i);
 }finally{
  await context.close();await new Promise(resolve=>server.close(resolve));
 }
});
