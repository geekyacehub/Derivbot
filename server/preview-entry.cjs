'use strict';

// Opt-in, read-only TEST service. A separate HTTPS ingress and redacted access
// logs are prerequisites; never mount it as the existing static trading service.
const {createOAuthManager}=require('./oauth.cjs');
const {createDerivAccounts}=require('./deriv-accounts.cjs');
const {createReadOnlyServer}=require('./readonly-server.cjs');

function readConfig(env){
  if(env.OAUTH_PREVIEW_ENABLE!=='1')throw Error('OAuth preview is not enabled');
  const origin=env.OAUTH_PREVIEW_ORIGIN,clientId=env.OAUTH_PREVIEW_CLIENT_ID;
  let url;try{url=new URL(origin);}catch{throw Error('Invalid preview origin');}
  if(url.protocol!=='https:' || url.origin!==origin || url.username || url.password)throw Error('Preview requires an exact HTTPS origin');
  if(typeof clientId!=='string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(clientId))throw Error('Invalid OAuth client ID');
  const rawPort=env.PORT||'3000';
  if(!/^[0-9]{1,5}$/.test(rawPort) || Number(rawPort)<1 || Number(rawPort)>65535)throw Error('Invalid port');
  const host=env.OAUTH_PREVIEW_LISTEN||'127.0.0.1';
  if(!['127.0.0.1','0.0.0.0'].includes(host))throw Error('Invalid listen address');
  return {origin,clientId,port:Number(rawPort),host};
}
function createPreviewService(config,{fetchImpl=globalThis.fetch,connectUpstream}={}){
  const manager=createOAuthManager({clientId:config.clientId,origin:config.origin,fetchImpl});
  const accounts=createDerivAccounts({manager,fetchImpl,demoOnly:true});
  const server=createReadOnlyServer({origin:config.origin,manager,accounts,connectUpstream,previewOnly:true});
  server.headersTimeout=15000;server.requestTimeout=15000;server.keepAliveTimeout=5000;server.maxHeadersCount=64;
  return server;
}
if(require.main===module){
  try{
    const config=readConfig(process.env),server=createPreviewService(config);
    server.on('error',()=>{console.error('OAuth preview could not start.');process.exitCode=1;});
    server.listen(config.port,config.host,()=>console.log('Read-only OAuth test service started.'));
    const shutdown=()=>{server.close();server.closeIdleConnections();const timer=setTimeout(()=>process.exit(0),5000);timer.unref();};
    process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
  }catch{console.error('OAuth preview configuration rejected.');process.exitCode=1;}
}
module.exports={readConfig,createPreviewService};
