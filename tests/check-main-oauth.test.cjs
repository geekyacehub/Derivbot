'use strict';
// The deployment smoke script is exercised against a local server that mounts
// the real terminal upgrade handler. No Deriv service, session or order is used.
const assert=require('node:assert/strict');
const http=require('node:http');
const {createTradingUpgrade}=require('../server/trading-upgrade.cjs');
const {runChecks,normalizeOrigin}=require('../scripts/check-main-oauth.cjs');
const orderStore={prepare:async()=>({ok:false}),markSubmitting:async()=>({ok:false}),cancelBeforeSend:async()=>({ok:false}),markUncertain:async()=>({ok:false}),markAccepted:async()=>({ok:false}),markSettled:async()=>({ok:false}),blocking:async()=>null,riskStatus:async()=>({})};
const close=server=>new Promise(resolve=>server.close(resolve));
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
(async()=>{
 assert.throws(()=>normalizeOrigin('https://example.test/path','T'),/HTTPS origin/);
 assert.throws(()=>normalizeOrigin('https://user:pass@example.test','T'),/HTTPS origin/);
 assert.throws(()=>normalizeOrigin('not-a-url','T'),/absolute origin/);
 assert.equal(normalizeOrigin('http://127.0.0.1:1234','T'),'http://127.0.0.1:1234','loopback HTTP is allowed for local checks');

 // A service that answers anonymously and mounts the real gate passes.
 const healthy=http.createServer((req,res)=>{
  if(req.method==='GET'&&req.url==='/auth/session'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({authenticated:false}));return;}
  res.writeHead(404);res.end();
 });
 await listen(healthy);
 const origin=`http://127.0.0.1:${healthy.address().port}`;
 const manager={redirectUri:origin+'/auth/callback',getSession:()=>null};
 const upgrade=createTradingUpgrade({origin,clientOrigins:[origin],manager,accounts:{withAccountSocket(){throw Error('unused');}},orderStore});
 healthy.on('upgrade',(req,socket,head)=>{void upgrade.accept(req,socket,head);});
 try{
  const pass=await runChecks({origin,uiOrigin:origin,timeoutMs:3_000});
  assert.equal(pass.lines.length,4);
  assert.deepEqual(pass.lines.map(line=>line.ok),[true,true,true,true],JSON.stringify(pass.lines));
  assert.equal(pass.ok,true);
  assert.match(pass.lines[0].text,/answered anonymously with authenticated=false/);
  for(const line of pass.lines.slice(1))assert.match(line.text,/refused with HTTP 403/);
  assert.doesNotMatch(pass.lines.map(line=>line.text).join(' '),/__Host-deriv_session/,'the unknown cookie value is never reported');

  // Even with the configured UI origin, a cookie-less connection is refused.
  const ws=new (require('ws'))(`${origin.replace(/^http/,'ws')}/auth/trading`,{headers:{Origin:origin}});
  const closed=await new Promise(resolve=>{ws.on('open',()=>resolve('opened'));ws.on('error',()=>resolve('error'));setTimeout(()=>resolve('timeout'),2_000);});
  assert.notEqual(closed,'opened','a cookie-less connection is refused even from the UI origin');
  try{ws.terminate();}catch{}
 }finally{await close(healthy);}

 // A service that cannot answer the session check fails the run with the
 // migration guidance instead of a false pass.
 const broken=http.createServer((req,res)=>{res.writeHead(500,{'Content-Type':'application/json'});res.end('{"error":"unavailable"}');});
 await listen(broken);
 const brokenOrigin=`http://127.0.0.1:${broken.address().port}`;
 broken.on('upgrade',(_req,socket)=>{socket.destroy();});
 try{
  const fail=await runChecks({origin:brokenOrigin,uiOrigin:brokenOrigin,timeoutMs:2_000});
  assert.equal(fail.ok,false);
  assert.equal(fail.lines[0].ok,false);
  assert.match(fail.lines[0].text,/HTTP 500/);
  assert.equal(fail.lines.slice(1).every(line=>line.ok===false),true);
 }finally{await close(broken);}

 // Unreachable service: the summary points at the migration and the logs.
 const gone=http.createServer();
 await listen(gone);
 const goneOrigin=`http://127.0.0.1:${gone.address().port}`;
 await close(gone);
 const unreachable=await runChecks({origin:goneOrigin,uiOrigin:goneOrigin,timeoutMs:1_000});
 assert.equal(unreachable.ok,false);
 assert.match(unreachable.lines[0].text,/002-main-oauth-trading-orders\.sql/);
 console.log('Deployed main OAuth read-only check script passes (local mock service only)');
})().catch(error=>{console.error(error);process.exitCode=1});
