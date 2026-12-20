'use strict';
// Real Chromium navigation for the Google identity-only UI. The API is mocked;
// no Google, Deriv, credentials, database, or trades are contacted.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {execFileSync}=require('node:child_process');
const {createGoogleIdentityTestHandler,loadMainAppAssets}=require('../server/google-identity-test-handler.cjs');
test('identity sign-in uses a same-origin confirmation page before its protected POST',async({browser})=>{
 test.setTimeout(45000);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dbx-google-identity-'));let server,context;
 try{
  const keyPath=path.join(tmp,'key.pem'),certPath=path.join(tmp,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyPath,'-out',certPath,'-days','1','-subj','/CN=127.0.0.1'],{stdio:'ignore'});
  const tls={key:fs.readFileSync(keyPath),cert:fs.readFileSync(certPath)};let origin,handler;const starts=[];
  const api=async(req,res)=>{
   if(req.url==='/login/session'&&req.method==='GET'){
    res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json'});res.end('{"authenticated":false}');return;
   }
   if(req.url==='/login/start'){
    starts.push({method:req.method,origin:req.headers.origin||null,site:req.headers['sec-fetch-site']||null,referer:req.headers.referer||null,length:req.headers['content-length']||null,transfer:req.headers['transfer-encoding']||null});
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['sec-fetch-site']!=='same-origin'){
     res.writeHead(403,{'Cache-Control':'no-store','Content-Type':'application/json'});res.end('{"error":"Request rejected."}');return;
    }
    res.writeHead(303,{Location:'/login/result?status=complete','Cache-Control':'no-store'});res.end();return;
   }
   res.writeHead(404,{'Cache-Control':'no-store','Content-Type':'application/json'});res.end('{"error":"Not found."}');
  };
  server=https.createServer(tls,(req,res)=>handler(req,res));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  origin=`https://127.0.0.1:${server.address().port}`;
  handler=createGoogleIdentityTestHandler({origin,api,assets:loadMainAppAssets(),panelMode:'identity-test'});
  context=await browser.newContext({ignoreHTTPSErrors:true});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();await page.goto(origin+'/');
  await page.locator('#mainNav').getByRole('button',{name:'Connect Deriv'}).click();
  await expect(page.locator('#googleIdentityPanel')).toBeVisible();
  await expect(page.locator('#googleIdentityStatus')).toContainText('No Google identity is signed in');
  await page.getByRole('button',{name:'Sign in with Google'}).click();
  await expect(page).toHaveURL(/\/login\/prepare\??$/);
  await expect(page.getByRole('heading',{name:'Continue to Google'})).toBeVisible();
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content','same-origin');
  await page.getByRole('button',{name:'Continue to Google'}).click();
  await expect(page).toHaveURL(origin+'/');
  await expect(page.locator('#googleIdentityStatus')).toContainText('No Google identity is signed in');
  expect(starts).toHaveLength(1);
  expect(starts[0].method).toBe('POST');expect(starts[0].origin).toBe(origin);expect(starts[0].site).toBe('same-origin');
  const prepareReferer=new URL(starts[0].referer);expect(prepareReferer.origin).toBe(origin);expect(prepareReferer.pathname).toBe('/login/prepare');expect(prepareReferer.search).toBe('');expect(starts[0].transfer).toBeNull();
  expect(starts[0].length===null||starts[0].length==='0').toBe(true);
  await expect(page.locator('#sharedAccountPanel')).toBeHidden();
 }finally{
  if(context)await context.close();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(tmp,{recursive:true,force:true});
 }
});
