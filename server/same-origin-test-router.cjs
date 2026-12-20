'use strict';
// Unmounted test-only router for exploring same-origin migration. The supplied
// buffers and API handler are trusted test dependencies; this does not provide
// ingress, secrets, logging controls, OAuth security review or trading support.
// It is not mounted on the live site and must not be used with real accounts.
const API_PATHS=new Set(['/login/start','/login/callback','/login/session','/login/logout','/linked-deriv/start','/linked-deriv/accounts','/linked-deriv/unlink','/auth/callback']);
const RESULTS=new Set(['/login/result','/linked-deriv/result']);
function createSameOriginTestRouter({origin,assets,api}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid test router');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof api!=='function'||!assets||['index','script','style'].some(key=>!Buffer.isBuffer(assets[key])||assets[key].length===0||assets[key].length>12*1024*1024))throw Error('Invalid test router');
 const files=new Map([
  ['/',{body:Buffer.from(assets.index),type:'text/html; charset=utf-8'}],
  ['/index.html',{body:Buffer.from(assets.index),type:'text/html; charset=utf-8'}],
  ['/app.js',{body:Buffer.from(assets.script),type:'text/javascript; charset=utf-8'}],
  ['/style.css',{body:Buffer.from(assets.style),type:'text/css; charset=utf-8'}]
 ]);
 const headers={'X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer'};
 function error(res,status){res.writeHead(status,{...headers,'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'});res.end('Request unavailable.');}
 return async function route(req,res){
  if(!req?.headers||req.headers.host!==base.host||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){error(res,403);return;}
  let url;try{url=new URL(req.url,origin);}catch{error(res,400);return;}
  const rawPath=req.url.split('?')[0];
  // Do not normalize traversal or encoded routes into callbacks or app assets.
  if(url.origin!==origin||rawPath!==url.pathname){error(res,404);return;}
  try{
   if(API_PATHS.has(rawPath)){await api(req,res);return;}
   if(RESULTS.has(rawPath)){
    const values=url.searchParams.getAll('status');
    if(req.method!=='GET'||values.length!==1||!['complete','failed'].includes(values[0])||[...url.searchParams.keys()].some(k=>k!=='status')){error(res,400);return;}
    const message=values[0]==='complete'?'The test flow returned.':'The test flow did not complete.';
    res.writeHead(200,{...headers,'Cache-Control':'no-store','Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"});
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Test sign-in</title><h1>Test only</h1><p>${message}</p><a href="/#shared-account">Return to shared account</a></html>`);return;
   }
   const file=files.get(rawPath);
   if(file){if(req.method!=='GET'){error(res,405);return;}res.writeHead(200,{...headers,'Cache-Control':'no-cache','Content-Type':file.type,'Content-Length':file.body.length});res.end(file.body);return;}
   error(res,404);
  }catch{if(!res.headersSent)error(res,503);else res.destroy();}
 };
}
module.exports={createSameOriginTestRouter};
