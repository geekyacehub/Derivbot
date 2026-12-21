'use strict';
// Validation only: all values are synthetic, no network or real credentials.
const assert=require('node:assert/strict'),util=require('node:util');
const {readSharedAccountConfig}=require('../server/shared-account-config.cjs');
const tx=Buffer.alloc(32,1).toString('base64url'),auth=Buffer.alloc(32,2).toString('base64url');
const valid={SHARED_ORIGIN:'https://staging.example',SHARED_DATABASE_URL:'postgresql://demo:synthetic-password@db.example:5432/dbx',SHARED_GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',SHARED_GOOGLE_CLIENT_SECRET:'synthetic-secret',SHARED_DERIV_CLIENT_ID:'example-id',SHARED_DERIV_APP_ID:'shared-test-app',SHARED_TRANSACTION_KEY:tx,SHARED_TRANSACTION_KEY_ID:'tx-1',SHARED_AUTHORIZATION_KEY:auth,SHARED_AUTHORIZATION_KEY_ID:'auth-1'};
const config=readSharedAccountConfig(valid);
const missingAppId={...valid};delete missingAppId.SHARED_DERIV_APP_ID;assert.throws(()=>readSharedAccountConfig(missingAppId),/Invalid shared account configuration/);
assert.equal(config.origin,valid.SHARED_ORIGIN);assert.equal(config.derivClientId,valid.SHARED_DERIV_CLIENT_ID);assert.equal(config.derivAppId,valid.SHARED_DERIV_APP_ID);assert.equal(config.derivClientId===config.derivAppId,false);assert.equal(config.database.connectionString,valid.SHARED_DATABASE_URL);assert.equal(config.database.ssl.rejectUnauthorized,true);
assert.deepEqual(config.transactionKey,Buffer.alloc(32,1));assert.deepEqual(config.authorizationKey,Buffer.alloc(32,2));
for(const text of [JSON.stringify(config),util.inspect(config)])for(const secret of ['synthetic-password','synthetic-secret',tx,auth])assert.equal(text.includes(secret),false);
const bad=[
 {SHARED_ORIGIN:'http://staging.example'},{SHARED_ORIGIN:'https://staging.example/path'},{SHARED_ORIGIN:'https://user:pass@staging.example'},{SHARED_ORIGIN:'https://localhost'},
 {SHARED_DATABASE_URL:'postgresql://demo:password@db.example/dbx?sslmode=disable'},{SHARED_DATABASE_URL:'postgresql://demo:password@db.example/dbx?sslmode=require'},{SHARED_DATABASE_URL:'https://demo:password@db.example/dbx'},{SHARED_DATABASE_URL:'postgresql://demo@db.example/dbx'},{SHARED_DATABASE_URL:'postgresql://demo:password@db.example/'},
 {SHARED_GOOGLE_CLIENT_ID:'not-a-client'},{SHARED_GOOGLE_CLIENT_SECRET:''},{SHARED_GOOGLE_CLIENT_SECRET:'secret\n'}, {SHARED_DERIV_CLIENT_ID:'bad id'},{SHARED_DERIV_APP_ID:''},{SHARED_DERIV_APP_ID:'bad id'},
 {SHARED_TRANSACTION_KEY:'A'.repeat(42)},{SHARED_TRANSACTION_KEY:'A'.repeat(42)+'B'},{SHARED_AUTHORIZATION_KEY:tx},{SHARED_TRANSACTION_KEY_ID:'bad id'},{SHARED_AUTHORIZATION_KEY_ID:''}
];
for(const changes of bad)assert.throws(()=>readSharedAccountConfig({...valid,...changes}),e=>e.message==='Invalid shared account configuration');
assert.throws(()=>readSharedAccountConfig(null),/Invalid shared account configuration/);
console.log('Shared account configuration validation checks passed');
