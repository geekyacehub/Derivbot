'use strict';
// Isolated test-only composition, not a production server. No listener, secret
// loading, trading or deployment configuration. Never use real credentials.
// Trusted ingress, CSRF, logging, rate limits, cleanup, key management, provider
// compatibility, session/logout races and independent review remain required.
function createSharedAccountTestHandler({origin,loginHandler,derivHandler}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||typeof loginHandler!=='function'||typeof derivHandler!=='function')throw Error('Invalid test handler');
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
 return async function handle(req,res){
  if(req.headers.host!==base.host||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(403,headers);res.end();return;}
  let url;try{url=new URL(req.url,origin);}catch{res.writeHead(400,headers);res.end();return;}
  if(url.origin!==origin){res.writeHead(403,headers);res.end();return;}
  if(url.pathname==='/linked-deriv/result'){
   const statuses=url.searchParams.getAll('status');
   if(req.method!=='GET'||statuses.length!==1||!['complete','failed'].includes(statuses[0])||[...url.searchParams.keys()].some(k=>k!=='status')){res.writeHead(400,headers);res.end();return;}
   res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8'});
   res.end('<!doctype html><html lang="en"><title>Isolated link test</title><h1>Simulated link returned</h1><p>Test only; not a live Deriv account.</p></html>');return;
  }
  try{if(await derivHandler(req,res))return;await loginHandler(req,res);}
  catch{if(!res.headersSent)res.writeHead(503,headers);res.end();}
 };
}
module.exports={createSharedAccountTestHandler};
