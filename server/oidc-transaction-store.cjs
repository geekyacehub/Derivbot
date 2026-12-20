'use strict';
// Isolated, unmounted prototype only. Does not authenticate the caller or bind
// the handle to a browser. Transaction secrets are never returned to a device.
// Requires reviewed key management, quotas, cleanup, atomic session integration,
// clock handling and independent security review before any real credentials.
const crypto=require('node:crypto');
const FORMAT=/^[A-Za-z0-9_-]{43}$/;
const KEY_ID=/^[A-Za-z0-9_-]{1,64}$/;
const hash=s=>crypto.createHash('sha256').update(s,'ascii').digest();
const aad=(digest,keyId,expiresMs)=>Buffer.from(JSON.stringify(['oidc-transaction-v1',digest.toString('hex'),keyId,String(expiresMs)]));
const isValue=x=>typeof x==='string'&&FORMAT.test(x);
function createOidcTransactionStore({db,key,keyId,now=Date.now}={}){
 if(!db||typeof db.query!=='function'||!Buffer.isBuffer(key)||key.length!==32||typeof keyId!=='string'||!KEY_ID.test(keyId)||typeof now!=='function')throw Error('Invalid transaction store');
 const cipherKey=Buffer.from(key);
 async function begin({state,nonce,verifier}={}){
  if(!isValue(state)||!isValue(nonce)||!isValue(verifier))throw Error('Invalid OIDC transaction');
  const t=now();if(!Number.isSafeInteger(t)||t<0||!Number.isSafeInteger(t+300000))throw Error('Invalid clock');
  const expiresMs=t+300000,handle=crypto.randomBytes(32).toString('base64url'),digest=hash(handle),iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',cipherKey,iv);cipher.setAAD(aad(digest,keyId,expiresMs));
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify({state,nonce,verifier}),'utf8'),cipher.final()]),tag=cipher.getAuthTag();
  const result=await db.query(`WITH attempt AS (
   INSERT INTO app_login_attempt(handle_digest,status,expires_at)
   SELECT $1,'pending',to_timestamp($2::double precision/1000)
   WHERE $2::bigint > floor(extract(epoch FROM clock_timestamp())*1000)::bigint
     AND $2::bigint <= floor(extract(epoch FROM clock_timestamp())*1000)::bigint+300000
   RETURNING handle_digest
  ) INSERT INTO app_oidc_transaction(handle_digest,key_id,expires_ms,nonce,ciphertext,auth_tag)
   SELECT handle_digest,$3,$2,$4,$5,$6 FROM attempt RETURNING handle_digest`,[digest,expiresMs,keyId,iv,ciphertext,tag]);
  if(result.rows.length!==1)throw Error('Transaction unavailable');
  return handle;
 }
 async function claim(handle){
  if(!isValue(handle))return null;
  const digest=hash(handle);
  // Claim the attempt and delete its encrypted one-use secrets in the same
  // statement. A failed decryption, lost response or crash cannot replay the
  // transaction. The attempt itself remains for cancellation/session lifecycle.
  const result=await db.query(`WITH claimed AS (
   UPDATE app_login_attempt a SET status='claimed'
   FROM app_oidc_transaction t WHERE a.handle_digest=$1 AND t.handle_digest=a.handle_digest
   AND a.status='pending' AND a.expires_at>clock_timestamp()
   AND t.expires_ms>floor(extract(epoch FROM clock_timestamp())*1000)::bigint
   RETURNING a.handle_digest
  ) DELETE FROM app_oidc_transaction t USING claimed c
   WHERE t.handle_digest=c.handle_digest
   RETURNING t.key_id,t.expires_ms,t.nonce,t.ciphertext,t.auth_tag`,[digest]);
  if(result.rows.length!==1)return null;
  const row=result.rows[0],expiresMs=Number(row.expires_ms),t=now();
  if(row.key_id!==keyId||!Number.isSafeInteger(expiresMs)||!Number.isSafeInteger(t)||t<0||t>=expiresMs||!Buffer.isBuffer(row.nonce)||row.nonce.length!==12||!Buffer.isBuffer(row.ciphertext)||row.ciphertext.length>2048||!Buffer.isBuffer(row.auth_tag)||row.auth_tag.length!==16)return null;
  try{
   const decipher=crypto.createDecipheriv('aes-256-gcm',cipherKey,row.nonce);decipher.setAAD(aad(digest,keyId,expiresMs));decipher.setAuthTag(row.auth_tag);
   const data=JSON.parse(Buffer.concat([decipher.update(row.ciphertext),decipher.final()]).toString('utf8'));
   if(!data||!isValue(data.state)||!isValue(data.nonce)||!isValue(data.verifier)||Object.keys(data).length!==3)return null;
   return data;
  }catch{return null;}
 }
 return {begin,claim};
}
module.exports={createOidcTransactionStore};
