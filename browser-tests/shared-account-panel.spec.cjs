'use strict';
// Main terminal UI with in-browser synthetic responses only. No Google, Deriv,
// credentials, network broker, shared DB, real trading or production backend.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {execFileSync}=require('node:child_process');
const {createSameOriginTestRouter}=require('../server/same-origin-test-router.cjs');
test('main terminal shared-account panel navigates mock sign-in and link without activating trading',async({browser})=>{
 const source=fs.readFileSync('index.html','utf8');
 // TEST ONLY. The app keeps no-referrer; only the confirmation pages use
 // same-origin. Production ingress and provider redirects remain unverified.
 const html=source.replace('id="sharedAccountPanel" data-enabled="false" hidden','id="sharedAccountPanel" data-enabled="true" hidden');
 expect(html).not.toBe(source);
 let authenticated=false,linked=false,router;const posts=[];
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'shared-panel-'));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(tmp,'key.pem'),'-out',path.join(tmp,'cert.pem'),'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
 const server=https.createServer({key:fs.readFileSync(path.join(tmp,'key.pem')),cert:fs.readFileSync(path.join(tmp,'cert.pem'))},(req,res)=>{
  const url=new URL(req.url,'https://127.0.0.1');
  if(url.pathname.startsWith('/shared/prepare/'))return router(req,res);
  const respond=(body,type='application/json',status=200,extra={})=>{res.writeHead(status,{'cache-control':'no-store','referrer-policy':'no-referrer','content-type':type,...extra});res.end(typeof body==='string'?body:JSON.stringify(body));};
  if(req.method==='GET'&&url.pathname==='/terminal-test')return respond(html,'text/html');
  if(req.method==='GET'&&['/app.js','/style.css'].includes(url.pathname))return respond(fs.readFileSync('.'+url.pathname,'utf8'),url.pathname.endsWith('.js')?'application/javascript':'text/css');
  if(req.method==='GET'&&['/login/result','/linked-deriv/result'].includes(url.pathname))return respond('<!doctype html><title>Mock result</title><a href="/terminal-test#shared-account">Return to terminal</a>','text/html');
  if(req.method==='GET'&&url.pathname==='/login/session')return respond({authenticated});
  if(req.method==='GET'&&url.pathname==='/linked-deriv/accounts')return !authenticated?respond({error:'Sign in required.'},'application/json',401):linked?respond({accounts:[{accountId:'VRTC-MOCK',mode:'demo',currency:'USD',balance:100}]}):respond({error:'Deriv authorization required.'},'application/json',401);
  if(req.method==='POST'){
   let body='';req.on('data',chunk=>{body+=chunk;});req.on('end',()=>{
    posts.push({path:url.pathname,origin:req.headers.origin,referer:req.headers.referer,body});
    if(url.pathname==='/login/start'){authenticated=true;return respond('','text/plain',303,{location:'/login/result?status=complete'});}
    if(url.pathname==='/linked-deriv/start'&&authenticated){linked=true;return respond('','text/plain',303,{location:'/linked-deriv/result?status=complete'});}
    if(url.pathname==='/linked-deriv/unlink'&&authenticated){linked=false;return respond({linked:false});}
    if(url.pathname==='/login/logout'){authenticated=false;return respond({authenticated:false});}
    return respond('Not found','text/plain',404);
   });return;
  }
  return respond('Not found','text/plain',404);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`https://127.0.0.1:${server.address().port}`;
 router=createSameOriginTestRouter({origin,assets:{index:Buffer.from(html),script:fs.readFileSync('app.js'),style:fs.readFileSync('style.css')},api:async()=>{throw Error('Unexpected API dispatch');}});
 const context=await browser.newContext({ignoreHTTPSErrors:true});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const page=await context.newPage();
 try{
 async function openPanel(){
  await page.goto(origin+'/terminal-test');
  await page.locator('[data-view="connect"]').click();
  await expect(page.locator('#sharedAccountPanel')).toBeVisible();
 }
 await openPanel();
 await expect(page.locator('#sharedAccountStatus')).toHaveText('Sign in with Google on this device.');
 await page.locator('#sharedSignin').click();await page.getByRole('button',{name:'Continue to Google'}).click();await expect(page).toHaveURL(/\/login\/result\?status=complete$/);
 await page.getByRole('link',{name:'Return to terminal'}).click();await expect(page.locator('#sharedAccountPanel')).toBeVisible();await expect(page).toHaveURL(/\/terminal-test$/);
 await expect(page.locator('#sharedAccountStatus')).toHaveText('Deriv authorization is needed or has expired.');
 await page.locator('#sharedLink').click();await page.getByRole('button',{name:'Continue to Deriv'}).click();await expect(page).toHaveURL(/\/linked-deriv\/result\?status=complete$/);
 await page.getByRole('link',{name:'Return to terminal'}).click();await expect(page.locator('#sharedAccountPanel')).toBeVisible();await expect(page).toHaveURL(/\/terminal-test$/);
 await expect(page.locator('#sharedAccountList')).toContainText('Demo · VRTC-MOCK · balance USD 100');
 await expect(page.locator('#sharedAccountStatus')).toContainText('trading terminal is not connected');
 await expect(page.locator('#connLabel')).toHaveText('Disconnected');
 page.once('dialog',dialog=>dialog.accept());await page.locator('#sharedUnlink').click();
 await expect(page.locator('#sharedAccountStatus')).toHaveText('Deriv authorization is needed or has expired.');
 await page.locator('#sharedSignout').click();await expect(page.locator('#sharedAccountStatus')).toHaveText('Sign in with Google on this device.');
 expect(posts.map(p=>p.path)).toEqual(['/login/start','/linked-deriv/start','/linked-deriv/unlink','/login/logout']);
 for(const post of posts){expect(post.origin).toBe(origin);expect(post.body||'').toBe('');}
 for(const post of posts.filter(p=>['/linked-deriv/unlink','/login/logout'].includes(p.path)))expect(post.referer).toBe(origin+'/');
 }finally{await context.close();await new Promise(resolve=>server.close(resolve));fs.rmSync(tmp,{recursive:true,force:true});}
});
