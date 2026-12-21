'use strict';
// Mock provider and mock device sessions. No network, credentials or trading.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createOAuthManager}=require('../server/oauth.cjs');
const {createPersistentDerivLink}=require('../server/persistent-deriv-link.cjs');
const {createSharedDerivRoutes}=require('../server/shared-deriv-routes.cjs');
const origin='https://app.example',deviceName='__Host-dbx_session';
const tok=()=>crypto.randomBytes(32).toString('base64url');
const cookie=v=>v.split(';')[0];
(async()=>{
 const pc=tok(),phone=tok(),other=tok(),user=crypto.randomUUID(),otherUser=crypto.randomUUID();
 const devices=new Map([[pc,user],[phone,user],[other,otherUser]]),sessions={lookup:async token=>devices.has(token)?{user_id:devices.get(token)}:null};
 let exchangeCount=0,accountCount=0,accountWait=null,authWait=null,holdPut=null;
 const authResponse=()=>new Response(JSON.stringify({access_token:'mock-secret',token_type:'Bearer',expires_in:3600}));
 const manager=createOAuthManager({clientId:'test-client',origin,fetchImpl:async()=>{exchangeCount++;if(authWait)await authWait;return authResponse();}});
 const accountResponse=()=>new Response(JSON.stringify({data:[{account_id:'DEMO1',account_type:'demo',currency:'USD',balance:100,status:'active'}]}));
 const rows=new Map();
 const store={status:async user=>{const r=rows.get(user);return r?{state:r.state,version:r.version}:null;},
  put:async({userId,token,expiresMs,expectedVersion})=>{const old=rows.get(userId);if((old?.version??null)!==expectedVersion)return null;const r={state:'active',version:crypto.randomUUID(),token,expiresMs};rows.set(userId,r);if(holdPut)await holdPut;return {version:r.version};},
  withToken:async(user,cb)=>{const r=rows.get(user);if(!r||r.state!=='active')return {ok:false,error:'reauthorize'};try{await cb(r.token,{version:r.version,expiresMs:r.expiresMs});return {ok:true,version:r.version};}catch{return {ok:false,error:'unavailable'};}},
  invalidate:async(user,v)=>{const r=rows.get(user);if(!r||r.state!=='active'||r.version!==v)return false;rows.set(user,{state:'unlinked',version:crypto.randomUUID()});return true;},
  unlink:async user=>{rows.set(user,{state:'unlinked',version:crypto.randomUUID()});}};
 const links=createPersistentDerivLink({manager,store,derivAppId:'shared-test-app',fetchImpl:async(_url,options)=>{assert.equal(options.headers['Deriv-App-ID'],'shared-test-app');accountCount++;if(accountWait)await accountWait;return accountResponse();}});
 const handler=createSharedDerivRoutes({origin,sessions,manager,links});
 async function call(path,method='GET',headers={}){const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};assert.equal(await handler({url:path,method,headers:{host:'app.example',...headers}},res),true);return res;}
 const dc=t=>deviceName+'='+t;
 assert.equal((await call('/linked-deriv/start','POST',{origin:'https://evil.example',cookie:dc(pc)})).status,403);
 assert.equal((await call('/linked-deriv/start','POST',{origin,'content-length':'1',cookie:dc(pc)})).status,403);
 assert.equal((await call('/linked-deriv/start','POST',{origin})).status,401);
 const start=await call('/linked-deriv/start','POST',{origin,cookie:dc(pc)});assert.equal(start.status,303);
 assert.match(start.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Lax/);
 const auth=new URL(start.headers.Location),pending=cookie(start.headers['Set-Cookie']);assert.equal(auth.origin,'https://oauth.deriv.com');
 const cb='/auth/callback?code=mock-code&state='+encodeURIComponent(auth.searchParams.get('state'));
 assert.equal((await call(cb,'GET',{cookie:dc(phone)+'; '+pending})).headers.Location,'/linked-deriv/result?status=failed');assert.equal(exchangeCount,0,'callback is bound to initiating device');
 assert.equal((await call(cb,'GET',{cookie:dc(pc)+'; '+pending})).headers.Location,'/linked-deriv/result?status=complete');assert.equal(exchangeCount,1);
 assert.equal((await call(cb,'GET',{cookie:dc(pc)+'; '+pending})).headers.Location,'/linked-deriv/result?status=failed');
 const pcView=await call('/linked-deriv/accounts','GET',{cookie:dc(pc)}),phoneView=await call('/linked-deriv/accounts','GET',{cookie:dc(phone)});
 assert.equal(pcView.status,200);assert.deepEqual(JSON.parse(pcView.body),JSON.parse(phoneView.body));assert.doesNotMatch(pcView.body,/mock-secret|mock-code|token|session/i);
 assert.equal((await call('/linked-deriv/accounts','GET',{cookie:dc(other)})).status,401);
 assert.equal((await call('/linked-deriv/accounts','GET',{cookie:dc(pc),origin:'https://evil.example'})).status,403);
 assert.equal((await call('/linked-deriv/unlink','POST',{origin:'https://evil.example',cookie:dc(pc)})).status,403);
 // Revoking the phone while a broker response is in flight cannot expose data.
 let unblockAccounts;accountWait=new Promise(r=>{unblockAccounts=r});const waiting=call('/linked-deriv/accounts','GET',{cookie:dc(phone)});
 await new Promise(r=>setImmediate(r));devices.delete(phone);unblockAccounts();assert.equal((await waiting).status,401);accountWait=null;devices.set(phone,user);
 assert.equal((await call('/linked-deriv/unlink','POST',{origin,cookie:dc(phone)})).status,200);
 assert.equal((await call('/linked-deriv/accounts','GET',{cookie:dc(pc)})).status,401);
 // Unlink while OAuth exchange is in flight cancels it and prevents relinking.
 const s2=await call('/linked-deriv/start','POST',{origin,cookie:dc(pc)});const a2=new URL(s2.headers.Location),p2=cookie(s2.headers['Set-Cookie']);
 let unblockAuth;authWait=new Promise(r=>{unblockAuth=r});const during=call('/auth/callback?code=mock&state='+encodeURIComponent(a2.searchParams.get('state')),'GET',{cookie:dc(pc)+'; '+p2});
 await new Promise(r=>setImmediate(r));await call('/linked-deriv/unlink','POST',{origin,cookie:dc(phone)});unblockAuth();
 assert.equal((await during).headers.Location,'/linked-deriv/result?status=failed');assert.equal((await call('/linked-deriv/accounts','GET',{cookie:dc(pc)})).status,401);
 // A device revoked while encrypted storage commits cannot retain its link.
 authWait=null;const s3=await call('/linked-deriv/start','POST',{origin,cookie:dc(pc)}),a3=new URL(s3.headers.Location),p3=cookie(s3.headers['Set-Cookie']);
 let unblockPut;holdPut=new Promise(r=>{unblockPut=r});const storing=call('/auth/callback?code=mock&state='+encodeURIComponent(a3.searchParams.get('state')),'GET',{cookie:dc(pc)+'; '+p3});
 await new Promise(r=>setImmediate(r));assert.equal(rows.get(user).state,'active');devices.delete(pc);unblockPut();
 assert.equal((await storing).headers.Location,'/linked-deriv/result?status=failed');assert.equal(rows.get(user).state,'unlinked');
 assert.ok(accountCount>=2);
 console.log('Mock authenticated cross-device Deriv route checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
