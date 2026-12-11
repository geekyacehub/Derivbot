'use strict';

// Authentication HTTP handler, not a complete application or production server.
// Mount only on the same HTTPS origin as the site, behind a redacting proxy.
const PENDING_COOKIE = '__Host-deriv_oauth';
const SESSION_COOKIE = '__Host-deriv_session';
const COOKIE_FLAGS = 'Path=/; Secure; HttpOnly; SameSite=Lax';
const clearCookie = name => `${name}=; ${COOKIE_FLAGS}; Max-Age=0`;
const cookie = (name, value, maxAge) => `${name}=${value}; ${COOKIE_FLAGS}; Max-Age=${maxAge}`;
const OPAQUE = /^[A-Za-z0-9_-]{43}$/;

function parseCookie(header, name) {
  if (typeof header !== 'string' || header.length > 8192) return null;
  const found = [];
  for (const piece of header.split(';')) {
    const i = piece.indexOf('=');
    if (i < 0 || piece.slice(0,i).trim() !== name) continue;
    found.push(piece.slice(i+1).trim());
  }
  return found.length === 1 && OPAQUE.test(found[0]) ? found[0] : null;
}

function createOAuthRoutes({ manager, origin, now = Date.now, resultPath = '/auth/result' }) {
  let base;
  try { base = new URL(origin); } catch { throw new Error('Invalid public origin'); }
  if (!['/auth/result','/oauth-preview'].includes(resultPath)) throw new Error('Invalid result path');
  if (base.origin !== origin || (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1'].includes(base.hostname))) || manager?.redirectUri !== `${origin}/auth/callback` || typeof now !== 'function') throw new Error('Invalid OAuth routes configuration');
  const sameOriginPost = req => req.headers.origin === origin && (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin') && !req.headers['transfer-encoding'] && (!req.headers['content-length'] || req.headers['content-length'] === '0');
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
    const callbackRedirect = (success, cookies) => {
      res.writeHead(303, {Location:resultPath+(success?'?status=complete':'?status=failed'), 'Set-Cookie':cookies, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'", 'X-Content-Type-Options':'nosniff'});
      res.end();
    };
    const genericFailure = () => callbackRedirect(false,[clearCookie(PENDING_COOKIE)]);
    try {
      if (url.pathname === '/auth/start') {
        if (req.method !== 'POST' || url.search || !sameOriginPost(req)) {write(res,403,{error:'Request rejected.'}); return true;}
        manager.cancel(parseCookie(req.headers.cookie,PENDING_COOKIE));
        const pending = manager.begin();
        if (req.headers.accept === 'application/json') {
          write(res,200,{authorizationUrl:pending.authorizationUrl},[cookie(PENDING_COOKIE,pending.handle,300)]); return true;
        }
        res.writeHead(303, {Location:pending.authorizationUrl, 'Set-Cookie':cookie(PENDING_COOKIE,pending.handle,300), 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'", 'X-Content-Type-Options':'nosniff'});
        res.end(); return true;
      }
      if (url.pathname === '/auth/callback') {
        if (req.method !== 'GET') {genericFailure();return true;}
        const handle=parseCookie(req.headers.cookie,PENDING_COOKIE);
        const states=url.searchParams.getAll('state'), codes=url.searchParams.getAll('code'), errors=url.searchParams.getAll('error');
        if (!handle || states.length !== 1 || codes.length > 1 || errors.length > 1 || (codes.length === 1 && errors.length === 1) || (codes.length === 0 && errors.length === 0)) {genericFailure();return true;}
        const result=await manager.complete({handle,state:states[0],code:codes[0],error:errors[0]});
        if (!result.ok) {genericFailure();return true;}
        const current=now(), maxAge=Math.floor((result.expires-current)/1000);
        if (!Number.isFinite(current) || !Number.isFinite(maxAge) || maxAge < 1 || maxAge > 28800) {manager.logout(result.session);genericFailure();return true;}
        const oldSession=parseCookie(req.headers.cookie,SESSION_COOKIE); if(oldSession) manager.logout(oldSession);
        // This isolated handler intentionally has no UI or trading connection yet.
        callbackRedirect(true,[clearCookie(PENDING_COOKIE),cookie(SESSION_COOKIE,result.session,maxAge)]); return true;
      }
      if (url.pathname === '/auth/result') {
        if (req.method !== 'GET' || url.searchParams.size !== 1 || !['complete','failed'].includes(url.searchParams.get('status'))) {write(res,400,{error:'Request rejected.'});return true;}
        const status=url.searchParams.get('status');
        const session=status==='complete' && manager.getSession(parseCookie(req.headers.cookie,SESSION_COOKIE));
        write(res,200,session?{authenticated:true,message:'OAuth session created; account connection is not yet available.'}:{authenticated:false,message:'Login not completed.'}); return true;
      }
      if (url.pathname === '/auth/session') {
        if (req.method !== 'GET' || url.search) {write(res,405,{error:'Request rejected.'});return true;}
        const id=parseCookie(req.headers.cookie,SESSION_COOKIE), session=manager.getSession(id);
        write(res,200,session?{authenticated:true,expires:session.expires}:{authenticated:false}); return true;
      }
      if (req.method !== 'POST' || url.search || !sameOriginPost(req)) {write(res,403,{error:'Request rejected.'});return true;}
      const id=parseCookie(req.headers.cookie,SESSION_COOKIE);if(id) manager.logout(id);
      manager.cancel(parseCookie(req.headers.cookie,PENDING_COOKIE));
      write(res,200,{authenticated:false},[clearCookie(SESSION_COOKIE),clearCookie(PENDING_COOKIE)]); return true;
    } catch {if(url.pathname==='/auth/callback') genericFailure();else write(res,503,{error:'Authentication temporarily unavailable.'},[clearCookie(PENDING_COOKIE)]);return true;}
  };
}
module.exports={createOAuthRoutes,parseCookie,SESSION_COOKIE};
