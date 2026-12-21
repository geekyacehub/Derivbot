'use strict';
// Synthetic OAuth responses and SQL-shaped fake only. The companion
// main-oauth-postgres.test.cjs requires a dedicated real PostgreSQL test DB.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {inspect}=require('node:util');
const {readMainOAuthStorageConfig,openMainOAuthDatabase,createMainOAuthManager}=require('../server/main-oauth-pg.cjs');
const {FakeMainOAuthPool}=require('./support/fake-main-oauth-db.cjs');
const BACKEND='https://oauth.derivbot.geekyacedigitalhub.com';
const hash=value=>crypto.createHash('sha256').update(value,'ascii').digest();
const env={OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:synthetic-password@db.example:5432/main_oauth',OAUTH_MAIN_STORAGE_KEY:Buffer.alloc(32,23).toString('base64url'),OAUTH_MAIN_STORAGE_KEY_ID:'test-v1'};
function makeManager(db,{now=()=>clock,fetchImpl=oauthFetch,key=storage.key,keyId=storage.keyId,clientId='oauth-client-test',origin=BACKEND}={}){
 return createMainOAuthManager({clientId,origin,db,key,keyId,fetchImpl,now});
}
let clock=100000,tokenRequests=0,lastVerifier=null;
const oauthFetch=async(url,options={})=>{
 tokenRequests++;
 assert.equal(url,'https://oauth.deriv.com/oauth2/token');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
 const body=new URLSearchParams(options.body);
 assert.equal(body.get('grant_type'),'authorization_code');assert.equal(body.get('client_id'),'oauth-client-test');
 assert.equal(body.get('redirect_uri'),BACKEND+'/auth/callback');assert.ok(body.get('code_verifier'));assert.equal(body.get('code'),'synthetic-code');
 lastVerifier=body.get('code_verifier');
 const challenge=crypto.createHash('sha256').update(lastVerifier,'ascii').digest('base64url');
 assert.equal(challenge,currentAuthorization.searchParams.get('code_challenge'),'persisted PKCE verifier matches the original challenge');
 return new Response(JSON.stringify({access_token:'SYNTHETIC_OAUTH_ACCESS_TOKEN',token_type:'Bearer',expires_in:3600}),{status:200,headers:{'Content-Type':'application/json'}});
};
let currentAuthorization;
const storage=readMainOAuthStorageConfig(env);

(async()=>{
 assert.equal(storage.database.connectionString,env.OAUTH_MAIN_DATABASE_URL);
 assert.deepEqual(storage.database.ssl,{rejectUnauthorized:true});
 const neonStorage=readMainOAuthStorageConfig({...env,OAUTH_MAIN_DATABASE_URL:env.OAUTH_MAIN_DATABASE_URL+'?sslmode=require&channel_binding=require'});
 assert.equal(neonStorage.database.connectionString,env.OAUTH_MAIN_DATABASE_URL,'approved Neon options are stripped before node-postgres sees the URL');
 assert.deepEqual(neonStorage.database.ssl,{rejectUnauthorized:true},'application TLS verification cannot be overridden by connection-string options');
 assert.equal(JSON.stringify(storage),'"[main OAuth storage configuration redacted]"');
 assert.match(inspect(storage),/redacted/);assert.doesNotMatch(inspect(storage),/synthetic-password|OAUTH_MAIN_STORAGE_KEY/);
 for(const [bad,code] of [
  [{...env,OAUTH_MAIN_DATABASE_URL:'not a url'},'DATABASE_URL_FORMAT'],
  [{...env,OAUTH_MAIN_DATABASE_URL:'https://derivbot_main_oauth_runtime:password@db.example/test'},'DATABASE_URL_SCHEME'],
  [{...env,OAUTH_MAIN_DATABASE_URL:'postgresql://user:password@db.example/test'},'DATABASE_URL_ROLE'],
  [{...env,OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime@db.example/test'},'DATABASE_URL_PASSWORD'],
  [{...env,OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:password@localhost/test'},'DATABASE_URL_HOST'],
  [{...env,OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:password@127.2.3.4/test'},'DATABASE_URL_HOST'],
  [{...env,OAUTH_MAIN_DATABASE_URL:'postgresql://derivbot_main_oauth_runtime:password@db.example/'},'DATABASE_URL_DATABASE'],
  [{...env,OAUTH_MAIN_DATABASE_URL:env.OAUTH_MAIN_DATABASE_URL+'#fragment'},'DATABASE_URL_FRAGMENT'],
  [{...env,OAUTH_MAIN_DATABASE_URL:env.OAUTH_MAIN_DATABASE_URL+'?sslmode=disable'},'DATABASE_URL_OPTIONS'],
  [{...env,OAUTH_MAIN_DATABASE_URL:env.OAUTH_MAIN_DATABASE_URL+'?sslmode=require&sslmode=require'},'DATABASE_URL_OPTIONS'],
  [{...env,OAUTH_MAIN_DATABASE_URL:env.OAUTH_MAIN_DATABASE_URL+'?options=--untrusted'},'DATABASE_URL_OPTIONS'],
  [{...env,OAUTH_MAIN_STORAGE_KEY:'short'},'STORAGE_KEY'],
  [{...env,OAUTH_MAIN_STORAGE_KEY_ID:'bad key'},'STORAGE_KEY_ID']
 ])assert.throws(()=>readMainOAuthStorageConfig(bad),error=>error.message==='Invalid main OAuth storage configuration'&&error.code===`MAIN_OAUTH_CONFIG_${code}`);

 let latest;
 class TestPool extends FakeMainOAuthPool{
  constructor(config){super(config,{clock:()=>clock});latest=this;}
 }
 const opened=await openMainOAuthDatabase({storage,PoolClass:TestPool});
 assert.equal(latest.config.connectionString,env.OAUTH_MAIN_DATABASE_URL);assert.equal(latest.config.ssl.rejectUnauthorized,true);
 assert.equal(latest.config.max,4);assert.equal(latest.config.enableChannelBinding,true);assert.equal(opened.healthy(),true);assert.equal(await opened.probe(),true);
 await Promise.all([opened.close(),opened.close()]);assert.equal(latest.ended,1);assert.equal(opened.healthy(),false);
 const rejectedStorage=(promise,code)=>assert.rejects(promise,error=>error.message==='Main OAuth storage unavailable'&&error.code===`MAIN_OAUTH_STORAGE_${code}`);
 class InsecurePool extends FakeMainOAuthPool{constructor(config){super(config,{clock:()=>clock,ssl:false});latest=this;}}
 await rejectedStorage(openMainOAuthDatabase({storage,PoolClass:InsecurePool}),'TLS');assert.equal(latest.ended,1);
 class UntrustedCertificatePool extends FakeMainOAuthPool{constructor(config){super(config,{clock:()=>clock,authorized:false});latest=this;}}
 await rejectedStorage(openMainOAuthDatabase({storage,PoolClass:UntrustedCertificatePool}),'TLS');assert.equal(latest.ended,1);
 class BadRolePool extends FakeMainOAuthPool{constructor(config){super(config,{clock:()=>clock,roleSafe:false});latest=this;}}
 await rejectedStorage(openMainOAuthDatabase({storage,PoolClass:BadRolePool}),'SCHEMA_ROLE_PRIVILEGES');assert.equal(latest.ended,1);
 class BadSchemaPool extends FakeMainOAuthPool{constructor(config){super(config,{clock:()=>clock,schemaReady:false});latest=this;}}
 await rejectedStorage(openMainOAuthDatabase({storage,PoolClass:BadSchemaPool}),'SCHEMA_ROLE_PRIVILEGES');assert.equal(latest.ended,1);
 class BadConnectionPool extends FakeMainOAuthPool{constructor(config){super(config,{clock:()=>clock});latest=this;}async connect(){throw Error('synthetic-password');}}
 await rejectedStorage(openMainOAuthDatabase({storage,PoolClass:BadConnectionPool}),'CONNECTION');assert.equal(latest.ended,1);

 const db=new FakeMainOAuthPool({}, {clock:()=>clock});
 const first=makeManager(db),afterRestart=makeManager(db);
 const start=await first.begin();currentAuthorization=new URL(start.authorizationUrl);
 assert.equal(currentAuthorization.origin,'https://oauth.deriv.com');assert.equal(currentAuthorization.pathname,'/oauth2/authorize');
 assert.equal(currentAuthorization.searchParams.get('response_type'),'code');assert.equal(currentAuthorization.searchParams.get('client_id'),'oauth-client-test');
 assert.equal(currentAuthorization.searchParams.get('redirect_uri'),BACKEND+'/auth/callback');assert.equal(currentAuthorization.searchParams.get('scope'),'trade');
 assert.equal(currentAuthorization.searchParams.get('code_challenge_method'),'S256');assert.equal(currentAuthorization.searchParams.size,7);assert.match(currentAuthorization.searchParams.get('state'),/^[A-Za-z0-9_-]{43}$/);
 const pendingHash=hash(start.handle),state=currentAuthorization.searchParams.get('state'),pendingRow=db.pending.get(pendingHash.toString('hex'));
 assert.ok(pendingRow);assert.equal(pendingRow.status,'pending');assert.deepEqual(pendingRow.handle_hash,pendingHash);assert.deepEqual(pendingRow.state_hash,hash(state));
 assert.equal(pendingRow.nonce.length,12);assert.equal(pendingRow.auth_tag.length,16);assert.equal(pendingRow.ciphertext.length,43);
 const encryptedVerifier=Buffer.from(pendingRow.ciphertext);
 assert.notDeepEqual(pendingRow.handle_hash,Buffer.from(start.handle));assert.notDeepEqual(pendingRow.state_hash,Buffer.from(state));
 const wrong=await afterRestart.complete({handle:start.handle,state:'x'.repeat(43),code:'synthetic-code'});assert.deepEqual(wrong,{ok:false});assert.equal(tokenRequests,0);
 const completed=await afterRestart.complete({handle:start.handle,state,code:'synthetic-code'});
 assert.equal(completed.ok,true);assert.match(completed.session,/^[A-Za-z0-9_-]{43}$/);assert.equal(completed.expires,clock+3600000);assert.equal(tokenRequests,1);
 const completedPending=db.pending.get(pendingHash.toString('hex'));
 assert.notEqual(encryptedVerifier.toString('ascii'),lastVerifier);assert.equal(completedPending.status,'completed');assert.equal(completedPending.ciphertext,null);
 const sessionHash=hash(completed.session),sessionRow=db.sessions.get(sessionHash.toString('hex'));
 assert.ok(sessionRow);assert.deepEqual(sessionRow.session_hash,sessionHash);assert.notDeepEqual(sessionRow.session_hash,Buffer.from(completed.session));
 assert.notEqual(sessionRow.ciphertext.toString('ascii'),'SYNTHETIC_OAUTH_ACCESS_TOKEN');assert.equal(sessionRow.ciphertext.length,Buffer.byteLength('SYNTHETIC_OAUTH_ACCESS_TOKEN'));
 const restarted=makeManager(db);assert.deepEqual(await restarted.getSession(completed.session),{expires:completed.expires});
 let seenToken;assert.equal(await restarted.withAccessToken(completed.session,token=>{seenToken=token;}),true);assert.equal(seenToken,'SYNTHETIC_OAUTH_ACCESS_TOKEN');
 assert.equal(await restarted.withAccessToken('bad-cookie',()=>{}),false);assert.equal(await restarted.logout(completed.session),true);assert.equal(await first.getSession(completed.session),null);
 assert.equal((await afterRestart.complete({handle:start.handle,state,code:'synthetic-code'})).ok,false,'callback replay is rejected after process restart');assert.equal(tokenRequests,1);

 const tamper=await first.begin(),tamperUrl=new URL(tamper.authorizationUrl);currentAuthorization=tamperUrl;
 const tamperResult=await first.complete({handle:tamper.handle,state:tamperUrl.searchParams.get('state'),code:'synthetic-code'});
 assert.equal(tamperResult.ok,true);const tamperRow=db.sessions.get(hash(tamperResult.session).toString('hex')),originalTag=Buffer.from(tamperRow.auth_tag);tamperRow.auth_tag[0]^=1;
 assert.equal(await restarted.getSession(tamperResult.session),null,'session metadata also requires a valid encrypted record');
 await assert.rejects(()=>restarted.withAccessToken(tamperResult.session,()=>{}));tamperRow.auth_tag=originalTag;

 const denied=await first.begin(),deniedState=new URL(denied.authorizationUrl).searchParams.get('state');
 const deniedResult=await first.complete({handle:denied.handle,state:deniedState,code:'synthetic-code',error:'access_denied'});
 assert.deepEqual(deniedResult,{ok:false});assert.equal(db.pending.get(hash(denied.handle).toString('hex')).status,'failed');

 const cancelled=await first.begin(),cancelState=new URL(cancelled.authorizationUrl).searchParams.get('state');let enteredFetch,releaseFetch;
 const entered=new Promise(resolve=>{enteredFetch=resolve;});
 const slow=makeManager(db,{fetchImpl:async()=>{enteredFetch();return new Promise(resolve=>{releaseFetch=resolve;});}});
 const inflight=slow.complete({handle:cancelled.handle,state:cancelState,code:'synthetic-code'});await entered;
 assert.equal(await first.cancel(cancelled.handle),true);releaseFetch(new Response(JSON.stringify({access_token:'CANCELLED_TOKEN',token_type:'Bearer',expires_in:3600}),{status:200}));
 assert.deepEqual(await inflight,{ok:false});assert.equal(db.pending.get(hash(cancelled.handle).toString('hex')).status,'cancelled');assert.equal(db.pending.get(hash(cancelled.handle).toString('hex')).ciphertext,null);

 const failedInsert=await first.begin(),failedInsertUrl=new URL(failedInsert.authorizationUrl),failedState=failedInsertUrl.searchParams.get('state');currentAuthorization=failedInsertUrl;
 db.failNext(sql=>sql.includes('INSERT INTO main_oauth.oauth_session'));
 const storageFailure=await first.complete({handle:failedInsert.handle,state:failedState,code:'synthetic-code'});
 assert.deepEqual(storageFailure,{ok:false});assert.equal(db.pending.get(hash(failedInsert.handle).toString('hex')).status,'failed');
 assert.equal([...db.sessions.values()].some(row=>row.ciphertext.includes(Buffer.from('SYNTHETIC_OAUTH_ACCESS_TOKEN'))),false);

 const failedBeginRows=db.pending.size;db.failNext(sql=>sql.includes('INSERT INTO main_oauth.oauth_pending'));
 await assert.rejects(()=>first.begin(),/OAuth transaction unavailable/);assert.equal(db.pending.size,failedBeginRows,'a failed transaction cannot leave a partial pending row');

 const oldKey=makeManager(db,{keyId:'rotated-v2'});assert.equal(await oldKey.getSession(tamperResult.session),null);
 clock+=300000;await first.prune();assert.equal(db.pending.has(hash(cancelled.handle).toString('hex')),false,'expired pending transactions are pruned');
 console.log('Durable main OAuth configuration, encryption, restart, cancellation, and session tests passed with a synthetic database');
})().catch(error=>{console.error(error);process.exitCode=1});
