'use strict';
// Anonymous, read-only check of the deployed main-site OAuth service.
// It never signs in, never uses a real session cookie, never selects an account
// and never places an order. It only verifies that the service answers and that
// its terminal gate rejects callers that should never reach it.
const crypto=require('node:crypto');
const WebSocket=require('ws');
const DEFAULT_ORIGIN='https://oauth.derivbot.geekyacedigitalhub.com';
const DEFAULT_UI_ORIGIN='https://derivbot.geekyacedigitalhub.com';
function normalizeOrigin(value,label){
  let url;
  try{url=new URL(value);}catch{throw Error(`${label} must be an absolute origin such as ${DEFAULT_ORIGIN}`);}
  const loopback=['127.0.0.1','localhost'].includes(url.hostname);
  if(url.username||url.password||url.search||url.hash||(url.pathname&&url.pathname!=='/')||
     (url.protocol!=='https:'&&!(url.protocol==='http:'&&loopback)))throw Error(`${label} must be an HTTPS origin with no credentials, path, query or fragment.`);
  return url.origin;
}
function socketRejection(url,headers,{timeoutMs=10_000,WebSocketImpl=WebSocket}={}){
  return new Promise(resolve=>{
    let settled=false,ws=null,timer=null;
    const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);try{ws?.terminate();}catch{}resolve(result);};
    timer=setTimeout(()=>finish({outcome:'timeout'}),timeoutMs);
    try{ws=new WebSocketImpl(url,{headers,perMessageDeflate:false,handshakeTimeout:timeoutMs,followRedirects:false});}
    catch{return finish({outcome:'error'});}
    ws.once('open',()=>finish({outcome:'opened'}));
    ws.once('unexpected-response',(_request,response)=>{try{response.resume();}catch{}finish({outcome:'rejected',status:Number(response.statusCode)});});
    ws.once('error',()=>finish({outcome:'error'}));
  });
}
async function readSession(origin,{timeoutMs=10_000,fetchImpl=fetch}={}){
  const response=await fetchImpl(`${origin}/auth/session`,{
    method:'GET',redirect:'error',cache:'no-store',credentials:'omit',
    headers:{Accept:'application/json'},signal:AbortSignal.timeout(timeoutMs)
  });
  if(!response.ok)return {ok:false,detail:`responded HTTP ${response.status}`};
  let body;
  try{body=await response.json();}catch{return {ok:false,detail:'did not return JSON'};}
  if(body?.authenticated!==false)return {ok:false,detail:'did not report an anonymous session'};
  return {ok:true,detail:'answered anonymously with authenticated=false'};
}
async function runChecks({origin=DEFAULT_ORIGIN,uiOrigin=DEFAULT_UI_ORIGIN,timeoutMs=10_000,fetchImpl=fetch,WebSocketImpl=WebSocket}={}){
  const service=normalizeOrigin(origin,'MAIN_OAUTH_ORIGIN'),ui=normalizeOrigin(uiOrigin,'MAIN_UI_ORIGIN');
  const socketUrl=`${service.replace(/^http/,'ws')}/auth/trading`;
  const lines=[];
  const record=(ok,text)=>lines.push({ok,text});
  try{
    const session=await readSession(service,{timeoutMs,fetchImpl});
    record(session.ok,`GET /auth/session ${session.detail}.`);
  }catch{
    record(false,'GET /auth/session was unreachable. If the service did not start, apply server/sql/002-main-oauth-trading-orders.sql and check the deployment logs.');
  }
  const rejection=async(label,headers,expectation)=>{
    const result=await socketRejection(socketUrl,headers,{timeoutMs,WebSocketImpl});
    if(result.outcome==='rejected'&&result.status===403)record(true,`${label} is refused with HTTP 403.`);
    else if(result.outcome==='rejected')record(false,`${label} was refused with HTTP ${result.status}. ${expectation}`);
    else if(result.outcome==='opened')record(false,`${label} was accepted by the terminal socket. ${expectation}`);
    else if(result.outcome==='timeout')record(false,`${label} produced no handshake answer within ${timeoutMs} ms. ${expectation}`);
    else record(false,`${label} could not be tested because the handshake failed unexpectedly. ${expectation}`);
  };
  await rejection('A terminal socket opened from a foreign Origin',{Origin:'https://example.invalid'},'Only the configured UI origin may open the trading socket.');
  await rejection('A terminal socket opened without a session cookie',{Origin:ui},'Anonymous callers must not open the trading socket.');
  const unknownSession=crypto.randomBytes(32).toString('base64url').slice(0,43);
  await rejection('A terminal socket opened with an unknown session cookie',{Origin:ui,Cookie:`__Host-deriv_session=${unknownSession}`},'An unverified session must not open the trading socket.');
  return {ok:lines.every(line=>line.ok),lines};
}
async function main(){
  let result;
  try{result=await runChecks({origin:process.env.MAIN_OAUTH_ORIGIN||DEFAULT_ORIGIN,uiOrigin:process.env.MAIN_UI_ORIGIN||DEFAULT_UI_ORIGIN,timeoutMs:15_000});}
  catch(error){console.error(String(error.message||error));process.exitCode=2;return;}
  for(const line of result.lines)(line.ok?console.log:console.error)(`[${line.ok?'ok':'fail'}] ${line.text}`);
  if(!result.ok){console.error('\nRead-only deployment check failed. No sign-in, account selection or order was attempted.');process.exitCode=1;}
  else console.log('\nRead-only deployment check passed. No sign-in, account selection or order was attempted.');
}
if(require.main===module)void main();
module.exports={runChecks,socketRejection,readSession,normalizeOrigin};
