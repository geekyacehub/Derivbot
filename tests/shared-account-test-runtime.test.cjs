'use strict';
const assert=require('node:assert/strict');
const {createSharedAccountTestRuntime}=require('../server/shared-account-test-runtime.cjs');
const metadata={issuer:'https://accounts.google.com',authorization_endpoint:'https://accounts.google.com/o/oauth2/v2/auth',token_endpoint:'https://oauth2.googleapis.com/token',jwks_uri:'https://www.googleapis.com/oauth2/v3/certs',supportsPKCE:v=>v==='S256'};
const input={origin:'https://127.0.0.1:1234',providerOrigin:'https://127.0.0.2:1235',db:{query(){},connect(){}},transactionKey:Buffer.alloc(32),authorizationKey:Buffer.alloc(32),derivClientId:'fake-client',derivAppId:'shared-test-app',config:{serverMetadata:()=>metadata},brokerFetch:()=>{},accountFetch:()=>{}};
assert.throws(()=>createSharedAccountTestRuntime({...input,providerOrigin:'https://example.com'}),/Invalid test/);
assert.throws(()=>createSharedAccountTestRuntime({...input,transactionKey:Buffer.alloc(31)}),/Invalid test/);
assert.throws(()=>createSharedAccountTestRuntime({...input,brokerFetch:undefined}),/Invalid test/);
assert.throws(()=>createSharedAccountTestRuntime({...input,derivAppId:undefined}),/Invalid test runtime/);
for(const field of ['issuer','authorization_endpoint','token_endpoint','jwks_uri']){
 const bad={...metadata,[field]:'https://evil.example/'};
 assert.throws(()=>createSharedAccountTestRuntime({...input,config:{serverMetadata:()=>bad}}),/Invalid simulated provider/);
}
console.log('Isolated shared-account runtime configuration checks passed');
