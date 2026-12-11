'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {readConfig,createPreviewService}=require('../server/preview-entry.cjs');
(async()=>{
 const env={OAUTH_PREVIEW_ENABLE:'1',OAUTH_PREVIEW_ORIGIN:'https://preview.example',OAUTH_PREVIEW_CLIENT_ID:'client-1',PORT:'3000'};
 const config=readConfig(env);assert.deepEqual(config,{origin:'https://preview.example',clientId:'client-1',port:3000,host:'127.0.0.1'});
 for(const changes of [{OAUTH_PREVIEW_ENABLE:'0'},{OAUTH_PREVIEW_ORIGIN:'http://localhost:3000'},{OAUTH_PREVIEW_ORIGIN:'https://preview.example/path'},{OAUTH_PREVIEW_ORIGIN:'https://user:pass@preview.example'},{OAUTH_PREVIEW_CLIENT_ID:'x?secret=1'},{PORT:'0'},{PORT:'65536'},{OAUTH_PREVIEW_LISTEN:'example.com'}])assert.throws(()=>readConfig({...env,...changes}));
 assert.equal(readConfig({...env,OAUTH_PREVIEW_LISTEN:'0.0.0.0'}).host,'0.0.0.0');
 const server=createPreviewService(config);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const request=path=>new Promise((resolve,reject)=>{const req=http.get({hostname:'127.0.0.1',port:server.address().port,path,headers:{Host:'preview.example'}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));});req.on('error',reject);});
 try{
  const root=await request('/');assert.equal(root.status,303);assert.equal(root.headers.location,'/oauth-preview');
  assert.equal((await request('/oauth-preview')).status,200);assert.equal((await request('/oauth-preview.js')).status,200);
  for(const path of ['/index.html','/app.js','/style.css','/server/oauth.cjs','/package.json'])assert.equal((await request(path)).status,404);
  assert.deepEqual(JSON.parse((await request('/auth/session')).body),{authenticated:false});
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('Read-only preview entry checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
