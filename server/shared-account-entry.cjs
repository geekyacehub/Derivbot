'use strict';
// Candidate startup wiring, NOT an approved deployment. Do not supply real
// credentials or expose publicly until migrations, ingress, logging, abuse
// protection, key custody, recovery, real-provider tests and independent
// review are complete. No trading, worker or shared terminal socket exists.
// The main application's shared-account panel is disabled by default. A
// separate explicit switch is available only for isolated candidate testing.
const fs=require('node:fs'),path=require('node:path');
const {createManagedSharedAccount}=require('./shared-account-managed.cjs');
const marker='id="sharedAccountPanel" data-enabled="false" hidden';
function loadAssets(){
 const root=path.join(__dirname,'..');
 return {index:fs.readFileSync(path.join(root,'index.html')),script:fs.readFileSync(path.join(root,'app.js')),style:fs.readFileSync(path.join(root,'style.css'))};
}
async function startCandidateSharedAccount({env,assets,port,host='127.0.0.1',createService=createManagedSharedAccount}={}){
 let service;
 try{
  if(env?.ENABLE_SHARED_ACCOUNT_CANDIDATE!=='1'||!Number.isInteger(port)||port<0||port>65535||!['127.0.0.1','0.0.0.0'].includes(host)||(host==='0.0.0.0'&&port===0)||typeof createService!=='function')throw Error('Invalid startup');
  const files=assets||loadAssets();
  if(!Buffer.isBuffer(files.index)||files.index.toString('utf8').split(marker).length!==2||!Buffer.isBuffer(files.script)||!Buffer.isBuffer(files.style))throw Error('Invalid assets');
  const panel=env.SHARED_ACCOUNT_PANEL_MODE===undefined?'disabled':env.SHARED_ACCOUNT_PANEL_MODE;
  if(!['disabled','candidate-test'].includes(panel))throw Error('Invalid panel mode');
  // Only the per-process served copy changes. The static site and source file
  // remain disabled. Never enable this candidate with real credentials.
  const served=panel==='candidate-test'?{...files,index:Buffer.from(files.index.toString('utf8').replace(marker,'id="sharedAccountPanel" data-enabled="true" hidden'))}:files;
  service=await createService({env,assets:served});
  if(typeof service?.server?.listen!=='function'||typeof service?.close!=='function'||service.server.listening)throw Error('Invalid service');
  await new Promise((resolve,reject)=>{
   const onError=()=>reject(Error('Listen failed'));
   service.server.once('error',onError);
   service.server.listen(port,host,()=>{service.server.removeListener('error',onError);resolve();});
  });
  // Do not print raw runtime errors, which could contain provider/DB secrets.
  service.server.on('error',()=>{try{void Promise.resolve(service.close()).catch(()=>{});}catch{}});
  return service;
 }catch{
  if(service&&typeof service.close==='function')try{await service.close();}catch{}
  throw Error('Shared account startup failed');
 }
}
function candidatePort(value){
 if(typeof value!=='string'||!(/^[1-9][0-9]{0,4}$/).test(value))throw Error('Invalid port');
 const port=Number(value);if(port>65535)throw Error('Invalid port');return port;
}
if(require.main===module){
 let port;try{port=candidatePort(process.env.PORT);}catch{console.error('Shared account startup failed.');process.exitCode=1;}
 if(port)startCandidateSharedAccount({env:process.env,port,host:process.env.SHARED_BIND_ADDRESS||'127.0.0.1'}).then(service=>{
  let stopping=false;
  const stop=()=>{if(stopping)return;stopping=true;void service.close().catch(()=>{process.exitCode=1;});};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
 }).catch(()=>{console.error('Shared account startup failed.');process.exitCode=1;});
}
module.exports={startCandidateSharedAccount,candidatePort};
