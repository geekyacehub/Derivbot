'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Full unmounted shared login composition with PostgreSQL and mocked Google.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const https=require('node:https'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {Pool}=require('pg');
const WebSocket=require('ws'),{WebSocketServer}=WebSocket;
const once=(emitter,event)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for '+event)),5000);emitter.once(event,(...args)=>{clearTimeout(timer);resolve(args);});});
const {createSharedGoogleLogin}=require('../server/google-login.cjs');
const {createSharedDeviceLoginRoutes}=require('../server/shared-device-login-routes.cjs');
const {createSharedLoginTestHandler}=require('../server/shared-login-test-handler.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createDerivAuthorizationStore}=require('../server/deriv-authorization-store.cjs');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
const {createSharedDerivRoutes}=require('../server/shared-deriv-routes.cjs');
const {createSharedAccountApi}=require('../server/shared-account-api.cjs');
const {createSharedAccountServer}=require('../server/shared-account-server.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL shared OIDC test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='shared_oidc_test_'+crypto.randomBytes(8).toString('hex');let pool,apiBroker,apiStreamServer;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:8,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql','deriv-authorization.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const origin='https://preview.example',issuer='https://accounts.google.com',clientId='123-test.apps.googleusercontent.com';
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...pair.publicKey.export({format:'jwk'}),kid:'mock',alg:'RS256',use:'sig'};
  const metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256'],authorization_response_iss_parameter_supported:true};
  let nonce,waiting,entered;
  const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
  const fetchImpl=async(url,options)=>{
   if(String(url)===issuer+'/.well-known/openid-configuration')return json(metadata);
   if(String(url)===metadata.jwks_uri)return json({keys:[jwk]});
   assert.equal(String(url),metadata.token_endpoint);assert.ok(new URLSearchParams(options.body).get('code_verifier'));
   if(waiting){entered();await waiting;}
   const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const h=enc({alg:'RS256',kid:'mock'}),p=enc({iss:issuer,sub:'mock-subject',aud:clientId,iat:now,exp:now+300,nonce});
   const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
   return json({access_token:'mock-access',token_type:'Bearer',id_token:h+'.'+p+'.'+sig});
  };
  const key=crypto.randomBytes(32);
  async function instance(instanceOrigin=origin){
   return createSharedGoogleLogin({clientId,clientSecret:'mock-secret',origin:instanceOrigin,db:pool,fetchImpl,transactions:createOidcTransactionStore({db:pool,key,keyId:'test'}),attempts:createLoginAttempts(pool)});
  }
  const a=await instance(),b=await instance(),sessions=createDeviceSessions(pool);
  async function start(){const result=await a.begin(),url=new URL(result.authorizationUrl);nonce=url.searchParams.get('nonce');return {handle:result.handle,callbackUrl:origin+'/login/callback?code=mock&state='+encodeURIComponent(url.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer)};}
  const login=await start();const result=await b.complete(login);assert.equal(result.ok,true);assert.ok((await sessions.lookup(result.session.token)).user_id);
  assert.deepEqual(await a.complete(login),{ok:false});
  const wrong=await start();assert.deepEqual(await b.complete({...wrong,callbackUrl:wrong.callbackUrl.replace(/state=[^&]+/,'state=wrong')}),{ok:false});
  assert.deepEqual(await a.complete(wrong),{ok:false});
  const cancelled=await start();assert.equal(await b.cancel(cancelled.handle),true);assert.deepEqual(await a.complete(cancelled),{ok:false});
  const race=await start();let unblock;waiting=new Promise(r=>{unblock=r});let seen;const started=new Promise(r=>{seen=r});entered=seen;
  const inflight=b.complete(race);await started;assert.equal(await a.cancel(race.handle),true);unblock();
  assert.deepEqual(await inflight,{ok:false});waiting=null;
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n,1);
  // Exercise the actual unmounted HTTP handler across instances with mock
  // Google responses. The browser-bound handle is never placed in the URL.
  const routeA=createSharedDeviceLoginRoutes({origin,login:a,sessions});
  const routeB=createSharedDeviceLoginRoutes({origin,login:b,sessions});
  async function call(handler,url,method='GET',headers={}){
   const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
   assert.equal(await handler({url,method,headers:{host:'preview.example',...headers}},res),true);return res;
  }
  const cookie=value=>value.split(';')[0];
  async function startRoute(){
   const response=await call(routeA,'/login/start','POST',{origin});assert.equal(response.status,303);
   const auth=new URL(response.headers.Location);nonce=auth.searchParams.get('nonce');
   return {pending:cookie(response.headers['Set-Cookie']),url:'/login/callback?code=mock&state='+encodeURIComponent(auth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer)};
  }
  assert.equal((await call(routeA,'/login/start','POST',{origin:'https://evil.example'})).status,403);
  const pc=await startRoute();const pcResult=await call(routeB,pc.url,'GET',{cookie:pc.pending});
  assert.equal(pcResult.headers.Location,'/login/result?status=complete');const pcCookie=cookie(pcResult.headers['Set-Cookie'][1]);
  assert.match(pcResult.headers['Set-Cookie'][1],/Secure; HttpOnly; SameSite=Lax/);
  assert.equal(JSON.parse((await call(routeA,'/login/session','GET',{cookie:pcCookie})).body).authenticated,true);
  assert.equal((await call(routeA,pc.url,'GET',{cookie:pc.pending})).headers.Location,'/login/result?status=failed');
  const phone=await startRoute();const phoneResult=await call(routeB,phone.url,'GET',{cookie:phone.pending});const phoneCookie=cookie(phoneResult.headers['Set-Cookie'][1]);
  assert.notEqual(pcCookie,phoneCookie);
  // Compose the actual OIDC-issued device cookies with the isolated, read-only
  // Deriv link. Both providers and all broker responses are simulated.
  const derivKey=crypto.randomBytes(32),store=createDerivAuthorizationStore({db:pool,keyId:'test',key:derivKey});
  function derivInstance(){
   const manager=createOAuthManager({clientId:'fake-client',origin,fetchImpl:async()=>json({access_token:'mock-broker-secret',token_type:'Bearer',expires_in:60})});
   const links=createPersistentDerivLink({manager,store,derivAppId:'shared-test-app',fetchImpl:async()=>json({data:[{account_id:'DEMO-MOCK',account_type:'demo',currency:'USD',balance:100,status:'active'}]})});
   return createSharedDerivRoutes({origin,sessions,manager,links});
  }
  const derivA=derivInstance(),derivB=derivInstance();
  assert.equal((await call(derivA,'/linked-deriv/accounts','GET',{cookie:pcCookie})).status,401);
  assert.equal((await call(derivA,'/linked-deriv/start','POST',{origin})).status,401);
  const derivStart=await call(derivA,'/linked-deriv/start','POST',{origin,cookie:pcCookie});assert.equal(derivStart.status,303);
  const derivAuth=new URL(derivStart.headers.Location),derivPending=cookie(derivStart.headers['Set-Cookie']);
  const derivCallback='/auth/callback?code=mock&state='+encodeURIComponent(derivAuth.searchParams.get('state'));
  const linked=await call(derivA,derivCallback,'GET',{cookie:pcCookie+'; '+derivPending});
  assert.equal(linked.headers.Location,'/linked-deriv/result?status=complete');
  const pcAccounts=await call(derivA,'/linked-deriv/accounts','GET',{cookie:pcCookie});
  const phoneAccounts=await call(derivB,'/linked-deriv/accounts','GET',{cookie:phoneCookie});
  assert.equal(pcAccounts.status,200);assert.equal(phoneAccounts.status,200);
  assert.deepEqual(JSON.parse(pcAccounts.body),JSON.parse(phoneAccounts.body));
  assert.match(phoneAccounts.body,/DEMO-MOCK/);assert.doesNotMatch(phoneAccounts.body,/mock-broker-secret/);
  const unrelated=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3)',[unrelated,issuer,'unrelated-mock-user']);
  const stranger=await sessions.issue(unrelated),strangerCookie='__Host-dbx_session='+stranger.token;
  assert.equal((await call(derivB,'/linked-deriv/accounts','GET',{cookie:strangerCookie})).status,401);
  await call(routeA,'/login/logout','POST',{origin,cookie:pcCookie});
  assert.equal((await call(derivA,'/linked-deriv/accounts','GET',{cookie:pcCookie})).status,401);
  assert.equal((await call(derivB,'/linked-deriv/accounts','GET',{cookie:phoneCookie})).status,200);
  assert.equal((await call(derivB,'/linked-deriv/unlink','POST',{origin,cookie:phoneCookie})).status,200);
  assert.equal((await call(derivA,'/linked-deriv/accounts','GET',{cookie:phoneCookie})).status,401);
  assert.equal(JSON.parse((await call(routeB,'/login/session','GET',{cookie:pcCookie})).body).authenticated,false);
  assert.equal(JSON.parse((await call(routeA,'/login/session','GET',{cookie:phoneCookie})).body).authenticated,true);
  const during=await startRoute();let resume;waiting=new Promise(r=>{resume=r});let startedExchange;const exchange=new Promise(r=>{startedExchange=r});entered=startedExchange;
  const callback=call(routeB,during.url,'GET',{cookie:during.pending});await exchange;
  assert.equal((await call(routeA,'/login/logout','POST',{origin,cookie:during.pending})).status,200);resume();
  assert.equal((await callback).headers.Location,'/login/result?status=failed');waiting=null;
  // Logout after the DB issued a session but before the callback sends a cookie.
  const late=await startRoute();let unblockLookup,seenLookup;const held=new Promise(r=>{unblockLookup=r}),observed=new Promise(r=>{seenLookup=r});
  const delayedSessions={...sessions,lookup:async token=>{seenLookup();await held;return sessions.lookup(token);}};
  const delayedRoute=createSharedDeviceLoginRoutes({origin,login:b,sessions:delayedSessions});
  const lateCallback=call(delayedRoute,late.url,'GET',{cookie:late.pending});await observed;
  assert.equal((await call(routeA,'/login/logout','POST',{origin,cookie:late.pending})).status,200);unblockLookup();
  assert.equal((await lateCallback).headers.Location,'/login/result?status=failed');
  assert.equal(JSON.parse((await call(routeB,'/login/session','GET',{cookie:phoneCookie})).body).authenticated,true);
  // Assemble the API using simulated Google/Deriv services and a loopback mock
  // market-data socket. No real credentials, broker connection or orders.
  const apiKey=crypto.randomBytes(32),apiTokenKey=crypto.randomBytes(32),apiBrokerMessages=[];
  apiBroker=new WebSocketServer({port:0,host:'127.0.0.1'});await once(apiBroker,'listening');
  apiBroker.on('connection',ws=>ws.on('message',raw=>{const message=JSON.parse(raw);apiBrokerMessages.push(message);if(message.ticks)ws.send(JSON.stringify({req_id:message.req_id,tick:{symbol:message.ticks,quote:100.01,pip_size:2}}));if(message.statement)ws.send(JSON.stringify({req_id:message.req_id,statement:{transactions:[{action_type:'buy',amount:-1,contract_id:42,transaction_id:84,transaction_time:1700000000,private_note:'not forwarded'}],private:'not forwarded'}}));}));
  const readOnlyTestStream={mode:'loopback-mock',connectUpstream:url=>{assert.equal(url,'wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock-otp');return new WebSocket(`ws://127.0.0.1:${apiBroker.address().port}`);}};
  const config={origin,db:pool,googleClientId:clientId,googleClientSecret:'mock-secret',derivClientId:'fake-client',derivAppId:'shared-test-app',transactionKey:apiKey,transactionKeyId:'api-test',authorizationKey:apiTokenKey,authorizationKeyId:'api-auth',googleFetch:fetchImpl,
   brokerFetch:async()=>json({access_token:'fake-api-broker-secret',token_type:'Bearer',expires_in:60}),
   accountFetch:async (url,options)=>{assert.equal(options.headers['Deriv-App-ID'],'shared-test-app');return String(url).endsWith('/otp')?json({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=mock-otp'}}):json({data:[{account_id:'DEMO-API',account_type:'demo',currency:'USD',balance:100,status:'active'}]});},
   readOnlyTestStream};
  const apiA=await createSharedAccountApi(config),apiB=await createSharedAccountApi({...config,readOnlyTestStream:undefined});
  async function apiCall(api,url,method='GET',headers={}){
   const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
   await api({url,method,headers:{host:'preview.example',...headers}},res);return res;
  }
  assert.equal((await apiCall(apiA,'/does-not-exist')).status,404);
  assert.equal((await apiCall(apiA,'/login/start','POST',{origin:'https://evil.example'})).status,403);
  const apiStart=await apiCall(apiA,'/login/start','POST',{origin});assert.equal(apiStart.status,303);
  const apiAuth=new URL(apiStart.headers.Location);nonce=apiAuth.searchParams.get('nonce');
  const apiCallback='/login/callback?code=mock&state='+encodeURIComponent(apiAuth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer);
  const apiLogin=await apiCall(apiB,apiCallback,'GET',{cookie:cookie(apiStart.headers['Set-Cookie'])});
  assert.equal(apiLogin.headers.Location,'/login/result?status=complete');const apiSession=cookie(apiLogin.headers['Set-Cookie'][1]);
  const apiDerivStart=await apiCall(apiA,'/linked-deriv/start','POST',{origin,cookie:apiSession});assert.equal(apiDerivStart.status,303);
  const apiDerivAuth=new URL(apiDerivStart.headers.Location),apiDerivPending=cookie(apiDerivStart.headers['Set-Cookie']);
  const apiDerivCallback='/auth/callback?code=mock&state='+encodeURIComponent(apiDerivAuth.searchParams.get('state'));
  const apiLinked=await apiCall(apiB,apiDerivCallback,'GET',{cookie:apiSession+'; '+apiDerivPending});assert.equal(apiLinked.headers.Location,'/linked-deriv/result?status=complete');
  const apiAccounts=await apiCall(apiB,'/linked-deriv/accounts','GET',{cookie:apiSession});assert.equal(apiAccounts.status,200);
  assert.match(apiAccounts.body,/DEMO-API/);assert.doesNotMatch(apiAccounts.body,/fake-api-broker-secret|mock-secret/);
  apiStreamServer=createSharedAccountServer({origin,handler:apiA,upgrade:apiA.acceptUpgrade,upgradeClose:apiA.closeUpgrade});
  await new Promise((resolve,reject)=>{apiStreamServer.once('error',reject);apiStreamServer.listen(0,'127.0.0.1',resolve);});
  const streamClient=new WebSocket(`ws://127.0.0.1:${apiStreamServer.address().port}/shared/stream`,{headers:{Host:'preview.example',Origin:origin,Cookie:apiSession}});
  try{
   await once(streamClient,'open');const readyEvent=once(streamClient,'message');streamClient.send(JSON.stringify({accountId:'DEMO-API',mode:'demo'}));
   const [readyRaw]=await readyEvent,ready=JSON.parse(readyRaw.toString());assert.deepEqual(ready,{type:'ready',account:{accountId:'DEMO-API',mode:'demo',currency:'USD',balance:100}});
   assert.doesNotMatch(readyRaw.toString(),/fake-api-broker-secret|mock-secret|mock-otp|token/i);
   const tickEvent=once(streamClient,'message');streamClient.send(JSON.stringify({ticks:'R_75',subscribe:1,req_id:1}));
   const [tickRaw]=await tickEvent;assert.equal(JSON.parse(tickRaw.toString()).tick.quote,100.01);
   const historyEvent=once(streamClient,'message');streamClient.send(JSON.stringify({statement:1,limit:100,offset:0,date_to:1700000000,req_id:2}));
   const [historyRaw]=await historyEvent,history=JSON.parse(historyRaw.toString());assert.deepEqual(history,{req_id:2,statement:{transactions:[{action:'buy',amount:-1,time:1700000000,contractId:'42',transactionId:'84'}]}});assert.doesNotMatch(historyRaw.toString(),/private|token|secret/i);
   const rejectedEvent=once(streamClient,'message');streamClient.send(JSON.stringify({buy:'quote',price:1,req_id:3}));
   const [rejectedRaw]=await rejectedEvent;assert.equal(JSON.parse(rejectedRaw.toString()).error.code,'RequestRejected');assert.deepEqual(apiBrokerMessages,[{ticks:'R_75',subscribe:1,req_id:1},{statement:1,limit:100,offset:0,date_to:1700000000,req_id:2}]);
  }finally{
   if(streamClient.readyState!==WebSocket.CLOSED)streamClient.terminate();
   await apiStreamServer.shutdownUpgrades();await new Promise(resolve=>apiStreamServer.close(resolve));apiStreamServer=null;
  }
  assert.equal((await apiCall(apiA,'/linked-deriv/unlink','POST',{origin,cookie:apiSession})).status,200);
  assert.equal((await apiCall(apiB,'/login/logout','POST',{origin,cookie:apiSession})).status,200);
  assert.equal((await apiCall(apiA,'/linked-deriv/accounts','GET',{cookie:apiSession})).status,401);
  // Actual local HTTPS transport to the test page and the shared handlers;
  // mock provider only. Certificates are generated afresh in a temp directory.
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dbx-test-'));let server,apiServer;
  try{
   const privateKey=path.join(tmp,'key.pem'),certificate=path.join(tmp,'cert.pem');
   execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',privateKey,'-out',certificate,'-days','1','-subj','/CN=preview.example'],{stdio:'ignore'});
   let handlers=[],counter=0;
   server=https.createServer({key:fs.readFileSync(privateKey),cert:fs.readFileSync(certificate)},(req,res)=>handlers[counter++%handlers.length](req,res));
   await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
   const port=server.address().port,httpOrigin=`https://preview.example:${port}`,host=`preview.example:${port}`;
   const first=await instance(httpOrigin),second=await instance(httpOrigin);
   handlers=[first,second].map(login=>createSharedLoginTestHandler({origin:httpOrigin,login,sessions:createDeviceSessions(pool)}));
   function request(url,method='GET',extra={}){return new Promise((resolve,reject)=>{
    const req=https.request({hostname:'127.0.0.1',port,path:url,method,rejectUnauthorized:false,headers:{host,...extra}},res=>{
     let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
    });req.on('error',reject);req.end();
   });}
   const page=await request('/');assert.equal(page.status,200);assert.match(page.body,/ISOLATED TEST INTERFACE/);assert.match(page.headers['content-security-policy'],/form-action 'self'/);
   assert.equal((await request('/shared-login-test.js')).status,200);
   assert.equal((await request('/login/start','POST',{origin:'https://wrong.example'})).status,403);
   const startHttp=await request('/login/start','POST',{origin:httpOrigin});assert.equal(startHttp.status,303);
   const auth=new URL(startHttp.headers.location);nonce=auth.searchParams.get('nonce');const pendingCookie=startHttp.headers['set-cookie'][0].split(';')[0];
   const callbackUrl='/login/callback?code=mock&state='+encodeURIComponent(auth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer);
   const finished=await request(callbackUrl,'GET',{cookie:pendingCookie});assert.equal(finished.status,303);assert.equal(finished.headers.location,'/login/result?status=complete');
   const sessionCookie=finished.headers['set-cookie'][1].split(';')[0];assert.match(finished.headers['set-cookie'][1],/Secure; HttpOnly; SameSite=Lax/);
   assert.equal(JSON.parse((await request('/login/session','GET',{cookie:sessionCookie})).body).authenticated,true);
   assert.equal((await request('/login/result?status=complete')).status,200);
   assert.equal((await request(callbackUrl,'GET',{cookie:pendingCookie})).headers.location,'/login/result?status=failed');
   assert.equal((await request('/login/logout','POST',{origin:httpOrigin,cookie:sessionCookie})).status,200);
   assert.equal(JSON.parse((await request('/login/session','GET',{cookie:sessionCookie})).body).authenticated,false);
   assert.equal((await request('/missing')).status,404);
   // The assembled API through its network boundary on local self-signed HTTPS.
   apiServer=createSharedAccountServer({origin,handler:apiA,tls:{key:fs.readFileSync(privateKey),cert:fs.readFileSync(certificate)}});
   await new Promise((resolve,reject)=>{apiServer.once('error',reject);apiServer.listen(0,'127.0.0.1',resolve);});
   function apiRequest(url,method='GET',extra={}){return new Promise((resolve,reject)=>{
    const req=https.request({hostname:'127.0.0.1',port:apiServer.address().port,path:url,method,rejectUnauthorized:false,headers:{host:'preview.example',...extra}},res=>{
     let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
    });req.on('error',reject);req.end();
   });}
   assert.equal((await apiRequest('/login/start','POST',{origin:'https://wrong.example'})).status,403);
   const networkStart=await apiRequest('/login/start','POST',{origin});assert.equal(networkStart.status,303);
   const networkAuth=new URL(networkStart.headers.location);nonce=networkAuth.searchParams.get('nonce');
   const networkCallback='/login/callback?code=mock&state='+encodeURIComponent(networkAuth.searchParams.get('state'))+'&iss='+encodeURIComponent(issuer);
   const networkLogin=await apiRequest(networkCallback,'GET',{cookie:networkStart.headers['set-cookie'][0].split(';')[0]});
   assert.equal(networkLogin.headers.location,'/login/result?status=complete');
   const networkSession=networkLogin.headers['set-cookie'][1].split(';')[0];
   assert.equal(JSON.parse((await apiRequest('/login/session','GET',{cookie:networkSession})).body).authenticated,true);
   assert.equal((await apiRequest('/login/logout','POST',{origin,cookie:networkSession})).status,200);
   assert.equal(JSON.parse((await apiRequest('/login/session','GET',{cookie:networkSession})).body).authenticated,false);
  }finally{if(apiServer)await new Promise(resolve=>apiServer.close(resolve));if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(tmp,{recursive:true,force:true});}
  console.log('Simulated cross-instance OIDC login and cancellation checks passed');
 }finally{
  if(apiStreamServer){try{await apiStreamServer.shutdownUpgrades();}catch{}if(apiStreamServer.listening)await new Promise(resolve=>apiStreamServer.close(()=>resolve()));}
  if(apiBroker){for(const client of apiBroker.clients)client.terminate();await new Promise(resolve=>apiBroker.close(()=>resolve()));}
  if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
