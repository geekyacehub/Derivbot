'use strict';
const assert=require('node:assert/strict');
const {createSharedAccountTestHandler}=require('../server/shared-account-test-handler.cjs');
(async()=>{
 const calls=[];
 const loginHandler=async(req,res)=>{calls.push('login');res.writeHead(200,{});res.end('login');};
 const derivHandler=async(req,res)=>{calls.push('deriv');if(req.url!=='/linked-deriv/accounts')return false;res.writeHead(200,{});res.end('deriv');return true;};
 const handler=createSharedAccountTestHandler({origin:'https://test.example',loginHandler,derivHandler});
 async function request(url,method='GET',host='test.example'){
  const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};
  await handler({url,method,headers:{host}},res);return res;
 }
 assert.equal((await request('/login/session')).body,'login');assert.deepEqual(calls,['deriv','login']);calls.length=0;
 assert.equal((await request('/linked-deriv/accounts')).body,'deriv');assert.deepEqual(calls,['deriv']);calls.length=0;
 const ui=await request('/account-test');assert.equal(ui.status,200);assert.match(ui.body.toString(),/ISOLATED TEST INTERFACE/);assert.match(ui.headers['Content-Security-Policy'],/form-action 'self'/);assert.equal(ui.headers['Referrer-Policy'],'same-origin');
 assert.equal((await request('/shared-account-ui-test.js')).status,200);assert.equal((await request('/account-test?x=1')).status,405);assert.equal((await request('/account-test','POST')).status,405);
 assert.throws(()=>createSharedAccountTestHandler({origin:'https://test.example',loginHandler,derivHandler,localProviderOrigin:'https://evil.example'}));
 const result=await request('/linked-deriv/result?status=complete');assert.equal(result.status,200);assert.match(result.body,/Test only/);assert.match(result.headers['Content-Security-Policy'],/default-src 'none'/);
 for(const url of ['/linked-deriv/result','/linked-deriv/result?status=complete&status=failed','/linked-deriv/result?status=complete&token=secret','//evil.test/path'])assert.notEqual((await request(url)).status,200);
 assert.equal((await request('/linked-deriv/result?status=complete','POST')).status,400);
 assert.equal((await request('/','GET','evil.test')).status,403);assert.deepEqual(calls,[]);
 assert.throws(()=>createSharedAccountTestHandler({origin:'http://test.example',loginHandler,derivHandler}));
 console.log('Isolated shared-account handler composition checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
