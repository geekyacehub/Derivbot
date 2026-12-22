'use strict';
const assert=require('node:assert/strict');
const {createDerivAccounts}=require('../server/deriv-accounts.cjs');
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
const demo={account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'};
const real={account_id:'REAL1',account_type:'real',currency:'EUR',balance:50,status:'active'};
function setup(){
 const sessions=new Map([['session-a','private-token-a'],['session-b','private-token-b']]), requests=[];
 const manager={getSession:s=>sessions.has(s)?{expires:999999}:null,logout:s=>sessions.delete(s),withAccessToken:async(s,cb)=>{if(!sessions.has(s))return false;await cb(sessions.get(s));return true}};
 const fetchImpl=async(url,opts)=>{requests.push({url,opts});return url.endsWith('/otp')?response({data:{url:'wss://api.derivws.com/trading/v1/options/ws/'+(url.includes('DEMO1')?'demo':'real')+'?otp=mock-otp'}}):response({data:[demo,real]});};
 const derivAppId='deriv-test-app-123';
 return {sessions,requests,manager,fetchImpl,derivAppId,service:createDerivAccounts({manager,fetchImpl,derivAppId})};
}
(async()=>{
 const t=setup();const accounts=await t.service.list('session-a');assert.deepEqual(accounts,{ok:true,accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100},{accountId:'REAL1',mode:'real',currency:'EUR',balance:50}]});
 assert.equal(JSON.stringify(accounts).includes('private-token'),false);assert.equal(t.requests[0].url,'https://api.derivws.com/trading/v1/options/accounts');assert.equal(t.requests[0].opts.headers.Authorization,'Bearer private-token-a');assert.equal(t.requests[0].opts.headers['Deriv-App-ID'],t.derivAppId);assert.equal(t.requests[0].opts.redirect,'error');
 let callback=0;const opened=await t.service.withAccountSocket('session-a',{accountId:'DEMO1',mode:'demo'},async(url,account)=>{callback++;assert.match(url,/\/demo\?otp=/);assert.equal(account.mode,'demo');return 'DO_NOT_RETURN';});assert.deepEqual(opened,{ok:true});assert.equal(callback,1);assert.equal(t.requests[1].opts.headers['Deriv-App-ID'],t.derivAppId);assert.doesNotMatch(JSON.stringify(opened),/otp|DO_NOT_RETURN|token/);
 const before=t.requests.length;assert.deepEqual(await t.service.withAccountSocket('session-a',{accountId:'REAL1',mode:'demo'},()=>{}),{ok:false,error:'selection'});assert.equal(t.requests.length,before+1,'wrong mode must not request an OTP');
 assert.deepEqual(await t.service.withAccountSocket('session-a',{accountId:'REAL1',mode:'real'},async(_url,account)=>assert.equal(account.mode,'real')),{ok:true},'generic account helper preserves its existing real-account behavior');
 const demoOnly=createDerivAccounts({manager:t.manager,fetchImpl:t.fetchImpl,demoOnly:true,derivAppId:t.derivAppId});assert.deepEqual(await demoOnly.list('session-a'),{ok:true,accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100}]});
 const beforeRealSelection=t.requests.length;assert.deepEqual(await demoOnly.withAccountSocket('session-a',{accountId:'REAL1',mode:'real'},()=>{}),{ok:false,error:'selection'});assert.equal(t.requests.length,beforeRealSelection,'demo-only helper must reject real mode before an API or OTP call');
 assert.throws(()=>createDerivAccounts({manager:t.manager,fetchImpl:t.fetchImpl,demoOnly:'yes',derivAppId:t.derivAppId}));
 assert.doesNotThrow(()=>createDerivAccounts({manager:t.manager,fetchImpl:t.fetchImpl}),'OAuth Bearer use may omit Deriv-App-ID');
 assert.throws(()=>createDerivAccounts({manager:t.manager,fetchImpl:t.fetchImpl,derivAppId:'bad\r\nHeader: injected'}));
 {
  const x=setup(),diagnostics=[];
  const service=createDerivAccounts({manager:x.manager,fetchImpl:async(_url,options)=>{assert.equal(options.headers['Deriv-App-ID'],undefined);return response({error:'PRIVATE_PROVIDER_BODY'},403);},onDiagnostic:event=>diagnostics.push(event)});
  assert.deepEqual(await service.list('session-a'),{ok:false,error:'unavailable'});
  assert.deepEqual(diagnostics,[{kind:'upstream-http',status:403}]);
  assert.doesNotMatch(JSON.stringify(diagnostics),/PRIVATE_PROVIDER_BODY|private-token/);
 }
 for(const accountId of ['../evil','REAL1/otp','REAL1?x=y','',null]){const n=t.requests.length;assert.deepEqual(await t.service.withAccountSocket('session-a',{accountId,mode:'real'},()=>{}),{ok:false,error:'selection'});assert.equal(t.requests.length,n);}
 assert.deepEqual(await t.service.list('missing'),{ok:false,error:'session'});
 {
  const x=setup(),service=createDerivAccounts({manager:x.manager,fetchImpl:async()=>response({data:[{...demo,balance:'100.25',is_virtual:0}]}),derivAppId:x.derivAppId});
  assert.deepEqual(await service.list('session-a'),{ok:true,accounts:[{accountId:'DEMO1',mode:'demo',currency:'USD',balance:100.25}]},'normalize numeric balance strings and use documented account_type as mode');
 }
 {
  const x=setup(),diagnostics=[];
  const service=createDerivAccounts({manager:x.manager,fetchImpl:async()=>response({data:[{...demo,balance:'not-a-number'}]}),derivAppId:x.derivAppId,onDiagnostic:event=>diagnostics.push(event)});
  assert.deepEqual(await service.list('session-a'),{ok:false,error:'unavailable'});
  assert.deepEqual(diagnostics,[{kind:'invalid-account-data',field:'balance_format'}]);
  assert.doesNotMatch(JSON.stringify(diagnostics),/DEMO1|not-a-number|private-token/);
 }
 for(const rows of [[{...demo,account_type:'unknown'}],[demo,demo],[{...demo,status:'unknown'}],[{...demo,balance:'not-a-number'}],[{...demo,currency:'<img>'}],Array(101).fill(demo)]){
  const x=setup(),service=createDerivAccounts({manager:x.manager,fetchImpl:async()=>response({data:rows}),derivAppId:x.derivAppId});assert.deepEqual(await service.list('session-a'),{ok:false,error:'unavailable'});
 }
 const inactive=setup(), inactiveService=createDerivAccounts({manager:inactive.manager,fetchImpl:async()=>response({data:[{...demo,status:'inactive'},real]}),derivAppId:inactive.derivAppId});assert.equal((await inactiveService.list('session-a')).accounts.length,1);
 for(const bad of ['ws://api.derivws.com/trading/v1/options/ws/demo?otp=x','wss://evil.test/trading/v1/options/ws/demo?otp=x','wss://api.derivws.com.evil.test/trading/v1/options/ws/demo?otp=x','wss://user:pass@api.derivws.com/trading/v1/options/ws/demo?otp=x','wss://api.derivws.com/trading/v1/options/ws/real?otp=x','wss://api.derivws.com/trading/v1/options/ws/demo?otp=x&otp=y','wss://api.derivws.com/trading/v1/options/ws/demo?otp=x&to=evil','wss://api.derivws.com/trading/v1/options/ws/demo?otp=x#fragment']){
  const x=setup();let called=false;const service=createDerivAccounts({manager:x.manager,fetchImpl:async(url)=>url.endsWith('/otp')?response({data:{url:bad}}):response({data:[demo]}),derivAppId:x.derivAppId});assert.deepEqual(await service.withAccountSocket('session-a',{accountId:'DEMO1',mode:'demo'},()=>{called=true}),{ok:false,error:'socket-url'});assert.equal(called,false);
 }
 // A rejected one-time ticket is reported separately from an unexpected URL so
 // an operator can tell an authorization problem from a parsing problem.
 {
  const x=setup();let called=false;const diagnostics=[];const service=createDerivAccounts({manager:x.manager,onDiagnostic:event=>diagnostics.push(event),fetchImpl:async(url)=>url.endsWith('/otp')?response({error:'SECRET'},403):response({data:[demo]}),derivAppId:x.derivAppId});
  assert.deepEqual(await service.withAccountSocket('session-a',{accountId:'DEMO1',mode:'demo'},()=>{called=true}),{ok:false,error:'otp'});
  assert.equal(called,false);assert.deepEqual(diagnostics,[{kind:'upstream-http',status:403}]);
 }
 {
  const x=setup();const service=createDerivAccounts({manager:x.manager,fetchImpl:async()=>response({error:'SECRET'},401),derivAppId:x.derivAppId});assert.deepEqual(await service.list('session-a'),{ok:false,error:'session'});assert.equal(x.sessions.has('session-a'),false);assert.equal(x.sessions.has('session-b'),true);
 }
 {
  const x=setup();let release;const service=createDerivAccounts({manager:x.manager,fetchImpl:()=>new Promise(resolve=>{release=resolve}),derivAppId:x.derivAppId});const pending=service.list('session-a');x.manager.logout('session-a');release(response({data:[demo]}));assert.deepEqual(await pending,{ok:false,error:'session'});
 }
 {
  const x=setup();let called=false;const service=createDerivAccounts({manager:x.manager,fetchImpl:async(url)=>{if(url.endsWith('/otp')){x.manager.logout('session-a');return response({data:{url:'wss://api.derivws.com/trading/v1/options/ws/demo?otp=x'}});}return response({data:[demo]});},derivAppId:x.derivAppId});assert.deepEqual(await service.withAccountSocket('session-a',{accountId:'DEMO1',mode:'demo'},()=>{called=true}),{ok:false,error:'session'});assert.equal(called,false);
 }
 {
  const x=setup();const service=createDerivAccounts({manager:x.manager,fetchImpl:async()=>new Response('x'.repeat(129*1024),{status:200}),derivAppId:x.derivAppId});assert.deepEqual(await service.list('session-a'),{ok:false,error:'unavailable'});
 }
 {
  const x=setup();const service=createDerivAccounts({manager:x.manager,fetchImpl:async()=>{throw Error('private token or URL');},derivAppId:x.derivAppId});assert.deepEqual(await service.list('session-a'),{ok:false,error:'unavailable'});
 }
 {
  const x=setup();let cleaned=false;const outcome=await x.service.withAccountSocket('session-a',{accountId:'DEMO1',mode:'demo'},async()=>{x.manager.logout('session-a');return ()=>{cleaned=true;}});assert.deepEqual(outcome,{ok:false,error:'session'});assert.equal(cleaned,true);
 }
 console.log('Server-side account discovery and socket bootstrap checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
