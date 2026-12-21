'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const {createReadOnlyUpgrade}=require('../server/readonly-upgrade.cjs');
const session='a'.repeat(43), cookie=`__Host-deriv_session=${session}`, origin='https://example.test';
const once=(emitter,event)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for '+event)),4000);emitter.once(event,(...a)=>{clearTimeout(timer);resolve(a);});});
(async()=>{
 let active=true,otpRequests=0,connections=0;const brokerMessages=[];
 const manager={redirectUri:origin+'/auth/callback',getSession:s=>active&&s===session?{expires:Date.now()+10000}:null,logout:()=>{active=false},withAccessToken:async(s,fn)=>{if(!active||s!==session)return false;await fn('private-oauth-token');return true;}};
 const response=data=>new Response(JSON.stringify(data),{status:200});
 const accounts=createDerivAccounts({manager,demoOnly:true,derivAppId:'test-deriv-app',fetchImpl:async(url,opts)=>{assert.equal(opts.headers.Authorization,'Bearer private-oauth-token');assert.equal(opts.headers['Deriv-App-ID'],'test-deriv-app');if(url.endsWith('/otp')){otpRequests++;return response({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=private-one-time'}});}return response({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'},{account_id:'REAL1',account_type:'real',currency:'USD',balance:200,status:'active'}]});}});
 const upstreamServer=new WebSocketServer({port:0,host:'127.0.0.1'});await once(upstreamServer,'listening');
 upstreamServer.on('connection',ws=>{connections++;ws.on('message',raw=>{const m=JSON.parse(raw);brokerMessages.push(m);if(m.ticks)ws.send(JSON.stringify({req_id:m.req_id,tick:{symbol:m.ticks,quote:100.01,pip_size:2}}));});});
 const upgrade=createReadOnlyUpgrade({origin,manager,accounts,demoOnly:true,connectUpstream:url=>{assert.equal(url,'wss://api.derivws.com/trading/v1/options/ws/demo?otp=private-one-time');return new WebSocket(`ws://127.0.0.1:${upstreamServer.address().port}`);}});
 const httpServer=http.createServer((_req,res)=>{res.writeHead(404);res.end();});httpServer.on('upgrade',upgrade.accept);await new Promise(resolve=>httpServer.listen(0,'127.0.0.1',resolve));
 const address=`ws://127.0.0.1:${httpServer.address().port}`;
 const options=(overrides={})=>({headers:{Host:'example.test',Origin:origin,Cookie:cookie,...overrides}});
 const clients=[];
 async function rejected(path,headers){const ws=new WebSocket(address+path,options(headers));clients.push(ws);const [err]=await once(ws,'error');assert.match(err.message,/403/);}
 try{
  await rejected('/auth/stream',{Origin:'https://evil.test'});
  await rejected('/auth/stream',{Origin:''});
  await rejected('/auth/stream',{Cookie:''});
  await rejected('/auth/stream',{Host:'evil.test'});
  await rejected('/auth/stream?token=secret',{});
  await rejected('/auth/stream',{Cookie:cookie+'; '+cookie});
  await rejected('/auth/stream',{'Sec-Fetch-Site':'cross-site'});
  await rejected('/auth/stream',{'Sec-WebSocket-Protocol':'not-allowed'});
  await rejected('/auth/stream',{'Content-Length':'5'});
  await rejected('/auth/stream',{'Transfer-Encoding':'chunked'});
  assert.equal(otpRequests,0);assert.equal(connections,0);
  const invalid=new WebSocket(address+'/auth/stream',options());clients.push(invalid);await once(invalid,'open');const invalidClose=once(invalid,'close');invalid.send(JSON.stringify({accountId:'REAL1',mode:'demo'}));await invalidClose;assert.equal(otpRequests,0);assert.equal(connections,0);
  const realSelection=new WebSocket(address+'/auth/stream',options());clients.push(realSelection);await once(realSelection,'open');const realClose=once(realSelection,'close');realSelection.send(JSON.stringify({accountId:'REAL1',mode:'real'}));await realClose;assert.equal(otpRequests,0);assert.equal(connections,0,'demo-only upgrade rejects real mode before OTP or broker connection');
  const ws=new WebSocket(address+'/auth/stream',options());clients.push(ws);await once(ws,'open');const readyP=once(ws,'message');ws.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));const [readyRaw]=await readyP;const ready=JSON.parse(readyRaw.toString());assert.deepEqual(ready,{type:'ready',account:{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}});assert.doesNotMatch(readyRaw.toString(),/private|otp|token/);assert.equal(connections,1);assert.equal(otpRequests,1);
  const tickP=once(ws,'message');ws.send(JSON.stringify({ticks:'R_75',subscribe:1,req_id:1}));const [tick]=await tickP;assert.equal(JSON.parse(tick.toString()).tick.quote,100.01);
  const rejectP=once(ws,'message');ws.send(JSON.stringify({buy:'quote',price:1,req_id:2}));const [rejectedBuy]=await rejectP;assert.equal(JSON.parse(rejectedBuy.toString()).error.code,'RequestRejected');assert.equal(brokerMessages.some(m=>m.buy),false);
  const second=new WebSocket(address+'/auth/stream',options());clients.push(second);await once(second,'open');await rejected('/auth/stream',{});second.close();await once(second,'close');
  const closeP=once(ws,'close');active=false;await closeP;assert.equal(brokerMessages.some(m=>m.buy),false);
 }finally{
  clients.forEach(c=>{if(c.readyState!==WebSocket.CLOSED)c.terminate();});
  await new Promise(resolve=>httpServer.close(resolve));await new Promise(resolve=>upstreamServer.close(resolve));
 }
 // A synchronous service exception must close the connection, not escape the
 // WebSocket event handler or poison the per-session connection counter.
 active=true;
 const throwsUpgrade=createReadOnlyUpgrade({origin,manager,accounts:{withAccountSocket(){throw Error('private service failure')}}});
 const thrownServer=http.createServer((_req,res)=>{res.writeHead(404);res.end();});thrownServer.on('upgrade',throwsUpgrade.accept);await new Promise(resolve=>thrownServer.listen(0,'127.0.0.1',resolve));
 try{
  for(let i=0;i<3;i++){
   const client=new WebSocket(`ws://127.0.0.1:${thrownServer.address().port}/auth/stream`,options());
   await once(client,'open');const close=once(client,'close');client.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));await close;
  }
 }finally{await new Promise(resolve=>thrownServer.close(resolve));}
 console.log('Authenticated read-only WebSocket upgrade checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
