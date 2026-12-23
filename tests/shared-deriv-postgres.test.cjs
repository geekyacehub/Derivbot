'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Local test database, fake identity and mocked broker only. Never use real credentials.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createDeviceSessions}=require('../server/device-session.cjs');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createDerivAuthorizationStore}=require('../server/deriv-authorization-store.cjs');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
const {createSharedDerivRoutes}=require('../server/shared-deriv-routes.cjs');
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL shared route test','ORDER_LEDGER_TEST_DATABASE_URL'))return;
 const connectionString=process.env.ORDER_LEDGER_TEST_DATABASE_URL,admin=new Pool({connectionString,max:1}),schema='shared_test_'+crypto.randomBytes(8).toString('hex');let pool;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString,max:10,options:`-c search_path=${schema}`});
  for(const f of ['user-identity.sql','device-session.sql','deriv-authorization.sql'])await pool.query(fs.readFileSync('server/sql/'+f,'utf8'));
  const user=crypto.randomUUID(),other=crypto.randomUUID();await pool.query('INSERT INTO app_identity(user_id,issuer,subject) VALUES ($1,$2,$3),($4,$2,$5)',[user,'https://id.example','user',other,'other']);
  const sessions=createDeviceSessions(pool),pc=await sessions.issue(user),phone=await sessions.issue(user),stranger=await sessions.issue(other);
  const key=crypto.randomBytes(32),store=createDerivAuthorizationStore({db:pool,keyId:'testkey',key});let wait=null,exchanges=0;
  const origin='https://app.example',broker=async()=>new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));
  function instance(){
   const manager=createOAuthManager({clientId:'test',origin,fetchImpl:async()=>{exchanges++;if(wait)await wait;return new Response(JSON.stringify({access_token:'mock-private',token_type:'Bearer',expires_in:60}));}});
   const links=createPersistentDerivLink({manager,store,derivAppId:'shared-test-app',fetchImpl:broker});return createSharedDerivRoutes({origin,sessions,manager,links});
  }
  async function request(handler,url,method,headers={}){const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};assert.equal(await handler({url,method,headers:{host:'app.example',...headers}},res),true);return res;}
  const dc=token=>'__Host-dbx_session='+token, cookie=x=>x.split(';')[0];
  const one=instance(),two=instance();
  // Pending Deriv linking is process-local. A callback reaching another
  // instance, or a restarted one, must fail without exchanging a code or
  // binding an account. This is a deployment blocker, not cross-instance support.
  const misplaced=await request(one,'/linked-deriv/start','POST',{origin,cookie:dc(pc.token)});
  const misplacedAuth=new URL(misplaced.headers.Location),misplacedCookie=cookie(misplaced.headers['Set-Cookie']);
  const misplacedUrl='/auth/callback?code=mock&state='+encodeURIComponent(misplacedAuth.searchParams.get('state'));
  for(const handler of [two,instance()]){
   const response=await request(handler,misplacedUrl,'GET',{cookie:dc(pc.token)+'; '+misplacedCookie});
   assert.equal(response.headers.Location,'/linked-deriv/result?status=failed');
   assert.match(response.headers['Set-Cookie'],/Max-Age=0/);
  }
  assert.equal(exchanges,0);
  assert.equal((await request(two,'/linked-deriv/accounts','GET',{cookie:dc(phone.token)})).status,401);
  // A different device cannot complete the original device's pending link,
  // including another device belonging to the same app user.
  for(const token of [phone.token,stranger.token]){
   const response=await request(one,misplacedUrl,'GET',{cookie:dc(token)+'; '+misplacedCookie});
   assert.equal(response.headers.Location,'/linked-deriv/result?status=failed');
  }
  assert.equal(exchanges,0);
  const start=await request(one,'/linked-deriv/start','POST',{origin,cookie:dc(pc.token)+'; '+misplacedCookie}),auth=new URL(start.headers.Location),pending=cookie(start.headers['Set-Cookie']);
  // Starting again explicitly cancels the abandoned pending operation.
  assert.equal((await request(one,misplacedUrl,'GET',{cookie:dc(pc.token)+'; '+misplacedCookie})).headers.Location,'/linked-deriv/result?status=failed');
  assert.equal(exchanges,0);
  const callback='/auth/callback?code=mock&state='+encodeURIComponent(auth.searchParams.get('state'));
  assert.equal((await request(one,callback,'GET',{cookie:dc(pc.token)+'; '+pending})).headers.Location,'/linked-deriv/result?status=complete');
  const pcView=await request(one,'/linked-deriv/accounts','GET',{cookie:dc(pc.token)}),phoneView=await request(two,'/linked-deriv/accounts','GET',{cookie:dc(phone.token)});
  assert.equal(pcView.status,200);assert.deepEqual(JSON.parse(pcView.body),JSON.parse(phoneView.body));assert.doesNotMatch(pcView.body,/mock-private/);
  assert.equal((await request(two,'/linked-deriv/accounts','GET',{cookie:dc(stranger.token)})).status,401);
  const restarted=instance();assert.equal((await request(restarted,'/linked-deriv/accounts','GET',{cookie:dc(phone.token)})).status,200);
  // Cross-instance unlink invalidates the callback's captured credential version.
  const s2=await request(one,'/linked-deriv/start','POST',{origin,cookie:dc(pc.token)}),a2=new URL(s2.headers.Location),p2=cookie(s2.headers['Set-Cookie']);
  let unblock;wait=new Promise(r=>{unblock=r});const inFlight=request(one,'/auth/callback?code=mock&state='+encodeURIComponent(a2.searchParams.get('state')),'GET',{cookie:dc(pc.token)+'; '+p2});
  await new Promise(r=>setImmediate(r));assert.equal((await request(two,'/linked-deriv/unlink','POST',{origin,cookie:dc(phone.token)})).status,200);
  unblock();assert.equal((await inFlight).headers.Location,'/linked-deriv/result?status=failed');
  assert.equal((await request(restarted,'/linked-deriv/accounts','GET',{cookie:dc(pc.token)})).status,401);
  console.log('PostgreSQL-backed mock cross-device linking checks passed');
 }finally{if(pool)await pool.end();try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}}
})().catch(e=>{console.error(e);process.exitCode=1});
