'use strict';
const assert=require('node:assert/strict');
const WebSocket=require('ws');
const http=require('node:http');
const {WebSocketServer}=WebSocket;
const {createOAuthManager}=require('../server/oauth.cjs');
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const {createReadOnlyServer}=require('../server/readonly-server.cjs');
const once=(target,event)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timeout: '+event)),4000);target.once(event,(...values)=>{clearTimeout(timer);resolve(values);});});
(async()=>{
 const origin='https://app.example', token='mock-private-oauth-token';let tokenCalls=0, brokerCalls=[], holdAccounts=false, releaseAccounts, accountsStarted;
 const manager=createOAuthManager({clientId:'example-client',origin,fetchImpl:async(url,opts)=>{assert.equal(url,'https://auth.deriv.com/oauth2/token');assert.equal(opts.body.get('code'),'mock-auth-code');tokenCalls++;return new Response(JSON.stringify({access_token:token,token_type:'Bearer',expires_in:3600}));}});
 const accounts=createDerivAccounts({manager,fetchImpl:async(url,opts)=>{assert.equal(opts.headers.Authorization,'Bearer '+token);brokerCalls.push({url,method:opts.method});if(holdAccounts && !url.endsWith('/otp')){accountsStarted();return new Promise(resolve=>{releaseAccounts=resolve});}return new Response(JSON.stringify(url.endsWith('/otp')?{data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock-private-otp'}}:{data:[{account_id:'DEMO1',account_type:'demo',status:'active',currency:'USD',balance:100}]}));}});
 const broker=new WebSocketServer({port:0,host:'127.0.0.1'});await once(broker,'listening');const messages=[];
 broker.on('connection',socket=>socket.on('message',raw=>{const m=JSON.parse(raw);messages.push(m);if(m.ticks)socket.send(JSON.stringify({req_id:m.req_id,tick:{symbol:m.ticks,quote:123.45,pip_size:2}}));}));
 const server=createReadOnlyServer({origin,manager,accounts,connectUpstream:()=>new WebSocket(`ws://127.0.0.1:${broker.address().port}`)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 const request=(p,opts={})=>new Promise((resolve,reject)=>{
  const req=http.request(base+p,{method:opts.method||'GET',headers:{Host:'app.example',...opts.headers}},r=>{
   const parts=[];r.on('data',part=>parts.push(part));r.on('end',()=>{const headers=new Headers();for(const [key,value] of Object.entries(r.headers)){if(Array.isArray(value))value.forEach(v=>headers.append(key,v));else if(value!==undefined)headers.set(key,value);}resolve(new Response(Buffer.concat(parts),{status:r.statusCode,headers}));});
  });req.on('error',reject);req.end();
 });
 const extract=(r,name)=>r.headers.getSetCookie().find(x=>x.startsWith(name+'='))?.split(';')[0];
 let ws;
 try{
  assert.equal((await request('/')).status,200);assert.equal((await request('/app.js')).headers.get('content-type'),'text/javascript; charset=utf-8');assert.equal((await request('/server/oauth.cjs')).status,404);assert.equal((await request('/package.json')).status,404);
  assert.equal((await request('/',{headers:{Host:'wrong.example'}})).status,403);
  assert.equal((await request('/auth/accounts')).status,401);assert.equal(brokerCalls.length,0);
  const start=await request('/auth/start',{method:'POST',headers:{Origin:origin}});assert.equal(start.status,303);const pending=extract(start,'__Host-deriv_oauth');const state=new URL(start.headers.get('location')).searchParams.get('state');
  const callback=await request('/auth/callback?state='+state+'&code=mock-auth-code',{headers:{Cookie:pending}});assert.equal(callback.status,303);assert.equal(callback.headers.get('location'),'/oauth-preview?status=complete');assert.equal(tokenCalls,1);const cookie=extract(callback,'__Host-deriv_session');assert.ok(cookie);
  const preview=await request(callback.headers.get('location'),{headers:{Cookie:cookie}});assert.equal(preview.status,200);assert.equal(preview.headers.get('referrer-policy'),'same-origin');assert.match(preview.headers.get('content-security-policy'),/form-action 'self' https:\/\/auth\.deriv\.com/);const previewText=await preview.text();assert.match(previewText,/OAuth connection test/);assert.match(previewText,/name="referrer" content="same-origin"/);assert.doesNotMatch(previewText,/mock-private|mock-auth/);
  assert.equal((await request('/oauth-preview.js')).status,200);assert.equal((await request('/oauth-preview.css')).status,200);assert.equal((await request('/oauth-preview?next=https://evil.test')).status,404);
  const result=await request('/auth/result?status=complete',{headers:{Cookie:cookie}});const resultText=await result.text();assert.match(resultText,/"authenticated":true/);assert.doesNotMatch(resultText,/mock-private|mock-auth/);
  const badOrigin=await request('/auth/accounts',{headers:{Cookie:cookie,Origin:'https://evil.example'}});assert.equal(badOrigin.status,403);assert.equal(brokerCalls.length,0);
  const list=await request('/auth/accounts',{headers:{Cookie:cookie,Origin:origin,'Sec-Fetch-Site':'same-origin'}});assert.equal(list.status,200);assert.equal(list.headers.get('cache-control'),'no-store');const listText=await list.text();assert.match(listText,/DEMO1/);assert.doesNotMatch(listText,/mock-private|token/);
  const socketUrl=`ws://127.0.0.1:${server.address().port}/auth/stream`;ws=new WebSocket(socketUrl,{headers:{Host:'app.example',Origin:origin,Cookie:cookie}});await once(ws,'open');const readyP=once(ws,'message');ws.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));const [ready]=await readyP;assert.match(ready.toString(),/"type":"ready"/);assert.doesNotMatch(ready.toString(),/mock-private|otp|token/);
  const tickP=once(ws,'message');ws.send(JSON.stringify({ticks:'R_75',subscribe:1,req_id:1}));const [tick]=await tickP;assert.equal(JSON.parse(tick.toString()).tick.quote,123.45);
  const rejectedP=once(ws,'message');ws.send(JSON.stringify({buy:'x',price:1,req_id:2}));const [rejected]=await rejectedP;assert.equal(JSON.parse(rejected.toString()).error.code,'RequestRejected');assert.equal(messages.some(m=>m.buy),false);
  holdAccounts=true;let startResolve;const started=new Promise(resolve=>{startResolve=resolve});accountsStarted=startResolve;
  const pendingList=request('/auth/accounts',{headers:{Cookie:cookie,Origin:origin}});await started;
  const closed=once(ws,'close');const logout=await request('/auth/logout',{method:'POST',headers:{Origin:origin,Cookie:cookie}});assert.equal(logout.status,200);
  releaseAccounts(new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',status:'active',currency:'USD',balance:100}]})));
  const late=await pendingList;assert.equal(late.status,401);assert.doesNotMatch(await late.text(),/DEMO1|100/);
  await closed;assert.equal((await request('/auth/accounts',{headers:{Cookie:cookie}})).status,401);
  for(let i=0;i<7;i++)assert.equal((await request('/auth/start',{method:'POST',headers:{Origin:origin,'X-Forwarded-For':`192.0.2.${i}`}})).status,303);
  const limited=await request('/auth/start',{method:'POST',headers:{Origin:origin,'X-Forwarded-For':'198.51.100.1'}});assert.equal(limited.status,429);assert.equal(limited.headers.get('cache-control'),'no-store');assert.doesNotMatch(await limited.text(),/mock-private|mock-auth/);
  assert.equal((await request('/oauth-preview')).status,200);
 }finally{if(ws && ws.readyState!==WebSocket.CLOSED)ws.terminate();await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>broker.close(resolve));}
 console.log('Composed read-only OAuth server integration checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
