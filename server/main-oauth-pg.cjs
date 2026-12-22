'use strict';

// Durable storage for the main-site OAuth candidate. Pending PKCE verifiers and
// OAuth bearer tokens are encrypted at rest; opaque browser cookie values are
// stored only as SHA-256 digests. This requires a dedicated TLS PostgreSQL DB,
// an operator-managed 32-byte encryption key, restricted DB privileges, and a
// reviewed backup/rotation policy. It is not a production trading integration.
const crypto=require('node:crypto');
const {isIP}=require('node:net');
const {Pool}=require('pg');
const {readTokenJson}=require('./oauth.cjs');
const {checkMainOAuthStorage}=require('./main-oauth-storage-check.cjs');
const INSPECT=Symbol.for('nodejs.util.inspect.custom');
const AUTH_ENDPOINT='https://auth.deriv.com/oauth2/auth';
const TOKEN_ENDPOINT='https://auth.deriv.com/oauth2/token';
const PENDING_MS=5*60*1000;
const MAX_SESSION_MS=8*60*60*1000;
const MAX_RECORDS=1000;
const HANDLE=/^[A-Za-z0-9_-]{43}$/;
const CLIENT_ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/;
const KEY_ID=/^[A-Za-z0-9_-]{1,64}$/;
const TOKEN=/^[\x21-\x7e]{1,8192}$/;
const DB_NOW="floor(extract(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint";
const random=()=>crypto.randomBytes(32).toString('base64url');
const digest=value=>crypto.createHash('sha256').update(value,'ascii').digest();
const challenge=value=>crypto.createHash('sha256').update(value,'ascii').digest('base64url');

function readMainOAuthStorageConfig(env){
 const invalid=field=>{const error=Error('Invalid main OAuth storage configuration');error.code=`MAIN_OAUTH_CONFIG_${field}`;throw error;};
 if(!env||typeof env!=='object')return invalid('ENVIRONMENT');
 const databaseUrl=env.OAUTH_MAIN_DATABASE_URL,keyText=env.OAUTH_MAIN_STORAGE_KEY,keyId=env.OAUTH_MAIN_STORAGE_KEY_ID;
 let database;try{database=new URL(databaseUrl);}catch{return invalid('DATABASE_URL_FORMAT');}
 if(!['postgres:','postgresql:'].includes(database.protocol))return invalid('DATABASE_URL_SCHEME');
 const host=database.hostname.toLowerCase(),ip=host.replace(/^\[|\]$/g,'');
 const loopback=host==='localhost'||host.endsWith('.localhost')||(isIP(ip)===4&&ip.split('.')[0]==='127')||ip==='::1'||ip.toLowerCase().startsWith('::ffff:127.');
 if(!host||loopback)return invalid('DATABASE_URL_HOST');
 if(database.username!=='derivbot_main_oauth_runtime')return invalid('DATABASE_URL_ROLE');
 if(!database.password)return invalid('DATABASE_URL_PASSWORD');
 if(!database.pathname||database.pathname==='/')return invalid('DATABASE_URL_DATABASE');
 if(database.hash)return invalid('DATABASE_URL_FRAGMENT');
 const safeQuery=new Map([['sslmode','require'],['channel_binding','require']]),seenQuery=new Set();
 for(const [name,value] of database.searchParams){
  if(!safeQuery.has(name)||safeQuery.get(name)!==value||seenQuery.has(name))return invalid('DATABASE_URL_OPTIONS');
  seenQuery.add(name);
 }
 // Neon includes these query options in its URI. Do not pass them through to
 // node-postgres: the app sets certificate-verified TLS explicitly, and
 // node-postgres negotiates SCRAM channel binding from the TLS stream.
 database.search='';
 if(typeof keyText!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(keyText))return invalid('STORAGE_KEY');
 if(typeof keyId!=='string'||!KEY_ID.test(keyId))return invalid('STORAGE_KEY_ID');
 const key=Buffer.from(keyText,'base64url');
 if(key.length!==32||key.toString('base64url')!==keyText)return invalid('STORAGE_KEY');
 const storage={};
 Object.defineProperties(storage,{
  database:{value:Object.freeze({connectionString:database.href,ssl:Object.freeze({rejectUnauthorized:true})})},
  key:{value:Buffer.from(key)},
  keyId:{value:keyId},
  toJSON:{value:()=> '[main OAuth storage configuration redacted]'},
  [INSPECT]:{value:()=> '[main OAuth storage configuration redacted]'}
 });
 return Object.freeze(storage);
}

async function openMainOAuthDatabase({storage,PoolClass=Pool}={}){
 let pool,failed=false,closing,failureCode='POOL_SETUP';
 const close=()=>{
  failed=true;
  if(!closing)closing=Promise.resolve().then(()=>pool?.end()).catch(()=>{});
  return closing;
 };
 try{
  if(!storage?.database||!Buffer.isBuffer(storage.key)||storage.key.length!==32||typeof storage.keyId!=='string'||!KEY_ID.test(storage.keyId)||typeof PoolClass!=='function')throw Error('Invalid storage');
  pool=new PoolClass({...storage.database,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,statement_timeout:10000,query_timeout:8000,enableChannelBinding:true});
  if(typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof pool?.end!=='function'||typeof pool?.on!=='function')throw Error('Invalid pool');
  pool.on('error',()=>{void close();});
  failureCode='CONNECTION';
  const client=await pool.connect();
  if(typeof client?.release!=='function')throw Error('Invalid database client');
  try{
   failureCode='TLS';
   const stream=client.connection?.stream;
   if(failed||stream?.encrypted!==true||stream?.authorized!==true)throw Error('TLS unavailable');
  }finally{client.release();}
  failureCode='SCHEMA_ROLE_PRIVILEGES';
  await checkMainOAuthStorage(pool);
  failureCode='POOL_HEALTH';
  if(failed)throw Error('Storage unavailable');
  async function probe(){
   if(failed)return false;
   try{const result=await pool.query('SELECT 1 AS ready');return !failed&&result.rows.length===1&&result.rows[0].ready===1;}catch{return false;}
  }
  return Object.freeze({pool,healthy:()=>!failed,probe,close});
 }catch(cause){
  await close();
  const error=Error('Main OAuth storage unavailable');
  const schemaCode=/^MAIN_OAUTH_STORAGE_SCHEMA_(?:RUNTIME_ROLE|TABLES|SCHEMA_PRIVILEGES|TABLE_PRIVILEGES|COLUMNS|CONSTRAINTS|TRADING_INDEXES|PUBLIC_ACCESS)$/.test(cause?.code)?cause.code:null;
  error.code=schemaCode||`MAIN_OAUTH_STORAGE_${failureCode}`;
  throw error;
 }
}

function createMainOAuthManager({clientId,origin,db,key,keyId,fetchImpl=globalThis.fetch,now=Date.now}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid durable OAuth configuration');}
 if(typeof clientId!=='string'||!CLIENT_ID.test(clientId)||base.origin!==origin||base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash||!db||typeof db.query!=='function'||typeof db.connect!=='function'||!Buffer.isBuffer(key)||key.length!==32||typeof keyId!=='string'||!KEY_ID.test(keyId)||typeof fetchImpl!=='function'||typeof now!=='function')throw Error('Invalid durable OAuth configuration');
 const redirectUri=origin+'/auth/callback',encryptionKey=Buffer.from(key);
 const time=()=>{const value=now();if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid server clock');return value;};
 const aad=(kind,id,expiresMs)=>Buffer.from(JSON.stringify(['deriv-main-oauth-v1',kind,keyId,id.toString('hex'),String(expiresMs)]),'utf8');
 function seal(value,kind,id,expiresMs){
  const nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey,nonce);
  cipher.setAAD(aad(kind,id,expiresMs));
  const ciphertext=Buffer.concat([cipher.update(value,'ascii'),cipher.final()]);
  return {nonce,ciphertext,authTag:cipher.getAuthTag()};
 }
 function open(row,kind,id,expiresMs){
  if(!row||row.key_id!==keyId||!Buffer.isBuffer(row.nonce)||row.nonce.length!==12||!Buffer.isBuffer(row.ciphertext)||row.ciphertext.length<1||row.ciphertext.length>8192||!Buffer.isBuffer(row.auth_tag)||row.auth_tag.length!==16)throw Error('Encrypted OAuth record unavailable');
  const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey,row.nonce);
  decipher.setAAD(aad(kind,id,expiresMs));decipher.setAuthTag(row.auth_tag);
  const plaintext=Buffer.concat([decipher.update(row.ciphertext),decipher.final()]);
  if(plaintext.length<1||plaintext.length>8192||plaintext.some(byte=>byte<0x21||byte>0x7e))throw Error('Encrypted OAuth record unavailable');
  const value=plaintext.toString('ascii');
  if(!TOKEN.test(value))throw Error('Encrypted OAuth record unavailable');
  return value;
 }
 function parseMs(value){
  const number=typeof value==='number'?value:typeof value==='string'&&/^\d{1,16}$/.test(value)?Number(value):NaN;
  return Number.isSafeInteger(number)&&number>0?number:null;
 }
 async function transaction(callback){
  const client=await db.connect();let opened=false;
  try{await client.query('BEGIN');opened=true;const result=await callback(client);await client.query('COMMIT');opened=false;return result;}
  catch(error){if(opened)try{await client.query('ROLLBACK');}catch{}throw error;}
  finally{try{client.release();}catch{}}
 }
 async function prune(){
  const current=time();
  await db.query(`DELETE FROM main_oauth.oauth_pending WHERE expires_ms <= $1 OR key_id <> $2 OR (status IN ('completed','cancelled','failed') AND created_ms <= $1-$3)`,[current,keyId,PENDING_MS]);
  await db.query(`DELETE FROM main_oauth.oauth_session WHERE expires_ms <= $1 OR key_id <> $2`,[current,keyId]);
 }
 async function begin(){
  const created=time(),expires=created+PENDING_MS;
  if(!Number.isSafeInteger(expires))throw Error('OAuth transaction unavailable');
  const handle=random(),state=random(),verifier=random(),handleHash=digest(handle),stateHash=digest(state);
  const encrypted=seal(verifier,'pending',handleHash,expires);
  try{
   await transaction(async client=>{
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('derivbot-main-oauth-pending'))");
    await client.query(`DELETE FROM main_oauth.oauth_pending WHERE expires_ms <= $1 OR key_id <> $2 OR (status IN ('completed','cancelled','failed') AND created_ms <= $1-$3)`,[created,keyId,PENDING_MS]);
    const count=await client.query(`SELECT count(*)::bigint AS count FROM main_oauth.oauth_pending WHERE status IN ('pending','exchanging') AND expires_ms > $1 AND key_id=$2`,[created,keyId]);
    if(!count.rows.length||Number(count.rows[0].count)>=MAX_RECORDS)throw Error('Login capacity reached');
    const inserted=await client.query(`INSERT INTO main_oauth.oauth_pending (handle_hash,state_hash,status,key_id,created_ms,expires_ms,nonce,ciphertext,auth_tag)
      SELECT $1,$2,'pending',$3,$4,$5,$6,$7,$8 WHERE $5 > ${DB_NOW} RETURNING handle_hash`,[handleHash,stateHash,keyId,created,expires,encrypted.nonce,encrypted.ciphertext,encrypted.authTag]);
    if(inserted.rows.length!==1)throw Error('OAuth transaction unavailable');
   });
  }catch{throw Error('OAuth transaction unavailable');}
  const url=new URL(AUTH_ENDPOINT);
  url.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:redirectUri,scope:'trade',state,code_challenge:challenge(verifier),code_challenge_method:'S256'}).toString();
  return {handle,authorizationUrl:url.href};
 }
 async function cancel(handle){
  if(typeof handle!=='string'||!HANDLE.test(handle))return false;
  const result=await db.query(`UPDATE main_oauth.oauth_pending SET status='cancelled',nonce=NULL,ciphertext=NULL,auth_tag=NULL
    WHERE handle_hash=$1 AND status IN ('pending','exchanging') RETURNING handle_hash`,[digest(handle)]);
  return result.rows.length===1;
 }
 async function failTransaction(handleHash){
  await db.query(`UPDATE main_oauth.oauth_pending SET status='failed',nonce=NULL,ciphertext=NULL,auth_tag=NULL
    WHERE handle_hash=$1 AND status='exchanging'`,[handleHash]);
 }
 async function persistSession({handleHash,session,token,created,expires}){
  const sessionHash=digest(session),encrypted=seal(token,'session',sessionHash,expires);
  try{
   return await transaction(async client=>{
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('derivbot-main-oauth-sessions'))");
    await client.query(`DELETE FROM main_oauth.oauth_session WHERE expires_ms <= $1 OR key_id <> $2`,[created,keyId]);
    const count=await client.query(`SELECT count(*)::bigint AS count FROM main_oauth.oauth_session WHERE expires_ms > $1 AND key_id=$2`,[created,keyId]);
    if(!count.rows.length||Number(count.rows[0].count)>=MAX_RECORDS)return false;
    const updated=await client.query(`UPDATE main_oauth.oauth_pending SET status='completed',nonce=NULL,ciphertext=NULL,auth_tag=NULL
      WHERE handle_hash=$1 AND status='exchanging' AND expires_ms>$2 AND expires_ms>${DB_NOW} RETURNING handle_hash`,[handleHash,created]);
    if(updated.rows.length!==1)return false;
    const inserted=await client.query(`INSERT INTO main_oauth.oauth_session (session_hash,key_id,created_ms,expires_ms,nonce,ciphertext,auth_tag)
      SELECT $1,$2,$3,$4,$5,$6,$7 WHERE $4>${DB_NOW} RETURNING session_hash`,[sessionHash,keyId,created,expires,encrypted.nonce,encrypted.ciphertext,encrypted.authTag]);
    if(inserted.rows.length!==1)throw Error('Session unavailable');
    return true;
   });
  }catch{return false;}
 }
 async function complete({handle,state,code,error}={}){
  if(typeof handle!=='string'||!HANDLE.test(handle)||typeof state!=='string'||!HANDLE.test(state))return {ok:false};
  const handleHash=digest(handle),stateHash=digest(state);
  let record,claimed=false,stored=false;
  try{
   const current=time();
   const result=await db.query(`UPDATE main_oauth.oauth_pending SET status='exchanging'
     WHERE handle_hash=$1 AND state_hash=$2 AND status='pending' AND expires_ms>$3 AND expires_ms>${DB_NOW}
     RETURNING key_id,expires_ms,nonce,ciphertext,auth_tag`,[handleHash,stateHash,current]);
   if(result.rows.length!==1)return {ok:false};
   record=result.rows[0];claimed=true;
   const pendingExpires=parseMs(record.expires_ms);if(pendingExpires===null)return {ok:false};
   const verifier=open(record,'pending',handleHash,pendingExpires);
   if(error||typeof code!=='string'||code.length<1||code.length>4096||!(/^[\x21-\x7e]+$/).test(code))return {ok:false};
   const body=new URLSearchParams({grant_type:'authorization_code',client_id:clientId,code,code_verifier:verifier,redirect_uri:redirectUri});
   const response=await fetchImpl(TOKEN_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,redirect:'error',signal:AbortSignal.timeout(12000)});
   if(!response.ok)return {ok:false};
   const data=await readTokenJson(response);
   if(typeof data.access_token!=='string'||!TOKEN.test(data.access_token)||typeof data.token_type!=='string'||data.token_type.toLowerCase()!=='bearer'||!Number.isSafeInteger(data.expires_in)||data.expires_in<=0)return {ok:false};
   const received=time(),expires=received+Math.min(data.expires_in*1000,MAX_SESSION_MS);
   if(!Number.isSafeInteger(expires)||expires<=received)return {ok:false};
   const session=random();
   stored=await persistSession({handleHash,session,token:data.access_token,created:received,expires});
   return stored?{ok:true,session,expires}:{ok:false};
  }catch{return {ok:false};}
  finally{if(claimed&&!stored)try{await failTransaction(handleHash);}catch{}}
 }
 async function getSession(session){
  if(typeof session!=='string'||!HANDLE.test(session))return null;
  const sessionHash=digest(session);
  const result=await db.query(`SELECT key_id,expires_ms,nonce,ciphertext,auth_tag FROM main_oauth.oauth_session
    WHERE session_hash=$1 AND key_id=$2 AND expires_ms>${DB_NOW}`,[sessionHash,keyId]);
  if(result.rows.length!==1)return null;
  const row=result.rows[0],expires=parseMs(row.expires_ms);
  if(expires===null||expires<=time())return null;
  try{open(row,'session',sessionHash,expires);return {expires};}catch{return null;}
 }
 async function withAccessToken(session,callback){
  if(typeof session!=='string'||!HANDLE.test(session)||typeof callback!=='function')return false;
  const result=await db.query(`SELECT key_id,expires_ms,nonce,ciphertext,auth_tag FROM main_oauth.oauth_session
    WHERE session_hash=$1 AND key_id=$2 AND expires_ms>${DB_NOW}`,[digest(session),keyId]);
  if(result.rows.length!==1)return false;
  const row=result.rows[0],expires=parseMs(row.expires_ms);if(expires===null||expires<=time())return false;
  const token=open(row,'session',digest(session),expires);
  await callback(token);
  return true;
 }
 async function logout(session){
  if(typeof session!=='string'||!HANDLE.test(session))return false;
  const result=await db.query('DELETE FROM main_oauth.oauth_session WHERE session_hash=$1 RETURNING session_hash',[digest(session)]);
  return result.rows.length===1;
 }
 async function health(){
  try{const result=await db.query('SELECT 1 AS ready');return result.rows.length===1&&result.rows[0].ready===1;}catch{return false;}
 }
 return Object.freeze({begin,complete,cancel,getSession,withAccessToken,logout,prune,health,redirectUri,durable:true});
}

module.exports={readMainOAuthStorageConfig,openMainOAuthDatabase,createMainOAuthManager};
