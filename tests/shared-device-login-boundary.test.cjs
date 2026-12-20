'use strict';
// Isolated routing tests only; no live Google, credentials or trading.
const assert=require('node:assert/strict');
const {createSharedDeviceLoginRoutes}=require('../server/shared-device-login-routes.cjs');
(async()=>{
 const origin='https://app.example',handle='a'.repeat(43);let target='https://accounts.google.com/o/oauth2/v2/auth?state=mock',cancelled=[];
 const login={begin:async()=>({handle,authorizationUrl:target}),complete:async()=>({ok:false}),cancelForLogout:async h=>{cancelled.push(h);return true;}};
 const sessions={lookup:async()=>null,revoke:async()=>false};
 async function call(handler){const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};const req={url:'/login/start',method:'POST',headers:{host:'app.example',origin}};assert.equal(await handler(req,res),true);return res;}
 const routes=createSharedDeviceLoginRoutes({origin,login,sessions});
 const valid=await call(routes);assert.equal(valid.status,303);assert.equal(valid.headers.Location,target);assert.match(valid.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
 for(const bad of [
  'https://evil.example/o/oauth2/v2/auth',
  'https://accounts.google.com.evil.example/o/oauth2/v2/auth',
  'http://accounts.google.com/o/oauth2/v2/auth',
  'https://accounts.google.com:444/o/oauth2/v2/auth',
  'https://name:secret@accounts.google.com/o/oauth2/v2/auth',
  'https://accounts.google.com/other/path',
  'https://accounts.google.com/o/oauth2/v2/auth#fragment',
  'not a url'
 ]){
  target=bad;const before=cancelled.length,response=await call(routes);assert.equal(response.status,503,bad);assert.equal(response.headers.Location,undefined);assert.equal(cancelled.length,before+1);assert.equal(cancelled.at(-1),handle);assert.doesNotMatch(response.body,/secret|evil/);
 }
 for(const testOrigin of ['http://127.0.0.2:5000','https://evil.example','https://127.0.0.1:5000','https://127.0.0.2:5000/path'])assert.throws(()=>createSharedDeviceLoginRoutes({origin,login,sessions,localTestProviderOrigin:testOrigin}),/Invalid test provider/);
 const testRoutes=createSharedDeviceLoginRoutes({origin,login,sessions,localTestProviderOrigin:'https://127.0.0.2:5000'});
 target='https://127.0.0.2:5000/mock-provider?state=mock';assert.equal((await call(testRoutes)).status,303);
 target='https://accounts.google.com/o/oauth2/v2/auth';assert.equal((await call(testRoutes)).status,503);
 target='https://127.0.0.2:5000/another-path';assert.equal((await call(testRoutes)).status,503);
 console.log('Shared Google sign-in redirect boundary checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
