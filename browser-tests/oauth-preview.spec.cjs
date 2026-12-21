'use strict';
const {test,expect}=require('@playwright/test');
const net=require('node:net');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {createOAuthManager}=require('../server/oauth.cjs');
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const {createReadOnlyServer}=require('../server/readonly-server.cjs');
async function freePort(){
 const s=net.createServer();await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;
}
let server,broker,origin,requests,serverSockets,browserErrors,browserRequests,certDir,tls;
test.use({ignoreHTTPSErrors:true}); // Only for the ephemeral self-signed test certificate.
test.beforeAll(()=>{
 certDir=fs.mkdtempSync(path.join(os.tmpdir(),'oauth-browser-tls-'));
 const key=path.join(certDir,'key.pem'),cert=path.join(certDir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost'],{stdio:'ignore'});
 tls={key:fs.readFileSync(key),cert:fs.readFileSync(cert)};
});
test.afterAll(()=>{if(certDir)fs.rmSync(certDir,{recursive:true,force:true});});
test.beforeEach(async()=>{
 const port=await freePort();origin=`https://127.0.0.1:${port}`;requests=[];browserErrors=[];browserRequests=[];
 const manager=createOAuthManager({clientId:'browser-test-client',origin,fetchImpl:async(url,opts)=>{
  expect(url).toBe('https://oauth.deriv.com/oauth2/token');expect(opts.body.get('code')).toBe('browser-test-code');expect(opts.body.get('code_verifier')).toBeTruthy();
  return new Response(JSON.stringify({access_token:'browser-test-private-token',token_type:'Bearer',expires_in:3600}));
 }});
 const accounts=createDerivAccounts({manager,derivAppId:'browser-test-app',fetchImpl:async(url,opts)=>{
  expect(opts.headers.Authorization).toBe('Bearer browser-test-private-token');
  expect(opts.headers['Deriv-App-ID']).toBe('browser-test-app');
  if(url.endsWith('/otp'))return new Response(JSON.stringify({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=browser-test-private-otp'}}));
  return new Response(JSON.stringify({data:[{account_id:'TESTDEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));
 }});
 broker=new WebSocketServer({port:0,host:'127.0.0.1'});await new Promise(resolve=>broker.once('listening',resolve));
 broker.on('connection',ws=>ws.on('message',raw=>{const msg=JSON.parse(raw);requests.push(msg);if(msg.ticks)ws.send(JSON.stringify({req_id:msg.req_id,tick:{symbol:msg.ticks,quote:123.45,pip_size:2},subscription:{id:'browser-test-sub'}}));}));
 server=createReadOnlyServer({origin,manager,accounts,previewOnly:true,tls,connectUpstream:()=>new WebSocket(`ws://127.0.0.1:${broker.address().port}`)});
 serverSockets=new Set();server.on('connection',socket=>{serverSockets.add(socket);socket.on('close',()=>serverSockets.delete(socket));});
 await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
});
test.afterEach(async({page},info)=>{
 if(info.status!==info.expectedStatus){
  try{const u=new URL(page.url());console.log('Browser failure location:',u.origin+u.pathname);console.log('Browser failure text:',(await page.locator('body').innerText()).slice(0,400));console.log('Browser console errors:',JSON.stringify(browserErrors));console.log('Login request details:',JSON.stringify(browserRequests));}catch{}
 }
 if(broker)broker.clients.forEach(socket=>socket.terminate());
 if(server){serverSockets?.forEach(socket=>socket.destroy());await new Promise(resolve=>server.close(resolve));}
 if(broker)await new Promise(resolve=>broker.close(resolve));
});
test('OAuth login, read-only tick and logout work in the browser',async({page,context})=>{
 const failures=[];page.on('pageerror',error=>{failures.push(error.message);browserErrors.push(error.message)});page.on('console',msg=>{if(msg.type()==='error')browserErrors.push(msg.text());});
 const socketUrls=[];page.on('websocket',socket=>socketUrls.push(socket.url()));
 page.on('request',request=>{if(new URL(request.url()).pathname==='/auth/start'){const h=request.headers();browserRequests.push({method:request.method(),origin:h.origin,fetchSite:h['sec-fetch-site'],contentLength:h['content-length'],transfer:h['transfer-encoding'],postData:request.postData()});}});
 page.on('response',response=>{const u=new URL(response.url());browserRequests.push({response:u.origin+u.pathname,status:response.status()});});page.on('requestfailed',request=>{const u=new URL(request.url());browserRequests.push({failed:u.origin+u.pathname,error:request.failure()?.errorText});});
 await page.route('https://oauth.deriv.com/oauth2/authorize?**',async route=>{
  const auth=new URL(route.request().url());expect(auth.searchParams.get('scope')).toBe('trade');expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
  const callback=new URL(auth.searchParams.get('redirect_uri'));callback.searchParams.set('code','browser-test-code');callback.searchParams.set('state',auth.searchParams.get('state'));
  await route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><script>location.replace(${JSON.stringify(callback.href)})</script>`});
 });
 await page.goto(origin+'/oauth-preview');
 await expect(page.getByRole('button',{name:'Sign in with Deriv'})).toBeVisible();
 await page.getByRole('button',{name:'Sign in with Deriv'}).click();
 await expect(page.locator('#authStatus')).toContainText('Signed in');
 await expect(page.locator('#accountPanel')).toBeVisible();
 const cookies=await context.cookies(origin), session=cookies.find(c=>c.name==='__Host-deriv_session');
 expect(session).toMatchObject({httpOnly:true,secure:true,sameSite:'Lax'});
 expect(await page.evaluate(()=>document.cookie)).not.toContain('__Host-deriv_session');
 await page.locator('#accountSelect').selectOption('0');
 await page.getByRole('button',{name:'Connect market feed'}).click();
 await expect(page.locator('#lastPrice')).toContainText('123.45');
 expect(socketUrls).toHaveLength(1);expect(socketUrls[0]).toBe(origin.replace('https:','wss:')+'/auth/stream');
 expect(requests.some(r=>r.ticks==='R_75')).toBe(true);expect(requests.some(r=>r.buy)).toBe(false);
 expect(await page.locator('body').innerText()).not.toContain('browser-test-private');
 // Cross-site form submissions must not start a login or terminate a session.
 const attacker=await context.newPage();
 await attacker.route('https://attacker.test/',route=>route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><form method="post" action="${origin}/auth/logout"><button>Submit</button></form>`}));
 await attacker.goto('https://attacker.test/');
 await Promise.all([attacker.waitForURL(origin+'/auth/logout'),attacker.getByRole('button',{name:'Submit'}).click()]);
 await expect(attacker.locator('body')).toContainText('Request rejected.');
 expect(await page.evaluate(async()=> (await (await fetch('/auth/session')).json()).authenticated)).toBe(true);
 await attacker.unrouteAll();
 await attacker.route('https://attacker.test/',route=>route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><form method="post" action="${origin}/auth/start"><button>Submit</button></form>`}));
 await attacker.goto('https://attacker.test/');
 await Promise.all([attacker.waitForURL(origin+'/auth/start'),attacker.getByRole('button',{name:'Submit'}).click()]);
 await expect(attacker.locator('body')).toContainText('Request rejected.');
 expect(await page.evaluate(async()=> (await (await fetch('/auth/session')).json()).authenticated)).toBe(true);
 await attacker.close();
 // Signing out in another tab must clear the first tab's stale account and feed.
 const other=await context.newPage();await other.goto(origin+'/oauth-preview');
 await expect(other.getByRole('button',{name:'Sign out'})).toBeVisible();
 await other.getByRole('button',{name:'Sign out'}).click();await expect(other.locator('#authStatus')).toHaveText('Signed out.');
 await other.close();await page.bringToFront();await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(page.locator('#accountPanel')).toBeHidden();await expect(page.getByRole('button',{name:'Sign in with Deriv'})).toBeVisible();
 await expect(page.locator('#lastPrice')).toHaveText('No recent tick received.');
 // A fresh login and explicit sign-out still work in the original tab.
 await page.getByRole('button',{name:'Sign in with Deriv'}).click();await expect(page.locator('#authStatus')).toContainText('Signed in');
 await page.getByRole('button',{name:'Sign out'}).click();
 await expect(page.locator('#authStatus')).toHaveText('Signed out.');
 await expect(page.getByRole('button',{name:'Sign in with Deriv'})).toBeVisible();
 expect((await context.cookies(origin)).some(c=>c.name==='__Host-deriv_session')).toBe(false);
 expect(failures).toEqual([]);
});
