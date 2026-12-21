'use strict';
// Unmounted, synthetic-test-only OAuth composition. No HTTP listener or buy
// path. Not production-ready: provider requests cannot be recalled; ambiguous
// commits, production operations and security review remain unresolved. Never
// use real credentials in this isolated experiment.
const crypto=require('node:crypto');
const {readTokenJson}=require('./oauth.cjs');
const random=()=>crypto.randomBytes(32).toString('base64url');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
function createSharedDerivOAuth({origin,clientId,linkAttempts,attempts,sessions,store,binder,fetchImpl=globalThis.fetch,now=Date.now}={}){
 let url;try{url=new URL(origin);}catch{throw Error('Invalid origin');}
 if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||typeof clientId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(clientId)||typeof linkAttempts?.begin!=='function'||typeof linkAttempts?.claim!=='function'||typeof attempts?.cancel!=='function'||typeof sessions?.lookup!=='function'||typeof store?.status!=='function'||typeof binder?.bind!=='function'||typeof fetchImpl!=='function'||typeof now!=='function')throw Error('Invalid shared Deriv OAuth configuration');
 const redirectUri=origin+'/auth/callback';
 async function begin(session){
  const user=await sessions.lookup(session);if(!user)return null;
  const status=await store.status(user.user_id);
  const check=await sessions.lookup(session);if(!check||check.user_id!==user.user_id)return null;
  const state=random(),verifier=random(),challenge=crypto.createHash('sha256').update(verifier,'ascii').digest('base64url');
  const handle=await linkAttempts.begin({session,userId:user.user_id,expectedVersion:status?status.version:null,state,verifier});
  const target=new URL('https://oauth.deriv.com/oauth2/authorize');
  target.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:redirectUri,scope:'trade',state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
  return {handle,authorizationUrl:target.href};
 }
 async function complete({handle,session,state,code,error}={}){
  const record=await linkAttempts.claim(handle,session);if(!record)return {ok:false};
  try{
   if(!same(state,record.state)||error||typeof code!=='string'||code.length<1||code.length>4096||!(/^[\x21-\x7e]+$/).test(code))return {ok:false};
   const body=new URLSearchParams({grant_type:'authorization_code',client_id:clientId,code,code_verifier:record.verifier,redirect_uri:redirectUri});
   const response=await fetchImpl('https://oauth.deriv.com/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,redirect:'error',signal:AbortSignal.timeout(12000)});
   if(!response.ok)return {ok:false};
   const data=await readTokenJson(response),received=now();
   if(typeof data.access_token!=='string'||!(/^[\x21-\x7e]{1,8192}$/).test(data.access_token)||typeof data.token_type!=='string'||data.token_type.toLowerCase()!=='bearer'||!Number.isSafeInteger(data.expires_in)||data.expires_in<=0||!Number.isSafeInteger(received)||received<0)return {ok:false};
   const expiresMs=received+Math.min(data.expires_in*1000,8*60*60*1000);if(!Number.isSafeInteger(expiresMs))return {ok:false};
   const saved=await binder.bind({handle,session,userId:record.userId,expectedVersion:record.expectedVersion,token:data.access_token,expiresMs});
   return {ok:saved};
  }catch{return {ok:false};}
  finally{try{await attempts.cancel(handle);}catch{}}
 }
 return {begin,complete};
}
module.exports={createSharedDerivOAuth};
