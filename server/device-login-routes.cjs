'use strict';

// Unmounted test-only HTTP handler. It is NOT the live app, not production
// authentication and never handles Deriv credentials or sends orders.
const {parseCookie}=require('./oauth-routes.cjs');
const PENDING='__Host-dbx_login', SESSION='__Host-dbx_session';
const FLAGS='Path=/; Secure; HttpOnly; SameSite=Lax';
const setCookie=(name,value,maxAge)=>`${name}=${value}; ${FLAGS}; Max-Age=${maxAge}`;
const clear=name=>setCookie(name,'',0);
function createDeviceLoginRoutes({origin,login,sessions,allowGetLoginStart=false,allowGetSmokeLogout=false}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||!login||['begin','complete','cancel'].some(k=>typeof login[k]!=='function')||!sessions||['issue','lookup','revoke'].some(k=>typeof sessions[k]!=='function')||typeof allowGetLoginStart!=='boolean'||typeof allowGetSmokeLogout!=='boolean')throw Error('Invalid login routes');
 const inflight=new Map();
 function cancel(handle){if(!handle)return;login.cancel(handle);const rec=inflight.get(handle);if(rec)rec.cancelled=true;}
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
 function send(res,status,body,cookies=[]){res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...(cookies.length?{'Set-Cookie':cookies}:{})});res.end(JSON.stringify(body));}
 function redirect(res,ok,cookies){res.writeHead(303,{...headers,Location:ok?'/login/result?status=complete':'/login/result?status=failed','Set-Cookie':cookies});res.end();}
 return async function handle(req,res){
  if(typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//'))return false;
  let url;try{url=new URL(req.url,origin);}catch{return false;}
  if(url.origin!==origin||!['/login/start','/login/callback','/login/session','/login/logout'].includes(url.pathname))return false;
  const body=req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0');
  if(req.headers.host!==base.host||body){send(res,403,{error:'Request rejected.'});return true;}
  const post=()=>req.method==='POST'&&!url.search&&req.headers.origin===origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
  // The test-only smoke page may initiate OAuth with a top-level GET. OIDC
  // state is still bound to its host-only pending cookie; keep this opt-in for
  // smoke only and reject query/body variants. Host validation happens above.
  const getLoginStart=()=>allowGetLoginStart&&req.method==='GET'&&!url.search&&!body;
  // Clearing a disposable smoke session has no durable account effect. Allow a
  // top-level GET only in the smoke service to avoid browser form-submit issues.
  const getSmokeLogout=()=>allowGetSmokeLogout&&req.method==='GET'&&!url.search&&!body;
  const pending=()=>parseCookie(req.headers.cookie,PENDING),session=()=>parseCookie(req.headers.cookie,SESSION);
  try{
   if(url.pathname==='/login/start'){
    if(!post()&&!getLoginStart()){send(res,403,{error:'Request rejected.'});return true;}
    cancel(pending());const started=await login.begin();
    const target=new URL(started.authorizationUrl);
    if(target.protocol!=='https:'||target.username||target.password||typeof started.handle!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(started.handle)){cancel(started.handle);throw Error('Invalid provider response');}
    res.writeHead(303,{...headers,Location:target.href,'Set-Cookie':setCookie(PENDING,started.handle,300)});res.end();return true;
   }
   if(url.pathname==='/login/session'){
    if(req.method!=='GET'||url.search||(req.headers.origin&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){send(res,403,{error:'Request rejected.'});return true;}
    const current=await sessions.lookup(session());send(res,200,current?{authenticated:true,expiresAt:current.expires_at}:{authenticated:false});return true;
   }
   if(url.pathname==='/login/logout'){
    const smokeGet=getSmokeLogout();
    if(!post()&&!smokeGet){send(res,403,{error:'Request rejected.'});return true;}
    cancel(pending());await sessions.revoke(session());
    if(smokeGet){res.writeHead(303,{...headers,Location:'/', 'Set-Cookie':[clear(PENDING),clear(SESSION)]});res.end();return true;}
    send(res,200,{authenticated:false},[clear(PENDING),clear(SESSION)]);return true;
   }
   if(req.method!=='GET'){redirect(res,false,[clear(PENDING)]);return true;}
   const handle=pending();if(!handle||inflight.has(handle)){redirect(res,false,[clear(PENDING)]);return true;}
   const rec={cancelled:false};inflight.set(handle,rec);let issued;
   try{
    const result=await login.complete({handle,callbackUrl:url.href});
    if(!result.ok||rec.cancelled){redirect(res,false,[clear(PENDING)]);return true;}
    const old=session();if(old)await sessions.revoke(old);
    issued=await sessions.issue(result.userId);
    if(rec.cancelled){await sessions.revoke(issued.token);redirect(res,false,[clear(PENDING),clear(SESSION)]);return true;}
    redirect(res,true,[clear(PENDING),setCookie(SESSION,issued.token,issued.maxAge)]);return true;
   }finally{inflight.delete(handle);}
  }catch{send(res,503,{error:'Login temporarily unavailable.'},[clear(PENDING)]);return true;}
 };
}
module.exports={createDeviceLoginRoutes};
