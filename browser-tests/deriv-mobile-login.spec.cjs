'use strict';
// Mobile-layout smoke test for the Deriv OAuth entry. Network stays local;
// no provider, credentials, trading API, Deriv account, or order is contacted.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');

test('phone viewport shows a same-tab Deriv sign-in that returns to this app',async({browser})=>{
 const root=process.cwd();
 const files={
  '/':'index.html',
  '/index.html':'index.html',
  '/app.js':'app.js',
  '/style.css':'style.css'
 };
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const file=files[pathname];
  if(!file){res.writeHead(404);res.end();return;}
  const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8';
  res.writeHead(200,{'Cache-Control':'no-store','Content-Type':type});
  res.end(fs.readFileSync(path.join(root,file)));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 const context=await browser.newContext({viewport:{width:390,height:844}});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto(origin+'/');
  await page.locator('.hamburger').click();
  await page.locator('#mainNav').getByRole('button',{name:'Connect Deriv'}).click();
  const signIn=page.getByRole('link',{name:'Sign in with Deriv'});
  await expect(signIn).toBeVisible();
  expect(await signIn.getAttribute('target')).toBeNull();
  const auth=new URL(await signIn.getAttribute('href'));
  expect(auth.origin).toBe('https://app.deriv.com');
  expect(auth.pathname).toBe('/oauth2/authorize');
  expect(auth.searchParams.get('app_id')).toBe('1089');
  expect(auth.searchParams.get('redirect_uri')).toBe(origin+'/');
  expect(auth.searchParams.get('scope')).toBe('trade,accounts_read');
  await expect(page.getByText(/does not sync bot settings or resume a bot from another device/)).toBeVisible();
  expect(context.pages()).toHaveLength(1);
 }finally{
  await context.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
