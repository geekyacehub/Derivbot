'use strict';
const assert=require('node:assert/strict');
const {createSharedAccountApi}=require('../server/shared-account-api.cjs');
(async()=>{
 const key=Buffer.alloc(32,1),input={origin:'https://app.example',db:{query(){},connect(){}},transactionKey:key,transactionKeyId:'tx',authorizationKey:Buffer.alloc(32,2),authorizationKeyId:'auth',googleClientId:'123-test.apps.googleusercontent.com',googleClientSecret:'fake',derivClientId:'fake',googleFetch:()=>{throw Error('Must not contact network');}};
 await assert.rejects(()=>createSharedAccountApi({...input,origin:'http://app.example'}),/Invalid shared account API/);
 await assert.rejects(()=>createSharedAccountApi({...input,authorizationKey:key}),/Invalid shared account API/);
 await assert.rejects(()=>createSharedAccountApi({...input,transactionKey:Buffer.alloc(31)}),/Invalid shared account API/);
 await assert.rejects(()=>createSharedAccountApi({...input,authorizationKeyId:'bad id'}),/Invalid authorization store/);
 await assert.rejects(()=>createSharedAccountApi({...input,derivClientId:'not valid'}),/Invalid shared Deriv/);
 console.log('Shared account API configuration checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
