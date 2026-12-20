'use strict';

// Google sign-in smoke-test web server. This is deliberately not the shared
// account backend: it has no database, account-link route, Deriv socket, or trade
// path. Its in-memory sessions are disposable and must not be treated as durable
// authentication. Restrict the Google app to test users and review host access
// logging before exposing this service publicly.
const http=require('node:http');
const crypto=require('node:crypto');
const {createDeviceLoginRoutes}=require('./device-login-routes.cjs');
const WINDOW_MS=60_000,MAX_STARTS=10,MAX_SESSIONS=100;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const HEADERS={
 'Cache-Control':'no-store',
 'Content-Security-Policy':"default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff',
 'X-Frame-Options':'DENY'
};
const HOME='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google sign-in test</title></head><body><main><h1>Google sign-in test</h1><p>Temporary test only. This page does not connect a Deriv account or place trades.</p><form method="get" action="/login/start"><button type="submit">Continue with Google</button></form></main></body></html>';
const COMPLETE='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign-in test complete</title></head><body><main><h1>Google sign-in succeeded</h1><p>This smoke test did not save your email or connect a Deriv account.</p><form method="post" action="/login/logout"><button type="submit">Clear test session</button></form><p><a href="/">Return</a></p></main></body></html>';
const FAILED='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign-in test failed</title></head><body><main><h1>Google sign-in did not complete</h1><p>No account information was saved. Return to the test page and try again.</p><p><a href="/">Return</a></p></main></body></html>';
function createSmokeSessions({now=Date.now}={}){
 if(typeof now!=='function')throw Error('Invalid session clock');
 const sessions=new Map();
 function time(){const value=now();if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid session clock');return value;}
 function prune(t){for(const [token,entry] of sessions)if(t>=entry.expiresAt)sessions.delete(token);}
 async function issue(userId){
  if(userId!=='google-login-smoke')throw Error('Invalid smoke identity');
  const t=time();prune(t);if(sessions.size>=MAX_SESSIONS)throw Error('Smoke session capacity reached');
  const token=crypto.randomBytes(32).toString('base64url'),expiresAt=t+30*60_000;
  sessions.set(token,{expiresAt});return {token,maxAge:30*60};
 }
 async function lookup(token){
  if(typeof token!=='string'||!TOKEN.test(token))return null;
  const t=time();prune(t);const entry=sessions.get(token);
  return entry?{user_id:'google-login-smoke',expires_at:new Date(entry.expiresAt).toISOString()}:null;
 }
 async function revoke(token){
  if(typeof token!=='string'||!TOKEN.test(token))return false;
  return sessions.delete(token);
 }
 return {issue,lookup,revoke};
}
function createGoogleLoginSmokeServer({origin,login,now=Date.now}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid Google smoke origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||!login||['begin','complete','cancel'].some(k=>typeof login[k]!=='function')||typeof now!=='function')throw Error('Invalid Google smoke server configuration');
 const routes=createDeviceLoginRoutes({origin,login,sessions:createSmokeSessions({now}),allowGetLoginStart:true});
 let windowStart=0,starts=0;
 function send(res,status,body,contentType='text/html; charset=utf-8',extra={}){
  res.writeHead(status,{...HEADERS,'Content-Type':contentType,...extra});res.end(body);
 }
 function hasBody(req){return Boolean(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'));}
 const server=http.createServer((req,res)=>{
  void (async()=>{
   if(typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')||req.headers.host!==base.host||hasBody(req)){
    send(res,403,'Request rejected.');return;
   }
   let url;try{url=new URL(req.url,origin);}catch{send(res,400,'Request rejected.');return;}
   if(url.origin!==origin){send(res,403,'Request rejected.');return;}
   if(req.method==='GET'&&url.pathname==='/'&&!url.search){send(res,200,HOME);return;}
   if(req.method==='GET'&&url.pathname==='/health'&&!url.search){send(res,200,'ok','text/plain; charset=utf-8');return;}
   if(req.method==='GET'&&url.pathname==='/login/result'&&url.searchParams.getAll('status').length===1&&[...url.searchParams.keys()].every(k=>k==='status')){
    const status=url.searchParams.get('status');
    if(status==='complete'){send(res,200,COMPLETE);return;}
    if(status==='failed'){send(res,200,FAILED);return;}
   }
   if((req.method==='GET'||req.method==='POST')&&url.pathname==='/login/start'){
    const t=now();if(!Number.isSafeInteger(t)||t<0){send(res,503,'Service unavailable.');return;}
    if(t<windowStart||t-windowStart>=WINDOW_MS){windowStart=t;starts=0;}
    if(starts>=MAX_STARTS){send(res,429,'Too many sign-in attempts. Try again later.','text/plain; charset=utf-8',{'Retry-After':'60'});return;}
    starts++;
   }
   if(await routes(req,res))return;
   send(res,404,'Not found.');
  })().catch(()=>{if(!res.headersSent)send(res,503,'Service unavailable.');else res.end();});
 });
 server.headersTimeout=15_000;server.requestTimeout=15_000;server.keepAliveTimeout=5_000;server.maxHeadersCount=64;
 return server;
}
module.exports={createGoogleLoginSmokeServer,createSmokeSessions};
