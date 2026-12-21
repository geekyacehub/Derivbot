'use strict';
// Real local HTTP transport, current static assets and a synthetic API handler.
// No provider, network outside loopback, credentials, deployment or trading.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {createSameOriginTestRouter}=require('../server/same-origin-test-router.cjs');
const {createSharedAccountServer}=require('../server/shared-account-server.cjs');
(async()=>{
 const assets={index:fs.readFileSync('index.html'),script:fs.readFileSync('app.js'),style:fs.readFileSync('style.css')};
 const origin='https://app.example',calls=[];
 const api=async(req,res)=>{calls.push({url:req.url,method:req.method});res.writeHead(204,{'Cache-Control':'no-store'});res.end();};
 assert.throws(()=>createSameOriginTestRouter({origin:'http://app.example',assets,api}));
 assert.throws(()=>createSameOriginTestRouter({origin,assets:{...assets,script:Buffer.alloc(0)},api}));
 for(const bad of ['http://127.0.0.2:1234','https://127.0.0.1:1234','https://evil.example','https://127.0.0.2:1234/path'])assert.throws(()=>createSameOriginTestRouter({origin,assets,api,localTestProviderOrigin:bad}),/Invalid test provider/);
 const router=createSameOriginTestRouter({origin,assets,api}),server=createSharedAccountServer({origin,handler:router});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 function request(path,method='GET',headers={}){return new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,path,method,headers:{Host:'app.example',...headers}},res=>{let body='';res.setEncoding('utf8');res.on('data',v=>body+=v);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});
  req.setTimeout(4000,()=>req.destroy(Error('timeout')));req.on('error',reject);req.end();
 });}
 try{
  const home=await request('/');assert.equal(home.status,200);assert.match(home.body,/DerivBot/);assert.equal(home.headers['referrer-policy'],'no-referrer');assert.equal(home.headers['cache-control'],'no-cache');
  assert.equal((await request('/index.html')).body,home.body);
  // Keep the existing browser callback reachable during any future migration;
  // the app itself removes this simulated token from the address on startup.
  const legacy=await request('/?token1=synthetic-token');assert.equal(legacy.status,200);assert.doesNotMatch(legacy.body,/synthetic-token/);assert.equal(legacy.headers['referrer-policy'],'no-referrer');
  const script=await request('/app.js?v=synthetic');assert.equal(script.status,200);assert.match(script.headers['content-type'],/javascript/);assert.equal(script.body,assets.script.toString());
  assert.equal((await request('/style.css?v=synthetic')).status,200);
  assert.equal((await request('/','POST')).status,405);
  for(const path of ['/login/start','/login/callback?code=mock&state=mock','/login/session','/login/logout','/linked-deriv/start','/linked-deriv/accounts','/linked-deriv/unlink','/auth/callback?code=mock&state=mock'])assert.equal((await request(path)).status,204);
  assert.equal(calls.length,8);
  for(const [path,action,provider] of [['/shared/prepare/google','/login/start','https://accounts.google.com'],['/shared/prepare/deriv','/linked-deriv/start','https://oauth.deriv.com']]){
   const result=await request(path);assert.equal(result.status,200);assert.equal(result.headers['referrer-policy'],'same-origin');assert.equal(result.headers['cache-control'],'no-store');assert.ok(result.headers['content-security-policy'].includes(provider));assert.ok(result.body.includes(`method="post" action="${action}"`));assert.doesNotMatch(result.body,/<script|token=|code=/);
   assert.equal((await request(path+'?redirect=https://evil.example')).status,400);
   assert.equal((await request(path,'POST')).status,400);
  }
  for(const path of ['/login/result?status=complete','/linked-deriv/result?status=failed']){
   const result=await request(path);assert.equal(result.status,200);assert.match(result.body,/Test only/);assert.match(result.body,/href="\/#shared-account"/);assert.doesNotMatch(result.body,/code=|state=|token=/);assert.equal(result.headers['cache-control'],'no-store');assert.equal(result.headers['referrer-policy'],'no-referrer');assert.match(result.headers['content-security-policy'],/default-src 'none'/);
  }
  for(const path of ['/login/result','/login/result?status=complete&status=failed','/login/result?status=complete&token=synthetic','/linked-deriv/result?status=unknown'])assert.equal((await request(path)).status,400);
  for(const path of ['/auth/unknown','/login/unknown','/linked-deriv/unknown','/private','/server/shared-account-api.cjs','/login/%2e%2e/app.js','/foo/../app.js','/%61pp.js','/app.js/']){
   const result=await request(path);assert.equal(result.status,404,path);assert.doesNotMatch(result.body,/DerivBot|synthetic/);
  }
  assert.equal(calls.length,8,'unknown paths never reach API or static index');
  assert.equal((await request('/','GET',{Host:'evil.example'})).status,403);
  assert.equal((await request('/login/session','GET',{'Content-Length':'1'})).status,413);
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('Same-origin test router boundary checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
