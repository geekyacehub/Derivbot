'use strict';
// Isolated browser + local HTTPS + PostgreSQL + mock Google OIDC. No real
// provider, broker, credentials or trades. Never exposes the test server.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const oidc=require('openid-client');
const {Pool}=require('pg');
const WebSocket=require('ws');
const {WebSocketServer}=WebSocket;
const {createSharedAccountTestRuntime}=require('../server/shared-account-test-runtime.cjs');
const {createSameOriginTestRouter}=require('../server/same-origin-test-router.cjs');
// The browser job configures a database for this spec. Without one it skips for
// local work, but when POSTGRES_TESTS_REQUIRED=1 a missing variable must fail the
// run: a skipped spec in that job would mean a green tick that tested nothing.
if(!process.env.ORDER_LEDGER_TEST_DATABASE_URL&&process.env.POSTGRES_TESTS_REQUIRED==='1'){
 throw Error('shared-login-full requires ORDER_LEDGER_TEST_DATABASE_URL, which is not set (POSTGRES_TESTS_REQUIRED=1).');
}
test('isolated browser sign-in and per-device logout across shared instances',async({browser})=>{
 test.skip(!process.env.ORDER_LEDGER_TEST_DATABASE_URL,'Dedicated PostgreSQL test database required');
 test.setTimeout(60000);
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='browser_login_'+crypto.randomBytes(8).toString('hex'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dbx-browser-test-'));let pool,server,providerServer,mockBroker,pc,phone,other,accountHandlers=[];
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:8,options:`-c search_path=${schema}`});
  for(const name of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql','deriv-authorization.sql'])await pool.query(fs.readFileSync('server/sql/'+name,'utf8'));
  const keyPath=path.join(tmp,'key.pem'),certPath=path.join(tmp,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyPath,'-out',certPath,'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
  let index=0,derivIndex=0,nonce='',subject='simulated-user',origin,terminalRouter;const requestChecks=[],callbackChecks=[],derivCallbacks=[],derivInstances=[];
  const terminalHtml=fs.readFileSync('index.html','utf8').replace('id="sharedAccountPanel" data-enabled="false" hidden','id="sharedAccountPanel" data-enabled="true" hidden');
  const terminalAssets={index:Buffer.from(terminalHtml),script:fs.readFileSync('app.js'),style:fs.readFileSync('style.css')};
  const tls={key:fs.readFileSync(keyPath),cert:fs.readFileSync(certPath)};
  const brokerMessages=[];
  mockBroker=new WebSocketServer({port:0,host:'127.0.0.1'});
  await new Promise((resolve,reject)=>{mockBroker.once('listening',resolve);mockBroker.once('error',reject);});
  mockBroker.on('connection',socket=>socket.on('message',raw=>{const msg=JSON.parse(raw);brokerMessages.push(msg);if(msg.ticks)socket.send(JSON.stringify({req_id:msg.req_id,tick:{symbol:msg.ticks,quote:100.01,pip_size:2}}));if(msg.statement)socket.send(JSON.stringify({req_id:msg.req_id,statement:{transactions:[{action_type:'buy',amount:-1.25,contract_id:123,transaction_id:201,transaction_time:1700000000},{action_type:'sell',amount:2,contract_id:123,transaction_id:202,transaction_time:1700000001},{action_type:'deposit',amount:50,transaction_id:203,transaction_time:1700000002}]}}));}));
  // A different loopback IP is a different browser site, not merely a port.
  providerServer=https.createServer(tls,(req,res)=>{
   const url=new URL(req.url,'https://127.0.0.2');
   if(req.method==='GET'&&url.pathname==='/attack'){
    res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':`default-src 'none'; form-action ${origin}`});
    return res.end(`<!doctype html><title>Cross-site test</title><form method="post" action="${origin}/login/start"><button>Cross-site start</button></form><form method="post" action="${origin}/login/logout"><button>Cross-site logout</button></form>`);
   }
   if(req.method==='GET'&&url.pathname==='/mock-deriv'){
    const callback=new URL(url.searchParams.get('redirect_uri'));
    if(callback.origin!==origin||callback.pathname!=='/auth/callback'){res.writeHead(400);return res.end();}
    callback.searchParams.set('code','fake-deriv-code');callback.searchParams.set('state',url.searchParams.get('state'));
    res.writeHead(200,{'Content-Type':'text/html','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'"});return res.end(`<!doctype html><title>Simulated Deriv</title><a href="${callback.href.replace(/&/g,'&amp;')}">Approve simulated Deriv link</a>`);
   }
   if(req.method!=='GET'||url.pathname!=='/mock-provider'){res.writeHead(404);return res.end();}
   nonce=url.searchParams.get('nonce');const callback=new URL(url.searchParams.get('redirect_uri'));
   if(callback.origin!==origin||callback.pathname!=='/login/callback'){res.writeHead(400);return res.end();}
   callback.searchParams.set('code','mock');callback.searchParams.set('state',url.searchParams.get('state'));callback.searchParams.set('iss','https://accounts.google.com');
   res.writeHead(200,{'Content-Type':'text/html','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'"});return res.end(`<!doctype html><title>Simulated provider</title><a href="${callback.href.replace(/&/g,'&amp;')}">Approve simulated sign-in</a>`);
  });
  await new Promise((resolve,reject)=>{providerServer.once('error',reject);providerServer.listen(0,'127.0.0.2',resolve);});
  const providerOrigin=`https://127.0.0.2:${providerServer.address().port}`;
  server=https.createServer(tls,(req,res)=>{
   if(req.method==='GET'&&['/terminal-test','/app.js','/style.css'].includes(req.url)){
    const asset=req.url==='/terminal-test'?terminalAssets.index:req.url==='/app.js'?terminalAssets.script:terminalAssets.style;
    res.writeHead(200,{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':req.url==='/terminal-test'?'text/html; charset=utf-8':req.url==='/app.js'?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});return res.end(asset);
   }
   if(req.url.startsWith('/shared/prepare/'))return terminalRouter(req,res);
   if((req.url.startsWith('/linked-deriv/')&&!req.url.startsWith('/linked-deriv/result'))||req.url.startsWith('/auth/callback?')){
    if(req.url.startsWith('/auth/callback?'))derivCallbacks.push({site:req.headers['sec-fetch-site'],hasPending:/(?:^|;\s*)__Host-dbx_deriv=/.test(req.headers.cookie||'')});
    // Redirect only the synthetic test navigation to the loopback provider;
    // never allow a browser request to the real Deriv authorization endpoint.
    const writeHead=res.writeHead;
    res.writeHead=function(status,headers){
     if(headers?.Location?.startsWith('https://auth.deriv.com/oauth2/auth?')){
      const original=new URL(headers.Location),local=new URL('/mock-deriv',providerOrigin);local.search=original.search;headers={...headers,Location:local.href};
     }
     return writeHead.call(this,status,headers);
    };
    const instance=derivIndex++%accountHandlers.length;derivInstances.push({path:new URL(req.url,origin).pathname,instance});return accountHandlers[instance](req,res);
   }
   if(req.url.startsWith('/login/callback?'))callbackChecks.push({site:req.headers['sec-fetch-site'],hasPending:/(?:^|;\s*)__Host-dbx_login=/.test(req.headers.cookie||'')});
   if(req.url==='/login/start')requestChecks.push({method:req.method,host:req.headers.host,origin:req.headers.origin,site:req.headers['sec-fetch-site'],length:req.headers['content-length'],transfer:req.headers['transfer-encoding'],type:req.headers['content-type']});return accountHandlers[index++%accountHandlers.length](req,res);
  });
  server.on('upgrade',(req,socket,head)=>accountHandlers[index++%accountHandlers.length].acceptUpgrade(req,socket,head));
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  origin=`https://127.0.0.1:${server.address().port}`;const issuer='https://accounts.google.com',clientId='123-test.apps.googleusercontent.com';
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),jwk={...pair.publicKey.export({format:'jwk'}),kid:'mock',alg:'RS256',use:'sig'};
  const metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256'],authorization_response_iss_parameter_supported:true};
  const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
  const mockFetch=async(url,options)=>{
   if(String(url)===issuer+'/.well-known/openid-configuration')return json(metadata);
   if(String(url)===metadata.jwks_uri)return json({keys:[jwk]});
   expect(String(url)).toBe(metadata.token_endpoint);expect(new URLSearchParams(options.body).get('code_verifier')).toBeTruthy();
   const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const h=enc({alg:'RS256',kid:'mock'}),p=enc({iss:issuer,sub:subject,aud:clientId,iat:now,exp:now+300,nonce});
   const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
   return json({access_token:'fake-access',token_type:'Bearer',id_token:h+'.'+p+'.'+sig});
  };
  const sharedKey=crypto.randomBytes(32),authKey=crypto.randomBytes(32);
  const brokerFetch=async(url,options)=>{
   if(String(url)==='https://auth.deriv.com/oauth2/token'){
    expect(new URLSearchParams(options.body).get('code_verifier')).toBeTruthy();
    return json({access_token:'fake-broker-secret',token_type:'Bearer',expires_in:60});
   }
   throw Error('Unexpected simulated broker request');
  };
  const accountFetch=async(url,options)=>{
   expect(options.headers.Authorization).toBe('Bearer fake-broker-secret');expect(options.headers['Deriv-App-ID']).toBe('shared-test-app');
   if(String(url).endsWith('/otp'))return json({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=fake-otp'}});
   expect(String(url)).toBe('https://api.derivws.com/trading/v1/options/accounts');
   return json({data:[{account_id:'DEMO-MOCK',account_type:'demo',currency:'USD',balance:100,status:'active'}]});
  };
  const connectUpstream=url=>{expect(url).toBe('wss://api.derivws.com/trading/v1/options/ws/demo?otp=fake-otp');return new WebSocket(`ws://127.0.0.1:${mockBroker.address().port}`);};
  terminalRouter=createSameOriginTestRouter({origin,assets:terminalAssets,api:async()=>{throw Error('Unexpected route');},localTestProviderOrigin:providerOrigin});
  for(let i=0;i<2;i++){
   const config=await oidc.discovery(new URL(issuer),clientId,'fake-secret',undefined,{[oidc.customFetch]:mockFetch});
   accountHandlers.push(createSharedAccountTestRuntime({origin,providerOrigin,config,db:pool,transactionKey:sharedKey,authorizationKey:authKey,derivClientId:'fake-client',derivAppId:'shared-test-app',brokerFetch,accountFetch,connectUpstream}));
  }
  async function device(){
   const context=await browser.newContext({ignoreHTTPSErrors:true});
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin||url.origin===providerOrigin)return route.continue();
    return route.abort();
   });
   const page=await context.newPage(),events=[];page.on('response',r=>{const u=new URL(r.url());events.push(`${u.origin}${u.pathname} ${r.status()}`)});page.on('console',m=>{if(m.type()==='error')events.push('browser console error: '+m.text().replace(/\?[^\s]*/g,'?[redacted]').slice(0,240));});await page.goto(origin+'/');return {context,page,events};
  }
  async function signIn(device){
   await expect(device.page.locator('#session-status')).toHaveText('No test session is active on this device.');
   await device.page.getByRole('button',{name:'Start simulated sign-in'}).click();
   try{await expect(device.page.getByRole('link',{name:'Approve simulated sign-in'})).toBeVisible();}catch(e){const u=new URL(device.page.url());throw Error('Provider page not shown; current '+u.origin+u.pathname+'; events: '+JSON.stringify(device.events)+'; request checks: '+JSON.stringify(requestChecks)+'; body: '+(await device.page.locator('body').innerText().catch(()=>'' )).slice(0,200));}
   await device.page.getByRole('link',{name:'Approve simulated sign-in'}).click();
   await expect(device.page.locator('#session-status')).toHaveText('A test session is active on this device.');
  }
  // Exercise the real terminal panel against the shared backend, with only the
  // provider and broker simulated. No actual account or order is involved.
  pc=await device();await pc.page.goto(origin+'/terminal-test#shared-account');
  await expect(pc.page.locator('#sharedAccountStatus')).toHaveText('Sign in with Google on this device.');
  await pc.page.locator('#sharedSignin').click();await pc.page.getByRole('button',{name:'Continue to Google'}).click();
  await expect(pc.page.getByRole('link',{name:'Approve simulated sign-in'})).toBeVisible();
  await pc.page.getByRole('link',{name:'Approve simulated sign-in'}).click();
  await expect(pc.page.locator('#session-status')).toHaveText('A test session is active on this device.');
  phone=await device();await signIn(phone);
  expect(callbackChecks).toEqual([{site:'cross-site',hasPending:true},{site:'cross-site',hasPending:true}]);
  expect((await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n).toBe(1);
  expect((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n).toBe(2);
  // Link through a real browser navigation to a different local site, then
  // fetch the same synthetic account from both independent device contexts.
  await pc.page.goto(origin+'/terminal-test#shared-account');
  await expect(pc.page.locator('#sharedAccountStatus')).toHaveText('Deriv authorization is needed or has expired.');
  await pc.page.locator('#sharedLink').click();await pc.page.getByRole('button',{name:'Continue to Deriv'}).click();
  await expect(pc.page.getByRole('link',{name:'Approve simulated Deriv link'})).toBeVisible();
  await pc.page.getByRole('link',{name:'Approve simulated Deriv link'}).click();
  await expect(pc.page).toHaveURL(/\/linked-deriv\/result\?status=complete$/);
  const linkInstances=derivInstances.filter(x=>x.path==='/linked-deriv/start'||x.path==='/auth/callback');
  expect(linkInstances.map(x=>x.path)).toEqual(['/linked-deriv/start','/auth/callback']);
  expect(new Set(linkInstances.map(x=>x.instance)).size).toBe(2);
  expect(derivCallbacks).toEqual([{site:'cross-site',hasPending:true}]);
  await pc.page.goto(origin+'/terminal-test#shared-account');
  await expect(pc.page.locator('#sharedAccountList')).toContainText('Demo · DEMO-MOCK · balance USD 100');
  await expect(pc.page.locator('#sharedAccountStatus')).toContainText('trading terminal is not connected');
  await expect(pc.page.locator('#connLabel')).toHaveText('Disconnected');
  const sharedFramesSent=[],sharedFramesReceived=[];phone.page.on('websocket',ws=>{ws.on('framesent',e=>sharedFramesSent.push(String(e.payload)));ws.on('framereceived',e=>sharedFramesReceived.push(String(e.payload)));});
  await phone.page.goto(origin+'/terminal-test#shared-account');
  await expect(phone.page.locator('#sharedAccountList')).toContainText('Demo · DEMO-MOCK · balance USD 100');
  await phone.page.locator('#sharedStreamOpen').click();
  await expect(phone.page.locator('#sharedStreamStatus')).toContainText('Read-only market price · R_75 · 100.01');
  await expect(phone.page.locator('#connLabel')).toHaveText('Disconnected');
  await phone.page.locator('#sharedHistoryFrom').fill('2023-11-14');
  await phone.page.locator('#sharedHistoryTo').fill('2023-11-14');
  await phone.page.locator('#sharedHistoryLoad').click();
  await expect(phone.page.locator('#sharedHistoryList')).toContainText('buy · USD -1.25 · contract 123 · transaction 201');
  await expect(phone.page.locator('#sharedHistoryList')).toContainText('sell · USD 2 · contract 123 · transaction 202');
  await expect(phone.page.locator('#sharedHistoryList')).toContainText('deposit · USD 50 · transaction 203');
  await expect(phone.page.locator('#sharedHistoryStatus')).toContainText('broker data does not identify manual versus automated');
  const [historyDownload]=await Promise.all([phone.page.waitForEvent('download'),phone.page.locator('#sharedHistoryExport').click()]);
  expect(historyDownload.suggestedFilename()).toBe('deriv-demo-statement-2023-11-14-to-2023-11-14-page-1.csv');
  const historyCsv=fs.readFileSync(await historyDownload.path(),'utf8');
  expect(historyCsv).toContain('"demo","DEMO-MOCK","USD","2023-11-14T22:13:20.000Z","buy","-1.25","123","201"');
  expect(historyCsv).toContain('"demo","DEMO-MOCK","USD","2023-11-14T22:13:21.000Z","sell","2","123","202"');
  expect(historyCsv).toContain('"demo","DEMO-MOCK","USD","2023-11-14T22:13:22.000Z","deposit","50","","203"');
  expect(historyCsv).not.toContain('manual');expect(historyCsv).not.toContain('automated');
  await expect(phone.page.locator('#connLabel')).toHaveText('Disconnected');
  expect(brokerMessages).toHaveLength(2);expect(brokerMessages[0]).toEqual({ticks:'R_75',subscribe:1,req_id:1});
  expect(brokerMessages[1]).toMatchObject({statement:1,limit:100,offset:0,req_id:2,date_from:1699920000,date_to:1700006399});
  expect(sharedFramesSent.join(' ')).toMatch(/statement/);expect(sharedFramesSent.join(' ')).not.toMatch(/buy|sell|proposal/);
  expect(sharedFramesReceived.join(' ')).not.toMatch(/fake-broker-secret|fake-otp/);
  await phone.page.locator('#sharedStreamClose').click();
  await expect(phone.page.locator('#sharedStreamStatus')).toContainText('Read-only stream closed. No orders were sent.');
  await expect(phone.page.locator('#sharedHistoryList')).toContainText('deposit · USD 50 · transaction 203');
  await expect(phone.page.locator('#sharedHistoryStatus')).toContainText('loaded statement page remains available locally');
  await expect(phone.page.locator('#sharedHistoryExport')).toBeEnabled();
  brokerMessages.length=0;
  await pc.page.goto(origin+'/account-test');
  await expect(pc.page.locator('#connection-status')).toHaveText('Simulated Deriv connected.');
  await expect(pc.page.locator('#account-list')).toContainText('DEMO-MOCK');
  await phone.page.goto(origin+'/account-test');
  await expect(phone.page.locator('#connection-status')).toHaveText('Simulated Deriv connected.');
  await expect(phone.page.locator('#account-list')).toContainText('DEMO-MOCK');
  const frames=[];phone.page.on('websocket',ws=>{ws.on('framesent',e=>frames.push(String(e.payload)));ws.on('framereceived',e=>frames.push(String(e.payload)));});
  await phone.page.locator('#mock-account').selectOption('0');
  await phone.page.getByRole('button',{name:'Open simulated read-only connection'}).click();
  await expect(phone.page.locator('#stream-status')).toHaveText('Simulated price: 100.01');
  expect(brokerMessages).toEqual([{ticks:'R_75',subscribe:1,req_id:1}]);
  expect(frames.join(' ')).not.toMatch(/fake-broker-secret|fake-otp/);
  await phone.page.getByRole('button',{name:'Close simulated connection'}).click();
  await expect(phone.page.locator('#stream-status')).toHaveText('No simulated connection open.');
  await pc.page.goto(origin+'/');await phone.page.goto(origin+'/');
  async function accounts(device){return device.page.evaluate(async()=>{const r=await fetch('/linked-deriv/accounts',{credentials:'same-origin'});return {status:r.status,body:await r.text()};});}
  const pcAccounts=await accounts(pc),phoneAccounts=await accounts(phone);
  expect(pcAccounts.status).toBe(200);expect(phoneAccounts).toEqual(pcAccounts);
  expect(phoneAccounts.body).toContain('DEMO-MOCK');expect(phoneAccounts.body).not.toContain('fake-broker-secret');
  // A different simulated Google identity must not inherit this connection.
  subject='unrelated-simulated-user';other=await device();await signIn(other);
  expect((await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n).toBe(2);
  const otherAccounts=await accounts(other);expect(otherAccounts.status).toBe(401);expect(otherAccounts.body).not.toContain('DEMO-MOCK');
  await other.page.goto(origin+'/account-test');
  await expect(other.page.locator('#connection-status')).toHaveText('Simulated Deriv connection needed or expired.');
  await expect(other.page.locator('#account-list li')).toHaveCount(0);
  await other.page.goto(origin+'/');await other.page.getByRole('button',{name:'Sign out this device'}).click();
  await expect(other.page.locator('#session-status')).toHaveText('No test session is active on this device.');
  await other.context.close();other=null;subject='simulated-user';

  // Simulate expiry without waiting or exposing a token, then reconnect using
  // the provider flow on the phone. The same link becomes visible on the PC.
  await pool.query('UPDATE deriv_authorization SET expires_ms=$1 WHERE state=$2',[Date.now()-1,'active']);
  expect((await accounts(pc)).status).toBe(401);expect((await accounts(phone)).status).toBe(401);
  await phone.page.goto(origin+'/account-test');
  await expect(phone.page.locator('#connection-status')).toHaveText('Simulated Deriv connection needed or expired.');
  await phone.page.getByRole('button',{name:'Connect simulated Deriv',exact:true}).click();
  await expect(phone.page.getByRole('link',{name:'Approve simulated Deriv link'})).toBeVisible();
  await phone.page.getByRole('link',{name:'Approve simulated Deriv link'}).click();
  await expect(phone.page).toHaveURL(/\/linked-deriv\/result\?status=complete$/);
  await phone.page.goto(origin+'/account-test');
  await expect(phone.page.locator('#connection-status')).toHaveText('Simulated Deriv connected.');
  expect((await accounts(pc)).status).toBe(200);expect((await accounts(phone)).status).toBe(200);
  await phone.page.goto(origin+'/');
  // Real browser form submissions from an unrelated site must be rejected.
  // Use another tab in the signed-in context and verify the session survives.
  const attacker=await pc.context.newPage();
  for(const [action,label] of [['start','Cross-site start'],['logout','Cross-site logout']]){
   await attacker.goto(providerOrigin+'/attack');
   const result=attacker.waitForResponse(r=>r.url()===origin+'/login/'+action&&r.request().method()==='POST');
   await attacker.getByRole('button',{name:label}).click();
   expect((await result).status()).toBe(403);
  }
  await attacker.close();
  await pc.page.getByRole('button',{name:'Check session again'}).click();
  await expect(pc.page.locator('#session-status')).toHaveText('A test session is active on this device.');
  expect((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n).toBe(2);
  await pc.page.getByRole('button',{name:'Sign out this device'}).click();
  await expect(pc.page.locator('#session-status')).toHaveText('No test session is active on this device.');
  await phone.page.getByRole('button',{name:'Check session again'}).click();
  await expect(phone.page.locator('#session-status')).toHaveText('A test session is active on this device.');
  expect((await accounts(phone)).status).toBe(200);
  await phone.page.goto(origin+'/account-test');
  await expect(phone.page.locator('#connection-status')).toHaveText('Simulated Deriv connected.');
  phone.page.once('dialog',dialog=>dialog.accept());
  await phone.page.getByRole('button',{name:'Disconnect simulated Deriv'}).click();
  await expect(phone.page.locator('#connection-status')).toHaveText('Simulated Deriv connection needed or expired.');
  await expect(phone.page.locator('#link-action-status')).toHaveText('Simulated disconnect confirmed.');
  expect((await accounts(phone)).status).toBe(401);
 }finally{
  if(pc)await pc.context.close();if(phone)await phone.context.close();if(other)await other.context.close();
  for(const handler of accountHandlers)if(typeof handler.closeUpgrade==='function')try{await handler.closeUpgrade();}catch{}
  if(server)await new Promise(resolve=>server.close(resolve));if(providerServer)await new Promise(resolve=>providerServer.close(resolve));if(mockBroker)await new Promise(resolve=>mockBroker.close(resolve));
  if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();fs.rmSync(tmp,{recursive:true,force:true});}
 }
});
