'use strict';
const {skipWithoutDatabase}=require('./postgres-gate.cjs');
// Uses only synthetic OAuth payloads. MAIN_OAUTH_TEST_DATABASE_URL must point
// to a disposable PostgreSQL database where this test user can create/drop the
// dedicated main_oauth schema and a temporary runtime role. No Deriv requests.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createMainOAuthManager}=require('../server/main-oauth-pg.cjs');
const {checkMainOAuthStorage}=require('../server/main-oauth-storage-check.cjs');
const ROLE='derivbot_main_oauth_runtime';
const ORIGIN='https://oauth.derivbot.geekyacedigitalhub.com';
const ACCESS_TOKEN='SYNTHETIC_POSTGRES_OAUTH_TOKEN';
const digest=value=>crypto.createHash('sha256').update(value,'ascii').digest();
const quoteIdent=value=>'"'+value.replaceAll('"','""')+'"';
(async()=>{
 if(skipWithoutDatabase(process.env,'PostgreSQL main OAuth durability test','MAIN_OAUTH_TEST_DATABASE_URL'))return;
 const admin=new Pool({connectionString:process.env.MAIN_OAUTH_TEST_DATABASE_URL,max:2,connectionTimeoutMillis:5000});
 let runtime,roleCreated=false,schemaCreated=false,connectGranted=false,databaseName,appNow=Date.now(),tokenRequests=0,runtimePassword;
 const databaseIdentifier=async()=>{
  const result=await admin.query('SELECT current_database() AS database');
  databaseName=result.rows[0].database;
 };
 try{
  await databaseIdentifier();
  const [existingSchema,existingRole]=await Promise.all([
   admin.query("SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname='main_oauth'"),
   admin.query('SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=$1',[ROLE])
  ]);
  if(existingSchema.rows.length||existingRole.rows.length)throw Error('Dedicated test DB must not already contain the main OAuth schema or runtime role');
  runtimePassword=crypto.randomBytes(32).toString('base64url');
  await admin.query(`CREATE ROLE ${ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '${runtimePassword}'`);roleCreated=true;
  await admin.query(`GRANT CONNECT ON DATABASE ${quoteIdent(databaseName)} TO ${ROLE}`);connectGranted=true;
  await admin.query(fs.readFileSync('server/sql/main-oauth-storage.sql','utf8'));
  await admin.query(fs.readFileSync('server/sql/002-main-oauth-trading-orders.sql','utf8'));schemaCreated=true;
  const runtimeUrl=new URL(process.env.MAIN_OAUTH_TEST_DATABASE_URL);runtimeUrl.username=ROLE;runtimeUrl.password=runtimePassword;
  runtime=new Pool({connectionString:runtimeUrl.href,max:8,connectionTimeoutMillis:5000});
  assert.equal((await runtime.query('SELECT current_user AS role')).rows[0].role,ROLE);
  assert.equal(await checkMainOAuthStorage(runtime),true);
  const key=crypto.randomBytes(32),keyId='pg-test-v1';
  const fetchImpl=async(url,options={})=>{
   tokenRequests++;assert.equal(url,'https://auth.deriv.com/oauth2/token');assert.equal(options.method,'POST');
   const form=new URLSearchParams(options.body);assert.equal(form.get('client_id'),'synthetic-client');assert.equal(form.get('redirect_uri'),ORIGIN+'/auth/callback');
   const verifier=form.get('code_verifier');assert.ok(verifier);
   return new Response(JSON.stringify({access_token:ACCESS_TOKEN,token_type:'Bearer',expires_in:3600}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const one=createMainOAuthManager({clientId:'synthetic-client',origin:ORIGIN,db:runtime,key,keyId,fetchImpl,now:()=>appNow});
  const two=createMainOAuthManager({clientId:'synthetic-client',origin:ORIGIN,db:runtime,key,keyId,fetchImpl,now:()=>appNow});

  const pending=await one.begin(),state=new URL(pending.authorizationUrl).searchParams.get('state');
  const pendingHash=digest(pending.handle),stateHash=digest(state);
  const storedPending=(await runtime.query('SELECT handle_hash,state_hash,status,nonce,ciphertext,auth_tag FROM main_oauth.oauth_pending WHERE handle_hash=$1',[pendingHash])).rows[0];
  assert.ok(storedPending);assert.deepEqual(storedPending.state_hash,stateHash);assert.equal(storedPending.status,'pending');
  assert.notDeepEqual(storedPending.handle_hash,Buffer.from(pending.handle));assert.equal(storedPending.nonce.length,12);assert.equal(storedPending.auth_tag.length,16);
  await assert.rejects(()=>runtime.query(`INSERT INTO main_oauth.oauth_pending(handle_hash,state_hash,status,key_id,created_ms,expires_ms,nonce,ciphertext,auth_tag)
   VALUES ($1,$2,'pending',$3,$4,$5,$6,$7,$8)`,[Buffer.alloc(31),stateHash,keyId,appNow,appNow+300000,crypto.randomBytes(12),Buffer.from('x'),crypto.randomBytes(16)]));

  const outcomes=await Promise.all([
   one.complete({handle:pending.handle,state,code:'synthetic-code'}),
   two.complete({handle:pending.handle,state,code:'synthetic-code'})
  ]);
  assert.equal(outcomes.filter(result=>result.ok).length,1,'independent managers can claim a callback only once');assert.equal(tokenRequests,1);
  const authenticated=outcomes.find(result=>result.ok),sessionHash=digest(authenticated.session);
  const row=(await runtime.query('SELECT session_hash,key_id,expires_ms,nonce,ciphertext,auth_tag FROM main_oauth.oauth_session WHERE session_hash=$1',[sessionHash])).rows[0];
  assert.ok(row);assert.notDeepEqual(row.session_hash,Buffer.from(authenticated.session));assert.equal(row.ciphertext.includes(Buffer.from(ACCESS_TOKEN)),false);
  const restarted=createMainOAuthManager({clientId:'synthetic-client',origin:ORIGIN,db:runtime,key,keyId,fetchImpl,now:()=>appNow});
  assert.deepEqual(await restarted.getSession(authenticated.session),{expires:authenticated.expires});
  let token;assert.equal(await restarted.withAccessToken(authenticated.session,value=>{token=value;}),true);assert.equal(token,ACCESS_TOKEN);
  assert.equal(await restarted.health(),true);

  const cancellation=await one.begin(),cancelState=new URL(cancellation.authorizationUrl).searchParams.get('state');let notify,release;
  const waiting=new Promise(resolve=>{notify=resolve;});
  const slow=createMainOAuthManager({clientId:'synthetic-client',origin:ORIGIN,db:runtime,key,keyId,fetchImpl:async()=>{notify();return new Promise(resolve=>{release=resolve;});},now:()=>appNow});
  const inflight=slow.complete({handle:cancellation.handle,state:cancelState,code:'synthetic-code'});await waiting;
  assert.equal(await two.cancel(cancellation.handle),true);
  release(new Response(JSON.stringify({access_token:'CANCELLED_TOKEN',token_type:'Bearer',expires_in:3600}),{status:200}));
  assert.deepEqual(await inflight,{ok:false});
  assert.equal((await runtime.query('SELECT count(*)::int AS count FROM main_oauth.oauth_session')).rows[0].count,1,'cancellation during exchange cannot create a new session');

  await admin.query(`GRANT TRUNCATE ON main_oauth.oauth_pending TO ${ROLE}`);
  await assert.rejects(()=>checkMainOAuthStorage(runtime),/Main OAuth schema or runtime privileges unavailable/);
  await admin.query(`REVOKE TRUNCATE ON main_oauth.oauth_pending FROM ${ROLE}`);
  await admin.query('GRANT SELECT ON main_oauth.oauth_pending TO PUBLIC');
  await assert.rejects(()=>checkMainOAuthStorage(runtime),/Main OAuth schema or runtime privileges unavailable/);
  await admin.query('REVOKE SELECT ON main_oauth.oauth_pending FROM PUBLIC');
  assert.equal(await checkMainOAuthStorage(runtime),true);

  const expiring=await one.begin(),expiredState=new URL(expiring.authorizationUrl).searchParams.get('state');appNow+=300001;
  assert.deepEqual(await one.complete({handle:expiring.handle,state:expiredState,code:'synthetic-code'}),{ok:false});
  await one.prune();assert.equal((await runtime.query('SELECT count(*)::int AS count FROM main_oauth.oauth_pending WHERE handle_hash=$1',[digest(expiring.handle)])).rows[0].count,0);
  appNow=authenticated.expires+1;assert.equal(await restarted.getSession(authenticated.session),null,'application-time expiry check rejects an old session');
  await one.prune();assert.equal((await runtime.query('SELECT count(*)::int AS count FROM main_oauth.oauth_session WHERE session_hash=$1',[sessionHash])).rows[0].count,0);
  console.log('Main OAuth PostgreSQL schema, atomic callback claim, encrypted session, role, and persistence checks passed');
 }finally{
  if(runtime)await runtime.end().catch(()=>{});
  if(roleCreated){
   if(schemaCreated)await admin.query('DROP SCHEMA IF EXISTS main_oauth CASCADE').catch(()=>{});
   if(connectGranted)await admin.query(`REVOKE CONNECT ON DATABASE ${quoteIdent(databaseName)} FROM ${ROLE}`).catch(()=>{});
   await admin.query(`DROP ROLE IF EXISTS ${ROLE}`).catch(()=>{});
  }
  await admin.end();
 }
})().catch(()=>{console.error('PostgreSQL main OAuth durability test failed.');process.exitCode=1});
