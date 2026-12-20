'use strict';
// Only a local, unauthenticated placeholder. No real credentials or broker.
const assert=require('node:assert/strict'),http=require('node:http'),{spawnSync}=require('node:child_process');
const {createPlaceholderServer,startPlaceholder}=require('../server/staging-placeholder.cjs');
(async()=>{
 for(const env of [{},{ENABLE_STAGING_PLACEHOLDER:'1'},{ENABLE_STAGING_PLACEHOLDER:'0',PORT:'3000'},{ENABLE_STAGING_PLACEHOLDER:'1',PORT:'0'},{ENABLE_STAGING_PLACEHOLDER:'1',PORT:'65536'},{ENABLE_STAGING_PLACEHOLDER:'1',PORT:'3000x'}])assert.throws(()=>startPlaceholder(env),/configuration invalid/);
 const child=spawnSync(process.execPath,['server/staging-placeholder.cjs'],{env:{PATH:process.env.PATH},encoding:'utf8'});assert.equal(child.status,1);assert.match(child.stderr,/configuration invalid/);
 const server=createPlaceholderServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 function request(path,method='GET',headers={}){return new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:server.address().port,path,method,headers},res=>{let body='';res.setEncoding('utf8');res.on('data',v=>body+=v);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});
  req.setTimeout(4000,()=>req.destroy(Error('timeout')));req.on('error',reject);req.end();
 });}
 try{
  const root=await request('/');assert.equal(root.status,200);assert.match(root.body,/placeholder only/);assert.match(root.body,/No login/);assert.equal(root.headers['cache-control'],'no-store');assert.equal(root.headers['referrer-policy'],'no-referrer');
  assert.equal((await request('/health')).status,200);
  for(const path of ['/health?x=secret','/login/start','/login/callback?code=mock-secret','/auth/callback?token=mock-secret','/linked-deriv/accounts','/app.js']){
   const res=await request(path);assert.equal(res.status,404);assert.doesNotMatch(res.body,/mock-secret/);
  }
  assert.equal((await request('/','POST')).status,405);
  const body=await request('/','POST',{'Content-Length':'1'});assert.equal(body.status,413);assert.equal(body.headers.connection,'close');
  assert.equal((await request('/','POST',{Expect:'100-continue','Content-Length':'1'})).status,417);
  assert.equal((await request('/', 'GET',{'X-Large':'x'.repeat(9000)})).status,431);
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('Local staging placeholder checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
