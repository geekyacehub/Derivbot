'use strict';

// Experimental unmounted encrypted authorization store, not a broker client or
// authenticated API. The caller MUST establish the user identity server-side,
// bind the OAuth callback to that identity, and protect the encryption key with
// a managed secret service. No environment loading or key generation is done
// here. A bearer token used in an already-started callback cannot be recalled.
// This prototype needs security review, durable audit, operational key rotation,
// access controls, abuse limits and recovery before any real credential use.
const crypto=require('node:crypto');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const KEY_ID=/^[A-Za-z0-9_-]{1,64}$/;
const TOKEN=/^[\x21-\x7e]{1,8192}$/;
const validUuid=x=>typeof x==='string'&&UUID.test(x);
const aad=(userId,version,keyId,expiresMs)=>Buffer.from(JSON.stringify(['deriv-authorization-v1',userId,version,keyId,String(expiresMs)]),'utf8');
function createDerivAuthorizationStore({db,keyId,key}={}){
 if(!db||typeof db.query!=='function'||typeof keyId!=='string'||!KEY_ID.test(keyId)||!Buffer.isBuffer(key)||key.length!==32)throw Error('Invalid authorization store configuration');
 // Copy the supplied key; callers must independently manage its secure lifecycle.
 const cipherKey=Buffer.from(key);
 async function put({userId,token,expiresMs,expectedVersion}={}){
  if(!validUuid(userId)||typeof token!=='string'||!TOKEN.test(token)||!Number.isSafeInteger(expiresMs)||expiresMs<=0||!(expectedVersion===null||validUuid(expectedVersion)))throw Error('Invalid authorization input');
  const version=crypto.randomUUID(),nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',cipherKey,nonce);
  cipher.setAAD(aad(userId,version,keyId,expiresMs));
  const ciphertext=Buffer.concat([cipher.update(token,'ascii'),cipher.final()]),tag=cipher.getAuthTag();
  const args=[userId,version,keyId,expiresMs,nonce,ciphertext,tag];
  let result;
  if(expectedVersion===null){
   result=await db.query(`INSERT INTO deriv_authorization (user_id,version,key_id,expires_ms,nonce,ciphertext,auth_tag,state)
    SELECT $1,$2,$3,$4,$5,$6,$7,'active' WHERE $4::bigint > floor(extract(epoch FROM clock_timestamp())*1000)::bigint
    ON CONFLICT (user_id) DO NOTHING RETURNING version`,args);
  }else{
   result=await db.query(`UPDATE deriv_authorization SET version=$2,key_id=$3,expires_ms=$4,nonce=$5,ciphertext=$6,auth_tag=$7,state='active'
    WHERE user_id=$1 AND version=$8 AND $4::bigint > floor(extract(epoch FROM clock_timestamp())*1000)::bigint RETURNING version`,[...args,expectedVersion]);
  }
  return result.rows.length===1?{version:result.rows[0].version}:null;
 }
 // Only a trusted, narrowly-scoped server callback may receive the token. The
 // callback's return value is deliberately discarded. The caller must not log
 // tokens or return them to devices, and must handle authorization changing
 // while an upstream request is in flight.
 async function withToken(userId,callback){
  if(!validUuid(userId)||typeof callback!=='function')throw Error('Invalid authorization request');
  const result=await db.query(`SELECT version,key_id,expires_ms,nonce,ciphertext,auth_tag FROM deriv_authorization
   WHERE user_id=$1 AND state='active' AND expires_ms > floor(extract(epoch FROM clock_timestamp())*1000)::bigint`,[userId]);
  if(result.rows.length!==1)return {ok:false,error:'reauthorize'};
  const row=result.rows[0];
  if(!validUuid(row.version)||row.key_id!==keyId||typeof row.expires_ms!=='string'||!/^\d{1,16}$/.test(row.expires_ms)||!Number.isSafeInteger(Number(row.expires_ms))||!Buffer.isBuffer(row.nonce)||row.nonce.length!==12||!Buffer.isBuffer(row.ciphertext)||row.ciphertext.length<1||row.ciphertext.length>8192||!Buffer.isBuffer(row.auth_tag)||row.auth_tag.length!==16)return {ok:false,error:'unavailable'};
  let token;
  try{
   const decipher=crypto.createDecipheriv('aes-256-gcm',cipherKey,row.nonce);decipher.setAAD(aad(userId,row.version,row.key_id,row.expires_ms));decipher.setAuthTag(row.auth_tag);
   token=Buffer.concat([decipher.update(row.ciphertext),decipher.final()]).toString('ascii');
   if(!TOKEN.test(token))return {ok:false,error:'unavailable'};
  }catch{return {ok:false,error:'unavailable'};}
  // A response delayed after the database check may already have expired.
  // This extra device-clock check fails closed if the local clock is ahead;
  // it cannot compensate for a slow or incorrect clock.
  if(Date.now()>=Number(row.expires_ms))return {ok:false,error:'reauthorize'};
  try{await callback(token,{version:row.version,expiresMs:Number(row.expires_ms)});}
  catch{return {ok:false,error:'unavailable'};}
  return {ok:true,version:row.version};
 }
 // Version-scoped invalidation prevents a delayed 401 for an older token from
 // deleting a newer authorization. No automatic retry or refresh is performed.
 async function invalidate(userId,version){
  if(!validUuid(userId)||!validUuid(version))throw Error('Invalid authorization identity');
  const result=await db.query(`UPDATE deriv_authorization SET version=$3,state='unlinked',key_id=NULL,expires_ms=NULL,nonce=NULL,ciphertext=NULL,auth_tag=NULL
   WHERE user_id=$1 AND version=$2 AND state='active' RETURNING version`,[userId,version,crypto.randomUUID()]);
  return result.rows.length===1;
 }
 // Must run even when no prior row exists: the retained tombstone makes an
 // OAuth callback started before unlink fail its versioned insert/update.
 async function unlink(userId){
  if(!validUuid(userId))throw Error('Invalid authorization identity');
  const result=await db.query(`INSERT INTO deriv_authorization (user_id,version,state) VALUES ($1,$2,'unlinked')
   ON CONFLICT (user_id) DO UPDATE SET version=EXCLUDED.version,state='unlinked',key_id=NULL,expires_ms=NULL,nonce=NULL,ciphertext=NULL,auth_tag=NULL RETURNING version`,[userId,crypto.randomUUID()]);
  if(result.rows.length!==1)throw Error('Unlink unavailable');
  return {version:result.rows[0].version};
 }
 // Trusted server use only. Expired active rows still return a version so an
 // explicit reauthorization can replace them without erasing newer changes.
 async function status(userId){
  if(!validUuid(userId))throw Error('Invalid authorization identity');
  const result=await db.query('SELECT version,state FROM deriv_authorization WHERE user_id=$1',[userId]);
  if(!result.rows.length)return null;
  const row=result.rows[0];if(!validUuid(row.version)||!['active','unlinked'].includes(row.state))throw Error('Authorization status unavailable');
  return {version:row.version,state:row.state};
 }
 return {put,withToken,invalidate,unlink,status};
}
module.exports={createDerivAuthorizationStore};
