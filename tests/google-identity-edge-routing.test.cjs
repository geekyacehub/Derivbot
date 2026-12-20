'use strict';
// Contract-only model of a same-origin path-routing front door. All upstreams
// are local mocks; this does not use TLS, Google, a real edge, Render, DNS,
// secrets, a database, Deriv, or trading. Never deploy this test router.
const assert=require('node:assert/strict');
const http=require('node:http');
const {createGoogleIdentityTestHandler,loadMainAppAssets}=require('../server/google-identity-test-handler.cjs');
const origin='https://identity-edge.invalid',host='identity-edge.invalid';
const pendingName='__Host-dbx_login',sessionName='__Host-dbx_session';
const pendingValue='P'.repeat(43),sessionValue='S'.repeat(43);
const pendingCookie=`${pendingName}=${pendingValue}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=300`;
const sessionCookie=`${sessionName}=${sessionValue}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800`;
const clearPending=`${pendingName}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
const clearSession=`${sessionName}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
const proxyable=new Set([
 'GET /login/prepare','POST /login/start','GET /login/callback',
 'GET /login/session','POST /login/logout','GET /login/result'
]);
const loginPaths=new Set(['/login','/login/prepare','/login/start','/login/callback','/login/session','/login/logout','/login/result']);
function listen(server){return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});}
function close(server){return new Promise(resolve=>{if(!server?.listening)return resolve();server.close(()=>resolve());});}
function json(res,status,value,headers={}){res.writeHead(status,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(value));}
function isAmbiguousLoginAlias(rawPath){
 const canonicalLoginPath=rawPath==='/login'||rawPath.startsWith('/login/');
 if(canonicalLoginPath&&!/%[0-9a-f]{2}/i.test(rawPath))return false;
 let candidate=rawPath;
 for(let depth=0;depth<8;depth++){
  if(/^\/login(?:\/|$)/i.test(candidate))return true;
  let decoded;
  try{decoded=decodeURIComponent(candidate);}catch{return false;}
  if(decoded===candidate)return false;
  candidate=decoded;
 }
 return /^\/login(?:\/|$)/i.test(candidate);
}
function createMockFrontDoor({staticPort,identityPort,logs}){
 return http.createServer((req,res)=>{
  let url;
  try{url=new URL(req.url,origin);}catch{res.writeHead(400);res.end();return;}
  const rawPath=req.url.split('?')[0];
  const pathname=url.pathname;
  res.once('finish',()=>logs.push({method:req.method,path:pathname,status:res.statusCode}));
  if(req.headers.host!==host||url.origin!==origin){res.writeHead(421);res.end();return;}
  if(isAmbiguousLoginAlias(rawPath)){res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found.');return;}
  if(rawPath!==pathname){res.writeHead(421);res.end();return;}
  let port=staticPort;
  if(pathname==='/login'||pathname.startsWith('/login/')){
   if(!loginPaths.has(pathname)){res.writeHead(404,{'Cache-Control':'no-store'});res.end('Not found.');return;}
   if(!proxyable.has(`${req.method} ${pathname}`)){res.writeHead(405,{'Cache-Control':'no-store','Allow':[...proxyable].filter(entry=>entry.endsWith(` ${pathname}`)).map(entry=>entry.split(' ')[0]).join(', ')});res.end('Method not allowed.');return;}
   port=identityPort;
  }
  const upstream=http.request({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:{...req.headers,host:req.headers.host}},upstreamRes=>{
   res.writeHead(upstreamRes.statusCode||502,upstreamRes.headers);upstreamRes.pipe(res);
  });
  upstream.on('error',()=>{if(!res.headersSent){res.writeHead(502,{'Cache-Control':'no-store'});res.end('Upstream unavailable.');}else res.destroy();});
  req.pipe(upstream);
 });
}
function request(port,path,method='GET',headers={}){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port,path,method,headers:{host,...headers}},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}));
  });
  req.once('error',reject);req.end();
 });
}
(async()=>{
 const staticHits=[],apiHits=[],accessLogs=[];let authenticated=false;
 const staticServer=http.createServer((req,res)=>{
  staticHits.push({method:req.method,url:req.url,host:req.headers.host});
  if(req.method!=='GET'){res.writeHead(405);res.end();return;}
  res.writeHead(200,{'Cache-Control':'no-cache','Content-Type':req.url.startsWith('/app.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});
  res.end(req.url==='/'?'static-home':`static-asset:${req.url}`);
 });
 const mockApi=async(req,res)=>{
  apiHits.push({method:req.method,url:req.url,host:req.headers.host,origin:req.headers.origin||null,cookie:req.headers.cookie||null});
  if(req.method==='GET'&&req.url==='/login/session'){
   const signedIn=authenticated&&req.headers.cookie===`${sessionName}=${sessionValue}`;
   json(res,200,signedIn?{authenticated:true}:{authenticated:false});return;
  }
  if(req.method==='POST'&&req.url==='/login/start'){
   if(req.headers.origin!==origin||req.headers['sec-fetch-site']!=='same-origin'){json(res,403,{error:'Request rejected.'});return;}
   res.writeHead(303,{'Cache-Control':'no-store','Location':'https://accounts.google.com/o/oauth2/v2/auth?client_id=synthetic&state=synthetic-state','Set-Cookie':pendingCookie});res.end();return;
  }
  if(req.method==='GET'&&req.url.startsWith('/login/callback?')){
   if(req.headers.cookie!==`${pendingName}=${pendingValue}`||!req.url.includes('code=ROUTING_SENTINEL')){json(res,403,{error:'Request rejected.'});return;}
   authenticated=true;
   res.writeHead(303,{'Cache-Control':'no-store','Location':'/login/result?status=complete','Set-Cookie':[clearPending,sessionCookie]});res.end();return;
  }
  if(req.method==='POST'&&req.url==='/login/logout'){
   if(req.headers.origin!==origin||req.headers.cookie!==`${sessionName}=${sessionValue}`){json(res,403,{error:'Request rejected.'});return;}
   authenticated=false;json(res,200,{authenticated:false},{'Set-Cookie':[clearPending,clearSession]});return;
  }
  json(res,404,{error:'Not found.'});
 };
 const identityHandler=createGoogleIdentityTestHandler({origin,api:mockApi,assets:loadMainAppAssets(),panelMode:'identity-test'});
 const identityServer=http.createServer((req,res)=>{void identityHandler(req,res);});
 let gateway;
 try{
  await listen(staticServer);await listen(identityServer);
  gateway=createMockFrontDoor({staticPort:staticServer.address().port,identityPort:identityServer.address().port,logs:accessLogs});
  await listen(gateway);const port=gateway.address().port;

  const home=await request(port,'/');assert.equal(home.status,200);assert.equal(home.body,'static-home');
  const asset=await request(port,'/app.js?v=0123456789abcdef');assert.equal(asset.status,200);assert.equal(asset.body,'static-asset:/app.js?v=0123456789abcdef');
  assert.equal(staticHits.length,2);assert.ok(staticHits.every(hit=>hit.host===host));

  const prepare=await request(port,'/login/prepare');assert.equal(prepare.status,200);assert.equal(prepare.headers['referrer-policy'],'same-origin');assert.equal(prepare.headers['cache-control'],'no-store');assert.match(prepare.body,/action="\/login\/start"/);
  const start=await request(port,'/login/start','POST',{origin,'sec-fetch-site':'same-origin','content-length':'0'});
  assert.equal(start.status,303);assert.equal(start.headers.location,'https://accounts.google.com/o/oauth2/v2/auth?client_id=synthetic&state=synthetic-state');
  assert.deepEqual(start.headers['set-cookie'],[pendingCookie]);
  assert.equal(apiHits.at(-1).host,host);assert.equal(apiHits.at(-1).origin,origin);

  const sentinel='ROUTING_SENTINEL';
  const callback=await request(port,`/login/callback?code=${sentinel}&state=synthetic-state&iss=https%3A%2F%2Faccounts.google.com`,'GET',{cookie:`${pendingName}=${pendingValue}`});
  assert.equal(callback.status,303);assert.equal(callback.headers.location,'/login/result?status=complete');assert.deepEqual(callback.headers['set-cookie'],[clearPending,sessionCookie]);
  assert.equal(apiHits.at(-1).url,`/login/callback?code=${sentinel}&state=synthetic-state&iss=https%3A%2F%2Faccounts.google.com`,'callback query must be forwarded unchanged to the OIDC backend');
  assert.equal(apiHits.at(-1).host,host);assert.equal(apiHits.at(-1).cookie,`${pendingName}=${pendingValue}`);

  const result=await request(port,'/login/result?status=complete');assert.equal(result.status,303);assert.equal(result.headers.location,'/#google-identity');
  const session=await request(port,'/login/session','GET',{cookie:`${sessionName}=${sessionValue}`});assert.deepEqual(JSON.parse(session.body),{authenticated:true});
  const logout=await request(port,'/login/logout','POST',{origin,'cookie':`${sessionName}=${sessionValue}`,'content-length':'0'});assert.equal(logout.status,200);assert.deepEqual(JSON.parse(logout.body),{authenticated:false});
  assert.deepEqual(logout.headers['set-cookie'],[clearPending,clearSession]);

  const unknownBefore=apiHits.length+staticHits.length;
  const unknown=await request(port,'/login/not-configured');assert.equal(unknown.status,404);
  const wrongMethod=await request(port,'/login/start');assert.equal(wrongMethod.status,405);
  assert.equal(apiHits.length+staticHits.length,unknownBefore,'unknown or wrong-method login paths must not fall through to either origin');
  const ambiguousBefore=apiHits.length+staticHits.length;
  for(const alias of [
   `/login%2Fcallback?code=${sentinel}`,
   `/LOGIN/callback?code=${sentinel}`,
   `/%6cogin/callback?code=${sentinel}`,
   `/%256cogin/callback?code=${sentinel}`,
   `/login/%2e%2e/app.js?code=${sentinel}`
  ]){
   const rejected=await request(port,alias);assert.equal(rejected.status,404,`ambiguous login alias must fail closed: ${alias}`);
  }
  assert.equal(apiHits.length+staticHits.length,ambiguousBefore,'encoded, case-folded, multiply-encoded or normalized login aliases must not reach either origin');
  const badHost=await request(port,'/login/session','GET',{host:'untrusted.invalid'});assert.equal(badHost.status,421);
  const badOrigin=await request(port,'/login/start','POST',{origin:'https://attacker.invalid','sec-fetch-site':'cross-site','content-length':'0'});assert.equal(badOrigin.status,403);
  assert.equal(apiHits.at(-1).origin,'https://attacker.invalid','gateway must preserve Origin for backend rejection');

  const logged=JSON.stringify(accessLogs);assert.ok(accessLogs.some(entry=>entry.path==='/login/callback'));
  assert.equal(logged.includes(sentinel),false,'gateway access log must omit callback query');
  assert.equal(logged.includes(pendingValue),false,'gateway access log must omit cookie values');
  assert.equal(logged.includes(sessionValue),false,'gateway access log must omit session tokens');
  console.log('Synthetic path-routing contract passed: static/API dispatch, exact method/path matching with ambiguous-alias rejection, public Host/Origin and cookie forwarding, callback query pass-through with path-only logs; no real edge/provider used');
 }finally{
  await close(gateway);await close(identityServer);await close(staticServer);
 }
})().catch(error=>{console.error(error);process.exitCode=1});
