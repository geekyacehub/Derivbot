'use strict';
// Unmounted HTTP composition for isolated simulations. No listener or trading.
// Not production-ready: CSRF, trusted ingress, logout/unlink races, rate limits,
// provider compatibility, credential/key operations and independent security
// review remain unresolved. Never use with real accounts or credentials.
const {parseCookie}=require('./oauth-routes.cjs');
const SESSION='__Host-dbx_session',PENDING='__Host-dbx_deriv';
const FLAGS='Path=/; Secure; HttpOnly; SameSite=Lax';
const cookie=(value,age)=>`${PENDING}=${value}; ${FLAGS}; Max-Age=${age}`;
const HANDLE=/^[A-Za-z0-9_-]{43}$/;
function createSharedDerivOAuthRoutes({origin,oauth,attempts,sessions,links,unlinker}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||['begin','complete'].some(k=>typeof oauth?.[k]!=='function')||typeof attempts?.cancel!=='function'||typeof sessions?.lookup!=='function'||typeof links?.list!=='function'||typeof unlinker?.unlink!=='function')throw Error('Invalid Deriv routes');
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
 const send=(res,status,body,cookies=[])=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...(cookies.length?{'Set-Cookie':cookies}:{})});res.end(JSON.stringify(body));};
 const redirect=(res,ok)=>{res.writeHead(303,{...headers,Location:ok?'/linked-deriv/result?status=complete':'/linked-deriv/result?status=failed','Set-Cookie':cookie('',0)});res.end();};
 return async function handle(req,res){
  if(typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//'))return false;
  let url;try{url=new URL(req.url,origin);}catch{return false;}
  if(url.origin!==origin||!['/linked-deriv/start','/linked-deriv/accounts','/linked-deriv/unlink','/auth/callback'].includes(url.pathname))return false;
  if(req.headers.host!==base.host||req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')){send(res,403,{error:'Request rejected.'});return true;}
  const post=()=>req.method==='POST'&&!url.search&&req.headers.origin===origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
  const session=parseCookie(req.headers.cookie,SESSION),pending=parseCookie(req.headers.cookie,PENDING);
  try{
   if(url.pathname==='/auth/callback'){
    const states=url.searchParams.getAll('state'),codes=url.searchParams.getAll('code'),errors=url.searchParams.getAll('error');
    if(req.method!=='GET'||!pending||!session||states.length!==1||codes.length>1||errors.length>1||(codes.length===1)===(errors.length===1)){redirect(res,false);return true;}
    const result=await oauth.complete({handle:pending,session,state:states[0],code:codes[0],error:errors[0]});redirect(res,result.ok);return true;
   }
   if(url.pathname==='/linked-deriv/start'){
    if(!post()){send(res,403,{error:'Request rejected.'});return true;}
    if(pending)await attempts.cancel(pending,session);
    const started=await oauth.begin(session);if(!started){send(res,401,{error:'Sign in required.'});return true;}
    let target;try{target=new URL(started.authorizationUrl);}catch{await attempts.cancel(started.handle,session);throw Error('Invalid provider');}
    if(!HANDLE.test(started.handle)||target.origin!=='https://oauth.deriv.com'||target.pathname!=='/oauth2/authorize'||target.username||target.password||target.hash){await attempts.cancel(started.handle,session);throw Error('Invalid provider');}
    res.writeHead(303,{...headers,Location:target.href,'Set-Cookie':cookie(started.handle,300)});res.end();return true;
   }
   if(url.pathname==='/linked-deriv/unlink'){
    if(!post()){send(res,403,{error:'Request rejected.'});return true;}
    if(!await unlinker.unlink(session)){send(res,401,{error:'Sign in required.'});return true;}
    // The version tombstone blocks earlier link attempts; cancellation is best
    // effort after the unlink commits and cannot change its reported outcome.
    if(pending){try{await attempts.cancel(pending,session);}catch{}}
    send(res,200,{linked:false},[cookie('',0)]);return true;
   }
   if(req.method!=='GET'||url.search||(req.headers.origin&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){send(res,403,{error:'Request rejected.'});return true;}
   const user=await sessions.lookup(session);if(!user){send(res,401,{error:'Sign in required.'});return true;}
   const result=await links.list(user.user_id),after=await sessions.lookup(session);
   if(!after||after.user_id!==user.user_id){send(res,401,{error:'Sign in required.'});return true;}
   if(!result.ok){send(res,result.error==='reauthorize'?401:503,{error:result.error==='reauthorize'?'Deriv authorization required.':'Account information unavailable.'});return true;}
   send(res,200,{accounts:result.accounts});return true;
  }catch{send(res,503,{error:'Deriv linking temporarily unavailable.'},[cookie('',0)]);return true;}
 };
}
module.exports={createSharedDerivOAuthRoutes};
