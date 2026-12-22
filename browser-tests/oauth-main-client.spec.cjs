'use strict';
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const MAIN='https://derivbot.geekyacedigitalhub.com';
const API='https://oauth-preview.derivbot.geekyacedigitalhub.com';
const MAIN_API='https://oauth.derivbot.geekyacedigitalhub.com';
const AUTH='https://auth.deriv.com';
const apiPattern=/^https:\/\/oauth-preview\.derivbot\.geekyacedigitalhub\.com\/.*$/;
const mainApiPattern=/^https:\/\/oauth\.derivbot\.geekyacedigitalhub\.com\/.*$/;
const mainPattern=/^https:\/\/derivbot\.geekyacedigitalhub\.com(?:\/.*)?$/;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
async function serveMain(route){
 const url=new URL(route.request().url()),relative=url.pathname==='/'?'/index.html':url.pathname;
 const filename=path.join(__dirname,'..',relative);
 try{await route.fulfill({status:200,contentType:mime[path.extname(filename)]||'application/octet-stream',body:fs.readFileSync(filename)});}
 catch{await route.fulfill({status:404,body:'Not found'});}
}
async function installMain(page){
 await page.route(mainPattern,serveMain);
 await page.route(/^https:\/\/fonts\.googleapis\.com\/.*$/,route=>route.fulfill({status:200,contentType:'text/css',body:''}));
 await page.route(/^https:\/\/fonts\.gstatic\.com\/.*$/,route=>route.fulfill({status:200,body:''}));
}
function corsHeaders(){return {'Access-Control-Allow-Origin':MAIN,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Accept, Content-Type','Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','Vary':'Origin'};}
function mainCorsHeaders(){return {...corsHeaders()};}
test('main-site root keeps the production connection UI unless staging mode is explicitly selected',async({page})=>{
 await installMain(page);const previewRequests=[],mainRequests=[];
 await page.route(apiPattern,async route=>{previewRequests.push(new URL(route.request().url()).pathname);await route.fulfill({status:503,headers:corsHeaders(),json:{error:'Not expected'}});});
 await page.route(mainApiPattern,async route=>{mainRequests.push(new URL(route.request().url()).pathname);await route.fulfill({status:200,headers:mainCorsHeaders(),json:{authenticated:false}});});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(MAIN+'/');
 await expect(page.locator('#mainOAuthStatus')).toContainText('Not signed in');
 expect(await page.locator('#serverOAuthTestPanel').evaluate(element=>element.hidden)).toBe(true);
 await page.locator('#topConnectBtn').click();
 await expect(page.locator('#mainOAuthStatus')).toContainText('Confirm that you understand');
 await page.locator('#mainOAuthConsent').check();
 await expect(page.locator('#mainOAuthStatus')).toContainText('Not signed in');
 await expect(page.locator('#oauthLink')).toBeEnabled();
 expect(mainRequests).toEqual(['/auth/session'],'consent changes must not trigger OAuth or any extra backend request');
 await page.locator('#mainOAuthConsent').uncheck();
 await page.locator('#mainNav [data-view="connect"]').click();
 await expect(page.locator('#serverOAuthTestPanel')).toBeHidden();
 await expect(page.locator('#appIdInput')).toBeVisible();
 await expect(page.locator('#tokenInput')).toBeVisible();
 await expect(page.locator('#serverOAuthConsent')).not.toBeChecked();
 expect(previewRequests).toEqual([]);
 expect(mainRequests).toEqual(['/auth/session'],'main page checks its own backend session without starting OAuth');
 expect(errors).toEqual([]);
});
test('production callback status does not activate the demo-only staging panel',async({page})=>{
 await installMain(page);const previewRequests=[],mainRequests=[];
 await page.route(apiPattern,async route=>{previewRequests.push(new URL(route.request().url()).pathname);await route.fulfill({status:503,headers:corsHeaders(),json:{error:'Not expected'}});});
 await page.route(mainApiPattern,async route=>{mainRequests.push(new URL(route.request().url()).pathname);await route.fulfill({status:200,headers:mainCorsHeaders(),json:{authenticated:false}});});
 await page.goto(MAIN+'/?status=complete');
 await expect(page).toHaveURL(MAIN+'/');
 await expect(page.locator('#serverOAuthTestPanel')).toBeHidden();
 await expect(page.locator('#appIdInput')).toBeVisible();
 await expect(page.locator('#mainOAuthStatus')).toContainText('callback returned, but the backend session could not be verified');
 expect(previewRequests).toEqual([]);
 expect(mainRequests).toEqual(['/auth/session']);
});
test('main-site OAuth uses its own backend and never sends a browser-held token to the terminal',async({page})=>{
 await installMain(page);
 let authenticated=false,pendingCookieSeen='',authParameters=null;
 const requests=[],directDerivRequests=[];
 await page.on('request',request=>{const url=new URL(request.url());if(url.hostname==='api.derivws.com'||url.hostname==='ws.derivws.com')directDerivRequests.push(url.href);});
 await page.route(/^https:\/\/(?:api|ws)\.derivws\.com\/.*$/,async route=>{directDerivRequests.push(route.request().url());await route.abort();});
 await page.route(mainApiPattern,async route=>{
  const request=route.request(),url=new URL(request.url()),headers=request.headers();
  requests.push({path:url.pathname,method:request.method(),origin:headers.origin||'',cookie:headers.cookie||'',authorization:headers.authorization||''});
  if(request.method()==='OPTIONS'){await route.fulfill({status:204,headers:mainCorsHeaders()});return;}
  if(url.pathname==='/auth/session'){
   await route.fulfill({status:200,headers:mainCorsHeaders(),json:{authenticated}});return;
  }
  if(url.pathname==='/auth/start'&&request.method()==='POST'){
   const authorization=new URL(AUTH+'/oauth2/auth');
   authorization.search=new URLSearchParams({response_type:'code',client_id:'main-site-client-test',redirect_uri:MAIN_API+'/auth/callback',scope:'trade',state:'s'.repeat(43),code_challenge:'c'.repeat(43),code_challenge_method:'S256'}).toString();
   await route.fulfill({status:200,headers:{...mainCorsHeaders(),'Set-Cookie':'__Host-deriv_oauth=main-pending; Path=/; Secure; HttpOnly; SameSite=Lax'},json:{authorizationUrl:authorization.href}});return;
  }
  if(url.pathname==='/auth/callback'){
   pendingCookieSeen=headers.cookie||'';authenticated=true;
   await route.fulfill({status:200,contentType:'text/html; charset=utf-8',headers:{'Cache-Control':'no-store','Set-Cookie':'__Host-deriv_session=main-session; Path=/; Secure; HttpOnly; SameSite=Lax'},body:`<!doctype html><script>location.replace(${JSON.stringify(MAIN+'/?status=complete')});</script>`});return;
  }
  if(url.pathname==='/auth/accounts'){
   await route.fulfill({status:200,headers:mainCorsHeaders(),json:{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100},{accountId:'REAL1',mode:'real',currency:'EUR',balance:250}]}});return;
  }
  if(url.pathname==='/auth/logout'&&request.method()==='POST'){
   authenticated=false;await route.fulfill({status:200,headers:{...mainCorsHeaders(),'Set-Cookie':'__Host-deriv_session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'},json:{authenticated:false}});return;
  }
  await route.fulfill({status:404,headers:mainCorsHeaders(),json:{error:'Not found'}});
 });
 await page.route(/^https:\/\/auth\.deriv\.com\/oauth2\/auth(?:\?.*)?$/,async route=>{
  const authorization=new URL(route.request().url());authParameters=Object.fromEntries(authorization.searchParams.entries());
  const callback=new URL(authorization.searchParams.get('redirect_uri'));
  callback.searchParams.set('code','mock-main-code');callback.searchParams.set('state',authorization.searchParams.get('state'));
  await route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<!doctype html><script>location.replace(${JSON.stringify(callback.href)});</script>`});
 });
 await page.goto(MAIN+'/');
 await expect(page.locator('#mainOAuthStatus')).toContainText('Not signed in');
 expect(requests.map(request=>request.path)).toEqual(['/auth/session']);
 await page.locator('#mainNav [data-view="connect"]').click();
 await page.locator('#mainOAuthConsent').check();
 await page.locator('#oauthLink').click();
 await expect(page).toHaveURL(MAIN+'/');
 await expect(page.locator('#mainOAuthStatus')).toContainText('Signed in with Deriv');
 await expect(page.locator('#mainOAuthAccountPanel')).toBeVisible();
 await expect(page.locator('#mainOAuthAccount')).toHaveValue('');
 await expect(page.locator('#mainOAuthTerminalStatus')).toContainText('no terminal connection or terminal balance is reported until the server verifies the selected account');
 expect(await page.evaluate(()=>typeof window.connectDerivOAuth),'the adapter must be present so the selected account can be connected').toBe('function');
 expect(await page.evaluate(()=>window.__DERIV_OAUTH_TERMINAL_CONNECTED)).not.toBe(true);
 expect(authParameters).toMatchObject({response_type:'code',client_id:'main-site-client-test',redirect_uri:MAIN_API+'/auth/callback',scope:'trade',code_challenge_method:'S256'});
 expect(authParameters.state).toBe('s'.repeat(43));expect(authParameters.code_challenge).toBe('c'.repeat(43));
 expect(pendingCookieSeen).toContain('__Host-deriv_oauth=main-pending');
 expect(requests.some(request=>request.path==='/auth/start'&&request.method==='POST')).toBe(true);
 expect(requests.some(request=>request.path==='/auth/accounts')).toBe(true);
 expect(requests.some(request=>request.path==='/auth/session'&&request.cookie.includes('__Host-deriv_session=main-session'))).toBe(true);
 expect(requests.every(request=>request.authorization===''),'the browser must never send a Deriv bearer token');
 expect(await page.evaluate(()=>document.cookie)).not.toContain('__Host-deriv_session');
 expect(await page.evaluate(()=>[...Array(localStorage.length)].map((_,i)=>localStorage.getItem(localStorage.key(i))).concat([...Array(sessionStorage.length)].map((_,i)=>sessionStorage.getItem(sessionStorage.key(i)))).join('|'))).not.toContain('main-session');
 expect(directDerivRequests).toEqual([],'the main OAuth flow must not call Deriv REST/WebSocket endpoints from the browser');
 await page.locator('#mainOAuthLogout').click();
 await expect(page.locator('#mainOAuthStatus')).toHaveText('Signed out of the secure Deriv session.');
 expect(requests.some(request=>request.path==='/auth/logout'&&request.method==='POST')).toBe(true);
});
test('demo-only OAuth begins on the main-site root and the callback returns there automatically',async({page,context})=>{
 await installMain(page);
 let authenticated=false,pendingCookieSeen='',authParameters=null;
 const apiRequests=[],mainRequests=[],browserMessages=[],pageErrors=[],directDerivRequests=[];
 await page.route(mainApiPattern,async route=>{mainRequests.push(new URL(route.request().url()).pathname);await route.fulfill({status:503,headers:mainCorsHeaders(),json:{error:'Production client must stay idle in staging'}});});
 await page.on('pageerror',error=>pageErrors.push(error.message));
 await page.on('request',request=>{if(new URL(request.url()).hostname==='api.derivws.com')directDerivRequests.push(new URL(request.url()).pathname);});
 await page.route(/^https:\/\/api\.derivws\.com\/.*$/,async route=>{directDerivRequests.push(new URL(route.request().url()).pathname);await route.abort();});
 await page.route(apiPattern,async route=>{
  const request=route.request(),url=new URL(request.url()),headers=request.headers();
  apiRequests.push({path:url.pathname,method:request.method(),origin:headers.origin||'',cookie:headers.cookie||'',authorization:headers.authorization||'',fetchSite:headers['sec-fetch-site']||''});
  if(request.method()==='OPTIONS'){await route.fulfill({status:204,headers:corsHeaders()});return;}
  if(url.pathname==='/auth/session'){
   await route.fulfill({status:200,headers:corsHeaders(),json:{authenticated}});return;
  }
  if(url.pathname==='/auth/start'&&request.method()==='POST'){
   const authorization=new URL(AUTH+'/oauth2/auth');
   authorization.search=new URLSearchParams({response_type:'code',client_id:'staging-browser-test',redirect_uri:API+'/auth/callback',scope:'trade',state:'s'.repeat(43),code_challenge:'c'.repeat(43),code_challenge_method:'S256'}).toString();
   await route.fulfill({status:200,headers:{...corsHeaders(),'Set-Cookie':'__Host-deriv_oauth=mock-pending; Path=/; Secure; HttpOnly; SameSite=Lax'},json:{authorizationUrl:authorization.href}});return;
  }
  if(url.pathname==='/auth/callback'){
   pendingCookieSeen=headers.cookie||'';authenticated=true;
   // As above, a renderer redirect lets Playwright intercept the synthetic return to the main site.
   await route.fulfill({status:200,contentType:'text/html; charset=utf-8',headers:{'Cache-Control':'no-store','Set-Cookie':'__Host-deriv_session=mock-session; Path=/; Secure; HttpOnly; SameSite=Lax'},body:`<!doctype html><script>location.replace(${JSON.stringify(MAIN+'/?status=complete')});</script>`});return;
  }
  if(url.pathname==='/auth/accounts'){
   await route.fulfill({status:200,headers:corsHeaders(),json:{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}]}});return;
  }
  if(url.pathname==='/auth/logout'&&request.method()==='POST'){
   authenticated=false;
   await route.fulfill({status:200,headers:{...corsHeaders(),'Set-Cookie':'__Host-deriv_session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'},json:{authenticated:false}});return;
  }
  await route.fulfill({status:404,headers:corsHeaders(),json:{error:'Not found'}});
 });
 await page.route(/^https:\/\/auth\.deriv\.com\/oauth2\/auth(?:\?.*)?$/,async route=>{
  const authorization=new URL(route.request().url());authParameters=Object.fromEntries(authorization.searchParams.entries());
  const callback=new URL(authorization.searchParams.get('redirect_uri'));
  callback.searchParams.set('code','synthetic-browser-code');callback.searchParams.set('state',authorization.searchParams.get('state'));
  // Chromium does not route the next hop after a mocked 3xx through Playwright's route handlers.
  // Use a browser-side redirect so the synthetic callback is still intercepted and never reaches the network.
  await route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<!doctype html><script>location.replace(${JSON.stringify(callback.href)});</script>`});
 });
 await page.routeWebSocket(API.replace('https:','wss:')+'/auth/stream',socket=>{
  socket.onMessage(raw=>{
   let message;try{message=JSON.parse(String(raw));}catch{return;}
   browserMessages.push(message);
   if(message.mode==='demo'&&message.accountId==='DEMO1')socket.send(JSON.stringify({type:'ready',account:{accountId:'DEMO1',mode:'demo',currency:'USD'}}));
   else if(message.ticks==='R_75'&&message.subscribe===1)socket.send(JSON.stringify({req_id:message.req_id,tick:{symbol:'R_75',quote:123.45,pip_size:2}}));
  });
 });
 await page.goto(MAIN+'/?deriv_oauth=staging');
 await expect(page.locator('#serverOAuthTestPanel')).toBeVisible();
 await expect(page.locator('#serverOAuthConsent')).not.toBeChecked();
 await expect(page.locator('#serverOAuthStart')).toBeDisabled();
 await expect(page.locator('#appIdInput')).toBeHidden();
 await expect(page.locator('#tokenInput')).toBeHidden();
 await expect(page.locator('#btnRealAcc')).toBeHidden();
 await expect(page.locator('#sidebar')).toBeHidden();
 await expect(page.locator('header.topbar')).toBeHidden();
 await expect(page.locator('#view-connect > .grid-2')).toBeHidden();
 await expect(page.locator('#view-trade')).toBeHidden();
 await expect(page.locator('#view-autotrader')).toBeHidden();
 await expect(page.locator('#tradeConfirmDialog')).toBeHidden();
 await page.evaluate(()=>window.showView('trade'));
 await expect(page.locator('#view-trade')).toBeHidden();
 await page.evaluate(()=>{window.buyContract();window.startAutoTrader();});
 await expect(page.locator('#serverOAuthStatus')).toContainText('Not signed in');
 expect(apiRequests.some(request=>request.path==='/auth/start')).toBe(false,'loading staging mode must not initiate an OAuth request');
 await page.locator('#serverOAuthConsent').check();
 await expect(page.locator('#serverOAuthStart')).toBeEnabled();
 await page.locator('#serverOAuthStart').click();
 await expect(page).toHaveURL(MAIN+'/?deriv_oauth=staging');
 await expect(page.locator('#serverOAuthStatus')).toHaveText('Signed in. Only demo accounts are available in this test.');
 await expect(page.locator('#serverOAuthAccountPanel')).toBeVisible();
 await expect(page.locator('#serverOAuthLogout')).toBeVisible();
 expect(authParameters).toMatchObject({response_type:'code',scope:'trade',code_challenge_method:'S256'});
 expect(authParameters.redirect_uri).toBe(API+'/auth/callback');
 expect(authParameters.code_challenge).toBe('c'.repeat(43));
 expect(pendingCookieSeen).toContain('__Host-deriv_oauth=mock-pending');
 const requestsToStaging=apiRequests.filter(request=>request.origin===MAIN);
 expect(requestsToStaging.some(request=>request.path==='/auth/start'&&request.method==='POST')).toBe(true);
 const sessionRequests=requestsToStaging.filter(request=>request.path==='/auth/session');
 expect(sessionRequests.length).toBeGreaterThanOrEqual(2,'the root loads once before sign-in and again after callback return');
 expect(sessionRequests.some(request=>request.cookie.includes('__Host-deriv_session=mock-session'))).toBe(true,'the HttpOnly session cookie must reach the staging API after callback');
 expect(requestsToStaging.every(request=>request.authorization===''),'browser must not receive or send an access token');
 expect(await page.evaluate(()=>document.cookie)).not.toContain('__Host-deriv_session');
 expect(await page.evaluate(()=>[...Array(localStorage.length)].map((_,i)=>localStorage.getItem(localStorage.key(i))).concat([...Array(sessionStorage.length)].map((_,i)=>sessionStorage.getItem(sessionStorage.key(i)))).join('|'))).not.toContain('mock-session');
 await page.locator('#serverOAuthAccount').selectOption('DEMO1');
 await page.locator('#serverOAuthConnect').click();
 await expect(page.locator('#serverOAuthFeedStatus')).toContainText('Connected to demo market data');
 await expect(page.locator('#serverOAuthLastTick')).toContainText('123.45');
 expect(browserMessages).toEqual([{accountId:'DEMO1',mode:'demo'},{ticks:'R_75',subscribe:1,req_id:1}]);
 expect(browserMessages.some(message=>Object.hasOwn(message,'buy'))).toBe(false);
 expect(directDerivRequests).toEqual([],'the staging browser client must not call Deriv account/trading APIs directly');
 expect(mainRequests).toEqual([],'the staging mode must not contact the main-site OAuth backend');
 await page.locator('#serverOAuthLogout').click();
 await expect(page.locator('#serverOAuthStatus')).toHaveText('Signed out; the staging OAuth session was cleared.');
 await expect(page.locator('#serverOAuthAccountPanel')).toBeHidden();
 await page.locator('#serverOAuthExit').click();
 await expect(page).toHaveURL(MAIN+'/');
 await page.locator('#mainNav [data-view="connect"]').click();
 await expect(page.locator('#serverOAuthTestPanel')).toBeHidden();
 await expect(page.locator('#appIdInput')).toBeVisible();
 expect(pageErrors).toEqual([]);
});
