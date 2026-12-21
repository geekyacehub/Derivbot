'use strict';

// Read-only startup guard for the main OAuth store. The database migration must
// be applied by an administrator; the OAuth runtime must use its dedicated,
// non-owner role and only the required table-level DML permissions.
const tables=['oauth_pending','oauth_session'];
const columns={
 oauth_pending:{handle_hash:['bytea',true],state_hash:['bytea',true],status:['text',true],key_id:['text',true],created_ms:['bigint',true],expires_ms:['bigint',true],nonce:['bytea',false],ciphertext:['bytea',false],auth_tag:['bytea',false]},
 oauth_session:{session_hash:['bytea',true],key_id:['text',true],created_ms:['bigint',true],expires_ms:['bigint',true],nonce:['bytea',true],ciphertext:['bytea',true],auth_tag:['bytea',true]}
};
const constraints={
 oauth_pending:{oauth_pending_pkey:'p',oauth_pending_handle_hash_length:'c',oauth_pending_state_hash_length:'c',oauth_pending_status_valid:'c',oauth_pending_key_id_valid:'c',oauth_pending_created_valid:'c',oauth_pending_expiry_valid:'c',oauth_pending_payload_valid:'c'},
 oauth_session:{oauth_session_pkey:'p',oauth_session_hash_length:'c',oauth_session_key_id_valid:'c',oauth_session_created_valid:'c',oauth_session_expiry_valid:'c',oauth_session_nonce_length:'c',oauth_session_ciphertext_length:'c',oauth_session_auth_tag_length:'c'}
};
async function checkMainOAuthStorage(db){
 let failureStage='RUNTIME_ROLE';
 try{
  if(typeof db?.query!=='function')throw Error('Invalid database');
  const role=await db.query(`SELECT r.rolname,
   r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
   AND NOT pg_catalog.pg_has_role(r.oid,(SELECT datdba FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()),'MEMBER')
   AND NOT pg_catalog.has_database_privilege(r.oid,pg_catalog.current_database(),'CREATE')
   AND NOT pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE')
   AND NOT pg_catalog.pg_has_role(r.oid,n.nspowner,'MEMBER')
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace=n.oid AND pg_catalog.pg_has_role(r.oid,c.relowner,'MEMBER')) AS safe
   FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_namespace n
   WHERE r.rolname=current_user AND r.rolname=session_user AND n.nspname='main_oauth'`);
  if(role.rows.length!==1||role.rows[0].rolname!=='derivbot_main_oauth_runtime'||role.rows[0].safe!==true)throw Error('Invalid runtime role');

  failureStage='TABLES';
  const found=await db.query(`SELECT c.relname,c.relkind FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='main_oauth' AND c.relname=ANY($1::text[])`,[tables]);
  if(found.rows.length!==tables.length||new Set(found.rows.map(r=>r.relname)).size!==tables.length||found.rows.some(r=>!tables.includes(r.relname)||r.relkind!=='r'))throw Error('Missing table');

  failureStage='SCHEMA_PRIVILEGES';
  const schema=await db.query("SELECT pg_catalog.has_schema_privilege(current_user,'main_oauth','USAGE') AS can_use,pg_catalog.has_schema_privilege(current_user,'main_oauth','CREATE') AS can_create");
  if(schema.rows.length!==1||schema.rows[0].can_use!==true||schema.rows[0].can_create!==false)throw Error('Schema privileges');
  failureStage='TABLE_PRIVILEGES';
  const relations=await db.query(`SELECT c.relname,
   pg_catalog.has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
   pg_catalog.has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
   pg_catalog.has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,
   pg_catalog.has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
   pg_catalog.has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,
   pg_catalog.has_table_privilege(current_user,c.oid,'REFERENCES') AS can_reference,
   pg_catalog.has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger
   FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='main_oauth' AND c.relname=ANY($1::text[]) AND c.relkind='r'`,[tables]);
  if(relations.rows.length!==tables.length||new Set(relations.rows.map(r=>r.relname)).size!==tables.length)throw Error('Missing relation');
  for(const row of relations.rows){
   if(!tables.includes(row.relname)||row.can_select!==true||row.can_insert!==true||row.can_update!==true||row.can_delete!==true||row.can_truncate!==false||row.can_reference!==false||row.can_trigger!==false)throw Error('Relation privileges');
  }

  failureStage='COLUMNS';
  const actualColumns=await db.query(`SELECT c.relname,a.attname,pg_catalog.format_type(a.atttypid,a.atttypmod) AS data_type,a.attnotnull
   FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='main_oauth' AND c.relname=ANY($1::text[]) AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped`,[tables]);
  const expectedColumnCount=Object.values(columns).reduce((sum,table)=>sum+Object.keys(table).length,0),seenColumns=new Set();
  if(actualColumns.rows.length!==expectedColumnCount)throw Error('Column mismatch');
  for(const row of actualColumns.rows){
   const expected=columns[row.relname]?.[row.attname],name=`${row.relname}.${row.attname}`;
   if(!expected||seenColumns.has(name)||row.data_type!==expected[0]||row.attnotnull!==expected[1])throw Error('Column mismatch');
   seenColumns.add(name);
  }

  failureStage='CONSTRAINTS';
  // Newer PostgreSQL versions may expose NOT NULL declarations in pg_constraint;
  // those are already checked through pg_attribute.attnotnull above.
  const actualConstraints=await db.query(`SELECT c.relname,co.conname,co.contype,co.convalidated
   FROM pg_catalog.pg_constraint co JOIN pg_catalog.pg_class c ON c.oid=co.conrelid
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='main_oauth' AND c.relname=ANY($1::text[]) AND co.contype <> 'n'`,[tables]);
  const expectedConstraintCount=Object.values(constraints).reduce((sum,table)=>sum+Object.keys(table).length,0),seenConstraints=new Set();
  if(actualConstraints.rows.length!==expectedConstraintCount)throw Error('Constraint mismatch');
  for(const row of actualConstraints.rows){
   const expected=constraints[row.relname]?.[row.conname],name=`${row.relname}.${row.conname}`;
   if(!expected||seenConstraints.has(name)||row.contype!==expected||row.convalidated!==true)throw Error('Constraint mismatch');
   seenConstraints.add(name);
  }

  failureStage='PUBLIC_ACCESS';
  const publicAccess=await db.query(`SELECT
   EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n,LATERAL pg_catalog.aclexplode(COALESCE(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) a
    WHERE n.nspname='main_oauth' AND a.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace,
    LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE n.nspname='main_oauth' AND c.relkind IN ('r','p','v','m','f','S') AND a.grantee=0)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid=t.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace,LATERAL pg_catalog.aclexplode(t.attacl) a
    WHERE n.nspname='main_oauth' AND a.grantee=0) AS exposed`);
  if(publicAccess.rows.length!==1||publicAccess.rows[0].exposed!==false)throw Error('Public access');
  return true;
 }catch{
  const error=Error('Main OAuth schema or runtime privileges unavailable');
  error.code=`MAIN_OAUTH_STORAGE_SCHEMA_${failureStage}`;
  throw error;
 }
}
module.exports={checkMainOAuthStorage};
