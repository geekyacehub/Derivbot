'use strict';
// Experimental unmounted composition for isolated tests only. It is not an
// HTTP handler. Callers must bind handles to secure browser cookies, protect
// returned session tokens and enforce CSRF/origin, rate limits and logout.
// Shared key provisioning, transaction cleanup, race review, provider validation
// and operational security remain unresolved. Never use real credentials here.
const oidc=require('openid-client');
function createSharedOidcLogin({config,origin,mapper,transactions,attempts,scope='openid email'}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
 if(base.protocol!=='https:'||base.origin!==origin||base.username||base.password||!config||typeof config.serverMetadata!=='function'||!mapper||typeof mapper.resolveVerifiedSubject!=='function'||!transactions||typeof transactions.begin!=='function'||typeof transactions.claim!=='function'||!attempts||typeof attempts.cancel!=='function'||typeof attempts.cancelAndRevoke!=='function'||typeof attempts.finishAndIssue!=='function'||!['openid','openid email'].includes(scope))throw Error('Invalid login configuration');
 const metadata=config.serverMetadata();
 if(typeof metadata.issuer!=='string'||!metadata.issuer.startsWith('https://')||!metadata.supportsPKCE('S256'))throw Error('Invalid provider configuration');
 oidc.enableNonRepudiationChecks(config);
 const callback=origin+'/login/callback';
 async function begin(){
  const state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier();
  const challenge=await oidc.calculatePKCECodeChallenge(verifier);
  const handle=await transactions.begin({state,nonce,verifier});
  try{
   const url=oidc.buildAuthorizationUrl(config,{redirect_uri:callback,scope,response_type:'code',state,nonce,code_challenge:challenge,code_challenge_method:'S256'});
   return {handle,authorizationUrl:url.href};
  }catch(e){await attempts.cancel(handle);throw e;}
 }
 async function cancel(handle){return attempts.cancel(handle);}
 async function cancelForLogout(handle){return attempts.cancelAndRevoke(handle);}
 async function complete({handle,callbackUrl}={}){
  let url;try{url=new URL(callbackUrl);}catch{return {ok:false};}
  if(url.origin!==origin||url.pathname!=='/login/callback'||url.hash||url.username||url.password)return {ok:false};
  const record=await transactions.claim(handle);if(!record)return {ok:false};
  try{
   const tokens=await oidc.authorizationCodeGrant(config,url,{pkceCodeVerifier:record.verifier,expectedState:record.state,expectedNonce:record.nonce});
   const claims=tokens.claims();
   if(!claims||claims.iss!==metadata.issuer||typeof claims.sub!=='string')return {ok:false};
   const userId=await mapper.resolveVerifiedSubject({issuer:claims.iss,subject:claims.sub});
   const session=await attempts.finishAndIssue(handle,userId);
   if(!session)return {ok:false};
   return {ok:true,session};
  }catch{return {ok:false};}
  finally{try{await attempts.cancel(handle);}catch{/* fail closed; attempt expires */}}
 }
 return {begin,complete,cancel,cancelForLogout};
}
module.exports={createSharedOidcLogin};
