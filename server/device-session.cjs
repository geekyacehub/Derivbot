'use strict';

// Unmounted experimental device sessions, not a complete login system.
// A trusted caller must validate identity and protect tokens as bearer secrets.
const crypto=require('node:crypto');
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SESSION_SECONDS=8*60*60;
const digest=value=>crypto.createHash('sha256').update(value,'ascii').digest();
function createDeviceSessions(db){
  if(!db || typeof db.query!=='function')throw Error('Invalid database');
  async function issue(userId){
    if(typeof userId!=='string' || !UUID.test(userId))throw Error('Invalid user');
    const token=crypto.randomBytes(32).toString('base64url');
    const result=await db.query(`INSERT INTO app_device_session (session_digest,user_id,expires_at)
      VALUES ($1,$2,clock_timestamp()+($3::integer * interval '1 second')) RETURNING expires_at`,[digest(token),userId,SESSION_SECONDS]);
    if(result.rows.length!==1)throw Error('Session unavailable');
    return {token,expiresAt:result.rows[0].expires_at,maxAge:SESSION_SECONDS};
  }
  async function lookup(token){
    if(typeof token!=='string'||!TOKEN.test(token))return null;
    const result=await db.query('SELECT user_id,expires_at FROM app_device_session WHERE session_digest=$1 AND expires_at>clock_timestamp()',[digest(token)]);
    return result.rows[0]||null;
  }
  async function revoke(token){
    if(typeof token!=='string'||!TOKEN.test(token))return false;
    const result=await db.query('DELETE FROM app_device_session WHERE session_digest=$1 RETURNING user_id',[digest(token)]);
    return result.rows.length===1;
  }
  return {issue,lookup,revoke};
}
module.exports={createDeviceSessions,SESSION_SECONDS};
