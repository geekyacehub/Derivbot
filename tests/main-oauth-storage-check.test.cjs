'use strict';
const assert=require('node:assert/strict');
const {checkMainOAuthStorage}=require('../server/main-oauth-storage-check.cjs');
const {FakeMainOAuthPool}=require('./support/fake-main-oauth-db.cjs');
async function fakeFor(mode='ok'){
 const pool=new FakeMainOAuthPool(),query=pool.query.bind(pool);
 pool.query=async(sql,args)=>{
  if(mode==='query-error'&&sql.includes('format_type'))throw Error('synthetic credential text');
  const result=await query(sql,args);
  if(mode==='bad-role'&&sql.includes('FROM pg_catalog.pg_roles r'))result.rows[0].rolname='admin';
  if(mode==='unsafe-role'&&sql.includes('FROM pg_catalog.pg_roles r'))result.rows[0].safe=false;
  if(mode==='session-user'&&sql.includes('r.rolname=session_user'))result.rows=[];
  if(mode==='missing-table'&&sql.includes('SELECT c.relname,c.relkind'))result.rows.pop();
  if(mode==='schema-create'&&sql.includes("has_schema_privilege(current_user,'main_oauth'"))result.rows[0].can_create=true;
  if(mode==='extra-table-privilege'&&sql.includes('has_table_privilege(current_user,c.oid'))result.rows[0].can_truncate=true;
  if(mode==='missing-table-privilege'&&sql.includes('has_table_privilege(current_user,c.oid'))result.rows[0].can_delete=false;
  if(mode==='wrong-column-type'&&sql.includes('format_type(a.atttypid'))result.rows[0].data_type='text';
  if(mode==='nullable-required-column'&&sql.includes('format_type(a.atttypid'))result.rows[0].attnotnull=false;
  if(mode==='missing-constraint'&&sql.includes('co.conname'))result.rows.pop();
  if(mode==='unvalidated-constraint'&&sql.includes('co.conname'))result.rows[0].convalidated=false;
  if(mode==='not-null-constraints'&&sql.includes('co.conname')){
   result.rows.push({relname:'oauth_pending',conname:'oauth_pending_handle_hash_not_null',contype:'n',convalidated:true});
   if(sql.includes("co.contype <> 'n'"))result.rows=result.rows.filter(row=>row.contype!=='n');
  }
  if(mode==='missing-trading-index'&&sql.includes('pg_get_indexdef'))result.rows.pop();
  if(mode==='invalid-order-lock'&&sql.includes('pg_get_indexdef'))result.rows.find(row=>row.relname==='deriv_order_one_blocking_per_account').indisvalid=false;
  if(mode==='public-access'&&sql.includes('AS exposed'))result.rows[0].exposed=true;
  return result;
 };
 return pool;
}
(async()=>{
 assert.equal(await checkMainOAuthStorage(await fakeFor()),true);
 assert.equal(await checkMainOAuthStorage(await fakeFor('not-null-constraints')),true,'PostgreSQL NOT NULL catalog entries are already covered by column checks');
 const indexPool=await fakeFor(),indexQuery=indexPool.query.bind(indexPool);
 let tradedIndexSql='';
 indexPool.query=async(sql,args)=>{ if(String(sql).includes('pg_get_indexdef'))tradedIndexSql=String(sql); return indexQuery(sql,args); };
 assert.equal(await checkMainOAuthStorage(indexPool),true);
 assert.match(tradedIndexSql,/AND NOT ix\.indisprimary/,'the primary-key index is excluded from the expected trading index set');
 const stages={
  'bad-role':'RUNTIME_ROLE','unsafe-role':'RUNTIME_ROLE','session-user':'RUNTIME_ROLE',
  'missing-table':'TABLES','schema-create':'SCHEMA_PRIVILEGES',
  'extra-table-privilege':'TABLE_PRIVILEGES','missing-table-privilege':'TABLE_PRIVILEGES',
  'wrong-column-type':'COLUMNS','nullable-required-column':'COLUMNS','query-error':'COLUMNS',
  'missing-constraint':'CONSTRAINTS','unvalidated-constraint':'CONSTRAINTS','missing-trading-index':'TRADING_INDEXES','invalid-order-lock':'TRADING_INDEXES','public-access':'PUBLIC_ACCESS'
 };
 for(const [mode,stage] of Object.entries(stages)){
  const db=await fakeFor(mode);
  await assert.rejects(()=>checkMainOAuthStorage(db),error=>error.message==='Main OAuth schema or runtime privileges unavailable'&&error.code===`MAIN_OAUTH_STORAGE_SCHEMA_${stage}`,mode);
 }
 await assert.rejects(()=>checkMainOAuthStorage({query:async()=>{throw Error('secret');}}),error=>error.message==='Main OAuth schema or runtime privileges unavailable'&&error.code==='MAIN_OAUTH_STORAGE_SCHEMA_RUNTIME_ROLE');
 console.log('Main OAuth schema, TLS-runtime-role, and privilege guard checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
