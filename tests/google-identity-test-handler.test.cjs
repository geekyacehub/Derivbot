'use strict';
// Router tests only; no listener, Google, credentials, Deriv, or trading.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createGoogleIdentityTestHandler,loadMainAppAssets}=require('../server/google-identity-test-handler.cjs');
const sourceAssets=loadMainAppAssets();
const origin='https://app.example';
function response(){return {writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};}
async function call(handler,path,method='GET',headers={}){
 const res=response();await handler({url:path,method,headers:{host:'app.example',...headers}},res);return res;
}
(async()=>{
 const requests=[],api=async(req,res)=>{requests.push([req.url,req.method]);res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json'});res.end('{"authenticated":false}');};
 const disabled=createGoogleIdentityTestHandler({origin,api,assets:sourceAssets});
 let result=await call(disabled,'/');assert.equal(result.status,200);assert.match(result.body.toString(),/id="googleIdentityPanel" data-enabled="false" hidden/);assert.match(result.body.toString(),/id="sharedAccountPanel" data-enabled="false" hidden/);assert.match(result.body.toString(),/action="\/login\/prepare"/);
 assert.equal((await call(disabled,'/login/prepare')).status,404);assert.equal((await call(disabled,'/login/result?status=complete')).status,404);assert.equal((await call(disabled,'/login/session')).status,404);assert.equal(requests.length,0,'disabled mode exposes no identity routes');
 assert.equal((await call(disabled,'/app.js')).status,200);assert.equal((await call(disabled,'/style.css?v=0123456789abcdef')).status,200);
 for(const path of ['/linked-deriv/accounts','/linked-deriv/start','/auth/callback','/shared/stream','/missing'])assert.equal((await call(disabled,path)).status,404);
 assert.throws(()=>createGoogleIdentityTestHandler({origin:'http://app.example',api,assets:sourceAssets}),/Invalid Google identity test handler/);
 assert.throws(()=>createGoogleIdentityTestHandler({origin,api,assets:sourceAssets,panelMode:'enabled'}),/Invalid Google identity test handler/);
 const testHandler=createGoogleIdentityTestHandler({origin,api,assets:sourceAssets,panelMode:'identity-test'});
 result=await call(testHandler,'/');assert.equal(result.status,200);assert.match(result.body.toString(),/id="googleIdentityPanel" data-enabled="true" hidden/);assert.match(result.body.toString(),/id="sharedAccountPanel" data-enabled="false" hidden/);
 assert.match(sourceAssets.index.toString(),/data-enabled="false"/);assert.match(fs.readFileSync('index.html','utf8'),/id="googleIdentityPanel" data-enabled="false" hidden/);
 result=await call(testHandler,'/login/prepare');assert.equal(result.status,200);assert.equal(result.headers['Referrer-Policy'],'same-origin');assert.match(result.headers['Content-Security-Policy'],/form-action 'self' https:\/\/accounts\.google\.com/);assert.match(result.body,/action="\/login\/start"/);assert.doesNotMatch(result.body,/credential|secret|token/i);
 assert.equal((await call(testHandler,'/login/prepare?next=https://evil.example')).status,400);
 result=await call(testHandler,'/login/result?status=complete');assert.equal(result.status,303);assert.equal(result.headers.Location,'/#google-identity');assert.equal(result.headers['Cache-Control'],'no-store');
 for(const path of ['/login/result?status=complete&next=https://evil.example','/login/result?status=unknown','/login/result?status=complete&status=failed'])assert.equal((await call(testHandler,path)).status,400);
 result=await call(testHandler,'/login/session');assert.equal(result.status,200);assert.deepEqual(requests,[['/login/session','GET']]);
 for(const path of ['/linked-deriv/accounts','/linked-deriv/start','/auth/callback','/shared/stream','/missing'])assert.equal((await call(testHandler,path)).status,404);
 assert.equal(requests.length,1,'identity router must never delegate Deriv routes');
 assert.equal((await call(testHandler,'/login/start','POST',{host:'evil.example',origin})).status,403);
 assert.equal((await call(testHandler,'/login/start','POST',{'content-length':'1',origin})).status,413);
 assert.equal((await call(testHandler,'/login/start\\..\\linked-deriv','POST',{origin})).status,403);
 console.log('Google identity-only test router checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
