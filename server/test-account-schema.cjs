'use strict';
// Experimental, isolated-test schema initializer only. It intentionally has
// no CLI, environment loading, deployment wiring or production migration
// support. Never point it at real account data. A manifest verifies the input
// scripts, not the actual schema, privileges, backups or database integrity.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const SCHEMA=/^dbx_test_[0-9a-f]{16}$/;
const names=['user-identity.sql','device-session.sql','login-attempt.sql','oidc-transaction.sql','deriv-link-attempt.sql','deriv-authorization.sql'];
const scripts=names.map(name=>{const sql=fs.readFileSync(path.join(__dirname,'sql',name),'utf8');return {name,sql,checksum:crypto.createHash('sha256').update(sql,'utf8').digest('hex')};});
async function initializeTestAccountSchema({db,schema}={}){
 if(typeof db?.connect!=='function'||typeof schema!=='string'||!SCHEMA.test(schema))throw Error('Invalid isolated test schema');
 const client=await db.connect();let started=false;
 try{
  await client.query('BEGIN');started=true;
  // Serialize initializers for a schema, including the empty-schema check.
  await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1))',['dbx-test-schema:'+schema]);
  const namespace=await client.query('SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname=$1',[schema]);
  if(namespace.rows.length!==1)throw Error('Test schema must already exist');
  const existing=await client.query('SELECT pg_catalog.to_regclass($1) AS name',[schema+'.test_schema_manifest']);
  // schema has a strict fixed format; only this value is interpolated.
  await client.query(`SET LOCAL search_path TO "${schema}", pg_catalog`);
  if(existing.rows[0].name!==null){
   const recorded=await client.query('SELECT name,checksum FROM test_schema_manifest ORDER BY name COLLATE "C"');
   const expected=scripts.map(({name,checksum})=>({name,checksum})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
   if(recorded.rows.length!==expected.length||recorded.rows.some((r,i)=>r.name!==expected[i].name||r.checksum!==expected[i].checksum))throw Error('Test schema manifest mismatch');
   await client.query('COMMIT');started=false;return {state:'already-initialized'};
  }
  const occupied=await client.query(`SELECT
   EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1)
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=$1) AS occupied`,[schema]);
  if(occupied.rows[0].occupied)throw Error('Test schema is not empty');
  await client.query('CREATE TABLE test_schema_manifest (name text PRIMARY KEY, checksum text NOT NULL)');
  for(const script of scripts){await client.query(script.sql);await client.query('INSERT INTO test_schema_manifest (name,checksum) VALUES ($1,$2)',[script.name,script.checksum]);}
  await client.query('COMMIT');started=false;return {state:'initialized'};
 }catch(error){if(started)try{await client.query('ROLLBACK');}catch{}throw error;}
 finally{client.release();}
}
module.exports={initializeTestAccountSchema};
