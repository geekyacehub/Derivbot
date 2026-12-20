'use strict';
const assert=require('node:assert/strict');
const {initializeTestAccountSchema}=require('../server/test-account-schema.cjs');
(async()=>{
 let called=false;const db={connect:async()=>{called=true;throw Error('should not connect');}};
 for(const schema of ['public','dbx_test_000000000000000g','dbx_test_0000000000000000; DROP SCHEMA public','DBX_TEST_0000000000000000','dbx_test_0000',null])await assert.rejects(initializeTestAccountSchema({db,schema}),/Invalid isolated test schema/);
 assert.equal(called,false);await assert.rejects(initializeTestAccountSchema({schema:'dbx_test_0000000000000000'}),/Invalid isolated test schema/);
 console.log('Test schema initialization guards passed');
})().catch(e=>{console.error(e);process.exitCode=1});
