'use strict';
// Main terminal UI with in-browser synthetic responses only. No Google, Deriv,
// credentials, network broker, shared DB, real trading or production backend.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const origin='https://terminal.example.test';
test('main terminal shared-account panel navigates mock sign-in and link without activating trading',async({page})=>{
 const source=fs.readFileSync('index.html','utf8');
 // TEST ONLY. Production must independently design and verify referrer policy,
 // same-origin ingress and callback routing before this panel can be enabled.
 const html=source.replace('id="sharedAccountPanel" data-enabled="false" hidden','id="sharedAccountPanel" data-enabled="true" hidden').replace('<meta name="referrer" content="no-referrer">','<meta name="referrer" content="same-origin">');
 expect(html).not.toBe(source);
 let authenticated=false,linked=false;const posts=[];
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin)return route.abort();
  const common={'cache-control':'no-store','referrer-policy':'same-origin'};
  const respond=(body,type='application/json',status=200,extra={})=>route.fulfill({status,headers:{...common,'content-type':type,...extra},body:typeof body==='string'?body:JSON.stringify(body)});
  if(req.method()==='GET'&&url.pathname==='/terminal-test')return respond(html,'text/html');
  if(req.method()==='GET'&&['/app.js','/style.css'].includes(url.pathname))return respond(fs.readFileSync('.'+url.pathname,'utf8'),url.pathname.endsWith('.js')?'application/javascript':'text/css');
  if(req.method()==='GET'&&['/login/result','/linked-deriv/result'].includes(url.pathname))return respond('<!doctype html><title>Mock result</title><a href="/terminal-test">Return to terminal</a>','text/html');
  if(req.method()==='GET'&&url.pathname==='/login/session')return respond({authenticated});
  if(req.method()==='GET'&&url.pathname==='/linked-deriv/accounts')return !authenticated?respond({error:'Sign in required.'},'application/json',401):linked?respond({accounts:[{accountId:'VRTC-MOCK',mode:'demo',currency:'USD'}]}):respond({error:'Deriv authorization required.'},'application/json',401);
  if(req.method()==='POST'){
   posts.push({path:url.pathname,origin:req.headers().origin,body:req.postData()});
   if(url.pathname==='/login/start'){authenticated=true;return respond('','text/plain',303,{location:'/login/result?status=complete'});}
   if(url.pathname==='/linked-deriv/start'&&authenticated){linked=true;return respond('','text/plain',303,{location:'/linked-deriv/result?status=complete'});}
   if(url.pathname==='/linked-deriv/unlink'&&authenticated){linked=false;return respond({linked:false});}
   if(url.pathname==='/login/logout'){authenticated=false;return respond({authenticated:false});}
  }
  return respond('Not found','text/plain',404);
 });
 async function openPanel(){
  await page.goto(origin+'/terminal-test');
  await page.locator('[data-view="connect"]').click();
  await expect(page.locator('#sharedAccountPanel')).toBeVisible();
 }
 await openPanel();
 await expect(page.locator('#sharedAccountStatus')).toHaveText('Sign in with Google on this device.');
 await page.locator('#sharedSignin').click();await expect(page).toHaveURL(/\/login\/result\?status=complete$/);
 await page.getByRole('link',{name:'Return to terminal'}).click();await page.locator('[data-view="connect"]').click();
 await expect(page.locator('#sharedAccountStatus')).toHaveText('Deriv authorization is needed or has expired.');
 await page.locator('#sharedLink').click();await expect(page).toHaveURL(/\/linked-deriv\/result\?status=complete$/);
 await page.getByRole('link',{name:'Return to terminal'}).click();await page.locator('[data-view="connect"]').click();
 await expect(page.locator('#sharedAccountList')).toContainText('Demo · VRTC-MOCK · USD');
 await expect(page.locator('#sharedAccountStatus')).toContainText('trading terminal is not connected');
 await expect(page.locator('#connLabel')).toHaveText('Disconnected');
 page.once('dialog',dialog=>dialog.accept());await page.locator('#sharedUnlink').click();
 await expect(page.locator('#sharedAccountStatus')).toHaveText('Deriv authorization is needed or has expired.');
 await page.locator('#sharedSignout').click();await expect(page.locator('#sharedAccountStatus')).toHaveText('Sign in with Google on this device.');
 expect(posts.map(p=>p.path)).toEqual(['/login/start','/linked-deriv/start','/linked-deriv/unlink','/login/logout']);
 for(const post of posts){expect(post.origin).toBe(origin);expect(post.body||'').toBe('');}
});
