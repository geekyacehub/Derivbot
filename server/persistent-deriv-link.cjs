'use strict';

// Experimental, unmounted read-only composition. Not a production service:
// callers MUST use a verified user, bind OAuth callbacks to an authenticated
// device, protect keys, enforce authorization transactionally, and review
// races, broker behavior, persistence, logs, and operational security. This
// module cannot cancel a broker request already in flight and makes no buys.
const {createDerivAccounts,validDerivAppId}=require('./deriv-accounts.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SESSION=/^[A-Za-z0-9_-]{43}$/;
const validUser=v=>typeof v==='string'&&UUID.test(v);
function createPersistentDerivLink({manager,store,derivAppId,fetchImpl=globalThis.fetch}={}){
 if(!manager||['getSession','withAccessToken','logout'].some(k=>typeof manager[k]!=='function')||!store||['put','status','withToken','invalidate','unlink'].some(k=>typeof store[k]!=='function')||!validDerivAppId(derivAppId)||typeof fetchImpl!=='function')throw Error('Invalid persistent link configuration');
 // A future trusted OAuth transaction must remember this version at its start.
 async function version(userId){
  if(!validUser(userId))throw Error('Invalid user');
  const current=await store.status(userId);return current?current.version:null;
 }
 async function bind(userId,session,expectedVersion){
  if(!validUser(userId)||typeof session!=='string'||!SESSION.test(session)||!(expectedVersion===null||validUser(expectedVersion)))return {ok:false,error:'invalid'};
  const current=manager.getSession(session);if(!current)return {ok:false,error:'reauthorize'};
  let saved;
  try{
   const used=await manager.withAccessToken(session,async token=>{
    if(!manager.getSession(session))return;
    saved=await store.put({userId,token,expiresMs:current.expires,expectedVersion});
   });
   if(!used||!saved)return {ok:false,error:'changed'};
   if(!manager.getSession(session)){
    await store.invalidate(userId,saved.version);
    return {ok:false,error:'reauthorize'};
   }
   const status=await store.status(userId);
   if(!status||status.state!=='active'||status.version!==saved.version)return {ok:false,error:'changed'};
   return {ok:true,version:saved.version};
  }catch{return {ok:false,error:'unavailable'};}
  finally{manager.logout(session);}
 }
 async function list(userId){
  if(!validUser(userId))return {ok:false,error:'authentication'};
  let outcome={ok:false,error:'unavailable'};
  try{
   const access=await store.withToken(userId,async(token,meta)=>{
    let active=true;const key='ephemeral';
    const ephemeral={getSession:s=>s===key&&active&&Date.now()<meta.expiresMs?{expires:meta.expiresMs}:null,
     withAccessToken:async(s,cb)=>{if(!ephemeral.getSession(s))return false;await cb(token);return true;},logout:s=>{if(s===key)active=false;}};
    const accounts=createDerivAccounts({manager:ephemeral,fetchImpl,derivAppId});
    const result=await accounts.list(key);
    const status=await store.status(userId);
    if(!status||status.state!=='active'||status.version!==meta.version){outcome={ok:false,error:'changed'};return;}
    // Account discovery and the version check can complete after expiry. Do
    // not return a successful snapshot in that case; no automatic refresh is
    // assumed. This local-clock check is not a substitute for trusted time or
    // a transactional response boundary and cannot cancel an in-flight call.
    if(Date.now()>=meta.expiresMs){outcome={ok:false,error:'reauthorize'};return;}
    if(!result.ok&&result.error==='session'){
     outcome=await store.invalidate(userId,meta.version)?{ok:false,error:'reauthorize'}:{ok:false,error:'changed'};return;
    }
    outcome=result.ok?{ok:true,accounts:result.accounts}:{ok:false,error:'unavailable'};
   });
   return access.ok?outcome:{ok:false,error:access.error==='reauthorize'?'reauthorize':'unavailable'};
  }catch{return {ok:false,error:'unavailable'};}
 }
 async function unlink(userId){
  if(!validUser(userId))return false;
  await store.unlink(userId);return true;
 }
 async function invalidate(userId,version){
  if(!validUser(userId)||!validUser(version))return false;
  return store.invalidate(userId,version);
 }
 return {version,bind,list,unlink,invalidate};
}
module.exports={createPersistentDerivLink};
