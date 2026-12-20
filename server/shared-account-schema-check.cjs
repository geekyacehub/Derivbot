'use strict';
// Read-only startup check for the candidate shared backend. It does not create
// or modify tables, verify all columns/constraints/grants, protect against schema
// changes after the check, verify database restores, or replace independent review.
// Never treat a matching manifest as proof that the database is production-safe.
const {candidateVersion,candidateChecksum}=require('./shared-account-migration.cjs');
const {checkCandidateRuntimePrivileges}=require('./shared-account-privileges.cjs');
const tables=['app_identity','app_device_session','app_login_attempt','app_oidc_transaction','deriv_link_attempt','deriv_authorization','dbx_schema_manifest'];
async function checkCandidateSharedAccountSchema(db,{requireRuntimeRole=false}={}){
 try{
  if(typeof db?.query!=='function')throw Error('Invalid database');
  const found=await db.query(`SELECT c.relname,c.relkind FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='dbx_shared' AND c.relname=ANY($1::text[])`,[tables]);
  if(found.rows.length!==tables.length||new Set(found.rows.map(r=>r.relname)).size!==tables.length||found.rows.some(r=>!tables.includes(r.relname)||r.relkind!=='r'))throw Error('Missing table');
  const result=await db.query('SELECT version,checksum FROM dbx_shared.dbx_schema_manifest');
  if(result.rows.length!==1||result.rows[0].version!==candidateVersion||result.rows[0].checksum!==candidateChecksum)throw Error('Manifest mismatch');
  if(requireRuntimeRole){
   const role=await db.query(`SELECT r.rolname,
    r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
    AND NOT pg_catalog.pg_has_role(r.oid,(SELECT datdba FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()),'MEMBER')
    AND NOT pg_catalog.pg_has_role(r.oid,n.nspowner,'MEMBER')
    AND NOT pg_catalog.has_database_privilege(r.oid,pg_catalog.current_database(),'CREATE')
    AND NOT pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE')
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace=n.oid AND pg_catalog.pg_has_role(r.oid,c.relowner,'MEMBER')) AS safe
    FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_namespace n
    WHERE r.rolname=current_user AND n.nspname='dbx_shared'`);
   if(role.rows.length!==1||role.rows[0].rolname!=='dbx_shared_runtime'||role.rows[0].safe!==true)throw Error('Invalid runtime role');
   await checkCandidateRuntimePrivileges(db);
  }
  return true;
 }catch{throw Error('Shared account schema unavailable');}
}
module.exports={checkCandidateSharedAccountSchema};
