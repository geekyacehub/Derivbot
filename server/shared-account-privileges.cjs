'use strict';
// Read-only privilege-drift check for the candidate shared-account runtime.
// This is not a full PostgreSQL security audit: database/function privileges,
// RLS, triggers, changes after startup, backup/restore and admin access require
// independent review. It must not be treated as permission to deploy.
const names=['app_identity','app_device_session','app_login_attempt','app_oidc_transaction','deriv_link_attempt','deriv_authorization','dbx_schema_manifest'];
const updateColumns={
 app_identity:[],app_device_session:['expires_at'],app_login_attempt:['status','issued_session_digest'],app_oidc_transaction:[],deriv_link_attempt:['expected_version'],
 deriv_authorization:['version','state','key_id','expires_ms','nonce','ciphertext','auth_tag'],dbx_schema_manifest:[]
};
async function checkCandidateRuntimePrivileges(db){
 try{
  const schema=await db.query("SELECT pg_catalog.has_schema_privilege(current_user,'dbx_shared','USAGE') AS can_use,pg_catalog.has_schema_privilege(current_user,'dbx_shared','CREATE') AS can_create");
  if(schema.rows.length!==1||schema.rows[0].can_use!==true||schema.rows[0].can_create!==false)throw Error('Schema privileges');
  const relations=await db.query(`SELECT c.relname,
   pg_catalog.has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
   pg_catalog.has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
   pg_catalog.has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,
   pg_catalog.has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
   pg_catalog.has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,
   pg_catalog.has_table_privilege(current_user,c.oid,'REFERENCES') AS can_reference,
   pg_catalog.has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger
   FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='dbx_shared' AND c.relname=ANY($1::text[]) AND c.relkind='r'`,[names]);
  if(relations.rows.length!==names.length||new Set(relations.rows.map(r=>r.relname)).size!==names.length)throw Error('Missing relation');
  for(const r of relations.rows){
   if(!names.includes(r.relname)||r.can_select!==true||r.can_insert!==(r.relname!=='dbx_schema_manifest')||r.can_update!==false||r.can_delete!==['app_device_session','app_oidc_transaction'].includes(r.relname)||r.can_truncate!==false||r.can_reference!==false||r.can_trigger!==false)throw Error('Relation privileges');
  }
  const columns=await db.query(`SELECT c.relname,a.attname,
   pg_catalog.has_column_privilege(current_user,c.oid,a.attnum,'UPDATE') AS can_update,
   pg_catalog.has_column_privilege(current_user,c.oid,a.attnum,'REFERENCES') AS can_reference
   FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='dbx_shared' AND c.relname=ANY($1::text[]) AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped`,[names]);
  const seen=new Set();
  for(const c of columns.rows){
   if(!Object.hasOwn(updateColumns,c.relname)||typeof c.attname!=='string'||c.can_update!==updateColumns[c.relname].includes(c.attname)||c.can_reference!==false)throw Error('Column privileges');
   const k=c.relname+'.'+c.attname;if(seen.has(k))throw Error('Duplicate column');seen.add(k);
  }
  for(const [table,cols] of Object.entries(updateColumns))for(const col of cols)if(!seen.has(table+'.'+col))throw Error('Missing update column');
  const publicAccess=await db.query(`SELECT
   EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n, LATERAL pg_catalog.aclexplode(COALESCE(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a
    WHERE n.nspname='dbx_shared' AND a.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace,
    LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE n.nspname='dbx_shared' AND c.relkind IN ('r','p','v','m','f','S') AND a.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid=t.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace, LATERAL pg_catalog.aclexplode(t.attacl) a
    WHERE n.nspname='dbx_shared' AND a.grantee=0) AS exposed`);
  if(publicAccess.rows.length!==1||publicAccess.rows[0].exposed!==false)throw Error('Public access');
  return true;
 }catch{throw Error('Shared account privileges unavailable');}
}
module.exports={checkCandidateRuntimePrivileges};
