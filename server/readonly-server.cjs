'use strict';

// Isolated OAuth test composition. It does not integrate the main UI or permit
// trading. A preview-only mode avoids serving the unrelated legacy app.
const http=require('node:http');
const https=require('node:https');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createOAuthRoutes,parseCookie,SESSION_COOKIE}=require('./oauth-routes.cjs');
const {createReadOnlyUpgrade}=require('./readonly-upgrade.cjs');
const {createRequestLimiter}=require('./request-limiter.cjs');
function createReadOnlyServer({origin,manager,accounts,connectUpstream,assetsRoot=path.resolve(__dirname,'..'),previewOnly=false,tls,clientOrigins=[origin],returnUrls={},fallbackReturnUrl}={}){
  if(typeof previewOnly!=='boolean'||!Array.isArray(clientOrigins))throw Error('Invalid preview configuration');
  const allowedOrigins=new Set([origin,...clientOrigins]);
  const oauth=createOAuthRoutes({origin,manager,resultPath:'/oauth-preview',clientOrigins:[...allowedOrigins],returnUrls,fallbackReturnUrl});
  const upgrade=createReadOnlyUpgrade({origin,manager,accounts,connectUpstream,demoOnly:previewOnly,clientOrigins:[...allowedOrigins]});
  const allowRequest=createRequestLimiter();
  const base=new URL(origin);
  const files={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/style.css':'style.css'};
  const types={'index.html':'text/html; charset=utf-8','app.js':'text/javascript; charset=utf-8','style.css':'text/css; charset=utf-8'};
  const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN'};
  const send=(res,status,body)=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});res.end(JSON.stringify(body));};
  const cors=(req,res)=>{
    const requestOrigin=req.headers.origin;
    if(!allowedOrigins.has(requestOrigin))return false;
    res.setHeader('Access-Control-Allow-Origin',requestOrigin);
    res.setHeader('Access-Control-Allow-Credentials','true');
    res.setHeader('Vary','Origin');
    return true;
  };
  const publicNavigations=new Set(['/','/oauth-preview','/oauth-preview?status=complete','/oauth-preview?status=failed']);
  const safeFetchSite=req=>{
    const site=req.headers['sec-fetch-site'];
    if(!site||['same-origin','same-site'].includes(site))return true;
    return req.method==='GET'&&publicNavigations.has(req.url)&&['none','cross-site'].includes(site);
  };
  const handler=async(req,res)=>{
    try{
      // None of the supported HTTP endpoints accepts a request body. Respond
      // immediately and close rather than buffering or draining attacker data.
      if(req.headers['transfer-encoding'] || (req.headers['content-length']!==undefined && req.headers['content-length']!=='0')){
        res.setHeader('Connection','close');send(res,413,{error:'Request body not accepted.'});return;
      }
      // Render probes the service's configured health path using its onrender.com
      // hostname, not the OAuth custom origin. Expose only an empty liveness reply.
      if(req.method==='GET' && req.url==='/health'){
        res.writeHead(200,{...headers,'Content-Length':'0'});res.end();return;
      }
      if(req.headers.host!==base.host){send(res,403,{error:'Request rejected.'});return;}
      const requestOrigin=req.headers.origin,requestPath=req.url.split('?')[0];
      if(req.method==='OPTIONS'){
        const pathname=req.url.split('?')[0],method=req.headers['access-control-request-method'],requestedHeaders=(req.headers['access-control-request-headers']||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
        if(!allowedOrigins.has(requestOrigin)||!['/auth/start','/auth/session','/auth/accounts','/auth/logout'].includes(pathname)||!['GET','POST'].includes(method)||requestedHeaders.some(value=>!['accept','content-type'].includes(value))){send(res,403,{error:'Request rejected.'});return;}
        res.writeHead(204,{...headers,'Access-Control-Allow-Origin':requestOrigin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Accept, Content-Type','Access-Control-Max-Age':'300','Vary':'Origin'});res.end();return;
      }
      if(requestOrigin && !allowedOrigins.has(requestOrigin) && requestPath!=='/auth/callback'){send(res,403,{error:'Request rejected.'});return;}
      if(requestOrigin && allowedOrigins.has(requestOrigin))cors(req,res);
      if(!safeFetchSite(req) && requestPath!=='/auth/callback'){send(res,403,{error:'Request rejected.'});return;}
      if(req.url==='/auth/start' && req.method==='POST' && !allowRequest(req.socket.remoteAddress,'login')){send(res,429,{error:'Too many requests. Try again later.'});return;}
      if(await oauth(req,res))return;
      if(req.url==='/auth/accounts'){
        if(req.method!=='GET' || (req.headers.origin && !allowedOrigins.has(req.headers.origin)) || !safeFetchSite(req)){send(res,403,{error:'Request rejected.'});return;}
        const session=parseCookie(req.headers.cookie,SESSION_COOKIE);
        if(!session || !manager.getSession(session)){send(res,401,{error:'Authentication required.'});return;}
        if(!allowRequest(req.socket.remoteAddress,'accounts')){send(res,429,{error:'Too many requests. Try again later.'});return;}
        const result=await accounts.list(session);
        if(!manager.getSession(session)){send(res,401,{error:'Authentication required.'});return;}
        if(!result.ok){send(res,result.error==='session'?401:503,{error:result.error==='session'?'Authentication required.':'Accounts unavailable.'});return;}
        send(res,200,{accounts:result.accounts});return;
      }
      // This dedicated preview is deliberately separate from the current UI.
      if(req.method==='GET' && (req.url==='/oauth-preview' || req.url==='/oauth-preview?status=complete' || req.url==='/oauth-preview?status=failed' || req.url==='/oauth-preview.js' || req.url==='/oauth-preview.css')){
        const isScript=req.url==='/oauth-preview.js', isStyle=req.url==='/oauth-preview.css';
        const name=isScript?'oauth-preview.js':isStyle?'oauth-preview.css':'oauth-preview.html';
        const content=await fs.readFile(path.join(__dirname,name));
        const socketOrigin=(base.protocol==='https:'?'wss:':'ws:')+'//'+base.host;
        res.writeHead(200,{...headers,'Referrer-Policy':'same-origin','Content-Type':isScript?'text/javascript; charset=utf-8':isStyle?'text/css; charset=utf-8':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' ${socketOrigin}; form-action 'self' https://oauth.deriv.com; base-uri 'none'; frame-ancestors 'none'`});res.end(content);return;
      }
      if(previewOnly && req.method==='GET' && req.url==='/'){res.writeHead(303,{...headers,Location:'/oauth-preview','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});res.end();return;}
      if(previewOnly){send(res,404,{error:'Not found.'});return;}
      if(req.method!=='GET' || !Object.hasOwn(files,req.url)){send(res,404,{error:'Not found.'});return;}
      const name=files[req.url], content=await fs.readFile(path.join(assetsRoot,name));
      res.writeHead(200,{...headers,'Content-Type':types[name]});res.end(content);
    }catch{if(!res.headersSent)send(res,503,{error:'Service unavailable.'});else res.destroy();}
  };
  const server=tls===undefined?http.createServer({maxHeaderSize:8192},handler):https.createServer({...tls,maxHeaderSize:8192},handler);
  server.on('checkContinue',(_req,res)=>{res.setHeader('Connection','close');send(res,417,{error:'Expectation not supported.'});});
  server.on('upgrade',upgrade.accept);
  return server;
}
module.exports={createReadOnlyServer};
