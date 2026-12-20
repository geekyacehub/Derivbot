'use strict';
// Candidate database pool for the unmounted shared-account backend. This does
// not create or migrate a database, schedule cleanup, manage secrets or start a
// listener. Never use real credentials until the complete system and hosting
// environment are independently reviewed. Injected Pool is a trusted test hook.
const {Pool}=require('pg');
const {performance}=require('node:perf_hooks');
const {readSharedAccountConfig}=require('./shared-account-config.cjs');
const {checkCandidateSharedAccountSchema}=require('./shared-account-schema-check.cjs');
async function openSharedAccountDatabase({env,PoolClass=Pool,probeTimeoutMs=3000,now=()=>performance.now()}={}){
 let pool,failed=false,closing,probeFlight=null,lastProbeAt=-Infinity,lastProbeResult=false;
 const close=()=>{
  failed=true;
  if(!closing)closing=Promise.resolve().then(()=>pool?.end()).catch(()=>{});
  return closing;
 };
 try{
  const {database}=readSharedAccountConfig(env);
  if(typeof PoolClass!=='function'||!Number.isInteger(probeTimeoutMs)||probeTimeoutMs<10||probeTimeoutMs>10000||typeof now!=='function')throw Error('Invalid pool');
  // Fixed on every connection; pg_temp is explicit and last so temporary tables
  // do not take precedence over the intended schema's unqualified relations.
  pool=new PoolClass({...database,options:'-c search_path=pg_catalog,dbx_shared,pg_temp',max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,statement_timeout:10000,query_timeout:5000});
  if(typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof pool?.end!=='function'||typeof pool?.on!=='function')throw Error('Invalid pool');
  // A disconnected idle connection must not cause an unhandled exception or be
  // ignored as healthy. Stop accepting new pool work and surface only status.
  pool.on('error',()=>{void close();});
  const result=await pool.query('SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid()');
  if(failed||result.rows.length!==1||result.rows[0].ssl!==true)throw Error('TLS unavailable');
  await checkCandidateSharedAccountSchema(pool,{requireRuntimeRole:true});
  if(failed)throw Error('Pool unavailable');
  function probe(){
   if(failed)return Promise.resolve(false);
   let t;try{t=now();}catch{return Promise.resolve(false);}
   if(!Number.isFinite(t)||t<0)return Promise.resolve(false);
   if(probeFlight)return probeFlight;
   if(t>=lastProbeAt&&t-lastProbeAt<1000)return Promise.resolve(lastProbeResult);
   // Collapse concurrent probes; a short cache prevents health traffic from
   // flooding the DB. If the deadline wins, keep the failed flight until the
   // underlying query settles, so a stuck driver cannot accumulate queries.
   const query=Promise.resolve().then(()=>pool.query('SELECT 1 AS ready')).then(r=>!failed&&r.rows.length===1&&r.rows[0].ready===1).catch(()=>false);
   let timer;
   const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(false),probeTimeoutMs);});
   const result=Promise.race([query,timeout]).then(ok=>{
    let at;try{at=now();}catch{at=NaN;}
    if(Number.isFinite(at)&&at>=0){lastProbeAt=at;lastProbeResult=ok===true&&!failed;}
    return ok===true&&!failed;
   }).finally(()=>clearTimeout(timer));
   probeFlight=result;
   void query.finally(()=>{if(probeFlight===result)probeFlight=null;});
   return result;
  }
  return Object.freeze({pool,healthy:()=>!failed,probe,close});
 }catch{
  await close();
  // Never propagate connection strings, passwords, certificates or raw errors.
  throw Error('Shared account database unavailable');
 }
}
module.exports={openSharedAccountDatabase};
