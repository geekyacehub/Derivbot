'use strict';
// Configuration-boundary checks only; no network, database, identity, or trades.
const assert=require('node:assert/strict');
const {createGoogleIdentityApi}=require('../server/google-identity-api.cjs');
const origin='https://identity.example',db={query(){},connect(){}};
const base={origin,db,clientId:'123-test.apps.googleusercontent.com',clientSecret:'synthetic-secret',transactionKey:Buffer.alloc(32,1),transactionKeyId:'identity-test'};
for(const options of [
 {...base,origin:'http://identity.example'},
 {...base,origin:'https://identity.example/path'},
 {...base,origin:'https://user:pass@identity.example'},
 {...base,db:{query(){}}},
 {...base,transactionKey:Buffer.alloc(31)},
 {...base,fetchImpl:'not a function'}
])assert.throws(()=>createGoogleIdentityApi(options),/Invalid Google identity API configuration/);
(async()=>{
 let outbound=0;
 await assert.rejects(()=>createGoogleIdentityApi({...base,clientId:'not-a-google-client',fetchImpl:async()=>{outbound++;throw Error('synthetic-secret');}}),e=>e.message==='Google identity API initialization failed');
 assert.equal(outbound,0);
 await assert.rejects(()=>createGoogleIdentityApi({...base,fetchImpl:async()=>{outbound++;throw Error('synthetic-secret');}}),e=>e.message==='Google identity API initialization failed');
 assert.equal(outbound,1);
 console.log('Google identity-only API configuration checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
