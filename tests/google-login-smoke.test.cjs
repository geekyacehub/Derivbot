'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {createGoogleLoginSmokeServer}=require('../server/google-login-smoke.cjs');
const {readConfig}=require('../server/google-login-smoke-entry.cjs');
const origin='https://smoke.example';
const env={ENABLE_GOOGLE_LOGIN_SMOKE:'1',SHARED_ORIGIN:origin,SHARED_GOOGLE_CLIENT_ID:'123-test.apps.googleusercontent.com',SHARED_GOOGLE_CLIENT_SECRET:'synthetic-secret',PORT:'3000',SHARED_BIND_ADDRESS:'0.0.0.0'};
assert.deepEqual(readConfig(env),{origin,clientId:env.SHARED_GOOGLE_CLIENT_ID,clientSecret:env.SHARED_GOOGLE_CLIENT_SECRET,port:3000,host:'0.0.0.0'});
for(const bad of [undefined,{...env,ENABLE_GOOGLE_LOGIN_SMOKE:'0'},{...env,SHARED_ORIGIN:'http://smoke.example'},{...env,SHARED_ORIGIN:'https://smoke.example/path'},{...env,SHARED_GOOGLE_CLIENT_ID:'bad'},{...env,SHARED_GOOGLE_CLIENT_SECRET:'has space'},{...env,PORT:'0'},{...env,SHARED_BIND_ADDRESS:'192.0.2.1'}])assert.throws(()=>readConfig(bad),/Invalid Google smoke configuration/);
(async()=>{
 let begins=0,completes=0,cancels=0;
 const login={
  begin:async()=>{begins++;return {handle:'A'.repeat(43),authorizationUrl:'https://accounts.google.com/o/oauth2/v2/auth?client_id=mock'};},
  complete:async({handle,callbackUrl})=>{completes++;assert.equal(handle,'A'.repeat(43));assert.equal(new URL(callbackUrl).pathname,'/login/callback');return {ok:true,userId:'google-login-smoke'};},
  cancel:handle=>{if(handle)cancels++;}
 };
 const server=createGoogleLoginSmokeServer({origin,login});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address();
 const request=(path,{method='GET',headers={}}={})=>new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port:address.port,path,method,headers:{host:'smoke.example',...headers}},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{
    const body=Buffer.concat(chunks).toString('utf8'),setCookie=res.headers['set-cookie'];
    resolve({status:res.statusCode,headers:{get:name=>{const value=res.headers[name.toLowerCase()];return Array.isArray(value)?value.join(', '):value;}},text:async()=>body,json:async()=>JSON.parse(body),setCookies:Array.isArray(setCookie)?setCookie:[]});
   });
  });req.on('error',reject);req.end();
 });
 try{
  const home=await request('/');assert.equal(home.status,200);const homeText=await home.text();assert.match(homeText,/Temporary test only/);assert.match(homeText,/<a href="\/login\/start">Continue with Google<\/a>/);assert.match(home.headers.get('content-security-policy'),/form-action 'self'/);assert.equal(home.headers.get('cache-control'),'no-store');
  const health=await request('/health');assert.equal(health.status,200);assert.equal(await health.text(),'ok');
  const wrongHost=await request('/',{headers:{host:'evil.example'}});assert.equal(wrongHost.status,403);
  const wrongOrigin=await request('/login/start',{method:'POST',headers:{origin:'https://evil.example'}});assert.equal(wrongOrigin.status,403);assert.equal(begins,0);
  const queryStart=await request('/login/start?unexpected=1');assert.equal(queryStart.status,403);assert.equal(begins,0);
  const started=await request('/login/start');assert.equal(started.status,303);assert.equal(new URL(started.headers.get('location')).origin,'https://accounts.google.com');
  const pendingCookie=started.setCookies[0].split(';')[0];assert.match(started.setCookies[0],/__Host-dbx_login=.*Secure; HttpOnly; SameSite=Lax/);assert.equal(begins,1);
  const callback=await request('/login/callback?code=one-time-code&state=mock',{headers:{cookie:pendingCookie}});assert.equal(callback.status,303);assert.equal(callback.headers.get('location'),'/login/result?status=complete');assert.equal(completes,1);
  const cookies=callback.setCookies.join(', ');assert.match(cookies,/__Host-dbx_session=/);assert.match(cookies,/__Host-dbx_login=; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=0/);
  const sessionCookie=cookies.match(/__Host-dbx_session=[^;,]+/)[0];
  const result=await request('/login/result?status=complete');const resultText=await result.text();assert.equal(result.status,200);assert.match(resultText,/Google sign-in succeeded/);assert.doesNotMatch(resultText,/one-time-code|mock-secret|@/);
  const session=await request('/login/session',{headers:{cookie:sessionCookie}});assert.equal(session.status,200);const sessionBody=await session.json();assert.equal(sessionBody.authenticated,true);assert.equal(typeof sessionBody.expiresAt,'string');
  assert.match(resultText,/<a href="\/login\/logout">Clear test session<\/a>/);
  const logout=await request('/login/logout',{headers:{cookie:sessionCookie}});assert.equal(logout.status,303);assert.equal(logout.headers.get('location'),'/');assert.match(logout.setCookies.join(', '),/__Host-dbx_session=; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=0/);
  const loggedOut=await request('/login/session',{headers:{cookie:sessionCookie}});assert.equal((await loggedOut.json()).authenticated,false);
  assert.equal(cancels,0);
  const badResult=await request('/login/result?status=complete&email=private@example.test');assert.equal(badResult.status,404);
  console.log('Google login smoke HTTP boundary checks passed with a fake login provider');
 }finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
})().catch(error=>{console.error(error);process.exitCode=1});
