'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createOAuthManager } = require('../server/oauth.cjs');
(async () => {
  let clock = 100000, calls = [], resolver;
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ access_token:'mock-private-token', token_type:'Bearer', expires_in:3600 }));
  };
  const manager = createOAuthManager({ clientId:'example-client', origin:'https://example.test', fetchImpl, now:()=>clock });
  assert.equal(manager.redirectUri,'https://example.test/auth/callback');
  for (const origin of ['http://example.test','https://user:pass@example.test','https://example.test/path','https://example.test/?x=1']) assert.throws(()=>createOAuthManager({clientId:'x',origin,fetchImpl}));
  assert.doesNotThrow(()=>createOAuthManager({clientId:'x',origin:'http://localhost:3000',fetchImpl}));
  assert.throws(()=>createOAuthManager({clientId:'x&scope=payment',origin:'https://example.test',fetchImpl}));
  const first=manager.begin(), second=manager.begin(), url=new URL(first.authorizationUrl), secondUrl=new URL(second.authorizationUrl);
  assert.notEqual(first.handle,second.handle);assert.notEqual(url.searchParams.get('state'),secondUrl.searchParams.get('state'));
  assert.equal(url.origin,'https://oauth.deriv.com');assert.equal(url.pathname,'/oauth2/authorize');assert.equal(url.searchParams.get('scope'),'trade');assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.deepEqual(await manager.complete({handle:first.handle,state:'wrong',code:'mock-code'}),{ok:false});assert.equal(calls.length,0);
  const result=await manager.complete({handle:first.handle,state:url.searchParams.get('state'),code:'mock-code'});
  assert.equal(result.ok,true);assert.equal(JSON.stringify(result).includes('mock-private-token'),false);
  assert.equal(calls.length,1);assert.equal(calls[0].url,'https://oauth.deriv.com/oauth2/token');assert.equal(calls[0].options.redirect,'error');
  const form=calls[0].options.body;assert.equal(form.get('code'),'mock-code');assert.equal(form.get('redirect_uri'),manager.redirectUri);
  assert.equal(crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url'),url.searchParams.get('code_challenge'));
  assert.deepEqual(await manager.complete({handle:first.handle,state:url.searchParams.get('state'),code:'mock-code'}),{ok:false});
  assert.deepEqual(manager.getSession(result.session),{expires:result.expires});let secret='';assert.equal(await manager.withAccessToken(result.session,token=>{secret=token}),true);assert.equal(secret,'mock-private-token');
  assert.equal(manager.logout(result.session),true);assert.equal(manager.getSession(result.session),null);assert.equal(await manager.withAccessToken(result.session,()=>{}),false);
  const expired=manager.begin(), expiredState=new URL(expired.authorizationUrl).searchParams.get('state');clock+=300000;assert.deepEqual(await manager.complete({handle:expired.handle,state:expiredState,code:'x'}),{ok:false});
  const denial=manager.begin();assert.deepEqual(await manager.complete({handle:denial.handle,state:new URL(denial.authorizationUrl).searchParams.get('state'),error:'access_denied'}),{ok:false});
  let release;const racing=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:()=>new Promise(r=>{release=r})});
  const entry=racing.begin(), state=new URL(entry.authorizationUrl).searchParams.get('state'), p=racing.complete({handle:entry.handle,state,code:'x'});
  assert.deepEqual(await racing.complete({handle:entry.handle,state,code:'x'}),{ok:false});release(new Response(JSON.stringify({access_token:'secret',token_type:'Bearer',expires_in:10})));assert.equal((await p).ok,true);
  for(const data of [{access_token:'secret\nheader',token_type:'Bearer',expires_in:10},{access_token:'secret',token_type:'Basic',expires_in:10},{access_token:'secret',token_type:'Bearer',expires_in:0}]){
    const m=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>(new Response(JSON.stringify(data)))});const b=m.begin();assert.deepEqual(await m.complete({handle:b.handle,state:new URL(b.authorizationUrl).searchParams.get('state'),code:'x'}),{ok:false});
  }
  const short=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>(new Response(JSON.stringify({access_token:'secret',token_type:'Bearer',expires_in:1})))});const b=short.begin(),r=await short.complete({handle:b.handle,state:new URL(b.authorizationUrl).searchParams.get('state'),code:'x'});clock+=1000;assert.equal(short.getSession(r.session),null);
  for(const behavior of ['failure','invalid-json','exception']){
    const m=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>{if(behavior==='exception')throw Error('private upstream token');return behavior==='failure'?{ok:false}:new Response('{bad json');}});
    const b=m.begin(),state=new URL(b.authorizationUrl).searchParams.get('state');assert.deepEqual(await m.complete({handle:b.handle,state,code:'x'}),{ok:false});assert.deepEqual(await m.complete({handle:b.handle,state,code:'x'}),{ok:false});
  }
  let releaseSlow;const slow=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:()=>new Promise(resolve=>{releaseSlow=resolve})});
  const slowAttempt=slow.begin(), slowState=new URL(slowAttempt.authorizationUrl).searchParams.get('state');const delayed=slow.complete({handle:slowAttempt.handle,state:slowState,code:'x'});clock+=300000;releaseSlow(new Response(JSON.stringify({access_token:'secret',token_type:'Bearer',expires_in:60})));assert.deepEqual(await delayed,{ok:false});
  let cancelledStream=false,reads=0;
  const tooLarge=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>({ok:true,body:new ReadableStream({pull(controller){reads++;controller.enqueue(new Uint8Array(9000));},cancel(){cancelledStream=true;}})})});
  const oversized=tooLarge.begin();assert.deepEqual(await tooLarge.complete({handle:oversized.handle,state:new URL(oversized.authorizationUrl).searchParams.get('state'),code:'x'}),{ok:false});assert.equal(cancelledStream,true);assert.ok(reads<=3);
  const invalidUtf8=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:async()=>new Response(Uint8Array.from([0xff]))});
  const malformed=invalidUtf8.begin();assert.deepEqual(await invalidUtf8.complete({handle:malformed.handle,state:new URL(malformed.authorizationUrl).searchParams.get('state'),code:'x'}),{ok:false});
  const reversed=short.begin(), reversedState=new URL(reversed.authorizationUrl).searchParams.get('state');clock-=1;assert.deepEqual(await short.complete({handle:reversed.handle,state:reversedState,code:'x'}),{ok:false});
  let releaseCancel;const cancellable=createOAuthManager({clientId:'x',origin:'https://example.test',now:()=>clock,fetchImpl:()=>new Promise(resolve=>{releaseCancel=resolve})});
  const cancellableAttempt=cancellable.begin(), cancellableState=new URL(cancellableAttempt.authorizationUrl).searchParams.get('state');const exchanging=cancellable.complete({handle:cancellableAttempt.handle,state:cancellableState,code:'x'});cancellable.cancel(cancellableAttempt.handle);releaseCancel(new Response(JSON.stringify({access_token:'secret',token_type:'Bearer',expires_in:60})));assert.deepEqual(await exchanging,{ok:false});
  const cancelled=cancellable.begin(), cancelledState=new URL(cancelled.authorizationUrl).searchParams.get('state');cancellable.cancel(cancelled.handle);assert.deepEqual(await cancellable.complete({handle:cancelled.handle,state:cancelledState,code:'x'}),{ok:false});
  console.log('Server-side OAuth foundation checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
