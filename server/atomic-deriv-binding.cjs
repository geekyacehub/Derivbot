'use strict';
// Unmounted isolated test prototype. This transaction serializes binding with
// cancellation, session deletion, and credential version changes in this DB.
// It does not recall provider requests, resolve ambiguous commits or protect
// against alternate DB writes/restores. Key operations, cleanup, route/browser
// integration, audit, real-provider validation and review are still required.
const crypto=require('node:crypto');
const {createDerivAuthorizationStore}=require('./deriv-authorization-store.cjs');
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const valid=x=>typeof x==='string'&&TOKEN.test(x);
const digest=x=>crypto.createHash('sha256').update(x,'ascii').digest();
function createAtomicDerivBinding({db,key,keyId}={}){
 if(typeof db?.connect!=='function'||!Buffer.isBuffer(key)||key.length!==32||typeof keyId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(keyId))throw Error('Invalid binding configuration');
 const secret=Buffer.from(key);
 async function bind({handle,session,userId,expectedVersion,token,expiresMs}={}){
  if(!valid(handle)||!valid(session)||typeof userId!=='string'||!UUID.test(userId)||!(expectedVersion===null||(typeof expectedVersion==='string'&&UUID.test(expectedVersion))))return false;
  const client=await db.connect();
  try{
   await client.query('BEGIN');
   // Row locks make session deletion and attempt cancellation serialize with
   // binding. The versioned store write similarly serializes with unlink.
   const rows=await client.query(`SELECT b.user_id,b.expected_version FROM deriv_link_attempt b
    JOIN app_login_attempt a ON a.handle_digest=b.handle_digest
    JOIN app_device_session s ON s.session_digest=b.session_digest AND s.user_id=b.user_id
    WHERE b.handle_digest=$1 AND b.session_digest=$2 AND a.status='claimed'
      AND a.expires_at>clock_timestamp() AND s.expires_at>clock_timestamp()
    FOR UPDATE OF a,b,s`,[digest(handle),digest(session)]);
   const row=rows.rows[0];
   if(!row||row.user_id!==userId||row.expected_version!==expectedVersion){await client.query('ROLLBACK');return false;}
   const store=createDerivAuthorizationStore({db:client,key:secret,keyId});
   const saved=await store.put({userId,token,expiresMs,expectedVersion});
   if(!saved){await client.query('ROLLBACK');return false;}
   const finished=await client.query("UPDATE app_login_attempt SET status='finished' WHERE handle_digest=$1 AND status='claimed' AND expires_at>clock_timestamp() RETURNING handle_digest",[digest(handle)]);
   if(finished.rows.length!==1){await client.query('ROLLBACK');return false;}
   // Recheck session expiration after the credential write while still locked.
   const live=await client.query('SELECT 1 FROM app_device_session WHERE session_digest=$1 AND user_id=$2 AND expires_at>clock_timestamp()',[digest(session),userId]);
   if(live.rows.length!==1){await client.query('ROLLBACK');return false;}
   await client.query('COMMIT');return true;
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}
  finally{client.release();}
 }
 return {bind};
}
module.exports={createAtomicDerivBinding};
