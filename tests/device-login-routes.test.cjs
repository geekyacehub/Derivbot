'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createDeviceLoginRoutes}=require('../server/device-login-routes.cjs');
const origin='https://app.example', P='__Host-dbx_login',S='__Host-dbx_session';
const token=()=>crypto.randomBytes(32).toString('base64url');
function response(){return {writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};}
function cookie(value){return value.split(';')[0];}
(async()=>{
 const pending=new Set(),sessions=new Map(),user='00000000-0000-4000-8000-000000000001';let hold;
 const login={begin:async()=>{const handle=token();pending.add(handle);return {handle,authorizationUrl:'https://id.example/authorize'};},cancel:h=>pending.delete(h),complete:async({handle})=>{if(!pending.delete(handle))return {ok:false};if(hold)await hold;return {ok:true,userId:user};}};
 const store={issue:async u=>{const t=token();sessions.set(t,u);return {token:t,maxAge:28800};},lookup:async t=>sessions.has(t)?{user_id:sessions.get(t),expires_at:'test'}:null,revoke:async t=>sessions.delete(t)};
 const handler=createDeviceLoginRoutes({origin,login,sessions:store});
 async function call(path,method='GET',extra={}){const res=response(),req={url:path,method,headers:{host:'app.example',...extra}};assert.equal(await handler(req,res),true);return res;}
 assert.equal((await call('/login/start','POST',{origin:'https://evil.example'})).status,403);
 assert.equal((await call('/login/start','GET',{origin,'sec-fetch-site':'none'})).status,403);
 assert.equal((await call('/login/logout','GET',{origin,'sec-fetch-site':'none'})).status,403);
 assert.equal((await call('/login/start','POST',{origin,'content-length':'3'})).status,403);
 assert.equal((await call('/login/start','POST',{origin,host:'evil.example'})).status,403);
 const start=await call('/login/start','POST',{origin});assert.equal(start.status,303);assert.match(start.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
 const pcPending=cookie(start.headers['Set-Cookie']);assert.match(pcPending,new RegExp('^'+P+'='));
 const pc=await call('/login/callback?code=test&state=test','GET',{cookie:pcPending});assert.equal(pc.status,303);assert.equal(pc.headers.Location,'/login/result?status=complete');
 const pcSession=cookie(pc.headers['Set-Cookie'][1]);assert.match(pcSession,new RegExp('^'+S+'='));
 assert.deepEqual(JSON.parse((await call('/login/session','GET',{cookie:pcSession})).body),{authenticated:true,expiresAt:'test'});
 const start2=await call('/login/start','POST',{origin});const phone=await call('/login/callback?code=test&state=test','GET',{cookie:cookie(start2.headers['Set-Cookie'])});const phoneSession=cookie(phone.headers['Set-Cookie'][1]);assert.notEqual(pcSession,phoneSession);
 assert.equal((await call('/login/logout','POST',{origin,cookie:pcSession})).status,200);
 assert.equal(JSON.parse((await call('/login/session','GET',{cookie:pcSession})).body).authenticated,false);
 assert.equal(JSON.parse((await call('/login/session','GET',{cookie:phoneSession})).body).authenticated,true);
 assert.equal((await call('/login/session','GET',{origin:'https://evil.example',cookie:phoneSession})).status,403);
 assert.equal(JSON.parse((await call('/login/session','GET',{cookie:phoneSession+'; '+phoneSession})).body).authenticated,false);
 assert.equal((await call('/login/callback?code=test&state=test','GET',{cookie:pcPending})).headers.Location,'/login/result?status=failed');
 // Logout while callback is in flight invalidates the pending transaction.
 let unblock;hold=new Promise(r=>{unblock=r});const start3=await call('/login/start','POST',{origin});const c=cookie(start3.headers['Set-Cookie']);
 const waiting=call('/login/callback?code=test&state=test','GET',{cookie:c});
 await call('/login/logout','POST',{origin,cookie:c});unblock();
 assert.equal((await waiting).headers.Location,'/login/result?status=failed');assert.equal(sessions.size,1);
 console.log('Unmounted device login HTTP handler checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
