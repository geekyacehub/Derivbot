'use strict';

// Experimental, unmounted OIDC login transaction manager. Not a web route,
// browser session, Deriv authorization or production authentication service.
// A future route MUST bind `handle` to an HttpOnly, Secure, host-only cookie;
// do not accept it from a URL or an unauthenticated request body. Do not mount
// publicly without independent security review and durable shared state.
const oidc=require('openid-client');
const crypto=require('node:crypto');
const random=()=>crypto.randomBytes(32).toString('base64url');
const PENDING_MS=300000, MAX_PENDING=1000;

function createOidcLogin({config,origin,mapper,now=Date.now,scope='openid'}={}){
  let base;try{base=new URL(origin);}catch{throw Error('Invalid origin');}
  if(base.origin!==origin || base.protocol!=='https:' || base.username || base.password || !config || typeof config.serverMetadata!=='function' || !mapper || typeof mapper.resolveVerifiedSubject!=='function' || typeof now!=='function' || !['openid','openid email'].includes(scope)) throw Error('Invalid login configuration');
  const metadata=config.serverMetadata();
  if(typeof metadata.issuer!=='string' || !metadata.issuer.startsWith('https://') || !metadata.supportsPKCE('S256')) throw Error('Invalid provider configuration');
  // Check JWT signatures through the library as well as its OIDC claim checks.
  oidc.enableNonRepudiationChecks(config);
  const callback=origin+'/login/callback', pending=new Map(), inFlight=new Map();
  const time=()=>{const t=now();if(!Number.isSafeInteger(t)||t<0)throw Error('Invalid clock');return t;};
  function prune(t){for(const [k,v] of pending)if(t<v.created || t>=v.expires)pending.delete(k);}
  async function begin(){
    const t=time();prune(t);
    if(pending.size+inFlight.size>=MAX_PENDING)throw Error('Login capacity reached');
    const handle=random(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier();
    // Reserve capacity before asynchronous work.
    const record={created:t,expires:t+PENDING_MS,state,nonce,verifier};pending.set(handle,record);
    try{
      const challenge=await oidc.calculatePKCECodeChallenge(verifier);
      const current=time();prune(current);
      if(pending.get(handle)!==record || current<t || current>=record.expires)throw Error('Login expired');
      const url=oidc.buildAuthorizationUrl(config,{redirect_uri:callback,scope,response_type:'code',state,nonce,code_challenge:challenge,code_challenge_method:'S256'});
      return {handle,authorizationUrl:url.href};
    }catch(e){pending.delete(handle);throw e;}
  }
  function cancel(handle){
    if(typeof handle!=='string')return;
    pending.delete(handle);const rec=inFlight.get(handle);if(rec)rec.cancelled=true;
  }
  async function complete({handle,callbackUrl}={}){
    const t=time();prune(t);const record=typeof handle==='string'?pending.get(handle):null;
    if(!record)return {ok:false};
    let url;try{url=new URL(callbackUrl);}catch{return {ok:false};}
    if(url.origin!==origin || url.pathname!=='/login/callback' || url.hash || url.username || url.password) return {ok:false};
    // Consume before awaiting network/DB to prevent concurrent callback replay.
    pending.delete(handle);inFlight.set(handle,record);
    try{
      const tokens=await oidc.authorizationCodeGrant(config,url,{pkceCodeVerifier:record.verifier,expectedState:record.state,expectedNonce:record.nonce});
      const current=time();if(record.cancelled || current<t || current>=record.expires)return {ok:false};
      const claims=tokens.claims();
      if(!claims || claims.iss!==metadata.issuer || typeof claims.sub!=='string')return {ok:false};
      const userId=await mapper.resolveVerifiedSubject({issuer:claims.iss,subject:claims.sub});
      const end=time();if(record.cancelled || end<current || end>=record.expires)return {ok:false};
      // Never return the ID/access/refresh tokens or provider error details.
      return {ok:true,userId};
    }catch{return {ok:false};}
    finally{inFlight.delete(handle);}
  }
  return {begin,complete,cancel};
}
module.exports={createOidcLogin};
