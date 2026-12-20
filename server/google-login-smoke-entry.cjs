'use strict';

// Opt-in Google-only login smoke service for the existing Node staging host.
// It does not mount the shared account panel, persist identities, connect to
// Deriv, or place orders. Keep the Google OAuth audience in Testing and verify
// provider/host access-log redaction before exposing it publicly.
const {createGoogleLoginSmoke}=require('./google-login.cjs');
const {createGoogleLoginSmokeServer}=require('./google-login-smoke.cjs');
function readConfig(env){
 const invalid=()=>{throw Error('Invalid Google smoke configuration');};
 if(!env||typeof env!=='object'||env.ENABLE_GOOGLE_LOGIN_SMOKE!=='1')return invalid();
 const {SHARED_ORIGIN:origin,SHARED_GOOGLE_CLIENT_ID:clientId,SHARED_GOOGLE_CLIENT_SECRET:clientSecret}=env;
 let base;try{base=new URL(origin);}catch{return invalid();}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||base.hostname==='localhost'||base.hostname.endsWith('.localhost')||base.hostname==='127.0.0.1'||base.hostname==='[::1]')return invalid();
 if(typeof clientId!=='string'||!(/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/).test(clientId)||typeof clientSecret!=='string'||!(/^[\x21-\x7e]{1,1024}$/).test(clientSecret))return invalid();
 const rawPort=env.PORT===undefined?'3000':env.PORT;
 if(typeof rawPort!=='string'||!(/^[0-9]{1,5}$/).test(rawPort)||Number(rawPort)<1||Number(rawPort)>65535)return invalid();
 const host=env.SHARED_BIND_ADDRESS===undefined?'127.0.0.1':env.SHARED_BIND_ADDRESS;
 if(!['127.0.0.1','0.0.0.0'].includes(host))return invalid();
 return Object.freeze({origin,clientId,clientSecret,port:Number(rawPort),host});
}
async function createGoogleLoginSmokeService({env=process.env,loginFactory=createGoogleLoginSmoke,serverFactory=createGoogleLoginSmokeServer}={}){
 const config=readConfig(env);
 if(typeof loginFactory!=='function'||typeof serverFactory!=='function')throw Error('Invalid Google smoke service factory');
 try{
  const login=await loginFactory({origin:config.origin,clientId:config.clientId,clientSecret:config.clientSecret});
  return serverFactory({origin:config.origin,login});
 }catch{throw Error('Google login smoke service unavailable');}
}
async function startGoogleLoginSmoke({env=process.env,loginFactory=createGoogleLoginSmoke,serverFactory=createGoogleLoginSmokeServer}={}){
 const config=readConfig(env),server=await createGoogleLoginSmokeService({env,loginFactory,serverFactory});
 await new Promise((resolve,reject)=>{
  const failed=()=>reject(Error('Listen failed'));
  server.once('error',failed);
  server.listen(config.port,config.host,()=>{server.removeListener('error',failed);resolve();});
 });
 return server;
}
if(require.main===module){
 startGoogleLoginSmoke().then(server=>{
  server.on('error',()=>{console.error('Google login smoke service failed.');process.exitCode=1;});
  console.log('Google login smoke service started.');
  let stopping=false;
  const stop=()=>{if(stopping)return;stopping=true;server.close(()=>{server.closeIdleConnections?.();});};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
 }).catch(()=>{console.error('Google login smoke configuration rejected.');process.exitCode=1;});
}
module.exports={readConfig,createGoogleLoginSmokeService,startGoogleLoginSmoke};
