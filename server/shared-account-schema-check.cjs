'use strict';
// Read-only startup check for the candidate shared backend. It does not create
// or modify tables, verify all columns/constraints/grants, protect against schema
// changes after the check, verify database restores, or replace independent review.
// Never treat a matching manifest as proof that the database is production-safe.
const {candidateVersion,candidateChecksum}=require('./shared-account-migration.cjs');
const tables=['app_identity','app_device_session','app_login_attempt','app_oidc_transaction','deriv_link_attempt','deriv_authorization','dbx_schema_manifest'];
async function checkCandidateSharedAccountSchema(db){
 try{
  if(typeof db?.query!=='function')throw Error('Invalid database');
  const found=await db.query(`SELECT c.relname,c.relkind FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='dbx_shared' AND c.relname=ANY($1::text[])`,[tables]);
  if(found.rows.length!==tables.length||new Set(found.rows.map(r=>r.relname)).size!==tables.length||found.rows.some(r=>!tables.includes(r.relname)||r.relkind!=='r'))throw Error('Missing table');
  const result=await db.query('SELECT version,checksum FROM dbx_shared.dbx_schema_manifest');
  if(result.rows.length!==1||result.rows[0].version!==candidateVersion||result.rows[0].checksum!==candidateChecksum)throw Error('Manifest mismatch');
  return true;
 }catch{throw Error('Shared account schema unavailable');}
}
module.exports={checkCandidateSharedAccountSchema};
