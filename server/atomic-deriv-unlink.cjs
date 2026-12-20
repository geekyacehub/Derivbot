'use strict';
// Unmounted test-only unlink operation. Session revocation and unlink serialize
// using a PostgreSQL row lock. This cannot recall a broker request or resolve
// ambiguous commits, malicious database writes/restores or operational faults.
// Do not use with real credentials before full integration and security review.
const crypto=require('node:crypto');
const {createDerivAuthorizationStore}=require('./deriv-authorization-store.cjs');
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
function createAtomicDerivUnlink({db,key,keyId}={}){
 if(typeof db?.connect!=='function'||!Buffer.isBuffer(key)||key.length!==32||typeof keyId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(keyId))throw Error('Invalid unlink configuration');
 const secret=Buffer.from(key);
 async function unlink(session){
  if(typeof session!=='string'||!TOKEN.test(session))return false;
  const digest=crypto.createHash('sha256').update(session,'ascii').digest(),client=await db.connect();
  try{
   await client.query('BEGIN');
   const result=await client.query('SELECT user_id FROM app_device_session WHERE session_digest=$1 AND expires_at>clock_timestamp() FOR UPDATE',[digest]);
   if(result.rows.length!==1){await client.query('ROLLBACK');return false;}
   const store=createDerivAuthorizationStore({db:client,key:secret,keyId});
   await store.unlink(result.rows[0].user_id);
   // Do not unlink if the session expired while waiting on the credential row.
   const live=await client.query('SELECT 1 FROM app_device_session WHERE session_digest=$1 AND expires_at>clock_timestamp()',[digest]);
   if(live.rows.length!==1){await client.query('ROLLBACK');return false;}
   await client.query('COMMIT');return true;
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}
  finally{client.release();}
 }
 return {unlink};
}
module.exports={createAtomicDerivUnlink};
