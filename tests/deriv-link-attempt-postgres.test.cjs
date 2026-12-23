'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Dedicated PostgreSQL and synthetic values only; no Google or Deriv contact.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {Pool}=require('pg');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createLoginAttempts}=require('../server/login-attempt.cjs');
const {createOidcTransactionStore}=require('../server/oidc-transaction-store.cjs');
const {createDerivLinkAttempts}=require('../server/deriv-link-attempt.cjs');
const {createDerivAuthorizationStore}=require('../server/deriv-authorization-store.cjs');
const {createSharedDerivOAuth}=require('../server/shared-deriv-oauth.cjs');
const {createAtomicDerivBinding}=require('../server/atomic-deriv-binding.cjs');
const {createAtomicDerivUnlink}=require('../server/atomic-deriv-unlink.cjs');
const {createSharedDerivOAuthRoutes}=require('../server/shared-deriv-oauth-routes.cjs');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL Deriv link attempt test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:1}),schema='deriv_attempt_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new Pool({connectionString:process.env.ORDER_LEDGER_TEST_DATABASE_URL,max:8,options:`-c search_path=${schema}`});
  for(const file of ['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql','deriv-authorization.sql'])await pool.query(fs.readFileSync('server/sql/'+file,'utf8'));
  const user=crypto.randomUUID(),other=crypto.randomUUID();
  await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[user,'https://example.test','user',other,'other']);
  const sessions=createDeviceSessions(pool),pc=await sessions.issue(user),phone=await sessions.issue(user),stranger=await sessions.issue(other),key=crypto.randomBytes(32);
  const attempts=createLoginAttempts(pool),instance=()=>createDerivLinkAttempts({db:pool,attempts,transactions:createOidcTransactionStore({db:pool,key,keyId:'test'})});
  const a=instance(),b=instance(),random=()=>crypto.randomBytes(32).toString('base64url');
  const state=random(),verifier=random(),version=crypto.randomUUID(),data={session:pc.token,userId:user,expectedVersion:version,state,verifier};
  const handle=await a.begin(data);
  assert.equal(await b.claim(handle,phone.token),null);assert.equal(await b.claim(handle,stranger.token),null);
  const digest=crypto.createHash('sha256').update(handle,'ascii').digest();
  const raw=await pool.query('SELECT b.session_digest,t.ciphertext FROM deriv_link_attempt b JOIN app_oidc_transaction t USING(handle_digest) WHERE b.handle_digest=$1',[digest]);
  assert.equal(raw.rows[0].session_digest.includes(Buffer.from(pc.token)),false);
  assert.equal(raw.rows[0].ciphertext.includes(Buffer.from(verifier)),false);
  const results=await Promise.all([a.claim(handle,pc.token),b.claim(handle,pc.token)]);
  assert.equal(results.filter(Boolean).length,1);assert.deepEqual(results.find(Boolean),{userId:user,expectedVersion:version,state,verifier});
  assert.equal(await a.claim(handle,pc.token),null);
  assert.equal((await pool.query('SELECT 1 FROM app_oidc_transaction WHERE handle_digest=$1',[digest])).rowCount,0);
  await assert.rejects(()=>a.begin({...data,userId:other}));
  const revoked=await a.begin({...data,expectedVersion:null});await sessions.revoke(pc.token);assert.equal(await b.claim(revoked,pc.token),null);
  const cancelled=await a.begin({...data,session:phone.token});assert.equal(await attempts.cancel(cancelled),true);assert.equal(await b.claim(cancelled,phone.token),null);
  const damaged=await a.begin({...data,session:phone.token});
  await pool.query("UPDATE app_oidc_transaction SET auth_tag=decode(repeat('00',16),'hex') WHERE handle_digest=$1",[crypto.createHash('sha256').update(damaged,'ascii').digest()]);
  assert.equal(await b.claim(damaged,phone.token),null);assert.equal(await a.claim(damaged,phone.token),null);
  // Exercise the shared authorization composition across instances. This is
  // synthetic transport, with no real broker, HTTP routes or trading.
  const authKey=crypto.randomBytes(32),store=createDerivAuthorizationStore({db:pool,keyId:'auth',key:authKey});
  const binder=createAtomicDerivBinding({db:pool,keyId:'auth',key:authKey});
  let exchangeCount=0,wait=null,entered=null,lastVerifier;
  const mockFetch=async(url,options)=>{
   assert.equal(url,'https://auth.deriv.com/oauth2/token');exchangeCount++;
   lastVerifier=new URLSearchParams(options.body).get('code_verifier');
   if(entered)entered();if(wait)await wait;
   return new Response(JSON.stringify({access_token:'synthetic-broker-token',token_type:'Bearer',expires_in:60}),{status:200});
  };
  const oauth=()=>createSharedDerivOAuth({origin:'https://app.example',clientId:'fake-client',linkAttempts:instance(),attempts,sessions,store,binder,fetchImpl:mockFetch});
  const first=oauth(),second=oauth();
  const started=await first.begin(phone.token),auth=new URL(started.authorizationUrl);
  assert.equal(await second.complete({handle:started.handle,session:stranger.token,state:auth.searchParams.get('state'),code:'mock'}).then(r=>r.ok),false);
  assert.equal(exchangeCount,0);
  assert.equal((await second.complete({handle:started.handle,session:phone.token,state:auth.searchParams.get('state'),code:'mock'})).ok,true);
  assert.equal(crypto.createHash('sha256').update(lastVerifier,'ascii').digest('base64url'),auth.searchParams.get('code_challenge'));
  assert.equal((await first.complete({handle:started.handle,session:phone.token,state:auth.searchParams.get('state'),code:'mock'})).ok,false);
  assert.equal((await store.status(user)).state,'active');
  let token;assert.equal((await store.withToken(user,async v=>{token=v;})).ok,true);assert.equal(token,'synthetic-broker-token');
  const invalid=await first.begin(phone.token);assert.equal((await second.complete({handle:invalid.handle,session:phone.token,state:'wrong',code:'mock'})).ok,false);assert.equal(exchangeCount,1);
  // Unlink while a token exchange is in flight must prevent stale binding via
  // the authorization-store version tombstone, even across instances.
  const stale=await first.begin(phone.token),staleState=new URL(stale.authorizationUrl).searchParams.get('state');
  let resume,signal;wait=new Promise(r=>{resume=r});const observed=new Promise(r=>{signal=r});entered=signal;
  const inFlight=second.complete({handle:stale.handle,session:phone.token,state:staleState,code:'mock'});await observed;
  await store.unlink(user);resume();assert.equal((await inFlight).ok,false);assert.equal((await store.status(user)).state,'unlinked');wait=null;entered=null;
  // Revoking the initiating device during the exchange prevents binding.
  const revocable=await sessions.issue(user),pending=await first.begin(revocable.token),pendingState=new URL(pending.authorizationUrl).searchParams.get('state');
  wait=new Promise(r=>{resume=r});const observedLogout=new Promise(r=>{signal=r});entered=signal;
  const duringLogout=second.complete({handle:pending.handle,session:revocable.token,state:pendingState,code:'mock'});await observedLogout;
  await sessions.revoke(revocable.token);resume();assert.equal((await duringLogout).ok,false);assert.equal((await store.status(user)).state,'unlinked');
  wait=null;entered=null;
  // Cancellation while the provider is in flight must win before atomic bind.
  const cancelledFlow=await first.begin(phone.token),cancelState=new URL(cancelledFlow.authorizationUrl).searchParams.get('state');
  wait=new Promise(r=>{resume=r});const observedCancel=new Promise(r=>{signal=r});entered=signal;
  const duringCancel=second.complete({handle:cancelledFlow.handle,session:phone.token,state:cancelState,code:'mock'});await observedCancel;
  assert.equal(await attempts.cancel(cancelledFlow.handle),true);resume();assert.equal((await duringCancel).ok,false);assert.equal((await store.status(user)).state,'unlinked');
  wait=null;entered=null;
  // Direct binder cannot use a wrong device or wrong version after a claim.
  const directState=random(),directVerifier=random(),direct=await a.begin({session:phone.token,userId:user,expectedVersion:(await store.status(user)).version,state:directState,verifier:directVerifier});
  const record=await b.claim(direct,phone.token);assert.ok(record);
  const payload={handle:direct,session:phone.token,userId:user,expectedVersion:record.expectedVersion,token:'fake',expiresMs:Date.now()+60000};
  assert.equal(await binder.bind({...payload,session:stranger.token}),false);
  assert.equal(await binder.bind({...payload,expectedVersion:crypto.randomUUID()}),false);
  assert.equal(await binder.bind(payload),true);assert.equal(await binder.bind(payload),false);
  // Cancellation and binding race for the same claimed attempt. Exactly one
  // operation wins; a cancelled attempt cannot write a credential afterward.
  for(let i=0;i<8;i++){
   const current=(await store.status(user)).version;
   const h=await a.begin({session:phone.token,userId:user,expectedVersion:current,state:random(),verifier:random()});
   assert.ok(await b.claim(h,phone.token));
   const [bound,cancelledNow]=await Promise.all([
    binder.bind({handle:h,session:phone.token,userId:user,expectedVersion:current,token:'fake-race',expiresMs:Date.now()+60000}),attempts.cancel(h)
   ]);
   assert.notEqual(bound,cancelledNow);
   if(cancelledNow)assert.equal((await store.status(user)).version,current);
  }
  // Serialize logout and unlink in both lock orderings. If logout commits
  // first, the revoked device cannot change the shared authorization.
  const unlinkerTest=createAtomicDerivUnlink({db:pool,key:authKey,keyId:'auth'}),revokedFirst=await sessions.issue(user);
  const beforeUnlink=await store.status(user),locker=await pool.connect();
  await locker.query('BEGIN');
  await locker.query('DELETE FROM app_device_session WHERE session_digest=$1',[crypto.createHash('sha256').update(revokedFirst.token,'ascii').digest()]);
  const blockedUnlink=unlinkerTest.unlink(revokedFirst.token);
  await locker.query('COMMIT');locker.release();
  assert.equal(await blockedUnlink,false);assert.deepEqual(await store.status(user),beforeUnlink);
  // Hold the unlink transaction after it has acquired the session row; logout
  // must wait until the unlink commits instead of interleaving with the write.
  const unlinkFirst=await sessions.issue(user);let releaseLock,acquired;
  const gate=new Promise(r=>{releaseLock=r}),locked=new Promise(r=>{acquired=r});
  const gatedDb={connect:async()=>{
   const client=await pool.connect(),query=client.query.bind(client);
   return {query:async(sql,args)=>{const result=await query(sql,args);if(typeof sql==='string'&&sql.includes('FROM app_device_session')&&sql.includes('FOR UPDATE')){acquired();await gate;}return result;},release:()=>client.release()};
  }};
  const lockedUnlink=createAtomicDerivUnlink({db:gatedDb,key:authKey,keyId:'auth'}).unlink(unlinkFirst.token);
  await locked;const racingLogout=sessions.revoke(unlinkFirst.token);releaseLock();
  assert.equal(await lockedUnlink,true);assert.equal(await racingLogout,true);assert.equal((await store.status(user)).state,'unlinked');
  assert.equal(await unlinkerTest.unlink(unlinkFirst.token),false);
  // Exercise the new shared HTTP composition across separate instances.
  // Provider and broker are simulated; no listener or real credentials.
  const dummyManager={getSession:()=>null,withAccessToken:async()=>false,logout:()=>false};
  const links=createPersistentDerivLink({manager:dummyManager,store,derivAppId:'shared-test-app',fetchImpl:async()=>new Response(JSON.stringify({data:[{account_id:'DEMO-MOCK',account_type:'demo',currency:'USD',balance:100,status:'active'}]}))});
  const unlinker=createAtomicDerivUnlink({db:pool,key:authKey,keyId:'auth'});
  const route=()=>createSharedDerivOAuthRoutes({origin:'https://app.example',oauth:oauth(),attempts:instance(),sessions,links,unlinker});
  const routeA=route(),routeB=route(),origin='https://app.example';
  async function request(handler,url,method='GET',headers={}){
   const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
   assert.equal(await handler({url,method,headers:{host:'app.example',...headers}},res),true);return res;
  }
  const sessionCookie=token=>'__Host-dbx_session='+token;
  assert.equal((await request(routeA,'/linked-deriv/start','POST',{origin:'https://evil.example',cookie:sessionCookie(phone.token)})).status,403);
  assert.equal((await request(routeA,'/linked-deriv/start','POST',{origin})).status,401);
  const begin=await request(routeA,'/linked-deriv/start','POST',{origin,cookie:sessionCookie(phone.token)});
  assert.equal(begin.status,303);assert.match(begin.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
  const pendingCookie=begin.headers['Set-Cookie'].split(';')[0],target=new URL(begin.headers.Location);
  const callback='/auth/callback?code=mock&state='+encodeURIComponent(target.searchParams.get('state'));
  assert.equal((await request(routeB,callback,'GET',{cookie:sessionCookie(stranger.token)+'; '+pendingCookie})).headers.Location,'/linked-deriv/result?status=failed');
  assert.equal((await request(routeB,callback,'GET',{cookie:sessionCookie(phone.token)+'; '+pendingCookie})).headers.Location,'/linked-deriv/result?status=complete');
  assert.equal((await request(routeA,callback,'GET',{cookie:sessionCookie(phone.token)+'; '+pendingCookie})).headers.Location,'/linked-deriv/result?status=failed');
  const accounts=await request(routeB,'/linked-deriv/accounts','GET',{cookie:sessionCookie(phone.token)});
  assert.equal(accounts.status,200);assert.match(accounts.body,/DEMO-MOCK/);assert.doesNotMatch(accounts.body,/synthetic-broker-token/);
  assert.equal((await request(routeB,'/linked-deriv/accounts','GET',{cookie:sessionCookie(stranger.token)})).status,401);
  assert.equal((await request(routeB,'/linked-deriv/unlink','POST',{origin,cookie:sessionCookie(phone.token)})).status,200);
  assert.equal((await request(routeA,'/linked-deriv/accounts','GET',{cookie:sessionCookie(phone.token)})).status,401);
  console.log('PostgreSQL shared Deriv attempt and simulated OAuth route checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
