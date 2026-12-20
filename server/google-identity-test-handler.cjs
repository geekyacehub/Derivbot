'use strict';
// Test-only same-origin router for the real app UI and identity-only candidate
// API. It never starts a listener or loads secrets. The identity panel is enabled
// only in the in-memory served copy for tests; source/static assets stay disabled.
// Do not use as a public deployment without a separate ingress, abuse, logging,
// retention, key-management, migration, and security review.
const fs=require('node:fs');
const path=require('node:path');
const GOOGLE_MARKER='id="googleIdentityPanel" data-enabled="false" hidden';
const SHARED_MARKER='id="sharedAccountPanel" data-enabled="false" hidden';
const API_PATHS=new Set(['/login/start','/login/callback','/login/session','/login/logout']);
function loadMainAppAssets(){
 const root=path.join(__dirname,'..');
 return {index:fs.readFileSync(path.join(root,'index.html')),script:fs.readFileSync(path.join(root,'app.js')),style:fs.readFileSync(path.join(root,'style.css'))};
}
function createGoogleIdentityTestHandler({origin,api,assets,panelMode='disabled'}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid Google identity test handler');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof api!=='function'||!assets||['index','script','style'].some(key=>!Buffer.isBuffer(assets[key])||assets[key].length===0||assets[key].length>12*1024*1024)||!['disabled','identity-test'].includes(panelMode))throw Error('Invalid Google identity test handler');
 let html=assets.index.toString('utf8');
 if(html.split(GOOGLE_MARKER).length!==2||html.split(SHARED_MARKER).length!==2)throw Error('Invalid Google identity test assets');
 if(panelMode==='identity-test')html=html.replace(GOOGLE_MARKER,'id="googleIdentityPanel" data-enabled="true" hidden');
 const files=new Map([
  ['/',{body:Buffer.from(html),type:'text/html; charset=utf-8'}],
  ['/index.html',{body:Buffer.from(html),type:'text/html; charset=utf-8'}],
  ['/app.js',{body:Buffer.from(assets.script),type:'text/javascript; charset=utf-8'}],
  ['/style.css',{body:Buffer.from(assets.style),type:'text/css; charset=utf-8'}]
 ]);
 const headers={'X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer'};
 function error(res,status){res.writeHead(status,{...headers,'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'});res.end('Request unavailable.');}
 return async function handleGoogleIdentityTestRequest(req,res){
  if(!req?.headers||req.headers.host!==base.host||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){error(res,403);return;}
  if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')){res.setHeader?.('Connection','close');error(res,413);return;}
  let url;try{url=new URL(req.url,origin);}catch{error(res,400);return;}
  const rawPath=req.url.split('?')[0];
  if(url.origin!==origin||rawPath!==url.pathname){error(res,404);return;}
  if(['/login/prepare','/login/result',...API_PATHS].includes(rawPath)&&panelMode!=='identity-test'){error(res,404);return;}
  if(rawPath==='/login/prepare'){
   if(req.method!=='GET'||url.search){error(res,400);return;}
   res.writeHead(200,{...headers,'Referrer-Policy':'same-origin','Cache-Control':'no-store','Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'"});
   res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="same-origin"><title>Continue to Google</title></head><body><main><h1>Continue to Google</h1><p>Google will identify you to DerivBot only. This does not authorize Deriv, connect a trading account, or enable trading.</p><form method="post" action="/login/start"><button type="submit">Continue to Google</button></form><a href="/#google-identity">Cancel</a></main></body></html>');return;
  }
  if(rawPath==='/login/result'){
   const values=url.searchParams.getAll('status');
   if(req.method!=='GET'||values.length!==1||!['complete','failed'].includes(values[0])||[...url.searchParams.keys()].some(key=>key!=='status')){error(res,400);return;}
   res.writeHead(303,{...headers,'Cache-Control':'no-store',Location:'/#google-identity'});res.end();return;
  }
  if(API_PATHS.has(rawPath)){
   try{await api(req,res);}catch{if(!res.headersSent)error(res,503);else res.destroy?.();}
   return;
  }
  const file=files.get(rawPath);
  if(file){
   const validQuery=rawPath==='/app.js'||rawPath==='/style.css'?(!url.search||/^\?v=[a-f0-9]{16}$/.test(url.search)):!url.search;
   if(req.method!=='GET'||!validQuery){error(res,400);return;}
   res.writeHead(200,{...headers,'Cache-Control':'no-cache','Content-Type':file.type,'Content-Length':file.body.length});res.end(file.body);return;
  }
  error(res,404);
 };
}
module.exports={createGoogleIdentityTestHandler,loadMainAppAssets};
