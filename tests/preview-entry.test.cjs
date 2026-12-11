'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const {readConfig,createPreviewService}=require('../server/preview-entry.cjs');
(async()=>{
 const env={OAUTH_PREVIEW_ENABLE:'1',OAUTH_PREVIEW_ORIGIN:'https://preview.example',OAUTH_PREVIEW_CLIENT_ID:'client-1',PORT:'3000'};
 const config=readConfig(env);assert.deepEqual(config,{origin:'https://preview.example',clientId:'client-1',port:3000,host:'127.0.0.1'});
 for(const changes of [{OAUTH_PREVIEW_ENABLE:'0'},{OAUTH_PREVIEW_ORIGIN:'http://localhost:3000'},{OAUTH_PREVIEW_ORIGIN:'https://preview.example/path'},{OAUTH_PREVIEW_ORIGIN:'https://user:pass@preview.example'},{OAUTH_PREVIEW_CLIENT_ID:'x?secret=1'},{PORT:'0'},{PORT:'65536'},{OAUTH_PREVIEW_LISTEN:'example.com'}])assert.throws(()=>readConfig({...env,...changes}));
 assert.equal(readConfig({...env,OAUTH_PREVIEW_LISTEN:'0.0.0.0'}).host,'0.0.0.0');
 const server=createPreviewService(config);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const request=path=>new Promise((resolve,reject)=>{const req=http.get({hostname:'127.0.0.1',port:server.address().port,path,headers:{Host:'preview.example'}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));});req.on('error',reject);});
 const raw=message=>new Promise((resolve,reject)=>{
  const socket=net.connect(server.address().port,'127.0.0.1');let data='';const timer=setTimeout(()=>{socket.destroy();reject(Error('Response timeout'));},2000);
  socket.on('connect',()=>socket.write(message));socket.on('data',part=>{data+=part.toString();});socket.on('end',()=>{clearTimeout(timer);resolve(data);});socket.on('error',error=>{clearTimeout(timer);reject(error);});
 });
 try{
  for(const headers of ['Content-Length: 999999999','Transfer-Encoding: chunked']){
   const response=await raw(`POST /auth/start HTTP/1.1\r\nHost: preview.example\r\nOrigin: https://preview.example\r\n${headers}\r\n\r\n`);
   assert.match(response,/^HTTP\/1\.1 413/);assert.match(response,/connection: close/i);assert.doesNotMatch(response,/Set-Cookie/i);
  }
  const expectResponse=await raw('POST /auth/start HTTP/1.1\r\nHost: preview.example\r\nExpect: 100-continue\r\nContent-Length: 100\r\n\r\n');assert.match(expectResponse,/^HTTP\/1\.1 417/);assert.doesNotMatch(expectResponse,/100 Continue|Set-Cookie/i);
  const hugeHeader=await raw('GET / HTTP/1.1\r\nHost: preview.example\r\nX-Fill: '+ 'x'.repeat(9000)+'\r\n\r\n');assert.match(hugeHeader,/^HTTP\/1\.1 431/);
  const root=await request('/');assert.equal(root.status,303);assert.equal(root.headers.location,'/oauth-preview');
  assert.equal((await request('/oauth-preview')).status,200);assert.equal((await request('/oauth-preview.js')).status,200);
  for(const path of ['/index.html','/app.js','/style.css','/server/oauth.cjs','/package.json'])assert.equal((await request(path)).status,404);
  assert.deepEqual(JSON.parse((await request('/auth/session')).body),{authenticated:false});
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('Read-only preview entry checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
