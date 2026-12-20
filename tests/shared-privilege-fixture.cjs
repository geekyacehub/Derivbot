'use strict';
// Synthetic catalog results; never used by application code.
const updates={app_identity:[],app_device_session:['expires_at'],app_login_attempt:['status','issued_session_digest'],app_oidc_transaction:[],deriv_link_attempt:['expected_version'],deriv_authorization:['version','state','key_id','expires_ms','nonce','ciphertext','auth_tag'],dbx_schema_manifest:[]};
function privilegeRows(sql){
 if(sql.includes('SELECT pg_catalog.has_schema_privilege'))return {rows:[{can_use:true,can_create:false}]};
 if(sql.includes('pg_catalog.has_table_privilege'))return {rows:Object.keys(updates).map(relname=>({relname,can_select:true,can_insert:relname!=='dbx_schema_manifest',can_update:false,can_delete:['app_device_session','app_oidc_transaction'].includes(relname),can_truncate:false,can_reference:false,can_trigger:false}))};
 if(sql.includes('pg_catalog.has_column_privilege'))return {rows:Object.entries(updates).flatMap(([relname,cols])=>[{relname,attname:'synthetic_unprivileged',can_update:false,can_reference:false},...cols.map(attname=>({relname,attname,can_update:true,can_reference:false}))])};
 if(sql.includes(' AS exposed'))return {rows:[{exposed:false}]};
 return null;
}
module.exports={privilegeRows};
