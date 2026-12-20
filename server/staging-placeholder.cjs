'use strict';
// Public staging placeholder only. This is NOT the shared account service:
// no OAuth handlers, account storage, provider connections, or trading. Never
// configure real credentials, tokens or callbacks against this placeholder.
const http=require('node:http');
function createPlaceholderServer(){
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Content-Type':'text/plain; charset=utf-8'};
 const reject=(res,status,text,close=false)=>{if(close)res.setHeader('Connection','close');res.writeHead(status,headers);res.end(text);};
 const server=http.createServer({maxHeaderSize:8192},(req,res)=>{
  if(req.headers['transfer-encoding']||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0'))return reject(res,413,'Request not accepted.\n',true);
  if(req.method!=='GET')return reject(res,405,'Method not allowed.\n');
  // Exact paths only. Never echo or log request URLs, headers or query strings.
  if(req.url==='/health')return reject(res,200,'Staging placeholder healthy.\n');
  if(req.url==='/')return reject(res,200,'DerivBot staging placeholder only. No login, accounts, or trading. Do not enter credentials.\n');
  return reject(res,404,'Not found.\n');
 });
 server.on('checkContinue',(_req,res)=>reject(res,417,'Expectation not supported.\n',true));
 server.on('upgrade',(_req,socket)=>socket.destroy());
 server.headersTimeout=15000;server.requestTimeout=15000;server.keepAliveTimeout=5000;server.maxHeadersCount=64;server.maxConnections=100;server.maxRequestsPerSocket=100;
 return server;
}
function startPlaceholder(env=process.env){
 if(env.ENABLE_STAGING_PLACEHOLDER!=='1'||typeof env.PORT!=='string'||!/^[1-9]\d{0,4}$/.test(env.PORT)||Number(env.PORT)>65535)throw Error('Staging placeholder configuration invalid');
 const server=createPlaceholderServer();server.listen(Number(env.PORT),'0.0.0.0');return server;
}
if(require.main===module){try{startPlaceholder();}catch{console.error('Staging placeholder configuration invalid.');process.exitCode=1;}}
module.exports={createPlaceholderServer,startPlaceholder};
