'use strict';

// Authentication HTTP handler, not a complete application or production server.
// Mount only on HTTPS, behind an ingress that does not retain callback URLs.
const {parseOpaqueCookie:parseCookie}=require('./opaque-cookie.cjs');
const PENDING_COOKIE = '__Host-deriv_oauth';
const SESSION_COOKIE = '__Host-deriv_session';
const COOKIE_FLAGS = 'Path=/; Secure; HttpOnly; SameSite=Lax';
const RETURN_TARGET_TTL_MS=5*60*1000;
const clearCookie = name => `${name}=; ${COOKIE_FLAGS}; Max-Age=0`;
const cookie = (name, value, maxAge) => `${name}=${value}; ${COOKIE_FLAGS}; Max-Age=${maxAge}`;

function createOAuthRoutes({ manager, origin, now = Date.now, resultPath = '/auth/result', clientOrigins = [origin], returnUrls = {}, fallbackReturnUrl } = {}) {
  let base;
  try { base = new URL(origin); } catch { throw new Error('Invalid public origin'); }
  if (!['/auth/result','/oauth-preview'].includes(resultPath)) throw new Error('Invalid result path');
  if (base.origin !== origin || (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1'].includes(base.hostname))) || manager?.redirectUri !== `${origin}/auth/callback` || typeof now !== 'function' || !Array.isArray(clientOrigins) || !returnUrls || typeof returnUrls !== 'object' || Array.isArray(returnUrls)) throw new Error('Invalid OAuth routes configuration');
  const allowedOrigins = new Set([origin]);
  for (const value of clientOrigins) {
    let candidate;try { candidate = new URL(value); } catch { throw new Error('Invalid OAuth client origin'); }
    if (candidate.origin !== value || candidate.username || candidate.password || candidate.pathname !== '/' || candidate.search || candidate.hash || (candidate.protocol !== 'https:' && !(candidate.protocol === 'http:' && ['localhost','127.0.0.1'].includes(candidate.hostname)))) throw new Error('Invalid OAuth client origin');
    allowedOrigins.add(candidate.origin);
  }
  const configuredReturns = new Map();
  for (const [clientOrigin, value] of Object.entries(returnUrls)) {
    if (!allowedOrigins.has(clientOrigin) || typeof value !== 'string') throw new Error('Invalid OAuth return URL');
    let target;try { target = new URL(value); } catch { throw new Error('Invalid OAuth return URL'); }
    if (target.origin !== clientOrigin || target.username || target.password || target.search || target.hash || (target.protocol !== 'https:' && !(target.protocol === 'http:' && ['localhost','127.0.0.1'].includes(target.hostname)))) throw new Error('Invalid OAuth return URL');
    configuredReturns.set(clientOrigin,target.href);
  }
  let defaultReturn=configuredReturns.get(origin)||new URL(resultPath,origin).href;
  if(fallbackReturnUrl!==undefined){
    if(typeof fallbackReturnUrl!=='string')throw new Error('Invalid OAuth fallback URL');
    let target;try{target=new URL(fallbackReturnUrl);}catch{throw new Error('Invalid OAuth fallback URL');}
    if(!allowedOrigins.has(target.origin)||target.username||target.password||target.search||target.hash||(target.protocol!=='https:'&&!(target.protocol==='http:'&&['localhost','127.0.0.1'].includes(target.hostname))))throw new Error('Invalid OAuth fallback URL');
    defaultReturn=target.href;
  }
  const returnTargets = new Map();
  const isSameSite = value => !value || value === 'same-origin' || value === 'same-site';
  const sameOriginPost = req => allowedOrigins.has(req.headers.origin) && isSameSite(req.headers['sec-fetch-site']) && !req.headers['transfer-encoding'] && (!req.headers['content-length'] || req.headers['content-length'] === '0');
  const selectReturnTarget = req => configuredReturns.get(req.headers.origin) || resultPath;
  const resolveReturnTarget = handle => {
    const record = typeof handle === 'string' ? returnTargets.get(handle) : null;
    return record?.url||defaultReturn;
  };
  const redirectLocation = (target,status) => {
    const url = new URL(target,origin);
    if (!allowedOrigins.has(url.origin) || url.username || url.password || url.hash) throw new Error('Invalid OAuth return target');
    url.searchParams.set('status',status);
    return url.origin === origin ? url.pathname + url.search : url.href;
  };
  const write = (res, status, body, cookies = []) => {
    res.writeHead(status, {
      'Cache-Control':'no-store', 'Pragma':'no-cache', 'Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",
      'Content-Type':'application/json; charset=utf-8', ...(cookies.length ? {'Set-Cookie':cookies} : {})
    });
    res.end(JSON.stringify(body));
  };
  return async function oauthRoutes(req, res) {
    if (typeof req.url !== 'string' || req.url.length > 8192 || !req.url.startsWith('/') || req.url.startsWith('//')) {write(res,400,{error:'Invalid request'}); return true;}
    let url; try {url = new URL(req.url, origin);} catch {write(res,400,{error:'Invalid request'});return true;}
    if (!['/auth/start','/auth/callback','/auth/result','/auth/session','/auth/logout'].includes(url.pathname)) return false;
    const callbackRedirect = (success, cookies, target) => {
      res.writeHead(303, {Location:redirectLocation(target,success?'complete':'failed'), 'Set-Cookie':cookies, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'", 'X-Content-Type-Options':'nosniff'});
      res.end();
    };
    const failedCallback = async handle => {
      const target=resolveReturnTarget(handle);
      if(typeof handle==='string'){
        try{await manager.cancel(handle);}catch{}
        returnTargets.delete(handle);
      }
      callbackRedirect(false,[clearCookie(PENDING_COOKIE)],target);
    };
    let callbackSession=null;
    try {
      if (url.pathname === '/auth/start') {
        if (req.method !== 'POST' || url.search || !sameOriginPost(req)) {write(res,403,{error:'Request rejected.'}); return true;}
        const previous=parseCookie(req.headers.cookie,PENDING_COOKIE);
        if(previous){await manager.cancel(previous);returnTargets.delete(previous);}
        const pending = await manager.begin();
        let current;try { current = now(); } catch { throw Error('Invalid server clock'); }
        if(!Number.isSafeInteger(current)||current<0)throw Error('Invalid server clock');
        for(const [handle,record] of returnTargets)if(current>=record.expiresAt)returnTargets.delete(handle);
        returnTargets.set(pending.handle,{url:selectReturnTarget(req),expiresAt:current+RETURN_TARGET_TTL_MS});
        if (req.headers.accept === 'application/json') {
          write(res,200,{authorizationUrl:pending.authorizationUrl},[cookie(PENDING_COOKIE,pending.handle,300)]); return true;
        }
        res.writeHead(303, {Location:pending.authorizationUrl, 'Set-Cookie':cookie(PENDING_COOKIE,pending.handle,300), 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'", 'X-Content-Type-Options':'nosniff'});
        res.end(); return true;
      }
      if (url.pathname === '/auth/callback') {
        const handle=parseCookie(req.headers.cookie,PENDING_COOKIE);
        const target=resolveReturnTarget(handle);
        if (req.method !== 'GET') {await failedCallback(handle);return true;}
        const states=url.searchParams.getAll('state'), codes=url.searchParams.getAll('code'), errors=url.searchParams.getAll('error');
        if (!handle || states.length !== 1 || codes.length > 1 || errors.length > 1 || (codes.length === 1 && errors.length === 1) || (codes.length === 0 && errors.length === 0)) {await failedCallback(handle);return true;}
        const result=await manager.complete({handle,state:states[0],code:codes[0],error:errors[0]});
        if (!result.ok) {await failedCallback(handle);return true;}
        callbackSession=result.session;
        const current=now(), maxAge=Math.floor((result.expires-current)/1000);
        if (!Number.isFinite(current) || !Number.isFinite(maxAge) || maxAge < 1 || maxAge > 28800) {await manager.logout(result.session);callbackSession=null;await failedCallback(handle);return true;}
        const oldSession=parseCookie(req.headers.cookie,SESSION_COOKIE); if(oldSession) await manager.logout(oldSession);
        returnTargets.delete(handle);
        // This handler creates a server-side session; redirect to the whitelisted
        // UI origin that initiated the request. Never reflect a caller-supplied URL.
        callbackRedirect(true,[clearCookie(PENDING_COOKIE),cookie(SESSION_COOKIE,result.session,maxAge)],target);callbackSession=null; return true;
      }
      if (url.pathname === '/auth/result') {
        if (req.method !== 'GET' || url.searchParams.size !== 1 || !['complete','failed'].includes(url.searchParams.get('status'))) {write(res,400,{error:'Request rejected.'});return true;}
        const status=url.searchParams.get('status');
        const session=status==='complete' ? await manager.getSession(parseCookie(req.headers.cookie,SESSION_COOKIE)) : null;
        write(res,200,session?{authenticated:true,message:'OAuth session created; account connection is not yet available.'}:{authenticated:false,message:'Login not completed.'}); return true;
      }
      if (url.pathname === '/auth/session') {
        if (req.method !== 'GET' || url.search) {write(res,405,{error:'Request rejected.'});return true;}
        const id=parseCookie(req.headers.cookie,SESSION_COOKIE), session=await manager.getSession(id);
        write(res,200,session?{authenticated:true,expires:session.expires}:{authenticated:false}); return true;
      }
      if (req.method !== 'POST' || url.search || !sameOriginPost(req)) {write(res,403,{error:'Request rejected.'});return true;}
      const id=parseCookie(req.headers.cookie,SESSION_COOKIE);if(id) await manager.logout(id);
      const pending=parseCookie(req.headers.cookie,PENDING_COOKIE);
      if(pending){await manager.cancel(pending);returnTargets.delete(pending);}
      write(res,200,{authenticated:false},[clearCookie(SESSION_COOKIE),clearCookie(PENDING_COOKIE)]); return true;
    } catch {
      if(callbackSession)try{await manager.logout(callbackSession);}catch{}
      if(url.pathname==='/auth/callback') await failedCallback(parseCookie(req.headers.cookie,PENDING_COOKIE));
      else write(res,503,{error:'Authentication temporarily unavailable.'},[clearCookie(PENDING_COOKIE)]);
      return true;
    }
  };
}
module.exports={createOAuthRoutes,parseCookie,SESSION_COOKIE};
