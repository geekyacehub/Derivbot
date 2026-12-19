'use strict';
// Unmounted, experimental database lifecycle coordinator. NOT a complete OAuth
// transaction store: state, nonce and PKCE verifier are not stored here. Not
// wired to login routes. Atomic finalization and session issuance, shared secret
// storage, quotas, cleanup, key management and review are required before use.
const crypto=require('node:crypto');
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
 return {begin,claim,cancel,finish};
}
module.exports={createLoginAttempts};
