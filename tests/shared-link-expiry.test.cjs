'use strict';
// Isolated synthetic account response and clock. No provider or credentials.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
const {createSharedDerivOAuthRoutes}=require('../server/shared-deriv-oauth-routes.cjs');
(async()=>{
 const realNow=Date.now;let now=1700000000000;
 try{
  Date.now=()=>now;
  const user=crypto.randomUUID(),version=crypto.randomUUID(),session=crypto.randomBytes(32).toString('base64url');
  let state='active',currentVersion=version,expiry=now+1000,statusStarted,releaseStatus,invalidations=0;
  const statusReached=new Promise(r=>{statusStarted=r;});
  const barrier=new Promise(r=>{releaseStatus=r;});
  const store={
   status:async()=>{statusStarted();await barrier;return {state,version:currentVersion};},
   withToken:async(_user,cb)=>{if(now>=expiry)return {ok:false,error:'reauthorize'};await cb('synthetic-secret',{version,expiresMs:expiry});return {ok:true};},
   put:async()=>null,invalidate:async()=>{invalidations++;return true;},unlink:async()=>{}
  };
  const manager={getSession:()=>null,withAccessToken:async()=>false,logout:()=>false};
  const links=createPersistentDerivLink({manager,store,derivAppId:'shared-test-app',fetchImpl:async()=>new Response(JSON.stringify({data:[{account_id:'DEMO-TEST',account_type:'demo',currency:'USD',balance:100,status:'active'}]}))});
  const sessions={lookup:async token=>token===session?{user_id:user}:null};
  const handler=createSharedDerivOAuthRoutes({origin:'https://app.example',oauth:{begin:async()=>null,complete:async()=>({ok:false})},attempts:{cancel:async()=>{}},sessions,links,unlinker:{unlink:async()=>false}});
  const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
  const pending=handler({url:'/linked-deriv/accounts',method:'GET',headers:{host:'app.example',cookie:'__Host-dbx_session='+session}},res);
  await statusReached;now=expiry;releaseStatus();await pending;
  assert.equal(res.status,401);assert.deepEqual(JSON.parse(res.body),{error:'Deriv authorization required.'});
  assert.doesNotMatch(res.body,/DEMO-TEST|synthetic-secret/);assert.equal(invalidations,0,'expiry must not overwrite a newer link');
  assert.deepEqual(await links.list(user),{ok:false,error:'reauthorize'});
  console.log('Synthetic shared-link expiry checks passed');
 }finally{Date.now=realNow;}
})().catch(e=>{console.error(e);process.exitCode=1});
