'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const WebSocket=require('ws');
const {readConfig,createPreviewService}=require('../server/preview-entry.cjs');
(async()=>{
 const env={OAUTH_PREVIEW_ENABLE:'1',OAUTH_PREVIEW_ORIGIN:'https://preview.example',OAUTH_PREVIEW_CLIENT_ID:'client-1',OAUTH_PREVIEW_DERIV_APP_ID:'deriv-app-123',PORT:'3000'};
 const config=readConfig(env);assert.deepEqual(config,{origin:'https://preview.example',clientId:'client-1',derivAppId:'deriv-app-123',uiOrigin:'https://preview.example',returnUrl:'https://preview.example/oauth-preview',port:3000,host:'127.0.0.1'});
 const withoutDerivAppId={...env};delete withoutDerivAppId.OAUTH_PREVIEW_DERIV_APP_ID;assert.throws(()=>readConfig(withoutDerivAppId));
 const mainConfig=readConfig({...env,OAUTH_PREVIEW_ORIGIN:'https://oauth-preview.derivbot.example',OAUTH_PREVIEW_UI_ORIGIN:'https://derivbot.example',OAUTH_PREVIEW_RETURN_URL:'https://derivbot.example/'});assert.equal(mainConfig.uiOrigin,'https://derivbot.example');assert.equal(mainConfig.returnUrl,'https://derivbot.example/');
 for(const changes of [{OAUTH_PREVIEW_ENABLE:'0'},{OAUTH_PREVIEW_ORIGIN:'http://localhost:3000'},{OAUTH_PREVIEW_ORIGIN:'https://preview.example/path'},{OAUTH_PREVIEW_ORIGIN:'https://user:pass@preview.example'},{OAUTH_PREVIEW_UI_ORIGIN:'https://other.example'},{OAUTH_PREVIEW_UI_ORIGIN:'https://preview.example/path'},{OAUTH_PREVIEW_RETURN_URL:'https://evil.example/'},{OAUTH_PREVIEW_RETURN_URL:'https://preview.example/?next=https://evil.example'},{OAUTH_PREVIEW_CLIENT_ID:'x?secret=1'},{OAUTH_PREVIEW_DERIV_APP_ID:'bad\r\nHeader: injected'},{OAUTH_PREVIEW_DERIV_APP_ID:''},{PORT:'0'},{PORT:'65536'},{OAUTH_PREVIEW_LISTEN:'example.com'}])assert.throws(()=>readConfig({...env,...changes}));
 assert.equal(readConfig({...env,OAUTH_PREVIEW_LISTEN:'0.0.0.0'}).host,'0.0.0.0');
 let otpCalls=0,upstreamCalls=0;
 const fetchImpl=async(url,opts={})=>{
  if(url==='https://oauth.deriv.com/oauth2/token')return new Response(JSON.stringify({access_token:'preview-test-token',token_type:'Bearer',expires_in:3600}),{status:200});
  if(url==='https://api.derivws.com/trading/v1/options/accounts'){
   assert.equal(opts.headers.Authorization,'Bearer preview-test-token');
   assert.equal(opts.headers['Deriv-App-ID'],'deriv-app-123');
   return new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'},{account_id:'REAL1',account_type:'real',currency:'USD',balance:200,status:'active'}]}),{status:200});
  }
  if(url.endsWith('/otp')){otpCalls++;assert.equal(opts.headers['Deriv-App-ID'],'deriv-app-123');return new Response(JSON.stringify({data:{url:'wss://api.derivws.com/trading/v1/options/ws/real?otp=should-not-be-requested'}}),{status:200});}
  throw Error('Unexpected mock URL');
 };
 const server=createPreviewService(config,{fetchImpl,connectUpstream:()=>{upstreamCalls++;throw Error('No upstream should be opened for a real account');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const request=(path,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:server.address().port,path,method,headers:{Host:'preview.example',...headers}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));});
  req.on('error',reject);if(body!==undefined)req.write(body);req.end();
 });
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
  const health=await request('/health',{headers:{Host:'derivbot-staging-check.onrender.com:10000'}});assert.equal(health.status,200);assert.equal(health.body,'');
  assert.equal((await request('/oauth-preview',{headers:{Host:'derivbot-staging-check.onrender.com'}})).status,403,'only the empty health response bypasses the exact-origin Host check');
  assert.equal((await request('/oauth-preview')).status,200);assert.equal((await request('/oauth-preview.js')).status,200);
  for(const path of ['/index.html','/app.js','/style.css','/server/oauth.cjs','/package.json'])assert.equal((await request(path)).status,404);
  assert.deepEqual(JSON.parse((await request('/auth/session')).body),{authenticated:false});
  const start=await request('/auth/start',{method:'POST',headers:{Origin:config.origin,Accept:'application/json'}});assert.equal(start.status,200);
  const authorization=new URL(JSON.parse(start.body).authorizationUrl),state=authorization.searchParams.get('state');
  const pending=(start.headers['set-cookie']||[]).find(value=>value.startsWith('__Host-deriv_oauth='))?.split(';')[0];assert.ok(state&&pending);
  const callback=await request('/auth/callback?'+new URLSearchParams({state,code:'mock-auth-code'}),{headers:{Cookie:pending}});assert.equal(callback.status,303);
  const sessionCookie=(callback.headers['set-cookie']||[]).find(value=>value.startsWith('__Host-deriv_session='))?.split(';')[0];assert.ok(sessionCookie);
  const listed=await request('/auth/accounts',{headers:{Cookie:sessionCookie,Origin:config.origin,'Sec-Fetch-Site':'same-origin'}});assert.equal(listed.status,200);
  assert.deepEqual(JSON.parse(listed.body),{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}]});assert.doesNotMatch(listed.body,/REAL1|real/);
  const realSocket=new WebSocket(`ws://127.0.0.1:${server.address().port}/auth/stream`,{headers:{Host:'preview.example',Origin:config.origin,Cookie:sessionCookie}});
  await new Promise((resolve,reject)=>{realSocket.once('open',resolve);realSocket.once('error',reject);});
  const closed=new Promise(resolve=>realSocket.once('close',resolve));realSocket.send(JSON.stringify({accountId:'REAL1',mode:'real'}));await closed;
  assert.equal(otpCalls,0);assert.equal(upstreamCalls,0,'preview must not request a real-account OTP or connect to a real account');
 }finally{await new Promise(resolve=>server.close(resolve));}
 const mainServer=createPreviewService(mainConfig,{fetchImpl});await new Promise(resolve=>mainServer.listen(0,'127.0.0.1',resolve));
 try{
  const lostCallback=await new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port:mainServer.address().port,path:'/auth/callback?error=access_denied',headers:{Host:new URL(mainConfig.origin).host}},res=>{res.resume();res.on('end',()=>resolve(res));});req.on('error',reject);req.end();});
  assert.equal(lostCallback.statusCode,303);assert.equal(lostCallback.headers.location,mainConfig.returnUrl+'?status=failed');
 }finally{await new Promise(resolve=>mainServer.close(resolve));}
 console.log('Read-only preview entry checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
