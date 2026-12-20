'use strict';

// Experimental, unmounted Google OIDC adapter. Not a deployable login service.
// Do not expose publicly or use real credentials until the infrastructure,
// sessions, key management, privacy and security review are complete.
const oidc=require('openid-client');
const {createOidcLogin}=require('./oidc-login.cjs');
const {createSharedOidcLogin}=require('./shared-oidc-login.cjs');
const {createUserIdentityMapper}=require('./user-identity.cjs');
const ISSUER='https://accounts.google.com';
const CLIENT_ID=/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/;
function validEndpoint(value,host){
 if(typeof value!=='string'||value.length>2048)return false;
 try{const url=new URL(value);return url.protocol==='https:'&&url.hostname===host&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash;}
 catch{return false;}
}
// `fetchImpl` is a trusted server-side test hook, never browser input. In a
// deployment omit it and rely on the runtime's TLS-validating fetch.
async function discoverGoogle({clientId,clientSecret,origin,fetchImpl}={}){
 let base;try{base=new URL(origin);}catch{throw Error('Invalid Google login configuration');}
 if(typeof clientId!=='string'||!CLIENT_ID.test(clientId)||typeof clientSecret!=='string'||!/^[\x21-\x7e]{1,1024}$/.test(clientSecret)||base.protocol!=='https:'||base.origin!==origin||base.username||base.password||(fetchImpl!==undefined&&typeof fetchImpl!=='function'))throw Error('Invalid Google login configuration');
 const options={timeout:12,...(fetchImpl?{[oidc.customFetch]:fetchImpl}:{})};
 const config=await oidc.discovery(new URL(ISSUER),clientId,clientSecret,undefined,options);
 const metadata=config.serverMetadata();
 if(metadata.issuer!==ISSUER||!metadata.supportsPKCE('S256')||!validEndpoint(metadata.authorization_endpoint,'accounts.google.com')||!validEndpoint(metadata.token_endpoint,'oauth2.googleapis.com')||!validEndpoint(metadata.jwks_uri,'www.googleapis.com'))throw Error('Invalid Google provider metadata');
 return config;
}
async function createGoogleLogin(options={}){
 try{
  if(!options.db||typeof options.db.query!=='function')throw Error('Invalid Google database');
  const config=await discoverGoogle(options),mapper=createUserIdentityMapper({db:options.db,allowedIssuers:[ISSUER]});
  return createOidcLogin({config,origin:options.origin,mapper,scope:'openid email'});
 }catch{throw Error('Google login initialization failed');}
}
// Test-only Google consent/callback smoke flow. It verifies Google OIDC claims
// but deliberately does not persist an identity or return email/token data.
async function createGoogleLoginSmoke(options={}){
 try{
  const config=await discoverGoogle(options);
  const mapper={resolveVerifiedSubject:async({issuer,subject}={})=>{
   const printable=typeof subject==='string'&&subject.length>=1&&subject.length<=255&&[...subject].every(c=>c.charCodeAt(0)>=0x21&&c.charCodeAt(0)<=0x7e);
   if(issuer!==ISSUER||!printable)throw Error('Invalid verified identity');
   return 'google-login-smoke';
  }};
  return createOidcLogin({config,origin:options.origin,mapper,scope:'openid email'});
 }catch{throw Error('Google login smoke initialization failed');}
}
// Shared, unmounted adapter using the caller's existing encrypted transactions
// and attempt lifecycle. It has no listener and is not production-ready.
async function createSharedGoogleLogin(options={}){
 if(!options.db||typeof options.db.query!=='function'||!options.transactions||['begin','claim'].some(k=>typeof options.transactions[k]!=='function')||!options.attempts||['cancel','cancelAndRevoke','finishAndIssue'].some(k=>typeof options.attempts[k]!=='function'))throw Error('Invalid shared Google login configuration');
 try{
  const config=await discoverGoogle(options),mapper=createUserIdentityMapper({db:options.db,allowedIssuers:[ISSUER]});
  return createSharedOidcLogin({config,origin:options.origin,mapper,transactions:options.transactions,attempts:options.attempts,scope:'openid email'});
 }catch{throw Error('Google login initialization failed');}
}
module.exports={createGoogleLogin,createGoogleLoginSmoke,createSharedGoogleLogin};
