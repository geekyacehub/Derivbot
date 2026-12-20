'use strict';
// Unmounted isolated TEST handler; caller supplies test login/session services.
// Not a deployable server, no environment loading, no listener, no real provider
// or broker credentials. Do not mount publicly. Requires independent security
// review, durable operations, provider pinning and secret management first.
const fs=require('node:fs');
const path=require('node:path');
const {createSharedDeviceLoginRoutes}=require('./shared-device-login-routes.cjs');
const assets=new Map([
 ['/','shared-login-test.html'],['/login/result','shared-login-test.html'],
 ['/shared-login-test.css','shared-login-test.css'],['/shared-login-test.js','shared-login-test.js']
].map(([route,file])=>[route,{body:fs.readFileSync(path.join(__dirname,file)),type:file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'}]));
function createSharedLoginTestHandler({origin,login,sessions,localProviderOrigin}={}){
 const base=new URL(origin);
 // Optional cross-site provider is constrained to loopback and used only by tests.
 let provider='https://accounts.google.com';
 if(localProviderOrigin!==undefined){const u=new URL(localProviderOrigin);if(u.protocol!=='https:'||u.hostname!=='127.0.0.2'||u.origin!==localProviderOrigin||u.username||u.password)throw Error('Invalid local test provider');provider=u.origin;}
 const routes=createSharedDeviceLoginRoutes({origin,login,sessions,localTestProviderOrigin:localProviderOrigin});
 const headers={'Cache-Control':'no-store','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self' ${provider}; base-uri 'none'; frame-ancestors 'none'`};
 return async function handle(req,res){
  try{
   if(req.headers.host!==base.host || typeof req.url!=='string' || req.url.length>8192 || !req.url.startsWith('/') || req.url.startsWith('//')){res.writeHead(403,headers);res.end();return;}
   const url=new URL(req.url,origin);
   if(url.origin!==origin){res.writeHead(403,headers);res.end();return;}
   const asset=assets.get(url.pathname);
   if(asset){
    if(req.method!=='GET'||(url.search && url.pathname!=='/login/result')){res.writeHead(405,headers);res.end();return;}
    res.writeHead(200,{...headers,'Content-Type':asset.type});res.end(asset.body);return;
   }
   if(await routes(req,res))return;
   res.writeHead(404,headers);res.end();
  }catch{if(!res.headersSent)res.writeHead(503,headers);res.end();}
 };
}
module.exports={createSharedLoginTestHandler};
