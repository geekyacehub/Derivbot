'use strict';
// Candidate grants for an EXISTING, dedicated dbx_shared_runtime role. No role,
// database or schema is created here; no CLI or startup wiring. Requires a
// separately reviewed administrator, role provisioning, monitoring, backups,
// recovery and security review. Never run on real account data until approved.
// These grants reduce privileges but do not prevent all alternate writes,
// restore/rollback hazards, SQL injection or changes made by administrators.
const {checkCandidateSharedAccountSchema}=require('./shared-account-schema-check.cjs');
async function grantCandidateRuntimePrivileges({db}={}){
 if(typeof db?.connect!=='function')throw Error('Shared runtime grants failed');
 let client,started=false;
 try{
  client=await db.connect();await client.query('BEGIN');started=true;
  await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1))',['dbx-shared-migration']);
  await checkCandidateSharedAccountSchema(client);
  // No superuser-like capabilities, ownership or role memberships. The role
  // must already exist; never create, alter or grant it membership here.
  const checked=await client.query(`SELECT r.oid,
   r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
   AND NOT pg_catalog.pg_has_role(r.oid,(SELECT datdba FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()),'MEMBER')
   AND NOT pg_catalog.pg_has_role(r.oid,n.nspowner,'MEMBER')
   AND NOT pg_catalog.has_database_privilege(r.oid,pg_catalog.current_database(),'CREATE')
   AND NOT pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE')
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace=n.oid AND pg_catalog.pg_has_role(r.oid,c.relowner,'MEMBER')) AS safe
   FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_namespace n
   WHERE r.rolname='dbx_shared_runtime' AND n.nspname='dbx_shared'`);
  if(checked.rows.length!==1||checked.rows[0].safe!==true)throw Error('Invalid runtime role');
  // Refuse inherited PUBLIC schema or table permissions, rather than changing
  // PUBLIC or roles owned by somebody else behind the operator's back.
  const publicAccess=await client.query(`SELECT
   EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n,
    LATERAL pg_catalog.aclexplode(COALESCE(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a
    WHERE n.nspname='dbx_shared' AND a.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace,
    LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE n.nspname='dbx_shared' AND c.relkind IN ('r','p','v','m','f','S') AND a.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid=t.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace, LATERAL pg_catalog.aclexplode(t.attacl) a
    WHERE n.nspname='dbx_shared' AND a.grantee=0) AS exposed`);
  if(publicAccess.rows.length!==1||publicAccess.rows[0].exposed!==false)throw Error('Public access');
  // Require a fresh role with no pre-existing direct schema, table or column
  // grants. This function intentionally fails on repeat rather than revoking
  // potentially unrelated permissions or silently accepting privilege drift.
  const direct=await client.query(`SELECT
   EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n, LATERAL pg_catalog.aclexplode(n.nspacl) a
    WHERE n.nspname='dbx_shared' AND a.grantee=$1::oid)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace,
    LATERAL pg_catalog.aclexplode(c.relacl) a WHERE n.nspname='dbx_shared' AND a.grantee=$1::oid)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid=t.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace, LATERAL pg_catalog.aclexplode(t.attacl) a
    WHERE n.nspname='dbx_shared' AND a.grantee=$1::oid) AS granted`,[checked.rows[0].oid]);
  if(direct.rows.length!==1||direct.rows[0].granted!==false)throw Error('Role already has grants');
  await client.query(`GRANT USAGE ON SCHEMA dbx_shared TO dbx_shared_runtime;
   GRANT SELECT ON dbx_shared.dbx_schema_manifest TO dbx_shared_runtime;
   GRANT SELECT, INSERT, UPDATE(subject) ON dbx_shared.app_identity TO dbx_shared_runtime;
   GRANT SELECT, INSERT, DELETE, UPDATE(expires_at) ON dbx_shared.app_device_session TO dbx_shared_runtime;
   GRANT SELECT, INSERT, UPDATE(status,issued_session_digest) ON dbx_shared.app_login_attempt TO dbx_shared_runtime;
   GRANT SELECT, INSERT, DELETE ON dbx_shared.app_oidc_transaction TO dbx_shared_runtime;
   GRANT SELECT, INSERT, UPDATE(expected_version) ON dbx_shared.deriv_link_attempt TO dbx_shared_runtime;
   GRANT SELECT, INSERT, UPDATE(version,state,key_id,expires_ms,nonce,ciphertext,auth_tag) ON dbx_shared.deriv_authorization TO dbx_shared_runtime`);
  await client.query('COMMIT');started=false;return {state:'granted'};
 }catch{
  if(started)try{await client.query('ROLLBACK');}catch{}
  throw Error('Shared runtime grants failed');
 }finally{if(client)try{client.release();}catch{}}
}
module.exports={grantCandidateRuntimePrivileges};
