'use strict';
// Isolated browser + local HTTPS + PostgreSQL + mock Google OIDC. No real
// provider, broker, credentials or trades. Never exposes the test server.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const oidc=require('openid-client');
const {Pool}=require('pg');
const {createSharedOidcLogin}=require('../server/shared-oidc-login.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createUserIdentityMapper}=require('../server/user-identity.cjs');
const {createSharedLoginTestHandler}=require('../server/shared-login-test-handler.cjs');
const {createSharedAccountTestHandler}=require('../server/shared-account-test-handler.cjs');
const {createDerivLinkAttempts}=require('../server/deriv-link-attempt.cjs');
const {createAtomicDerivBinding}=require('../server/atomic-deriv-binding.cjs');
const {createAtomicDerivUnlink}=require('../server/atomic-deriv-unlink.cjs');
const {createDerivAuthorizationStore}=require('../server/deriv-authorization-store.cjs');
const {createSharedDerivOAuth}=require('../server/shared-deriv-oauth.cjs');
const {createSharedDerivOAuthRoutes}=require('../server/shared-deriv-oauth-routes.cjs');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
test('isolated browser sign-in and per-device logout across shared instances',async({browser})=>{
 test.skip(!process.env.ORDER_LEDGER_TEST_DATABASE_URL,'Dedicated PostgreSQL test database required');
 test.setTimeout(60000);
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1});
 const schema='browser_login_'+crypto.randomBytes(8).toString('hex'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dbx-browser-test-'));let pool,server,providerServer,pc,phone;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString,max:8,options:`-c search_path=${schema}`});
  for(const name of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql','deriv-authorization.sql'])await pool.query(fs.readFileSync('server/sql/'+name,'utf8'));
  const keyPath=path.join(tmp,'key.pem'),certPath=path.join(tmp,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyPath,'-out',certPath,'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
  let handlers=[],derivHandlers=[],accountHandlers=[],index=0,derivIndex=0,nonce='',origin;const requestChecks=[],callbackChecks=[],derivCallbacks=[],derivInstances=[];
  const tls={key:fs.readFileSync(keyPath),cert:fs.readFileSync(certPath)};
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
    const instance=derivIndex++%derivHandlers.length;derivInstances.push(instance);return accountHandlers[instance](req,res);
   }
   if(req.url.startsWith('/login/callback?'))callbackChecks.push({site:req.headers['sec-fetch-site'],hasPending:/(?:^|;\s*)__Host-dbx_login=/.test(req.headers.cookie||'')});
   if(req.url==='/login/start')requestChecks.push({method:req.method,host:req.headers.host,origin:req.headers.origin,site:req.headers['sec-fetch-site'],length:req.headers['content-length'],transfer:req.headers['transfer-encoding'],type:req.headers['content-type']});return accountHandlers[index++%accountHandlers.length](req,res);
  });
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
   const h=enc({alg:'RS256',kid:'mock'}),p=enc({iss:issuer,sub:'simulated-user',aud:clientId,iat:now,exp:now+300,nonce});
   const sig=crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),pair.privateKey).toString('base64url');
   return json({access_token:'fake-access',token_type:'Bearer',id_token:h+'.'+p+'.'+sig});
  };
  const sharedKey=crypto.randomBytes(32);
  for(let i=0;i<2;i++){
   const config=await oidc.discovery(new URL(issuer),clientId,'fake-secret',undefined,{[oidc.customFetch]:mockFetch});
   const login=createSharedOidcLogin({config,origin,mapper:createUserIdentityMapper({db:pool,allowedIssuers:[issuer]}),transactions:createOidcTransactionStore({db:pool,key:sharedKey,keyId:'test'}),attempts:createLoginAttempts(pool)});
   // Rewrite only the test authorization navigation to the local simulated
   // provider. Playwright routing cannot intercept a redirected request reliably.
   const testLogin={...login,begin:async()=>{
    const started=await login.begin(),target=new URL(started.authorizationUrl);
    if(target.origin!==issuer||target.pathname!=='/o/oauth2/v2/auth')throw Error('Unexpected authorization endpoint');
    const local=new URL('/mock-provider',providerOrigin);local.search=target.search;
    return {...started,authorizationUrl:local.href};
   }};
   handlers.push(createSharedLoginTestHandler({origin,login:testLogin,sessions:createDeviceSessions(pool),localProviderOrigin:providerOrigin}));
  }
  const authKey=crypto.randomBytes(32),authStore=createDerivAuthorizationStore({db:pool,keyId:'auth',key:authKey});
  const brokerFetch=async(url,options)=>{
   if(String(url)==='https://auth.deriv.com/oauth2/token'){
    expect(new URLSearchParams(options.body).get('code_verifier')).toBeTruthy();
    return json({access_token:'fake-broker-secret',token_type:'Bearer',expires_in:60});
   }
   throw Error('Unexpected simulated broker request');
  };
  for(let i=0;i<2;i++){
   const sessions=createDeviceSessions(pool),attempts=createLoginAttempts(pool);
   const linkAttempts=createDerivLinkAttempts({db:pool,attempts,transactions:createOidcTransactionStore({db:pool,key:sharedKey,keyId:'test'})});
   const binder=createAtomicDerivBinding({db:pool,key:authKey,keyId:'auth'});
   const oauth=createSharedDerivOAuth({origin,clientId:'fake-client',linkAttempts,attempts,sessions,store:authStore,binder,fetchImpl:brokerFetch});
   const dummy={getSession:()=>null,withAccessToken:async()=>false,logout:()=>false};
   const links=createPersistentDerivLink({manager:dummy,store:authStore,fetchImpl:async()=>json({data:[{account_id:'DEMO-MOCK',account_type:'demo',currency:'USD',balance:100,status:'active'}]})});
   const unlinker=createAtomicDerivUnlink({db:pool,key:authKey,keyId:'auth'});
   derivHandlers.push(createSharedDerivOAuthRoutes({origin,oauth,attempts:linkAttempts,sessions,links,unlinker}));
  }
  accountHandlers=handlers.map((loginHandler,i)=>createSharedAccountTestHandler({origin,loginHandler,derivHandler:derivHandlers[i]}));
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
  pc=await device();await signIn(pc);phone=await device();await signIn(phone);
  expect(callbackChecks).toEqual([{site:'cross-site',hasPending:true},{site:'cross-site',hasPending:true}]);
  expect((await pool.query('SELECT count(*)::int AS n FROM app_identity')).rows[0].n).toBe(1);
  expect((await pool.query('SELECT count(*)::int AS n FROM app_device_session')).rows[0].n).toBe(2);
  // Link through a real browser navigation to a different local site, then
  // fetch the same synthetic account from both independent device contexts.
  await pc.page.evaluate(()=>{const form=document.createElement('form');form.method='POST';form.action='/linked-deriv/start';document.body.appendChild(form);form.submit();});
  await expect(pc.page.getByRole('link',{name:'Approve simulated Deriv link'})).toBeVisible();
  await pc.page.getByRole('link',{name:'Approve simulated Deriv link'}).click();
  await expect(pc.page).toHaveURL(/\/linked-deriv\/result\?status=complete$/);
  expect(derivInstances.slice(0,2)).toEqual([0,1]);
  expect(derivCallbacks).toEqual([{site:'cross-site',hasPending:true}]);
  await pc.page.goto(origin+'/');
  async function accounts(device){return device.page.evaluate(async()=>{const r=await fetch('/linked-deriv/accounts',{credentials:'same-origin'});return {status:r.status,body:await r.text()};});}
  const pcAccounts=await accounts(pc),phoneAccounts=await accounts(phone);
  expect(pcAccounts.status).toBe(200);expect(phoneAccounts).toEqual(pcAccounts);
  expect(phoneAccounts.body).toContain('DEMO-MOCK');expect(phoneAccounts.body).not.toContain('fake-broker-secret');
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
  const unlink=await phone.page.evaluate(async()=>{const r=await fetch('/linked-deriv/unlink',{method:'POST',credentials:'same-origin'});return r.status;});
  expect(unlink).toBe(200);expect((await accounts(phone)).status).toBe(401);
 }finally{
  if(pc)await pc.context.close();if(phone)await phone.context.close();if(server)await new Promise(resolve=>server.close(resolve));if(providerServer)await new Promise(resolve=>providerServer.close(resolve));
  if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();fs.rmSync(tmp,{recursive:true,force:true});}
 }
});
