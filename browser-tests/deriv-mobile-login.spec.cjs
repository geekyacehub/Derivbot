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
  '/oauth-return-bootstrap.js':'oauth-return-bootstrap.js',
  '/style.css':'style.css'
 };
 const localRequests=[];
 const server=http.createServer((req,res)=>{
  localRequests.push({url:req.url,referer:req.headers.referer||null});
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const file=files[pathname];
  if(!file){res.writeHead(404);res.end();return;}
  const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8';
  res.writeHead(200,{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':type});
  res.end(fs.readFileSync(path.join(root,file)));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const externalRequests=[],apiRequests=[];
 try{
  await context.route('**/*',route=>{
   const request=route.request();
   const url=new URL(request.url());
   const headers=request.headers();
   const observed={url:request.url(),method:request.method(),referer:headers.referer||null,authorization:headers.authorization||null};
   if(url.origin!==origin)externalRequests.push(observed);
   if(url.origin===origin)return route.continue();
   if(url.origin==='https://oauth.deriv.com'&&url.pathname==='/oauth2/authorize')return route.fulfill({status:200,headers:{'Content-Type':'text/html; charset=utf-8'},body:'<!doctype html><title>Mock Deriv OAuth</title>'});
   if(url.origin==='https://api.derivws.com'&&url.pathname==='/trading/v1/options/accounts'){
    apiRequests.push(observed);
    const corsHeaders={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, Deriv-App-ID','Content-Type':'application/json'};
    return route.fulfill({status:request.method()==='OPTIONS'?200:401,headers:corsHeaders,body:request.method()==='OPTIONS'?'':'{"error":"mock authorization rejected"}'});
   }
   return route.abort();
  });
  const page=await context.newPage();
  const consoleMessages=[];
  page.on('console',message=>consoleMessages.push(message.text()));
  await page.goto(origin+'/');
  const topSignIn=page.locator('#topConnectBtn');
  await expect(topSignIn).toBeVisible();
  await expect(topSignIn).toHaveText('Sign in with Deriv');
  await topSignIn.click();
  await expect(page).toHaveURL(url=>url.origin==='https://oauth.deriv.com'&&url.pathname==='/oauth2/authorize');
  const directAuth=new URL(page.url());
  expect(directAuth.searchParams.get('app_id')).toBe('1089');
  expect(directAuth.searchParams.get('redirect_uri')).toBe(origin+'/');
  expect(directAuth.searchParams.get('scope')).toBe('trade,accounts_read');
  const providerRequest=externalRequests.find(request=>new URL(request.url).origin==='https://oauth.deriv.com');
  expect(providerRequest).toBeDefined();
  expect(providerRequest.referer).toBeNull();
  await page.goto(origin+'/');
  await page.locator('.hamburger').click();
  await page.locator('#mainNav').getByRole('button',{name:'Connect Deriv'}).click();
  const signIn=page.getByRole('button',{name:'Sign in with Deriv'});
  await expect(signIn).toBeVisible();
  await signIn.click();
  await expect(page).toHaveURL(url=>url.origin==='https://oauth.deriv.com'&&url.pathname==='/oauth2/authorize');
  const auth=new URL(page.url());
  expect(auth.origin).toBe('https://oauth.deriv.com');
  expect(auth.pathname).toBe('/oauth2/authorize');
  expect(auth.searchParams.get('app_id')).toBe('1089');
  expect(auth.searchParams.get('redirect_uri')).toBe(origin+'/');
  expect(auth.searchParams.get('response_type')).toBe('token');
  expect(auth.searchParams.get('scope')).toBe('trade,accounts_read');
  expect(auth.searchParams.get('state')).toMatch(/^[a-f0-9]{64}$/);
  await expect(page.getByText(/does not sync bot settings or resume a bot from another device/)).toBeVisible();
  expect(context.pages()).toHaveLength(1);

  const callbackToken='synthetic-callback-token-sentinel';
  await page.goto(origin+'/');
  const expectedState='0123456789abcdef'.repeat(4);
  await page.evaluate(({appId,state})=>{localStorage.setItem('dbx_appid',appId);sessionStorage.setItem('dbx_oauth_state',state);},{appId:'rest-only-test',state:expectedState});
  const callbackUrl=new URL(origin+'/');
  callbackUrl.searchParams.set('token1',callbackToken);
  callbackUrl.searchParams.set('acct1','VRTC1');
  callbackUrl.searchParams.set('cur1','USD');
  callbackUrl.searchParams.set('token2','synthetic-second-token');
  callbackUrl.searchParams.set('state',expectedState);
  callbackUrl.searchParams.set('keep','ok');
  const callbackResponse=await page.goto(callbackUrl.href);
  expect(callbackResponse.status()).toBe(200);
  expect(callbackResponse.headers()['referrer-policy']).toBe('no-referrer');
  await expect(page).toHaveURL(origin+'/?keep=ok');
  await expect(page.locator('#connectLog')).toContainText('Deriv account request returned HTTP 401.');

  // Only the unavoidable initial callback document request may contain token1.
  const callbackRequests=localRequests.filter(request=>request.url.includes(callbackToken));
  expect(callbackRequests).toHaveLength(1);
  expect(callbackRequests[0].url).toContain('token1='+callbackToken);
  expect(localRequests.filter(request=>request.referer?.includes(callbackToken))).toHaveLength(0);
  const apiRequest=apiRequests.find(request=>request.method==='GET');
  expect(apiRequest).toBeDefined();
  expect(new URL(apiRequest.url).search).toBe('');
  expect(apiRequest.authorization).toBe('Bearer '+callbackToken);
  expect(apiRequest.referer).toBeNull();
  expect(externalRequests.every(request=>!request.referer||!request.referer.includes(callbackToken))).toBe(true);
  expect(externalRequests.filter(request=>request.url.includes(callbackToken))).toHaveLength(0);
  await expect(page.locator('#connectLog')).not.toContainText(callbackToken);
  expect(consoleMessages.join('\n')).not.toContain(callbackToken);

  // The callback entry is replaced, not left behind as a token-bearing history URL.
  await page.goBack();
  await expect(page).toHaveURL(origin+'/');
  await page.goForward();
  await expect(page).toHaveURL(origin+'/?keep=ok');
 }finally{
  await context.close();
  await new Promise(resolve=>server.close(resolve));
 }
});
