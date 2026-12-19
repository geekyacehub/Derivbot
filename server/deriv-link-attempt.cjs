'use strict';
// Unmounted isolated prototype. This stores a browser binding for the existing
// encrypted transaction store; it does NOT integrate with Deriv OAuth routes,
// authorize a broker exchange, or atomically bind a credential. Never use real
// credentials. Cleanup, quotas, key management, DB privileges, commit ambiguity,
// clock handling, cancellation races and independent review remain necessary.
const crypto=require('node:crypto');
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const valid=x=>typeof x==='string'&&TOKEN.test(x);
const digest=x=>crypto.createHash('sha256').update(x,'ascii').digest();
function createDerivLinkAttempts({db,transactions,attempts}={}){
 if(!db||typeof db.query!=='function'||typeof transactions?.begin!=='function'||typeof transactions?.claim!=='function'||typeof attempts?.cancel!=='function')throw Error('Invalid link attempt store');
 async function begin({session,userId,expectedVersion,state,verifier}={}){
  if(!valid(session)||typeof userId!=='string'||!UUID.test(userId)||!(expectedVersion===null||(typeof expectedVersion==='string'&&UUID.test(expectedVersion)))||!valid(state)||!valid(verifier))throw Error('Invalid link attempt');
  // A random unused nonce permits reuse of the existing encrypted transaction
  // store without weakening or changing the OIDC transaction format.
  const handle=await transactions.begin({state,verifier,nonce:crypto.randomBytes(32).toString('base64url')});
  try{
   const result=await db.query(`INSERT INTO deriv_link_attempt(handle_digest,session_digest,user_id,expected_version)
    SELECT $1,s.session_digest,s.user_id,$4 FROM app_device_session s
    WHERE s.session_digest=$2 AND s.user_id=$3 AND s.expires_at>clock_timestamp()
    RETURNING handle_digest`,[digest(handle),digest(session),userId,expectedVersion]);
   if(result.rows.length!==1)throw Error('Session unavailable');
   return handle;
  }catch(e){try{await attempts.cancel(handle);}catch{}throw e;}
 }
 async function binding(handle,session){
  if(!valid(handle)||!valid(session))return null;
  const result=await db.query(`SELECT b.user_id,b.expected_version FROM deriv_link_attempt b
   JOIN app_device_session s ON s.session_digest=b.session_digest AND s.user_id=b.user_id
   WHERE b.handle_digest=$1 AND b.session_digest=$2 AND s.expires_at>clock_timestamp()`,[digest(handle),digest(session)]);
  return result.rows[0]||null;
 }
 async function claim(handle,session){
  const before=await binding(handle,session);if(!before)return null;
  const tx=await transactions.claim(handle);if(!tx)return null;
  // This is a best-effort recheck, not atomic with revocation or later use.
  const after=await binding(handle,session);
  if(!after||after.user_id!==before.user_id||after.expected_version!==before.expected_version){try{await attempts.cancel(handle);}catch{}return null;}
  return {userId:after.user_id,expectedVersion:after.expected_version,state:tx.state,verifier:tx.verifier};
 }
 async function cancel(handle,session){
  if(!await binding(handle,session))return false;
  return attempts.cancel(handle);
 }
 return {begin,claim,cancel};
}
module.exports={createDerivLinkAttempts};
