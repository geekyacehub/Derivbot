'use strict';
const assert=require('node:assert/strict');
const {checkCandidateRuntimePrivileges}=require('../server/shared-account-privileges.cjs');
const {privilegeRows}=require('./shared-privilege-fixture.cjs');
(async()=>{
 let mode='ok';const db={query:async sql=>{
  const data=privilegeRows(sql);if(!data)throw Error('unexpected query');
  if(mode==='schema'&&sql.includes('SELECT pg_catalog.has_schema_privilege'))data.rows[0].can_create=true;
  if(mode==='delete'&&sql.includes('pg_catalog.has_table_privilege'))data.rows.find(r=>r.relname==='deriv_authorization').can_delete=true;
  if(mode==='truncate'&&sql.includes('pg_catalog.has_table_privilege'))data.rows[0].can_truncate=true;
  if(mode==='update-identity'&&sql.includes('pg_catalog.has_column_privilege'))data.rows.find(r=>r.relname==='app_identity').can_update=true;
  if(mode==='references'&&sql.includes('pg_catalog.has_column_privilege'))data.rows[0].can_reference=true;
  if(mode==='missing-column'&&sql.includes('pg_catalog.has_column_privilege'))data.rows=data.rows.filter(r=>r.attname!=='expected_version');
  if(mode==='public'&&sql.includes(' AS exposed'))data.rows[0].exposed=true;
  return data;
 }};
 assert.equal(await checkCandidateRuntimePrivileges(db),true);
 for(mode of ['schema','delete','truncate','update-identity','references','missing-column','public'])await assert.rejects(()=>checkCandidateRuntimePrivileges(db),/Shared account privileges unavailable/);
 console.log('Candidate runtime privilege drift checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
