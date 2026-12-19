'use strict';
// Unmounted, experimental database lifecycle coordinator. NOT a complete OAuth
// transaction store: state, nonce and PKCE verifier are not stored here. Not
// wired to login routes. Shared secret storage, quotas, cleanup, key management,
// route integration and review are required before use.
const crypto=require('node:crypto');
const {SESSION_SECONDS}=require('./device-session.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HANDLE=/^[A-Za-z0-9_-]{43}$/;
const digest=handle=>crypto.createHash('sha256').update(handle,'ascii').digest();
const valid=handle=>typeof handle==='string'&&HANDLE.test(handle);
function createLoginAttempts(db){
 if(!db||typeof db.query!=='function')throw Error('Invalid login attempt database');
 async function begin(){
  const handle=crypto.randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO app_login_attempt (handle_digest,status,expires_at)
    VALUES ($1,'pending',clock_timestamp()+interval '5 minutes')`,[digest(handle)]);
  return handle;
 }
 async function transition(handle,sql){
  if(!valid(handle))return false;
  const result=await db.query(sql,[digest(handle)]);return result.rows.length===1;
 }
 async function claim(handle){return transition(handle,`UPDATE app_login_attempt SET status='claimed'
   WHERE handle_digest=$1 AND status='pending' AND expires_at>clock_timestamp() RETURNING status`);}
 async function cancel(handle){return transition(handle,`UPDATE app_login_attempt SET status='cancelled'
   WHERE handle_digest=$1 AND status IN ('pending','claimed') RETURNING status`);}
 async function finish(handle){return transition(handle,`UPDATE app_login_attempt SET status='finished'
   WHERE handle_digest=$1 AND status='claimed' AND expires_at>clock_timestamp() RETURNING status`);}
 // The caller must independently verify the provider identity and bind this
 // attempt to the browser before calling. One SQL statement makes the attempt
 // transition and session insertion atomic. An ambiguous DB/network failure can
 // still leave a committed session whose token was not received by the caller.
 async function finishAndIssue(handle,userId){
  if(!valid(handle))return null;
  if(typeof userId!=='string'||!UUID.test(userId))throw Error('Invalid user');
  const token=crypto.randomBytes(32).toString('base64url');
  const result=await db.query(`WITH finished AS (
    UPDATE app_login_attempt SET status='finished'
    WHERE handle_digest=$1 AND status='claimed' AND expires_at>clock_timestamp() RETURNING handle_digest
   ) INSERT INTO app_device_session (session_digest,user_id,expires_at)
   SELECT $2,$3,clock_timestamp()+($4::integer * interval '1 second') FROM finished RETURNING expires_at`,
   [digest(handle),digest(token),userId,SESSION_SECONDS]);
  return result.rows.length===1?{token,expiresAt:result.rows[0].expires_at,maxAge:SESSION_SECONDS}:null;
 }
 return {begin,claim,cancel,finish,finishAndIssue};
}
module.exports={createLoginAttempts};
