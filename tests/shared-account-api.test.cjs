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
 await assert.rejects(()=>createSharedAccountApi({...input,readOnlyTestStream:{mode:'production',connectUpstream:()=>{}}}),/Invalid shared account API/);
 await assert.rejects(()=>createSharedAccountApi({...input,readOnlyTestStream:{mode:'loopback-mock',connectUpstream:'not a connector'}}),/Invalid shared account API/);
 const issuer='https://accounts.google.com',metadata={issuer,authorization_endpoint:issuer+'/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',response_types_supported:['code'],code_challenge_methods_supported:['S256'],id_token_signing_alg_values_supported:['RS256']};
 const googleFetch=async()=>new Response(JSON.stringify(metadata),{status:200,headers:{'content-type':'application/json'}});
 const normal=await createSharedAccountApi({...input,googleFetch});assert.equal(normal.acceptUpgrade,undefined);assert.equal(normal.closeUpgrade,undefined);
 const testOnly=await createSharedAccountApi({...input,googleFetch,readOnlyTestStream:{mode:'loopback-mock',connectUpstream:()=>{throw Error('Unused test connector');}}});
 assert.equal(typeof testOnly.acceptUpgrade,'function');assert.equal(typeof testOnly.closeUpgrade,'function');await testOnly.closeUpgrade();
 console.log('Shared account API configuration checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
