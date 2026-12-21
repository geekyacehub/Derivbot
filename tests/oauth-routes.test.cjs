'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createOAuthRoutes}=require('../server/oauth-routes.cjs');
(async()=>{
 let clock=100000, exchanges=0;
 const manager=createOAuthManager({clientId:'test-client',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>{exchanges++;return new Response(JSON.stringify({access_token:'DO_NOT_EXPOSE',token_type:'Bearer',expires_in:3600}))}});
 assert.throws(()=>createOAuthRoutes({manager,origin:'https://evil.test'}));
 assert.throws(()=>createOAuthRoutes({manager,origin:'https://example.test',clientOrigins:['https://example.test'],fallbackReturnUrl:'https://evil.test/'}));
 const mainUiOrigin='https://derivbot.example';
 const handler=createOAuthRoutes({manager,origin:'https://example.test',now:()=>clock,clientOrigins:['https://example.test',mainUiOrigin],returnUrls:{[mainUiOrigin]:mainUiOrigin+'/'},fallbackReturnUrl:mainUiOrigin+'/'});
 const server=http.createServer(async(req,res)=>{if(!await handler(req,res)){res.writeHead(404);res.end();}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 const request=(path,options={})=>fetch(base+path,{redirect:'manual',...options});
 const start=async()=>request('/auth/start',{method:'POST',headers:{origin:'https://example.test','sec-fetch-site':'same-origin'}});
 const cookieValue=(response,name)=>response.headers.getSetCookie().find(x=>x.startsWith(name+'='))?.split(';')[0];
 try{
  for(const headers of [{},{origin:'https://evil.test'},{origin:'https://example.test','sec-fetch-site':'cross-site'},{origin:'https://example.test','content-length':'1'}]){
   if(headers['content-length'])continue; // fetch requires a matching body; test below.
   const r=await request('/auth/start',{method:'POST',headers});assert.equal(r.status,403);
  }
  assert.equal((await request('/auth/start',{method:'POST',headers:{origin:'https://example.test'},body:'x'})).status,403);
  assert.equal((await request('/auth/start?x=1',{method:'POST',headers:{origin:'https://example.test'}})).status,403);
  const jsonStart=await request('/auth/start',{method:'POST',headers:{origin:'https://example.test',accept:'application/json'}});assert.equal(jsonStart.status,200);assert.ok(cookieValue(jsonStart,'__Host-deriv_oauth'));assert.equal(new URL((await jsonStart.json()).authorizationUrl).origin,'https://oauth.deriv.com');
  const a=await start();assert.equal(a.status,303);assert.equal(a.headers.get('cache-control'),'no-store');assert.equal(a.headers.get('referrer-policy'),'no-referrer');
  const aCookie=cookieValue(a,'__Host-deriv_oauth');assert.ok(aCookie);const rawCookie=a.headers.getSetCookie()[0];assert.match(rawCookie,/Secure/);assert.match(rawCookie,/HttpOnly/);assert.match(rawCookie,/SameSite=Lax/);assert.match(rawCookie,/Path=\//);assert.doesNotMatch(rawCookie,/Domain=/);
  const location=new URL(a.headers.get('location'));assert.equal(location.hostname,'oauth.deriv.com');
  let r=await request('/auth/callback?state=wrong&code=private-code',{headers:{cookie:aCookie}});assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/auth/result?status=failed');assert.equal(exchanges,0);assert.doesNotMatch(await r.text(),/private-code/);
  // Invalid callback attempts cancel a known pending handle, so each follow-up
  // malformed/success case begins a fresh transaction.
  const duplicateParams=await start(),duplicateParamsCookie=cookieValue(duplicateParams,'__Host-deriv_oauth'),duplicateState=new URL(duplicateParams.headers.get('location')).searchParams.get('state');
  r=await request('/auth/callback?state='+duplicateState+'&state='+duplicateState+'&code=x',{headers:{cookie:duplicateParamsCookie}});assert.equal(r.headers.get('location'),'/auth/result?status=failed');
  const duplicateCookieStart=await start(),duplicateCookie=new URL(duplicateCookieStart.headers.get('location')).searchParams.get('state'),duplicateCookieValue=cookieValue(duplicateCookieStart,'__Host-deriv_oauth');
  r=await request('/auth/callback?state='+duplicateCookie+'&code=x',{headers:{cookie:duplicateCookieValue+'; '+duplicateCookieValue}});assert.equal(r.headers.get('location'),mainUiOrigin+'/?status=failed');assert.equal(exchanges,0);
  const valid=await start(),validCookie=cookieValue(valid,'__Host-deriv_oauth'),validState=new URL(valid.headers.get('location')).searchParams.get('state');
  r=await request('/auth/callback?state='+validState+'&code=private-code',{headers:{cookie:validCookie}});assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/auth/result?status=complete');assert.equal(exchanges,1);assert.doesNotMatch(JSON.stringify([...r.headers]),/DO_NOT_EXPOSE|private-code/);
  const session=cookieValue(r,'__Host-deriv_session');assert.ok(session);assert.match(r.headers.getSetCookie().find(x=>x.startsWith('__Host-deriv_session=')),/Secure; HttpOnly; SameSite=Lax/);
  const result=await request('/auth/result?status=complete',{headers:{cookie:session}});const body=await result.text();assert.match(body,/"authenticated":true/);assert.doesNotMatch(body,/DO_NOT_EXPOSE|private-code/);
  r=await request('/auth/callback?state='+validState+'&code=private-code',{headers:{cookie:validCookie}});assert.equal(r.headers.get('location'),mainUiOrigin+'/?status=failed');assert.equal(exchanges,1);
  r=await request('/auth/session',{headers:{cookie:session}});assert.deepEqual(await r.json(),{authenticated:true,expires:3700000});
  r=await request('/auth/logout',{method:'POST',headers:{origin:'https://evil.test',cookie:session}});assert.equal(r.status,403);assert.equal((await (await request('/auth/session',{headers:{cookie:session}})).json()).authenticated,true);
  r=await request('/auth/logout',{method:'POST',headers:{origin:'https://example.test',cookie:session}});assert.equal(r.status,200);assert.equal((await (await request('/auth/session',{headers:{cookie:session}})).json()).authenticated,false);
  const denied=await start(), deniedState=new URL(denied.headers.get('location')).searchParams.get('state');r=await request('/auth/callback?state='+deniedState+'&error=access_denied&error_description=do-not-echo',{headers:{cookie:cookieValue(denied,'__Host-deriv_oauth')}});assert.equal(r.headers.get('location'),'/auth/result?status=failed');assert.doesNotMatch(await r.text(),/do-not-echo/);
  const late=await start(), lateState=new URL(late.headers.get('location')).searchParams.get('state');clock+=300000;r=await request('/auth/callback?state='+lateState+'&code=x',{headers:{cookie:cookieValue(late,'__Host-deriv_oauth')}});assert.equal(r.headers.get('location'),'/auth/result?status=failed');assert.equal(exchanges,1);
  const interrupted=await start(), interruptedState=new URL(interrupted.headers.get('location')).searchParams.get('state'), interruptedCookie=cookieValue(interrupted,'__Host-deriv_oauth');
  r=await request('/auth/logout',{method:'POST',headers:{origin:'https://example.test',cookie:interruptedCookie}});assert.equal(r.status,200);
  r=await request('/auth/callback?state='+interruptedState+'&code=x',{headers:{cookie:interruptedCookie}});assert.equal(r.headers.get('location'),mainUiOrigin+'/?status=failed');assert.equal(exchanges,1);
  const mainStart=await request('/auth/start',{method:'POST',headers:{origin:mainUiOrigin,'sec-fetch-site':'same-site',accept:'application/json'}});assert.equal(mainStart.status,200);const mainPending=cookieValue(mainStart,'__Host-deriv_oauth'),mainState=new URL((await mainStart.json()).authorizationUrl).searchParams.get('state');assert.ok(mainPending&&mainState);
  const mainCallback=await request('/auth/callback?'+new URLSearchParams({state:mainState,code:'main-site-code'}),{headers:{cookie:mainPending}});assert.equal(mainCallback.status,303);assert.equal(mainCallback.headers.get('location'),mainUiOrigin+'/?status=complete');assert.equal(exchanges,2);assert.doesNotMatch(JSON.stringify([...mainCallback.headers]),/main-site-code|DO_NOT_EXPOSE/);
  const mainSession=cookieValue(mainCallback,'__Host-deriv_session');assert.ok(mainSession);
  const lostPending=await request('/auth/callback?error=access_denied&error_description=do-not-echo');assert.equal(lostPending.status,303);assert.equal(lostPending.headers.get('location'),mainUiOrigin+'/?status=failed');assert.equal(exchanges,2);assert.doesNotMatch(JSON.stringify([...lostPending.headers]),/do-not-echo/);
  r=await request('/auth/logout',{method:'POST',headers:{origin:mainUiOrigin,'sec-fetch-site':'same-site',cookie:mainSession}});assert.equal(r.status,200);assert.equal((await (await request('/auth/session',{headers:{cookie:mainSession}})).json()).authenticated,false);
  assert.equal((await request('/other')).status,404);
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('OAuth route and cookie checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
