'use strict';
// Loopback sockets and synthetic providers only. Never contacts Deriv.
const assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto'),WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {createSharedReadOnlyBootstrap}=require('../server/shared-readonly-bootstrap.cjs');
const {createSharedReadOnlyUpgrade}=require('../server/shared-readonly-upgrade.cjs');
const once=(emitter,event)=>new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Timed out: '+event)),5000);emitter.once(event,(...args)=>{clearTimeout(t);resolve(args);});});
(async()=>{
 const origin='https://example.test',user=crypto.randomUUID(),version=crypto.randomUUID(),pc=crypto.randomBytes(32).toString('base64url'),phone=crypto.randomBytes(32).toString('base64url');
 const devices=new Map([[pc,user],[phone,user]]);let state='active',otp=0,connected=0,holdOtp=false,releaseOtp,signalOtp,holdLookup=false,releaseLookup,signalLookup;const messages=[];
 const sessions={lookup:async s=>{if(holdLookup){signalLookup();await new Promise(resolve=>{releaseLookup=resolve;});}return devices.has(s)?{user_id:devices.get(s)}:null;}};
 const store={status:async()=>({state,version}),withToken:async(_user,cb)=>{if(state!=='active')return {ok:false,error:'reauthorize'};await cb('fake-secret',{version,expiresMs:Date.now()+60000});return {ok:true};}};
 const json=data=>new Response(JSON.stringify(data));
 const fetchImpl=async(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer fake-secret');assert.equal(opts.headers['Deriv-App-ID'],'shared-test-app');
  if(url.endsWith('/otp')){otp++;if(holdOtp){signalOtp();await new Promise(resolve=>{releaseOtp=resolve;});}return json({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock-otp'}});}
  return json({data:[{account_id:'DEMO-TEST',account_type:'demo',currency:'USD',balance:100,status:'active'}]});
 };
 const bootstrap=createSharedReadOnlyBootstrap({sessions,store,fetchImpl,derivAppId:'shared-test-app'});
 const upstreamServer=new WebSocketServer({port:0,host:'127.0.0.1'});await once(upstreamServer,'listening');
 upstreamServer.on('connection',ws=>{connected++;ws.on('message',raw=>{const m=JSON.parse(raw);messages.push(m);if(m.ticks)ws.send(JSON.stringify({req_id:m.req_id,tick:{symbol:m.ticks,quote:100.01,pip_size:2}}));});});
 const upgrade=createSharedReadOnlyUpgrade({origin,sessions,bootstrap,connectUpstream:url=>{assert.match(url,/otp=mock-otp/);return new WebSocket(`ws://127.0.0.1:${upstreamServer.address().port}`);}});
 const server=http.createServer((_req,res)=>{res.writeHead(404);res.end();});server.on('upgrade',upgrade.accept);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=`ws://127.0.0.1:${server.address().port}`,clients=[];
 const options=(session,headers={})=>({headers:{Host:'example.test',Origin:origin,Cookie:'__Host-dbx_session='+session,...headers}});
 async function rejected(path,session,headers={}){const ws=new WebSocket(address+path,options(session,headers));clients.push(ws);const [error]=await once(ws,'error');assert.match(error.message,/403/);}
 async function connect(session){
  const ws=new WebSocket(address+'/shared/stream',options(session));clients.push(ws);await once(ws,'open');
  const ready=once(ws,'message');ws.send(JSON.stringify({accountId:'DEMO-TEST',mode:'demo'}));const [raw]=await ready;
  assert.deepEqual(JSON.parse(raw.toString()),{type:'ready',account:{accountId:'DEMO-TEST',mode:'demo',currency:'USD',balance:100}});
  assert.doesNotMatch(raw.toString(),/secret|otp|token/i);return ws;
 }
 try{
  await rejected('/shared/stream',pc,{Origin:'https://evil.test'});await rejected('/shared/stream',pc,{Host:'evil.test'});
  await rejected('/shared/stream?token=x',pc);await rejected('/shared/stream','bad');
  await rejected('/shared/stream',pc,{'Sec-Fetch-Site':'cross-site'});await rejected('/shared/stream',pc,{'Sec-WebSocket-Protocol':'x'});
  await rejected('/shared/stream',pc,{'Content-Length':'5'});await rejected('/shared/stream',pc,{'Transfer-Encoding':'chunked'});
  await rejected('/shared/stream',pc,{Cookie:`__Host-dbx_session=${pc}; __Host-dbx_session=${pc}`});
  assert.equal(otp,0);assert.equal(connected,0);
  const invalid=new WebSocket(address+'/shared/stream',options(pc));clients.push(invalid);await once(invalid,'open');const invalidClosed=once(invalid,'close');invalid.send(JSON.stringify({accountId:'DEMO-TEST',mode:'real'}));await invalidClosed;assert.equal(otp,0);
  holdOtp=true;const otpStarted=new Promise(resolve=>{signalOtp=resolve;});
  const pending=new WebSocket(address+'/shared/stream',options(pc));clients.push(pending);await once(pending,'open');
  const pendingClose=once(pending,'close');pending.send(JSON.stringify({accountId:'DEMO-TEST',mode:'demo'}));await otpStarted;
  devices.delete(pc);releaseOtp();await pendingClose;assert.equal(connected,0);devices.set(pc,user);holdOtp=false;
  const pcSocket=await connect(pc),phoneSocket=await connect(phone);assert.equal(otp,3);assert.equal(connected,2);
  const secondPc=new WebSocket(address+'/shared/stream',options(pc));clients.push(secondPc);await once(secondPc,'open');await rejected('/shared/stream',pc);const secondClosed=once(secondPc,'close');secondPc.close();await secondClosed;
  const tick=once(phoneSocket,'message');phoneSocket.send(JSON.stringify({ticks:'R_75',subscribe:1,req_id:1}));const [tickRaw]=await tick;assert.equal(JSON.parse(tickRaw.toString()).tick.quote,100.01);
  const reject=once(phoneSocket,'message');phoneSocket.send(JSON.stringify({buy:'quote',price:1,req_id:2}));const [rejectRaw]=await reject;assert.equal(JSON.parse(rejectRaw.toString()).error.code,'RequestRejected');assert.equal(messages.some(m=>m.buy),false);
  const phoneClosed=once(phoneSocket,'close');devices.delete(phone);await phoneClosed;assert.equal(pcSocket.readyState,WebSocket.OPEN);
  const pcClosed=once(pcSocket,'close');state='unlinked';await pcClosed;assert.equal(messages.some(m=>m.buy),false);
  state='active';devices.set(phone,user);const shutdownSocket=await connect(phone),shutdownClosed=once(shutdownSocket,'close');
  holdLookup=true;const lookupStarted=new Promise(resolve=>{signalLookup=resolve;});
  const pendingLookup=new WebSocket(address+'/shared/stream',options(phone));clients.push(pendingLookup);const lookupError=once(pendingLookup,'error');await lookupStarted;
  const shutdown=upgrade.close();releaseLookup();await Promise.all([shutdown,lookupError,shutdownClosed]);
  assert.equal(shutdownSocket.readyState,WebSocket.CLOSED);
  await rejected('/shared/stream',phone);assert.equal(messages.some(m=>m.buy),false);
 }finally{
  await upgrade.close();clients.forEach(c=>{if(c.readyState!==WebSocket.CLOSED)c.terminate();});
  await new Promise(resolve=>server.close(resolve));await new Promise(resolve=>upstreamServer.close(resolve));
 }
 console.log('Mock shared read-only WebSocket boundary checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
