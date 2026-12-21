'use strict';
// Isolated read-only experiment, never mounted. All callers, stores, clocks,
// broker responses and callbacks require independent verification. It does not
// proxy a WebSocket, fence in-flight requests, automatically monitor revocation,
// authorize trades or make purchases. Never use with real credentials/accounts.
const {createDerivAccounts,validDerivAppId}=require('./deriv-accounts.cjs');
const HANDLE=/^[A-Za-z0-9_-]{43}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ACCOUNT=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
function createSharedReadOnlyBootstrap({sessions,store,derivAppId,fetchImpl=globalThis.fetch}={}){
 if(typeof sessions?.lookup!=='function'||typeof store?.withToken!=='function'||typeof store?.status!=='function'||!validDerivAppId(derivAppId)||typeof fetchImpl!=='function')throw Error('Invalid shared bootstrap configuration');
 async function open(session,selection,attach){
  if(typeof session!=='string'||!HANDLE.test(session)||!selection||typeof selection!=='object'||Array.isArray(selection)||Object.keys(selection).sort().join(',')!=='accountId,mode'||typeof selection.accountId!=='string'||!ACCOUNT.test(selection.accountId)||!['demo','real'].includes(selection.mode)||typeof attach!=='function')return {ok:false,error:'invalid'};
  let user;try{user=await sessions.lookup(session);}catch{return {ok:false,error:'unavailable'};}
  if(!user||typeof user.user_id!=='string'||!UUID.test(user.user_id))return {ok:false,error:'session'};
  const userId=user.user_id;let outcome={ok:false,error:'unavailable'},cleanup=null,closed=false,verify=null;
  async function close(){if(closed)return;closed=true;if(cleanup)try{await cleanup();}catch{/* do not expose callback errors */}}
  try{
   const access=await store.withToken(userId,async(token,meta)=>{
    if(!meta||typeof meta.version!=='string'||!UUID.test(meta.version)||!Number.isSafeInteger(meta.expiresMs))return;
    verify=async()=>{
     if(closed||Date.now()>=meta.expiresMs)return false;
     const device=await sessions.lookup(session),status=await store.status(userId);
     return !closed&&Date.now()<meta.expiresMs&&device?.user_id===userId&&status?.state==='active'&&status.version===meta.version;
    };
    if(!await verify()){outcome={ok:false,error:'changed'};return;}
    let active=true;const key='synthetic-access';
    const manager={getSession:s=>s===key&&active&&Date.now()<meta.expiresMs?{expires:meta.expiresMs}:null,
     withAccessToken:async(s,cb)=>{if(!manager.getSession(s))return false;await cb(token);return true;},logout:()=>{active=false;}};
    // Recheck before and after each outbound request. These checks cannot undo
    // a request that was already sent or make the result transactional.
    const guardedFetch=async(...args)=>{if(!await verify())throw Error('Binding changed');const response=await fetchImpl(...args);if(!await verify())throw Error('Binding changed');return response;};
    const accounts=createDerivAccounts({manager,fetchImpl:guardedFetch,derivAppId});
    const result=await accounts.withAccountSocket(key,selection,async(url,account)=>{
     if(!await verify())throw Error('Binding changed');
     // Callback is trusted server-only code. It must return a cleanup function
     // even if a later check fails; no URL, token or callback result is returned.
     const closeAttached=await attach(url,account);
     if(typeof closeAttached!=='function')throw Error('Cleanup required');
     cleanup=closeAttached;
     if(!await verify()){await close();throw Error('Binding changed');}
     return close;
    });
    if(!await verify()){await close();outcome={ok:false,error:'changed'};return;}
    if(!result.ok){await close();outcome={ok:false,error:result.error==='selection'?'selection':result.error==='session'?'reauthorize':'unavailable'};return;}
    outcome={ok:true};
   });
   if(!access.ok){await close();return {ok:false,error:access.error==='reauthorize'?'reauthorize':'unavailable'};}
   if(!outcome.ok){await close();return outcome;}
   // A caller MUST check periodically and close on disconnect; this object does
   // not schedule checks and cannot revoke an already-sent broker operation.
   const check=async()=>{try{if(await verify())return true;}catch{}await close();return false;};
   if(!await check())return {ok:false,error:'changed'};
   return {ok:true,check,close};
  }catch{await close();return {ok:false,error:'unavailable'};}
 }
 return {open};
}
module.exports={createSharedReadOnlyBootstrap};
