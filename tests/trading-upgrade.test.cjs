'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const http=require('node:http');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const {createTradingUpgrade,serverBuildTag,sameRequestId}=require('../server/trading-upgrade.cjs');
const session='b'.repeat(43),cookie=`__Host-deriv_session=${session}`,origin='https://example.test',clientOrigin='https://ui.example.test';
const once=(emitter,event)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for '+event)),5000);emitter.once(event,(...args)=>{clearTimeout(timer);resolve(args);});});
const demo={account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'};
const real={account_id:'REAL1',account_type:'real',currency:'EUR',balance:200,status:'active'};
const response=data=>new Response(JSON.stringify(data),{status:200});
function riskStatus(currency,used=0){return {currency,maxOrderStake:'1',dailyLossCap:'5',dailyUsed:String(used),dailyRemaining:String(Math.max(0,5-used)),unit:'account-currency gross stake at risk'};}
function fakeOrderStore(){
 const orders=new Map(),spent=new Map();
 const active=accountId=>[...orders.values()].find(row=>row.accountId===accountId&&['prepared','submitting','uncertain','open'].includes(row.state));
 const copy=row=>row?{...row}:null;
 return {
  async prepare(input){
   if(input.requestedAmount>1||input.askPrice>1)return {ok:false,error:'order-limit'};
   const existing=active(input.accountId);if(existing)return {ok:false,error:'active-order',active:{orderId:existing.orderId,state:existing.state}};
   const used=spent.get(input.accountId)||0;
   if(used+input.askPrice>5)return {ok:false,error:'daily-loss-limit',risk:riskStatus(input.currency,used)};
   const order={...input,orderId:crypto.randomUUID(),state:'prepared',contractId:null,settledAt:null};
   orders.set(order.orderId,order);spent.set(input.accountId,used+input.askPrice);
   return {ok:true,replayed:false,order:copy(order),risk:riskStatus(input.currency,used+input.askPrice)};
  },
  async markSubmitting(order){const row=orders.get(order.orderId);if(!row||row.state!=='prepared')return {ok:false};row.state='submitting';return {ok:true,replayed:false,order:copy(row)};},
  async cancelBeforeSend(order){const row=orders.get(order.orderId);if(row?.state==='prepared'){row.state='cancelled';return {ok:true,order:copy(row)};}return {ok:false};},
  async markUncertain(order){const row=orders.get(order.orderId);if(row&&row.state==='submitting')row.state='uncertain';return {ok:!!row,order:copy(row)};},
  async markAccepted({accountId,orderId,contractId}){const row=orders.get(orderId);if(!row||row.accountId!==accountId||!['submitting','uncertain'].includes(row.state))return {ok:false};row.state='open';row.contractId=contractId;return {ok:true,replayed:false,order:copy(row)};},
  async markSettled({accountId,orderId,contractId}){const row=orders.get(orderId);if(!row||row.accountId!==accountId||row.state!=='open'||row.contractId!==contractId)return {ok:false};row.state='settled';row.settledAt=new Date();return {ok:true,replayed:false,order:copy(row)};},
  async blocking(accountId){return copy(active(accountId));},
  async riskStatus({accountId,currency}){return riskStatus(currency,spent.get(accountId)||0);},
  _orders:orders
 };
}
const orderStore=fakeOrderStore();
function messageMatching(ws,predicate){
 return new Promise((resolve,reject)=>{
  const seen=[];
  const timer=setTimeout(()=>{ws.removeListener('message',handler);reject(Error('Timed out waiting for matching WebSocket message; received '+JSON.stringify(seen)));},5000);
  const handler=raw=>{let value;try{value=JSON.parse(raw.toString());}catch{return;}seen.push(value);if(!predicate(value))return;clearTimeout(timer);ws.removeListener('message',handler);resolve(value);};
  ws.on('message',handler);
 });
}

assert.equal(sameRequestId(42,42),true);
assert.equal(sameRequestId('42',42),true,'a decimal-string echo identifies the same request');
for(const rejected of [43,'43','042',' 42','42.0','',null,undefined,{},[]])assert.equal(sameRequestId(rejected,42),false,`${JSON.stringify(rejected)} must not match`);
(async()=>{
 let active=true,accountRequests=0,otpRequests=0,upstreamConnections=0,wrongBrokerAccount=false,omitBalanceIdentity=false,stringBalanceReqId=false;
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
  if(url.endsWith('/otp')){
   otpRequests++;const mode=url.includes('/REAL1/otp')?'real':'demo';
   return response({data:{url:`wss://api.derivws.com/trading/v1/options/ws/${mode}?otp=private-one-time`}});
  }
  return response({data:[demo,real]});
 }});
 const upstreamServer=new WebSocketServer({port:0,host:'127.0.0.1',perMessageDeflate:false});
 await once(upstreamServer,'listening');
 upstreamServer.on('connection',(ws,request)=>{
  upstreamConnections++;
  const selectedAccountId=request.url==='/real'?'REAL1':'DEMO1';
  ws.on('message',raw=>{
   const message=JSON.parse(raw);brokerMessages.push(message);
   if(message.balance){
    const accountId=wrongBrokerAccount?'OTHER':selectedAccountId;
    const currency=selectedAccountId==='DEMO1'?'USD':'EUR';
    const balance={balance:accountId==='DEMO1'?99.5:198.25,currency};
    if(!omitBalanceIdentity)balance.loginid=accountId;
    // Deriv has returned request IDs as both numbers and decimal strings.
    ws.send(JSON.stringify({msg_type:'balance',req_id:stringBalanceReqId?String(message.req_id):message.req_id,balance}));
   }else if(message.proposal){
    const echo_req={...message,symbol:message.underlying_symbol};
    ws.send(JSON.stringify({msg_type:'proposal',req_id:message.req_id,echo_req,proposal:{id:`quote-${message.req_id}`,ask_price:0.75,payout:1.5,date_expiry:Math.floor(Date.now()/1000)+60}}));
   }else if(message.buy){
    ws.send(JSON.stringify({msg_type:'buy',req_id:message.req_id,buy:{contract_id:12345}}));
   }else if(message.proposal_open_contract){
    ws.send(JSON.stringify({msg_type:'proposal_open_contract',proposal_open_contract:{contract_id:message.contract_id,is_sold:1,status:'won',profit:0.5}}));
   }
  });
 });
 // ws does not expose the HTTP upgrade request on WebSocketServer connections;
 // map the approved OTP URL to its selected account in the connector closure.
 // The build tag is what lets an owner see whether the backend has been redeployed on
// the same commit as the page, so it is pinned here: a hex commit is reported as
// itself and nothing else is ever echoed (audit 152).
for(const [value,expected] of [['abc1234','abc1234'],['deadbeefcafe0123','deadbeefcafe0123'],['abc123','unknown'],['ABC1234','unknown'],['<script>','unknown'],['unknown','unknown'],['', 'unknown'],[undefined,'unknown'],[null,'unknown']]){
 assert.equal(serverBuildTag(value),expected,`build tag ${JSON.stringify(value)}`);
}
const reports=[];
 const upgrade=createTradingUpgrade({origin,clientOrigins:[clientOrigin],manager,accounts,orderStore,build:'abc1234',report:value=>reports.push(value),connectUpstream:url=>{
  const selectedAccountId=url.includes('/real?')?'REAL1':'DEMO1';
  assert.ok(['DEMO1','REAL1'].includes(selectedAccountId));
  return new WebSocket(`ws://127.0.0.1:${upstreamServer.address().port}/${selectedAccountId==='REAL1'?'real':'demo'}`,{perMessageDeflate:false});
 }});
 const httpServer=http.createServer((_req,res)=>{res.writeHead(404);res.end();});
 httpServer.on('upgrade',(req,socket,head)=>{void upgrade.accept(req,socket,head);});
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
 async function select(ws,accountId,mode){
  const readyPromise=messageMatching(ws,value=>value.type==='ready');
  ws.send(JSON.stringify({accountId,mode}));
  return readyPromise;
 }
 try{
  for(const [path,headers] of [
   ['/auth/trading',{Origin:'https://evil.test'}],['/auth/trading',{Origin:''}],['/auth/trading',{Cookie:''}],
   ['/auth/trading',{Host:'evil.test'}],['/auth/trading?token=private',{}],['/auth/trading',{Cookie:cookie+'; '+cookie}],
   ['/auth/trading',{'Sec-Fetch-Site':'cross-site'}],['/auth/trading',{'Sec-WebSocket-Protocol':'not-allowed'}],
   ['/auth/trading',{'Content-Length':'5'}],['/auth/trading',{'Transfer-Encoding':'chunked'}]
  ])await rejected(path,headers);
  assert.equal(otpRequests,0);assert.equal(upstreamConnections,0);

  await closedAfterSelection({accountId:'REAL1',mode:'demo'});
  await closedAfterSelection('{malformed');
  await closedAfterSelection({accountId:'DEMO1',mode:'demo',token:'private'});
  await closedAfterSelection('x'.repeat(4097));
  const binary=await opened();const binaryClosed=once(binary,'close');binary.send(Buffer.from(JSON.stringify({accountId:'DEMO1',mode:'demo'})),{binary:true});await binaryClosed;
  assert.equal(otpRequests,0,'malformed, binary or mismatched selection never reaches OTP bootstrap');assert.equal(upstreamConnections,0);

  const ws=await opened();
  const reportsBeforeReady=reports.length;
  const ready=await select(ws,'DEMO1','demo');
  assert.deepEqual(ready,{type:'ready',build:'abc1234',account:{accountId:'DEMO1',mode:'demo',currency:'USD',balance:99.5},risk:riskStatus('USD',0),activeOrder:null});
  assert.doesNotMatch(JSON.stringify(ready),/private|otp|token/);
  assert.equal(accountRequests,3,'account listing and OTP are revalidated server-side');
  assert.equal(otpRequests,1);assert.equal(upstreamConnections,1);
  assert.equal(brokerMessages.length,1);assert.equal(brokerMessages[0].balance,1,'ready follows a correlated broker balance response');
  assert.equal(reports.length,reportsBeforeReady,'a healthy connection reports no failure');

  // One active trading socket per OAuth session is enforced.
  await rejected('/auth/trading',{});

  const authorizePromise=messageMatching(ws,value=>value.error?.code==='RequestRejected');ws.send(JSON.stringify({authorize:'private-oauth-token',req_id:1}));
  assert.equal((await authorizePromise).error.code,'RequestRejected');
  const sellPromise=messageMatching(ws,value=>value.error?.code==='RequestRejected');ws.send(JSON.stringify({sell:12345,price:1,req_id:2}));
  assert.equal((await sellPromise).error.code,'RequestRejected');
  assert.equal(brokerMessages.length,1,'browser authorize and sell commands never reach Deriv');

  const quotePromise=messageMatching(ws,value=>value.proposal?.id==='quote-3');
  ws.send(JSON.stringify({proposal:1,amount:1,basis:'stake',contract_type:'DIGITOVER',currency:'USD',duration:1,duration_unit:'t',underlying_symbol:'R_75',barrier:'5',req_id:3}));
  assert.equal((await quotePromise).proposal.ask_price,0.75);
  const buyPromise=messageMatching(ws,value=>value.buy?.contract_id===12345);
  const settledPromise=messageMatching(ws,value=>value.proposal_open_contract?.is_sold===1);
  ws.send(JSON.stringify({buy:'quote-3',price:0.75,req_id:4}));
  assert.equal((await buyPromise).buy.contract_id,12345);
  await settledPromise;
  const duplicatePromise=messageMatching(ws,value=>value.error?.code==='RequestRejected');ws.send(JSON.stringify({buy:'quote-3',price:0.75,req_id:5}));
  assert.equal((await duplicatePromise).error.code,'RequestRejected');
  assert.equal(brokerMessages.filter(message=>message.buy).length,1,'each purchase requires a persisted submission barrier and a one-use proposal');
  assert.equal([...orderStore._orders.values()].find(row=>row.accountId==='DEMO1')?.state,'settled','broker settlement is durably reconciled');

  const closePromise=once(ws,'close');active=false;await closePromise;
  assert.equal(brokerMessages.filter(message=>message.buy).length,1,'session revocation never replays an order');
  active=true;

  // Real accounts follow the same adapter and receive account metadata only
  // after a broker balance response confirms mode, currency and identity.
  const realWs=await opened();
  const realReady=await select(realWs,'REAL1','real');
  assert.deepEqual(realReady,{type:'ready',build:'abc1234',account:{accountId:'REAL1',mode:'real',currency:'EUR',balance:198.25},risk:riskStatus('EUR',0),activeOrder:null});
  const realClosed=once(realWs,'close');realWs.close();await realClosed;

  // A decimal-string request ID still identifies the server's balance request.
  stringBalanceReqId=true;
  const stringReqWs=await opened();
  const stringReqReady=await select(stringReqWs,'DEMO1','demo');
  assert.equal(stringReqReady.type,'ready');
  assert.equal(stringReqReady.account.balance,99.5,'a string req_id echo is matched to the numeric request');
  const stringReqClosed=once(stringReqWs,'close');stringReqWs.close();await stringReqClosed;
  stringBalanceReqId=false;

  // A broker account identity/currency mismatch cannot produce a ready status.
  wrongBrokerAccount=true;
  const mismatched=await opened();const mismatchClose=once(mismatched,'close');
  mismatched.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));
  await mismatchClose;
  assert.equal(mismatched.readyState,WebSocket.CLOSED);
  assert.equal(brokerMessages.filter(message=>message.buy).length,1);
  assert.deepEqual(reports.at(-1),{stage:'verify',tag:'unavailable'},'the operator log names the failed stage without account data');
  assert.doesNotMatch(JSON.stringify(reports),/otp|token|DEMO1|REAL1|private/i);

  // A balance response that omits the account identity cannot produce readiness.
  wrongBrokerAccount=false;omitBalanceIdentity=true;
  const anonymous=await opened();const anonymousClose=once(anonymous,'close');
  anonymous.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));
  await anonymousClose;
  assert.equal(anonymous.readyState,WebSocket.CLOSED);
  assert.equal(brokerMessages.filter(message=>message.buy).length,1,'no order is sent without a verified account identity');
  assert.deepEqual(reports.at(-1),{stage:'verify',tag:'unavailable'});
 }finally{
  for(const client of clients)if(client.readyState!==WebSocket.CLOSED)client.terminate();
  await new Promise(resolve=>httpServer.close(resolve));
  await new Promise(resolve=>upstreamServer.close(resolve));
 }

 // A failed account/socket bootstrap must not escape an event handler or retain
 // the per-session slot after the browser transport closes.
 active=true;
 assert.throws(()=>createTradingUpgrade({origin,clientOrigins:[clientOrigin],manager,accounts,orderStore,reportClose:'not-a-function'}),/Invalid trading close reporter/);
assert.throws(()=>createTradingUpgrade({origin,clientOrigins:[clientOrigin],manager,accounts,orderStore,report:'not-a-function'}),/Invalid trading failure reporter/);
const failingReports=[];
const failingUpgrade=createTradingUpgrade({origin,clientOrigins:[clientOrigin],manager,accounts:{withAccountSocket(){throw Error('private service failure');}},orderStore,report:value=>failingReports.push(value)});
 const failingServer=http.createServer((_req,res)=>{res.writeHead(404);res.end();});
 failingServer.on('upgrade',(req,socket,head)=>{void failingUpgrade.accept(req,socket,head);});
 await new Promise(resolve=>failingServer.listen(0,'127.0.0.1',resolve));
 try{
  for(let i=0;i<3;i++){
   const ws=new WebSocket(`ws://127.0.0.1:${failingServer.address().port}/auth/trading`,options());
   await once(ws,'open');const closed=once(ws,'close');ws.send(JSON.stringify({accountId:'DEMO1',mode:'demo'}));await closed;
  }
  assert.deepEqual(failingReports,[{stage:'bootstrap',tag:'unavailable'},{stage:'bootstrap',tag:'unavailable'},{stage:'bootstrap',tag:'unavailable'}],'each failed bootstrap is reported once with a fixed stage');
  assert.doesNotMatch(JSON.stringify(failingReports),/private/i);
 }finally{await new Promise(resolve=>failingServer.close(resolve));}
 console.log('OAuth-session Demo/Real trading WebSocket upgrade checks passed (mock sockets only)');
})().catch(error=>{console.error(error);process.exitCode=1});
