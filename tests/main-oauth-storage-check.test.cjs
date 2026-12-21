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
  if(mode==='public-access'&&sql.includes('AS exposed'))result.rows[0].exposed=true;
  return result;
 };
 return pool;
}
(async()=>{
 assert.equal(await checkMainOAuthStorage(await fakeFor()),true);
 for(const mode of ['bad-role','unsafe-role','session-user','missing-table','schema-create','extra-table-privilege','missing-table-privilege','wrong-column-type','nullable-required-column','missing-constraint','unvalidated-constraint','public-access','query-error']){
  const db=await fakeFor(mode);
  await assert.rejects(()=>checkMainOAuthStorage(db),error=>error.message==='Main OAuth schema or runtime privileges unavailable',mode);
 }
 await assert.rejects(()=>checkMainOAuthStorage({query:async()=>{throw Error('secret');}}),error=>error.message==='Main OAuth schema or runtime privileges unavailable');
 console.log('Main OAuth schema, TLS-runtime-role, and privilege guard checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
