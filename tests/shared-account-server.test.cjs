'use strict';
// Local transport only; never calls Google, Deriv or real accounts.
const assert=require('node:assert/strict'),http=require('node:http'),WebSocket=require('ws');
const {createSharedAccountServer}=require('../server/shared-account-server.cjs');
(async()=>{
 let calls=0;const handler=async(req,res)=>{calls++;res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');};
 assert.throws(()=>createSharedAccountServer({origin:'http://app.example',handler}),/Invalid server/);
 const server=createSharedAccountServer({origin:'https://app.example',handler});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 function request(path,{method='GET',headers={}}={}){return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:server.address().port,path,method,headers:{Host:'app.example',...headers}},res=>{
   let body='';res.setEncoding('utf8');res.on('data',v=>body+=v);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
  });req.setTimeout(4000,()=>req.destroy(Error('Request timeout')));req.on('error',reject);req.end();
 });}
 try{
  assert.equal((await request('/login/session')).status,200);assert.equal(calls,1);
  const denied=new WebSocket(`ws://127.0.0.1:${server.address().port}/shared/stream`,{headers:{Host:'app.example',Origin:'https://app.example'}});
  await new Promise((resolve,reject)=>{denied.once('error',resolve);denied.once('open',()=>reject(Error('Unexpected WebSocket upgrade')));});assert.equal(calls,1);
  assert.equal((await request('/login/session',{headers:{Host:'bad.example'}})).status,403);assert.equal(calls,1);
  assert.equal((await request('/login/logout',{method:'POST',headers:{'Content-Length':'4'}})).status,413);assert.equal(calls,1);
  assert.equal((await request('/login/start',{method:'POST',headers:{Expect:'100-continue','Content-Length':'1'}})).status,417);assert.equal(calls,1);
  assert.equal((await request('/login/session',{method:'PUT'})).status,405);assert.equal(calls,1);
  assert.equal((await request('//evil.example/x')).status,400);assert.equal(calls,1);
  assert.equal((await request('/login/session',{headers:{'X-Large':'x'.repeat(9000)}})).status,431);assert.equal(calls,1);
  for(let i=0;i<8;i++)assert.equal((await request('/login/start?x='+i,{method:'POST',headers:{'X-Forwarded-For':'192.0.2.'+i}})).status,200);
  const limited=await request('/linked-deriv/start',{method:'POST',headers:{'X-Forwarded-For':'198.51.100.1'}});
  assert.equal(limited.status,429);assert.equal(limited.headers['cache-control'],'no-store');assert.equal(calls,9);
  assert.equal((await request('/login/logout',{method:'POST'})).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));}
 let upgrades=0,closed=0;const upgradeServer=createSharedAccountServer({origin:'https://app.example',handler,upgrade:(_req,socket)=>{upgrades++;socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');},upgradeClose:async()=>{closed++;}});
 await new Promise(resolve=>upgradeServer.listen(0,'127.0.0.1',resolve));
 try{
  const ws=new WebSocket(`ws://127.0.0.1:${upgradeServer.address().port}/shared/stream`,{headers:{Host:'app.example',Origin:'https://app.example'}});
  await assert.rejects(new Promise((resolve,reject)=>{ws.once('open',()=>reject(Error('Unexpected accepted upgrade')));ws.once('error',reject);}),/Unexpected server response: 403/);
  assert.equal(upgrades,1);await upgradeServer.shutdownUpgrades();assert.equal(closed,1);
 }finally{await new Promise(resolve=>upgradeServer.close(resolve));}
 assert.throws(()=>createSharedAccountServer({origin:'https://app.example',handler,upgradeClose:async()=>{}}),/Invalid server/);
 console.log('Shared account local network boundary checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
