'use strict';

// Server-only Deriv account discovery and socket bootstrap. Not an HTTP route or
// a WebSocket proxy. Live observation: the account list answers without a
// Deriv-App-ID header, but the one-time ticket request returns 401 until one is
// sent, so the main service supplies it and requires it at startup. Never
// return/log a token or OTP URL.
const API='https://api.derivws.com';
const MAX_RESPONSE=128*1024;
const ACCOUNT_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CURRENCY=/^[A-Z0-9]{2,12}$/;
const BALANCE_STRING=/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const DERIV_APP_ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/;
const validDerivAppId=value=>typeof value==='string'&&DERIV_APP_ID.test(value);

async function readJson(response){
  if(!response.body || typeof response.body.getReader!=='function') throw Error('Invalid response');
  const reader=response.body.getReader(), parts=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>MAX_RESPONSE){await reader.cancel();throw Error('Response too large');}
      parts.push(Buffer.from(value));
    }
  }finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
const ACCOUNT_DATA_FIELDS=new Set(['envelope','account_count','account_id','duplicate_account_id','account_type','status','currency','balance_type','balance_format','balance_nonfinite']);
function invalidAccountResponse(field){
  const error=Error('Invalid account response');
  error.validationField=field;
  throw error;
}
function normalizeBalance(value){
  if(typeof value==='number')return Number.isFinite(value)?{value}:{field:'balance_nonfinite'};
  if(typeof value!=='string')return {field:'balance_type'};
  if(value.length>64||!BALANCE_STRING.test(value))return {field:'balance_format'};
  const balance=Number(value);
  return Number.isFinite(balance)?{value:balance}:{field:'balance_nonfinite'};
}
function parseAccounts(data,{demoOnly=false}={}){
  if(typeof demoOnly!=='boolean')invalidAccountResponse('envelope');
  if(!data || !Array.isArray(data.data))invalidAccountResponse('envelope');
  if(data.data.length>100)invalidAccountResponse('account_count');
  const seen=new Set(), rows=[];
  for(const a of data.data){
    if(!a || typeof a!=='object' || Array.isArray(a))invalidAccountResponse('envelope');
    if(typeof a.account_id!=='string' || !ACCOUNT_ID.test(a.account_id))invalidAccountResponse('account_id');
    if(seen.has(a.account_id))invalidAccountResponse('duplicate_account_id');
    if(!['demo','real'].includes(a.account_type))invalidAccountResponse('account_type');
    if(!['active','inactive'].includes(a.status))invalidAccountResponse('status');
    if(typeof a.currency!=='string' || !CURRENCY.test(a.currency))invalidAccountResponse('currency');
    const balance=normalizeBalance(a.balance);
    if(balance.field)invalidAccountResponse(balance.field);
    // account_type is the documented mode field; ignore legacy/undocumented
    // flags such as is_virtual instead of rejecting an otherwise valid row.
    seen.add(a.account_id);
    if(a.status==='active' && (!demoOnly || a.account_type==='demo')) rows.push({accountId:a.account_id,mode:a.account_type,currency:a.currency,balance:balance.value});
  }
  return rows;
}
function validSocketUrl(value,mode){
  if(typeof value!=='string' || value.length>4096) return false;
  try{
    const u=new URL(value), otp=u.searchParams.getAll('otp');
    return u.protocol==='wss:' && u.hostname==='api.derivws.com' && !u.port && !u.username && !u.password && !u.hash && u.pathname===`/trading/v1/options/ws/${mode}` && [...u.searchParams.keys()].length===1 && otp.length===1 && /^[A-Za-z0-9_-]{1,2048}$/.test(otp[0]);
  }catch{return false;}
}
function createDerivAccounts({manager,fetchImpl=globalThis.fetch,demoOnly=false,derivAppId,onDiagnostic}={}){
  if(!manager || typeof manager.withAccessToken!=='function' || typeof manager.getSession!=='function' || typeof manager.logout!=='function' || typeof fetchImpl!=='function' || typeof demoOnly!=='boolean' || (derivAppId!==undefined&&!validDerivAppId(derivAppId)) || (onDiagnostic!==undefined&&typeof onDiagnostic!=='function')) throw Error('Invalid account service configuration');
  const diagnose=(kind,status,field)=>{
    if(typeof onDiagnostic!=='function')return;
    const event={kind};
    if(Number.isInteger(status)&&status>=100&&status<=599)event.status=status;
    if(ACCOUNT_DATA_FIELDS.has(field))event.field=field;
    try{onDiagnostic(Object.freeze(event));}catch{ /* diagnostics must not change request behavior */ }
  };
  async function api(session,path,method){
    let outcome={ok:false,error:'session'};
    try{
      const used=await manager.withAccessToken(session,async token=>{
        const headers={Authorization:`Bearer ${token}`,Accept:'application/json'};
        // Sent only when the composition supplies one. The main trading service
        // always does: without it the ticket request is rejected and no terminal
        // can connect, even though the account list still succeeds.
        if(derivAppId!==undefined)headers['Deriv-App-ID']=derivAppId;
        const response=await fetchImpl(API+path,{method,headers,redirect:'error',signal:AbortSignal.timeout(12000)});
        if(!await manager.getSession(session)){outcome={ok:false,error:'session'};return;}
        if(response.status===401){await manager.logout(session);outcome={ok:false,error:'session'};return;}
        if(!response.ok){diagnose('upstream-http',response.status);outcome={ok:false,error:'unavailable'};return;}
        let json;
        try{json=await readJson(response);}catch{diagnose('invalid-upstream-body',response.status);outcome={ok:false,error:'unavailable'};return;}
        outcome=await manager.getSession(session)?{ok:true,data:json}:{ok:false,error:'session'};
      });
      if(!used) return {ok:false,error:'session'};
      return outcome;
    }catch{diagnose('request-failed');return {ok:false,error:'unavailable'};}
  }
  async function list(session){
    const result=await api(session,'/trading/v1/options/accounts','GET');
    if(!result.ok)return result;
    try{return {ok:true,accounts:parseAccounts(result.data,{demoOnly})};}catch(error){diagnose('invalid-account-data',undefined,error?.validationField);return {ok:false,error:'unavailable'};}
  }
  // The callback is server-only and must immediately connect a secure, account-
  // bound proxy and return a cleanup function. Its result and one-use URL are
  // never returned by this service. The eventual proxy must also close on logout.
  async function withAccountSocket(session,{accountId,mode}={},callback){
    if(typeof accountId!=='string' || !ACCOUNT_ID.test(accountId) || !['demo','real'].includes(mode) || (demoOnly && mode!=='demo') || typeof callback!=='function')return {ok:false,error:'selection'};
    const result=await list(session);if(!result.ok)return result;
    const account=result.accounts.find(a=>a.accountId===accountId && a.mode===mode);
    if(!account)return {ok:false,error:'selection'};
    const otp=await api(session,`/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`,'POST');
    // Keep the failure reasons distinct so a deployment operator can tell a
    // rejected one-time ticket from an unexpected socket URL.
    if(!otp.ok)return {ok:false,error:otp.error==='session'?'session':'otp'};
    const url=otp.data?.data?.url;
    if(!validSocketUrl(url,mode))return {ok:false,error:'socket-url'};
    if(!await manager.getSession(session))return {ok:false,error:'session'};
    try{
      const close = await callback(url,{...account});
      if(!await manager.getSession(session)){
        if(typeof close==='function') {try{await close();}catch{ /* do not expose upstream details */ }}
        return {ok:false,error:'session'};
      }
      return {ok:true};
    }catch{return {ok:false,error:'unavailable'};}
  }
  return {list,withAccountSocket};
}
module.exports={createDerivAccounts,validSocketUrl,validDerivAppId};
