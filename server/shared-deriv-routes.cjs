'use strict';

// Experimental, unmounted read-only routes. Not suitable for production:
// pending transactions remain process-local and storage is not reviewed,
// there is no hosted credential vault, durable revocation, reviewed ingress,
// rate limiting, trading worker, or real-provider validation. The handler must
// only be mounted behind an HTTPS server that rejects request bodies, redacts
// callback query strings/cookies and protects against abuse.
const {parseCookie}=require('./oauth-routes.cjs');
const DEVICE='__Host-dbx_session',PENDING='__Host-dbx_deriv';
const FLAGS='Path=/; Secure; HttpOnly; SameSite=Lax';
const cookie=(name,value,max)=>`${name}=${value}; ${FLAGS}; Max-Age=${max}`;
const clear=()=>cookie(PENDING,'',0);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HANDLE=/^[A-Za-z0-9_-]{43}$/;
const MAX_PENDING=1000, TTL=300000;
function createSharedDerivRoutes({origin,sessions,manager,links,now=Date.now}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||manager?.redirectUri!==origin+'/auth/callback'||['begin','complete','cancel','logout'].some(k=>typeof manager[k]!=='function')||typeof sessions?.lookup!=='function'||['version','bind','invalidate','unlink','list'].some(k=>typeof links?.[k]!=='function')||typeof now!=='function')throw Error('Invalid shared Deriv routes');
 const pending=new Map();
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
 const send=(res,status,body,cookies=[])=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...(cookies.length?{'Set-Cookie':cookies}:{})});res.end(JSON.stringify(body));};
 const redirect=(res,ok)=>{res.writeHead(303,{...headers,Location:ok?'/linked-deriv/result?status=complete':'/linked-deriv/result?status=failed','Set-Cookie':clear()});res.end();};
 const time=()=>{const value=now();if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid clock');return value;};
 function cancel(handle){if(!handle)return;const record=pending.get(handle);if(record)record.cancelled=true;manager.cancel(handle);pending.delete(handle);}
 function prune(t){for(const [handle,r] of pending)if(t<r.created||t>=r.expires)cancel(handle);}
 async function identity(token){const row=await sessions.lookup(token);return row&&typeof row.user_id==='string'&&UUID.test(row.user_id)?row.user_id:null;}
 return async function handle(req,res){
  if(typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//'))return false;
  let url;try{url=new URL(req.url,origin);}catch{return false;}
  if(url.origin!==origin||!['/linked-deriv/start','/auth/callback','/linked-deriv/accounts','/linked-deriv/unlink'].includes(url.pathname))return false;
  if(req.headers.host!==base.host||req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')){send(res,403,{error:'Request rejected.'});return true;}
  const post=()=>req.method==='POST'&&!url.search&&req.headers.origin===origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
  const token=parseCookie(req.headers.cookie,DEVICE), handle=parseCookie(req.headers.cookie,PENDING);
  try{
   prune(time());
   if(url.pathname==='/linked-deriv/start'){
    if(!post()){send(res,403,{error:'Request rejected.'});return true;}
    const user=await identity(token);if(!user){send(res,401,{error:'Sign in required.'});return true;}
    cancel(handle);
    const expectedVersion=await links.version(user);
    if(await identity(token)!==user){send(res,401,{error:'Sign in required.'});return true;}
    if(pending.size>=MAX_PENDING){send(res,503,{error:'Linking temporarily unavailable.'});return true;}
    const entry=manager.begin();const destination=new URL(entry.authorizationUrl);
    if(!HANDLE.test(entry.handle)||destination.origin!=='https://oauth.deriv.com'||destination.pathname!=='/oauth2/authorize'||destination.username||destination.password||destination.hash){manager.cancel(entry.handle);throw Error('Invalid authorization URL');}
    const created=time();pending.set(entry.handle,{user,device:token,expectedVersion,created,expires:created+TTL,cancelled:false});
    res.writeHead(303,{...headers,Location:destination.href,'Set-Cookie':cookie(PENDING,entry.handle,300)});res.end();return true;
   }
   if(url.pathname==='/auth/callback'){
    if(req.method!=='GET'){redirect(res,false);return true;}
    const rec=handle&&pending.get(handle);const states=url.searchParams.getAll('state'),codes=url.searchParams.getAll('code'),errors=url.searchParams.getAll('error');
    if(!rec||rec.device!==token||states.length!==1||codes.length>1||errors.length>1||(codes.length===1)===(errors.length===1)){redirect(res,false);return true;}
    // Consume before exchange; hold the record locally so cancellation and the
    // post-exchange user check can reject a stale or signed-out device.
    if(rec.inFlight){redirect(res,false);return true;}rec.inFlight=true;
    let result,boundVersion,completed=false;
    try{
     if(await identity(token)!==rec.user||rec.cancelled||time()<rec.created||time()>=rec.expires){cancel(handle);redirect(res,false);return true;}
     result=await manager.complete({handle,state:states[0],code:codes[0],error:errors[0]});
     const sameUser=await identity(token)===rec.user;
     if(!result.ok||!sameUser||rec.cancelled||time()<rec.created||time()>=rec.expires||pending.get(handle)!==rec){if(result.ok)manager.logout(result.session);redirect(res,false);return true;}
     const linked=await links.bind(rec.user,result.session,rec.expectedVersion);
     if(!linked.ok){redirect(res,false);return true;}
     boundVersion=linked.version;
     if(await identity(token)!==rec.user||rec.cancelled||time()<rec.created||time()>=rec.expires||pending.get(handle)!==rec){
      await links.invalidate(rec.user,boundVersion);boundVersion=undefined;redirect(res,false);return true;
     }
     completed=true;redirect(res,true);return true;
    }finally{
     if(boundVersion&&!completed){try{await links.invalidate(rec.user,boundVersion);}catch{/* DB outcome requires manual reconciliation. */}}
     if(result?.ok)manager.logout(result.session);
     if(pending.get(handle)===rec)pending.delete(handle);
    }
   }
   if(url.pathname==='/linked-deriv/unlink'){
    if(!post()){send(res,403,{error:'Request rejected.'});return true;}
    const user=await identity(token);if(!user){send(res,401,{error:'Sign in required.'});return true;}
    // Cancel every pending link initiated by this user to prevent a delayed
    // callback from undoing an explicit unlink in this process.
    for(const [key,rec] of pending)if(rec.user===user)cancel(key);
    await links.unlink(user);send(res,200,{linked:false},[clear()]);return true;
   }
   if(req.method!=='GET'||url.search||(req.headers.origin&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){send(res,403,{error:'Request rejected.'});return true;}
   const user=await identity(token);if(!user){send(res,401,{error:'Sign in required.'});return true;}
   const result=await links.list(user);
   if(await identity(token)!==user){send(res,401,{error:'Sign in required.'});return true;}
   if(!result.ok){send(res,result.error==='reauthorize'?401:503,{error:result.error==='reauthorize'?'Deriv authorization required.':'Account information unavailable.'});return true;}
   send(res,200,{accounts:result.accounts});return true;
  }catch{send(res,503,{error:'Deriv linking temporarily unavailable.'},[clear()]);return true;}
 };
}
module.exports={createSharedDerivRoutes};
