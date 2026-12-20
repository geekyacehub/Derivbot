'use strict';
// Unmounted TEST-ONLY handler for shared OIDC. Never expose publicly or use real
// credentials. Secure key management, deployment, abuse limits, real provider
// validation, recovery, logging/privacy, cleanup, browser races and independent
// review remain unresolved. It has no Deriv or trading capabilities.
const {parseOpaqueCookie:parseCookie}=require('./opaque-cookie.cjs');
const PENDING='__Host-dbx_login',SESSION='__Host-dbx_session';
const FLAGS='Path=/; Secure; HttpOnly; SameSite=Lax';
const cookie=(name,value,maxAge)=>`${name}=${value}; ${FLAGS}; Max-Age=${maxAge}`;
const clear=name=>cookie(name,'',0);
function createSharedDeviceLoginRoutes({origin,login,sessions,localTestProviderOrigin}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||!login||['begin','complete','cancelForLogout'].some(k=>typeof login[k]!=='function')||!sessions||['lookup','revoke'].some(k=>typeof sessions[k]!=='function'))throw Error('Invalid login routes');
 // Production-shaped composition is Google-only. The sole override is for an
 // isolated loopback test provider; never configure it on a public service.
 let authorizationOrigin='https://accounts.google.com',authorizationPath='/o/oauth2/v2/auth';
 if(localTestProviderOrigin!==undefined){
  let test;try{test=new URL(localTestProviderOrigin);}catch{throw Error('Invalid test provider');}
  if(test.protocol!=='https:'||test.hostname!=='127.0.0.2'||test.origin!==localTestProviderOrigin||test.username||test.password)throw Error('Invalid test provider');
  authorizationOrigin=test.origin;authorizationPath='/mock-provider';
 }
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
  const pending=()=>parseCookie(req.headers.cookie,PENDING),session=()=>parseCookie(req.headers.cookie,SESSION);
  try{
   if(url.pathname==='/login/start'){
    if(!post()){send(res,403,{error:'Request rejected.'});return true;}
    const old=pending();if(old)await login.cancelForLogout(old);
    const started=await login.begin();let target;
    try{target=new URL(started.authorizationUrl);}catch{await login.cancelForLogout(started.handle);throw Error('Invalid provider response');}
    if(target.origin!==authorizationOrigin||target.pathname!==authorizationPath||target.username||target.password||target.hash||typeof started.handle!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(started.handle)){await login.cancelForLogout(started.handle);throw Error('Invalid provider response');}
    res.writeHead(303,{...headers,Location:target.href,'Set-Cookie':cookie(PENDING,started.handle,300)});res.end();return true;
   }
   if(url.pathname==='/login/session'){
    if(req.method!=='GET'||url.search||(req.headers.origin&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){send(res,403,{error:'Request rejected.'});return true;}
    const current=await sessions.lookup(session());send(res,200,current?{authenticated:true,expiresAt:current.expires_at}:{authenticated:false});return true;
   }
   if(url.pathname==='/login/logout'){
    if(!post()){send(res,403,{error:'Request rejected.'});return true;}
    const handle=pending();if(handle)await login.cancelForLogout(handle);
    await sessions.revoke(session());send(res,200,{authenticated:false},[clear(PENDING),clear(SESSION)]);return true;
   }
   if(req.method!=='GET'){redirect(res,false,[clear(PENDING)]);return true;}
   const handle=pending();if(!handle){redirect(res,false,[clear(PENDING)]);return true;}
   const result=await login.complete({handle,callbackUrl:url.href});
   if(!result.ok){redirect(res,false,[clear(PENDING)]);return true;}
   // The shared login has already issued a session atomically. Never issue a
   // second token here. On replacement errors, try to invalidate the new one.
   try{
    const old=session();if(old)await sessions.revoke(old);
    if(!await sessions.lookup(result.session.token)){redirect(res,false,[clear(PENDING),clear(SESSION)]);return true;}
    redirect(res,true,[clear(PENDING),cookie(SESSION,result.session.token,result.session.maxAge)]);return true;
   }catch(e){try{await login.cancelForLogout(handle);}catch{}throw e;}
  }catch{send(res,503,{error:'Login temporarily unavailable.'});return true;}
 };
}
module.exports={createSharedDeviceLoginRoutes};
