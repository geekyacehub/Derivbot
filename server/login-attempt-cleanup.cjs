'use strict';
// Isolated backend prototype; no scheduler or listener. Only a trusted server
// operator may call this. Cleanup cannot recall an in-flight request or repair
// ambiguous commits, database restores, unrestricted writes or wrong clocks.
// Provision quotas, monitoring, privileges and review before production use.
function createLoginAttemptCleanup({db}={}){
 if(!db||typeof db.query!=='function')throw Error('Invalid cleanup database');
 async function prune(limit=100){
  if(!Number.isInteger(limit)||limit<1||limit>500)throw Error('Invalid cleanup limit');
  // Keep attempts at least 24 hours beyond expiry, including completed ones,
  // and never remove a record associated with an unexpired device session.
  // Lock a bounded batch; competing cleaners skip rows already being handled.
  // Cascades remove associated encrypted and device-binding records.
  const result=await db.query(`WITH candidates AS (
    SELECT a.handle_digest FROM app_login_attempt a
    WHERE a.expires_at < clock_timestamp() - interval '24 hours'
      AND NOT EXISTS (SELECT 1 FROM app_device_session s
        WHERE s.session_digest=a.issued_session_digest AND s.expires_at>clock_timestamp())
    ORDER BY a.expires_at,a.handle_digest
    LIMIT $1 FOR UPDATE OF a SKIP LOCKED
   ) DELETE FROM app_login_attempt a USING candidates c
   WHERE a.handle_digest=c.handle_digest RETURNING a.handle_digest`,[limit]);
  return result.rows.length;
 }
 return {prune};
}
module.exports={createLoginAttemptCleanup};
