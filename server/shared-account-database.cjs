'use strict';
// Candidate database pool for the unmounted shared-account backend. This does
// not create or migrate a database, schedule cleanup, manage secrets or start a
// listener. Never use real credentials until the complete system and hosting
// environment are independently reviewed. Injected Pool is a trusted test hook.
const {Pool}=require('pg');
const {readSharedAccountConfig}=require('./shared-account-config.cjs');
const {checkCandidateSharedAccountSchema}=require('./shared-account-schema-check.cjs');
async function openSharedAccountDatabase({env,PoolClass=Pool}={}){
 let pool,failed=false,closing;
 const close=()=>{
  failed=true;
  if(!closing)closing=Promise.resolve().then(()=>pool?.end()).catch(()=>{});
  return closing;
 };
 try{
  const {database}=readSharedAccountConfig(env);
  if(typeof PoolClass!=='function')throw Error('Invalid pool');
  // Fixed on every connection; pg_temp is explicit and last so temporary tables
  // do not take precedence over the intended schema's unqualified relations.
  pool=new PoolClass({...database,options:'-c search_path=pg_catalog,dbx_shared,pg_temp',max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,statement_timeout:10000});
  if(typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof pool?.end!=='function'||typeof pool?.on!=='function')throw Error('Invalid pool');
  // A disconnected idle connection must not cause an unhandled exception or be
  // ignored as healthy. Stop accepting new pool work and surface only status.
  pool.on('error',()=>{void close();});
  const result=await pool.query('SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid()');
  if(failed||result.rows.length!==1||result.rows[0].ssl!==true)throw Error('TLS unavailable');
  await checkCandidateSharedAccountSchema(pool,{requireRuntimeRole:true});
  if(failed)throw Error('Pool unavailable');
  return Object.freeze({pool,healthy:()=>!failed,close});
 }catch{
  await close();
  // Never propagate connection strings, passwords, certificates or raw errors.
  throw Error('Shared account database unavailable');
 }
}
module.exports={openSharedAccountDatabase};
