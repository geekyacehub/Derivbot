'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const {createTradingUpgrade}=require('../server/trading-upgrade.cjs');
const session='b'.repeat(43),cookie=`__Host-deriv_session=${session}`,origin='https://example.test',clientOrigin='https://ui.example.test';
const once=(emitter,event)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for '+event)),5000);emitter.once(event,(...args)=>{clearTimeout(timer);resolve(args);});});
const demo={account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'};
const real={account_id:'REAL1',account_type:'real',currency:'EUR',balance:200,status:'active'};
const response=data=>new Response(JSON.stringify(data),{status:200});

(async()=>{
 let active=true,accountRequests=0,otpRequests=0,upstreamConnections=0;
 const brokerMessages=[];
 const manager={
  redirectUri:origin+'/auth/callback',
  getSession:value=>active&&value===session?{expires:Date.now()+60_000}:null,
  logout:()=>{active=false;},
  withAccessToken:async(value,callback)=>{if(!active||value!==session)return false;await callback('private-oauth-token');return true;}
 };
 const accounts=createDerivAccounts({manager,derivAppId:'test-deriv-app',fetchImpl:async(url,options)=>{
  accountRequests++;
  assert.equal(options.headers.Authorization,'Bearer private-oauth-token','Deriv bearer stays in the server-side API call');assert.equal(options.headers['Deriv-App-ID'],'test-deriv-app');
  assert.equal(options.redirect,'error');
  if(url.endsWith('/otp')){otpRequests++;return response({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=private-one-time'}});}
  return response({data:[demo,real]});
 }});
 const upstreamServer=new WebSocketServer({port:0,host:'127.0.0.1',perMessageDeflate:false});
 await once(upstreamServer,'listening');
 upstreamServer.on('connection',ws=>{
  upstreamConnections++;
  ws.on('message',raw=>{
   const message=JSON.parse(raw);brokerMessages.push(message);
   if(message.proposal){
    const echo_req={...message,symbol:message.underlying_symbol};
    ws.send(JSON.stringify({msg_type:'proposal',req_id:message.req_id,echo_req,proposal:{id:`quote-${message.req_id}`,ask_price:1.5,payout:3,date_expiry:Math.floor(Date.now()/1000)+60}}));
   }else if(message.buy){
    ws.send(JSON.stringify({msg_type:'buy',req_id:message.req_id,buy:{contract_id:12345}}));
   }
  });
 });
 const upgrade=createTradingUpgrade({origin,clientOrigins:[clientOrigin],manager,accounts,connectUpstream:url=>{
  assert.equal(url,'wss://api.derivws.com/trading/v1/options/ws/demo?otp=private-one-time');
  return new WebSocket(`ws://127.0.0.1:${upstreamServer.address().port}`,{perMessageDeflate:false});
 }});
 const httpServer=http.createServer((_req,res)=>{res.writeHead(404);res.end();});
 httpServer.on('upgrade',upgrade.accept);
 await new Promise(resolve=>httpServer.listen(0,'127.0.0.1',resolve));
 const address=`ws://127.0.0.1:${httpServer.address().port}`;
 const options=(overrides={})=>({headers:{Host:'example.test',Origin:clientOrigin,Cookie:cookie,...overrides}});
 const clients=[];
 async function rejected(path,headers){
  const ws=new WebSocket(address+path,options(headers));clients.push(ws);
  const [error]=await once(ws,'error');assert.match(error.message,/403/);
 }
 async function opened(path='/auth/trading',headers={}){
  const ws=new WebSocket(address+path,options(headers));clients.push(ws);await once(ws,'open');return ws;
 }
 async function closedAfterSelection(selection){
  const ws=await opened();const close=once(ws,'close');
  if(selection!==undefined)ws.send(typeof selection==='string'?selection:JSON.stringify(selection));
  await close;return ws;
 }
 try{
  for(const [path,headers] of [
   ['/auth/trading',{Origin:'https://evil.test'}],
   ['/auth/trading',{Origin:''}],
   ['/auth/trading',{Cookie:''}],
   ['/auth/trading',{Host:'evil.test'}],
   ['/auth/trading?token=private',{}],
   ['/auth/trading',{Cookie:cookie+'; '+cookie}],
   ['/auth/trading',{'Sec-Fetch-Site':'cross-site'}],
   ['/auth/trading',{'Sec-WebSocket-Protocol':'not-allowed'}],
   ['/auth/trading',{'Content-Length':'5'}],
   ['/auth/trading',{'Transfer-Encoding':'chunked'}]
  ])await rejected(path,headers);
  assert.equal(otpRequests,0);assert.equal(upstreamConnections,0);

  await closedAfterSelection({accountId:'REAL1',mode:'demo'});
  assert.equal(otpRequests,0,'the selected mode must match an authenticated active account before OTP');
  await closedAfterSelection('{malformed');
  await closedAfterSelection({accountId:'DEMO1',mode:'demo',token:'private'});
  await closedAfterSelection('x'.repeat(4097));
  const binary=await opened();const binaryClosed=once(binary,'close');binary.send(Buffer.from(JSON.stringify({accountId:'DEMO1',mode:'demo'})),{binary:true});await binaryClosed;
  assert.equal(otpRequests,0);assert.equal(upstreamConnections,0);

  const ws=await opened();
  const readyPromise=once(ws,'message');ws.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));
  const [readyRaw]=await readyPromise,ready=JSON.parse(readyRaw.toString());
  assert.deepEqual(ready,{type:'ready',account:{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}});
  assert.doesNotMatch(readyRaw.toString(),/private|otp|token/);
  assert.equal(accountRequests,3,'every account selection is revalidated and OTP is fetched server-side');
  assert.equal(otpRequests,1);assert.equal(upstreamConnections,1);
  assert.equal(brokerMessages.length,0);

  // Only one active trading socket is allowed for this session in this process.
  await rejected('/auth/trading',{});
  assert.equal(otpRequests,1);

  const authorizePromise=once(ws,'message');ws.send(JSON.stringify({authorize:'private-oauth-token',req_id:1}));
  assert.equal(JSON.parse((await authorizePromise)[0].toString()).error.code,'RequestRejected');
  const sellPromise=once(ws,'message');ws.send(JSON.stringify({sell:12345,price:1,req_id:2}));
  assert.equal(JSON.parse((await sellPromise)[0].toString()).error.code,'RequestRejected');
  assert.equal(brokerMessages.length,0,'the browser cannot authorize or sell through the trading gate');

  const quotePromise=once(ws,'message');
  ws.send(JSON.stringify({proposal:1,amount:2,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:3}));
  const [quoteRaw]=await quotePromise;assert.equal(JSON.parse(quoteRaw.toString()).proposal.id,'quote-3');
  const buyPromise=once(ws,'message');ws.send(JSON.stringify({buy:'quote-3',price:1.5,req_id:4}));
  assert.equal(JSON.parse((await buyPromise)[0].toString()).buy.contract_id,12345);
  const duplicatePromise=once(ws,'message');ws.send(JSON.stringify({buy:'quote-3',price:1.5,req_id:5}));
  assert.equal(JSON.parse((await duplicatePromise)[0].toString()).error.code,'RequestRejected');
  assert.equal(brokerMessages.filter(message=>message.buy).length,1,'a proposal ID is forwarded to Deriv for buy at most once on this socket');

  const closePromise=once(ws,'close');active=false;await closePromise;
  assert.equal(brokerMessages.filter(message=>message.buy).length,1,'session revocation does not replay an order');
  active=true;
  const afterRelease=await opened();const releasePromise=once(afterRelease,'close');afterRelease.close();await releasePromise;
 }finally{
  for(const client of clients)if(client.readyState!==WebSocket.CLOSED)client.terminate();
  await new Promise(resolve=>httpServer.close(resolve));
  await new Promise(resolve=>upstreamServer.close(resolve));
 }

 // A failed account/socket bootstrap must not escape an event handler or keep
 // the per-session slot after the browser transport closes.
 active=true;
 const failingUpgrade=createTradingUpgrade({origin,clientOrigins:[clientOrigin],manager,accounts:{withAccountSocket(){throw Error('private service failure');}}});
 const failingServer=http.createServer((_req,res)=>{res.writeHead(404);res.end();});
 failingServer.on('upgrade',failingUpgrade.accept);
 await new Promise(resolve=>failingServer.listen(0,'127.0.0.1',resolve));
 try{
  for(let i=0;i<3;i++){
   const ws=new WebSocket(`ws://127.0.0.1:${failingServer.address().port}/auth/trading`,options());
   await once(ws,'open');const closed=once(ws,'close');ws.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));await closed;
  }
 }finally{await new Promise(resolve=>failingServer.close(resolve));}
 console.log('OAuth-session trading WebSocket upgrade checks passed (mock sockets only)');
})().catch(error=>{console.error(error);process.exitCode=1});
