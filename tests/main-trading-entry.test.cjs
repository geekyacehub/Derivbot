'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const {readConfig,createMainTradingService,accountServiceOptions}=require('../server/main-trading-entry.cjs');
const {createMainOAuthManager}=require('../server/main-oauth-pg.cjs');
const {createOAuthManager}=require('../server/oauth.cjs');
const {FakeMainOAuthPool}=require('./support/fake-main-oauth-db.cjs');
const BACKEND='https://oauth.derivbot.geekyacedigitalhub.com';
const UI='https://derivbot.geekyacedigitalhub.com';
const env={OAUTH_MAIN_ENABLE:'1',OAUTH_MAIN_ORIGIN:BACKEND,OAUTH_MAIN_UI_ORIGIN:UI,OAUTH_MAIN_RETURN_URL:UI+'/',OAUTH_MAIN_CLIENT_ID:'oauth-client-test',OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:synthetic-password@db.example:5432/main_oauth',OAUTH_MAIN_STORAGE_KEY:Buffer.alloc(32,17).toString('base64url'),OAUTH_MAIN_STORAGE_KEY_ID:'v1',OAUTH_MAIN_LISTEN:'127.0.0.1',OAUTH_MAIN_DERIV_APP_ID:'3537r7fsf72xi3NPXfIaH'};
const config=readConfig(env);
assert.deepEqual(config,{origin:BACKEND,uiOrigin:UI,returnUrl:UI+'/',clientId:'oauth-client-test',port:3000,host:'127.0.0.1',tradingEnabled:true,derivAppId:'3537r7fsf72xi3NPXfIaH',dailyCap:null});
// The daily gross-buy cap is an operator setting, not a client one. Unset means no cap
// on either account mode; an amount restores one; anything else refuses to start
// rather than silently running uncapped on a value someone mistyped (audit 149).
assert.equal(readConfig({...env,OAUTH_MAIN_DAILY_GROSS_CAP:'10.00'}).dailyCap,'10.00');
assert.equal(readConfig({...env,OAUTH_MAIN_DAILY_GROSS_CAP:'0'}).dailyCap,'0');
assert.equal(readConfig({...env,OAUTH_MAIN_DAILY_GROSS_CAP:''}).dailyCap,null);
assert.throws(()=>readConfig({...env,OAUTH_MAIN_DAILY_GROSS_CAP:'ten'}),error=>error.code==='MAIN_OAUTH_CONFIG_DAILY_GROSS_CAP');
assert.throws(()=>readConfig({...env,OAUTH_MAIN_DAILY_GROSS_CAP:'-5'}),error=>error.code==='MAIN_OAUTH_CONFIG_DAILY_GROSS_CAP');
const neonConfig=readConfig({...env,OAUTH_MAIN_DATABASE_URL:env.OAUTH_MAIN_DATABASE_URL+'?sslmode=require&channel_binding=require'});
assert.equal(neonConfig.storage.database.connectionString,env.OAUTH_MAIN_DATABASE_URL);
assert.deepEqual(neonConfig.storage.database.ssl,{rejectUnauthorized:true});
assert.equal(readConfig({...env,OAUTH_MAIN_TRADING_ENABLE:'0'}).tradingEnabled,true,'no environment flag can disable Demo or Real OAuth terminal support');
assert.equal(readConfig({...env,OAUTH_MAIN_TRADING_ENABLE:'1'}).tradingEnabled,true);
assert.throws(()=>readConfig({...env,OAUTH_MAIN_ENABLE:'0'}),error=>error.code==='MAIN_OAUTH_CONFIG_ENABLE');
// The app-id header is required by the terminal: the account list answers
// without it, but the one-time ticket call was rejected until it was sent.
assert.equal(readConfig(env).derivAppId,'3537r7fsf72xi3NPXfIaH');
assert.equal(accountServiceOptions(config).derivAppId,'3537r7fsf72xi3NPXfIaH');
assert.deepEqual(accountServiceOptions({derivAppId:'3537r7fsf72xi3NPXfIaH'}),{derivAppId:'3537r7fsf72xi3NPXfIaH'});
assert.deepEqual(accountServiceOptions(null),{});
const withoutAppId={...env};delete withoutAppId.OAUTH_MAIN_DERIV_APP_ID;
assert.throws(()=>readConfig(withoutAppId),error=>error.code==='MAIN_OAUTH_CONFIG_DERIV_APP_ID','a deployment that cannot complete the ticket call must not start');
for(const [change,code] of [
 [{OAUTH_MAIN_ENABLE:'0'},'ENABLE'],
 [{OAUTH_MAIN_ORIGIN:'https://oauth-preview.derivbot.geekyacedigitalhub.com'},'ORIGIN'],
 [{OAUTH_MAIN_ORIGIN:'http://oauth.derivbot.geekyacedigitalhub.com'},'ORIGIN'],
 [{OAUTH_MAIN_UI_ORIGIN:'https://other.example'},'UI_ORIGIN'],
 [{OAUTH_MAIN_RETURN_URL:UI+'/path'},'RETURN_URL'],
 [{OAUTH_MAIN_CLIENT_ID:'bad id'},'CLIENT_ID'],
 [{OAUTH_MAIN_LISTEN:'0.0.0.0;evil'},'LISTEN_ADDRESS'],
 [{OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:password@db.example/main?sslmode=disable'},'DATABASE_URL_OPTIONS'],
 [{OAUTH_MAIN_STORAGE_KEY:'short'},'STORAGE_KEY'],
 [{OAUTH_MAIN_STORAGE_KEY_ID:'bad id'},'STORAGE_KEY_ID'],
 [{OAUTH_MAIN_DERIV_APP_ID:'bad app id'},'DERIV_APP_ID'],
 [{OAUTH_MAIN_DERIV_APP_ID:''},'DERIV_APP_ID'],
 [{PORT:'0'},'PORT']
])assert.throws(()=>readConfig({...env,...change}),error=>error.code===`MAIN_OAUTH_CONFIG_${code}`);
assert.throws(()=>createMainTradingService({...config,origin:'https://other.example'}));

(async()=>{
 let tokenRequests=0,accountRequests=0,accountResponseStatus=200,invalidAccountBalance=false;
 const dependencies={
  fetchImpl:async(url,options={})=>{
   const target=new URL(url);
   if(target.href==='https://auth.deriv.com/oauth2/token'){
    tokenRequests++;
    assert.equal(options.method,'POST');
    const form=new URLSearchParams(options.body);
    assert.equal(form.get('grant_type'),'authorization_code');
    assert.equal(form.get('client_id'),'oauth-client-test');
    assert.equal(form.get('redirect_uri'),BACKEND+'/auth/callback');
    assert.ok(form.get('code_verifier'));
    return new Response(JSON.stringify({access_token:'MOCK_SERVER_ONLY_ACCESS_TOKEN',token_type:'Bearer',expires_in:3600}),{status:200,headers:{'Content-Type':'application/json'}});
   }
   if(target.href==='https://api.derivws.com/trading/v1/options/accounts'){
    accountRequests++;
    assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer MOCK_SERVER_ONLY_ACCESS_TOKEN');
    assert.equal(options.headers['Deriv-App-ID'],'3537r7fsf72xi3NPXfIaH','the terminal requires the app-id header on Deriv calls');
    const body=accountResponseStatus===403?'PRIVATE_PROVIDER_BODY':JSON.stringify(invalidAccountBalance?{data:[
     {account_id:'DEMO1',account_type:'demo',status:'active',currency:'USD',balance:'not-a-number'}
    ]}:{data:[
     {account_id:'DEMO1',account_type:'demo',status:'active',currency:'USD',balance:100,is_virtual:1},
     {account_id:'REAL1',account_type:'real',status:'active',currency:'EUR',balance:'250.50',is_virtual:0}
    ]});
    return new Response(body,{status:accountResponseStatus,headers:{'Content-Type':'application/json'}});
   }
   throw Error(`Unexpected upstream URL: ${target.origin}${target.pathname}`);
  },
  now:()=>100000
 };
 const db=new FakeMainOAuthPool({}, {clock:dependencies.now});
 const manager=()=>createMainOAuthManager({clientId:config.clientId,origin:config.origin,db,key:config.storage.key,keyId:config.storage.keyId,fetchImpl:dependencies.fetchImpl,now:dependencies.now});
 const memoryManager=createOAuthManager({clientId:config.clientId,origin:config.origin,fetchImpl:dependencies.fetchImpl,now:dependencies.now});
 assert.throws(()=>createMainTradingService(config,{...dependencies,manager:memoryManager}),/Invalid main OAuth service configuration/,'the main entry cannot be composed around process-local OAuth state');
 const server=createMainTradingService(config,{...dependencies,manager:manager(),orderDb:db});
 assert.equal(server.listenerCount('upgrade'),1,'the main-site service mounts the OAuth terminal WebSocket for both account modes');
 assert.throws(()=>createMainTradingService({...config,tradingEnabled:false},{...dependencies,manager:manager(),orderDb:db}),/Invalid main OAuth service configuration/);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 const request=(path,options={})=>new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port,path,method:options.method||'GET',headers:{Host:new URL(BACKEND).host,...options.headers}},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{
    const text=Buffer.concat(chunks).toString();
    resolve({status:res.statusCode,headers:{get:key=>res.headers[String(key).toLowerCase()]||null},text:async()=>text,json:async()=>JSON.parse(text)});
   });
  });req.once('error',reject);req.end(options.body);
 });
 try{
  const health=await request('/health');assert.equal(health.status,200);assert.equal(await health.text(),'');
  const badHost=await request('/auth/session',{headers:{Host:'wrong.example',Origin:UI}});assert.equal(badHost.status,403);
  const blocked=await request('/auth/session',{headers:{Origin:'https://evil.example'}});assert.equal(blocked.status,403);
  const session=await request('/auth/session',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site'}});
  assert.equal(session.status,200);assert.equal(session.headers.get('access-control-allow-origin'),UI);assert.equal(session.headers.get('access-control-allow-credentials'),'true');assert.deepEqual(await session.json(),{authenticated:false});
  const accounts=await request('/auth/accounts',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site'}});
  assert.equal(accounts.status,401);assert.equal(accounts.headers.get('access-control-allow-origin'),UI);
  const start=await request('/auth/start',{method:'POST',headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Accept:'application/json'}});
  assert.equal(start.status,200);assert.equal(start.headers.get('access-control-allow-origin'),UI);assert.match([].concat(start.headers.get('set-cookie')||[]).join(';'),/__Host-deriv_oauth=/);
  const {authorizationUrl}=await start.json(),authorization=new URL(authorizationUrl);
  assert.equal(authorization.origin,'https://auth.deriv.com');assert.equal(authorization.pathname,'/oauth2/auth');
  assert.equal(authorization.searchParams.get('response_type'),'code');assert.equal(authorization.searchParams.get('client_id'),'oauth-client-test');
  assert.equal(authorization.searchParams.get('redirect_uri'),BACKEND+'/auth/callback');assert.equal(authorization.searchParams.get('scope'),'trade');
  assert.ok(authorization.searchParams.get('code_challenge'));assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
  assert.equal(tokenRequests,0,'the mocked sign-in start must not exchange a code or contact Deriv');
  const cookieValue=(response,name)=>[].concat(response.headers.get('set-cookie')||[]).map(value=>value.split(';')[0]).find(value=>value.startsWith(name+'='));
  const pendingCookie=cookieValue(start,'__Host-deriv_oauth');assert.ok(pendingCookie);
  const pendingSetCookie=[].concat(start.headers.get('set-cookie')||[]).find(value=>value.startsWith('__Host-deriv_oauth='));
  assert.match(pendingSetCookie,/Secure; HttpOnly; SameSite=Lax/);assert.match(pendingSetCookie,/Path=\//);assert.doesNotMatch(pendingSetCookie,/Domain=/);
  const callback=await request('/auth/callback?'+new URLSearchParams({state:authorization.searchParams.get('state'),code:'mock-main-code'}),{headers:{Cookie:pendingCookie,'Sec-Fetch-Site':'cross-site'}});
  assert.equal(callback.status,303);assert.equal(callback.headers.get('location'),UI+'/?status=complete');
  assert.equal(callback.headers.get('cache-control'),'no-store');assert.equal(callback.headers.get('referrer-policy'),'no-referrer');
  assert.equal(tokenRequests,1);
  const callbackHeaders=[].concat(callback.headers.get('set-cookie')||[]);
  const sessionCookie=cookieValue(callback,'__Host-deriv_session');assert.ok(sessionCookie);
  const sessionSetCookie=callbackHeaders.find(value=>value.startsWith('__Host-deriv_session='));
  assert.match(sessionSetCookie,/Secure; HttpOnly; SameSite=Lax/);assert.match(sessionSetCookie,/Path=\//);assert.doesNotMatch(sessionSetCookie,/Domain=/);
  assert.doesNotMatch(JSON.stringify(callbackHeaders),/MOCK_SERVER_ONLY_ACCESS_TOKEN/);
  const authenticated=await request('/auth/session',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:sessionCookie}});
  assert.equal(authenticated.status,200);assert.equal(authenticated.headers.get('access-control-allow-origin'),UI);assert.equal(authenticated.headers.get('access-control-allow-credentials'),'true');
  assert.deepEqual(await authenticated.json(),{authenticated:true,expires:3700000});
  const listed=await request('/auth/accounts',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:sessionCookie}});
  assert.equal(listed.status,200);assert.equal(listed.headers.get('access-control-allow-origin'),UI);assert.equal(listed.headers.get('access-control-allow-credentials'),'true');
  assert.deepEqual(await listed.json(),{accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100},{accountId:'REAL1',mode:'real',currency:'EUR',balance:250.5}]});
  assert.doesNotMatch(await listed.text(),/MOCK_SERVER_ONLY_ACCESS_TOKEN/);assert.equal(accountRequests,1);
  assert.equal(tokenRequests,1,'OAuth token exchange occurs only in the server-side callback');
  const originalConsoleError=console.error,diagnosticMessages=[];
  try{
   console.error=(...values)=>diagnosticMessages.push(values.join(' '));
   accountResponseStatus=403;
   const rejectedAccounts=await request('/auth/accounts',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:sessionCookie}});
   assert.equal(rejectedAccounts.status,503);
   assert.deepEqual(await rejectedAccounts.json(),{error:'Accounts unavailable.'});
   accountResponseStatus=200;invalidAccountBalance=true;
   const invalidAccounts=await request('/auth/accounts',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:sessionCookie}});
   assert.equal(invalidAccounts.status,503);
   assert.deepEqual(await invalidAccounts.json(),{error:'Accounts unavailable.'});
  }finally{accountResponseStatus=200;invalidAccountBalance=false;console.error=originalConsoleError;}
  assert.deepEqual(diagnosticMessages,[
   'Main OAuth Deriv account request failed: upstream-http (upstream HTTP 403).',
   'Main OAuth Deriv account request failed: invalid-account-data (field balance_format).'
  ]);
  assert.doesNotMatch(diagnosticMessages.join(' '),/PRIVATE_PROVIDER_BODY|MOCK_SERVER_ONLY_ACCESS_TOKEN|DEMO1/);
  assert.equal(accountRequests,3);
  const preflight=await request('/auth/accounts',{method:'OPTIONS',headers:{Origin:UI,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'accept'}});
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),UI);assert.equal(preflight.headers.get('access-control-allow-credentials'),'true');
  const badPreflight=await request('/auth/accounts',{method:'OPTIONS',headers:{Origin:'https://evil.example','Access-Control-Request-Method':'GET'}});assert.equal(badPreflight.status,403);
  const logout=await request('/auth/logout',{method:'POST',headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:sessionCookie,Accept:'application/json'}});
  assert.equal(logout.status,200);assert.equal(logout.headers.get('access-control-allow-origin'),UI);assert.deepEqual(await logout.json(),{authenticated:false});
  const clearedCookies=[].concat(logout.headers.get('set-cookie')||[]).join(';');assert.match(clearedCookies,/__Host-deriv_session=;/);assert.match(clearedCookies,/__Host-deriv_oauth=;/);
  const signedOut=await request('/auth/session',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:sessionCookie}});
  assert.equal(signedOut.status,200);assert.deepEqual(await signedOut.json(),{authenticated:false});
  assert.equal(accountRequests,3,'logout never starts a trading or account socket');

  // Everything above is a well-formed request. These are the paths a hostile or
  // broken client reaches, and each one is a rejection that has to happen before
  // any OAuth state is created or Deriv is contacted.
  const tokensBeforeRejections=tokenRequests,accountsBeforeRejections=accountRequests;
  const bodyRejected=await request('/auth/start',{method:'POST',headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Accept:'application/json'},body:'{"code":"x"}'});
  assert.equal(bodyRejected.status,413,'a request with a body is refused');
  assert.equal(bodyRejected.headers.get('connection'),'close','the refused connection is not reused');
  assert.deepEqual(await bodyRejected.json(),{error:'Request body not accepted.'});
  assert.equal(bodyRejected.headers.get('cache-control'),'no-store','an error is never cacheable');
  assert.equal(bodyRejected.headers.get('x-content-type-options'),'nosniff');
  assert.match(bodyRejected.headers.get('content-security-policy')||'',/default-src 'none'/);
  const chunkedRejected=await new Promise((resolve,reject)=>{
    const socket=net.connect(port,'127.0.0.1',()=>{
      socket.write(`POST /auth/start HTTP/1.1\r\nHost: ${new URL(BACKEND).host}\r\nOrigin: ${UI}\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n`);
    });
    let text='';socket.on('data',chunk=>{text+=chunk;});socket.on('end',()=>resolve(text));socket.on('close',()=>resolve(text));socket.on('error',reject);
  });
  assert.match(chunkedRejected,/^HTTP\/1\.1 413 /,'a chunked body is refused too, before it is read');
  assert.equal(tokensBeforeRejections,tokenRequests,'a refused body never starts a sign-in');
  assert.equal(accountsBeforeRejections,accountRequests,'a refused body never lists accounts');
  const unknownPath=await request('/not-a-route',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site'}});
  assert.equal(unknownPath.status,404);assert.deepEqual(await unknownPath.json(),{error:'Not found.'});
  assert.equal(unknownPath.headers.get('access-control-allow-origin'),UI,'the 404 stays inside the CORS contract');
  assert.equal(unknownPath.headers.get('cache-control'),'no-store');
  const expectation=await request('/auth/start',{method:'POST',headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Expect:'100-continue'}});
  assert.equal(expectation.status,417,'an expectation is refused rather than answered');
  assert.deepEqual(await expectation.json(),{error:'Expectation not supported.'});
  assert.equal(tokensBeforeRejections,tokenRequests);

  // The limits are per peer and per kind, and a rejection must cost nothing: the
  // first sign-in above already spent one of the eight, and the three account
  // reads above spent three of the thirty. The session from that first sign-in was
  // logged out, so a fresh one is minted here for the account limit; it spends a
  // second sign-in.
  const LOGIN_LIMIT=8,ACCOUNTS_LIMIT=30;
  const freshStart=await request('/auth/start',{method:'POST',headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Accept:'application/json'}});
  assert.equal(freshStart.status,200);
  const freshAuthorization=new URL((await freshStart.json()).authorizationUrl);
  const freshPending=cookieValue(freshStart,'__Host-deriv_oauth');assert.ok(freshPending);
  const freshCallback=await request('/auth/callback?'+new URLSearchParams({state:freshAuthorization.searchParams.get('state'),code:'mock-main-code'}),{headers:{Cookie:freshPending,'Sec-Fetch-Site':'cross-site'}});
  assert.equal(freshCallback.status,303);
  const liveCookie=cookieValue(freshCallback,'__Host-deriv_session');assert.ok(liveCookie,'the fresh session is signed in');
  const spendsBeforeLimits=tokenRequests;
  let loginsAllowed=0,loginRejection=null;
  for(let attempt=0;attempt<LOGIN_LIMIT+2;attempt++){
    const started=await request('/auth/start',{method:'POST',headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Accept:'application/json'}});
    if(started.status===429){loginRejection=started;break;}
    assert.equal(started.status,200,`sign-in ${attempt+1} is still allowed`);
    loginsAllowed++;
  }
  assert.ok(loginRejection,'the ninth sign-in in one window is refused');
  assert.deepEqual(await loginRejection.json(),{error:'Too many requests. Try again later.'});
  assert.equal(loginRejection.headers.get('cache-control'),'no-store');
  assert.equal(spendsBeforeLimits+loginsAllowed,LOGIN_LIMIT,'the sign-in limit is eight per window; a refused body or a refused sign-in spends nothing');
  let accountsAllowed=0,accountsRejection=null;
  for(let attempt=0;attempt<ACCOUNTS_LIMIT+2;attempt++){
    const read=await request('/auth/accounts',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:liveCookie}});
    if(read.status===429){accountsRejection=read;break;}
    assert.equal(read.status,200,`account read ${attempt+1} is still allowed`);
    accountsAllowed++;
  }
  assert.ok(accountsRejection,'the account reads are capped in the same window');
  assert.deepEqual(await accountsRejection.json(),{error:'Too many requests. Try again later.'});
  assert.equal(3+accountsAllowed,ACCOUNTS_LIMIT,'the account limit is thirty per window');
  assert.equal(accountsBeforeRejections+accountsAllowed,accountRequests,'a refusal never reaches Deriv');
  assert.equal(tokenRequests,spendsBeforeLimits,'starting a sign-in never exchanges a code, and a refused one never touches the token endpoint');
  // Last, because it breaks the storage for one call: an unexpected failure has to
  // become a 503 with no detail, not a dropped connection or a stack trace.
  db.failNext(sql=>/oauth_session/.test(sql),Error('synthetic storage failure while ours'));
  const routeFailure=await request('/auth/session',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:liveCookie}});
  assert.equal(routeFailure.status,503,'a storage failure on the OAuth routes is reported, not leaked');
  assert.deepEqual(await routeFailure.json(),{error:'Authentication temporarily unavailable.'});
  assert.doesNotMatch(await routeFailure.text(),/synthetic storage failure/,'the internal error text never reaches the client');
  assert.equal(routeFailure.headers.get('cache-control'),'no-store');
  // The account path has no inner handling, so the same failure reaches the
  // handler's own catch — the last line of defence before a dropped socket.
  db.failNext(sql=>/oauth_session/.test(sql),Error('synthetic handler failure while ours'));
  const handlerFailure=await request('/auth/accounts',{headers:{Origin:UI,'Sec-Fetch-Site':'same-site',Cookie:liveCookie}});
  assert.equal(handlerFailure.status,503);
  assert.deepEqual(await handlerFailure.json(),{error:'Service unavailable.'});
  assert.doesNotMatch(await handlerFailure.text(),/synthetic handler failure/);
  assert.equal(handlerFailure.headers.get('cache-control'),'no-store');
  const recovered=await request('/health');assert.equal(recovered.status,200,'the service keeps serving after a failed request');
  console.log('Main-site OAuth client/backend contract, CORS, HttpOnly cookie lifecycle, mocked account-list, body/expectation rejection, request-limit and storage-failure checks passed');
 }finally{await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
