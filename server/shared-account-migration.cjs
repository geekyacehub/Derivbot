'use strict';
// Candidate initial migration for a dedicated, pre-created dbx_shared schema.
// No CLI, environment loading, startup wiring, database creation or grants.
// Never apply to real data before independent review, backup/restore planning,
// role separation and an operational migration process. The manifest records
// migration text only: it does NOT detect altered tables, grants or DB restores.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const version='001-shared-accounts';
const sql=fs.readFileSync(path.join(__dirname,'migrations','001-shared-accounts.sql'),'utf8');
const checksum=crypto.createHash('sha256').update(sql,'utf8').digest('hex');
async function applyCandidateSharedAccountMigration({db}={}){
 if(typeof db?.connect!=='function')throw Error('Shared schema migration failed');
 let client,started=false;
 try{
  client=await db.connect();await client.query('BEGIN');started=true;
  await client.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1))',['dbx-shared-migration']);
  const namespace=await client.query("SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname='dbx_shared'");
  if(namespace.rows.length!==1)throw Error('Missing dedicated schema');
  const existing=await client.query("SELECT pg_catalog.to_regclass('dbx_shared.dbx_schema_manifest') AS name");
  // Fixed schema name; the migration does not accept arbitrary SQL identifiers.
  await client.query('SET LOCAL search_path TO dbx_shared, pg_catalog');
  if(existing.rows[0].name!==null){
   const recorded=await client.query('SELECT version,checksum FROM dbx_schema_manifest');
   if(recorded.rows.length!==1||recorded.rows[0].version!==version||recorded.rows[0].checksum!==checksum)throw Error('Migration manifest mismatch');
   await client.query('COMMIT');started=false;return {state:'already-initialized'};
  }
  const occupied=await client.query(`SELECT
   EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='dbx_shared')
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='dbx_shared')
   OR EXISTS(SELECT 1 FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='dbx_shared') AS occupied`);
  if(occupied.rows[0].occupied)throw Error('Schema is not empty');
  await client.query('CREATE TABLE dbx_schema_manifest (version text PRIMARY KEY, checksum text NOT NULL)');
  await client.query(sql);
  await client.query('INSERT INTO dbx_schema_manifest(version,checksum) VALUES ($1,$2)',[version,checksum]);
  await client.query('COMMIT');started=false;return {state:'initialized'};
 }catch{
  if(started)try{await client.query('ROLLBACK');}catch{}
  throw Error('Shared schema migration failed');
 }finally{if(client)try{client.release();}catch{}}

}
module.exports={applyCandidateSharedAccountMigration,candidateVersion:version,candidateChecksum:checksum};
