'use strict';
const assert=require('node:assert/strict');
const {candidateVersion,candidateChecksum}=require('../server/shared-account-migration.cjs');
const {checkCandidateSharedAccountSchema}=require('../server/shared-account-schema-check.cjs');
const {privilegeRows}=require('./shared-privilege-fixture.cjs');
(async()=>{
 let mode='ok';const db={query:async(sql,args)=>{
  if(sql.includes('FROM pg_catalog.pg_roles r'))return {rows:[{rolname:mode==='wrong-role'?'admin':'dbx_shared_runtime',safe:mode!=='unsafe-role'}]};
  const privileges=privilegeRows(sql);if(privileges)return privileges;
  if(sql.includes('pg_class')){
   const rows=args[0].map(relname=>({relname,relkind:'r'}));
   if(mode==='missing')rows.pop();if(mode==='wrong-kind')rows[0].relkind='v';if(mode==='duplicate')rows[0].relname=rows[1].relname;
   return {rows};
  }
  if(mode==='error')throw Error('synthetic sensitive detail');
  return {rows:[{version:candidateVersion,checksum:mode==='checksum'?'wrong':candidateChecksum}]};
 }};
 assert.equal(await checkCandidateSharedAccountSchema(db),true);
 for(mode of ['missing','wrong-kind','duplicate','checksum','error'])await assert.rejects(()=>checkCandidateSharedAccountSchema(db),e=>e.message==='Shared account schema unavailable');
 mode='ok';assert.equal(await checkCandidateSharedAccountSchema(db,{requireRuntimeRole:true}),true);
 for(mode of ['wrong-role','unsafe-role'])await assert.rejects(()=>checkCandidateSharedAccountSchema(db,{requireRuntimeRole:true}),/Shared account schema unavailable/);
 console.log('Candidate shared account schema readiness checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
