'use strict';
// Candidate configuration parsing for the unmounted shared-account backend.
// No environment is read automatically, no database is contacted and no server
// is started. Deployment, migrations, ingress, log redaction, key rotation,
// provider compatibility and independent review are still required. Do not use
// this module alone as evidence that a real account can be connected safely.
const crypto=require('node:crypto');
const inspect=Symbol.for('nodejs.util.inspect.custom');
const id=/^[A-Za-z0-9_-]{1,64}$/;
const client=/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/;
const deriv=/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/;
function readSharedAccountConfig(env){
 const invalid=()=>{throw Error('Invalid shared account configuration');};
 if(!env||typeof env!=='object')return invalid();
 const {SHARED_ORIGIN:origin,SHARED_DATABASE_URL:databaseUrl,SHARED_GOOGLE_CLIENT_ID:googleClientId,SHARED_GOOGLE_CLIENT_SECRET:googleClientSecret,SHARED_DERIV_CLIENT_ID:derivClientId,SHARED_DERIV_APP_ID:derivAppId,SHARED_TRANSACTION_KEY:transactionKeyText,SHARED_TRANSACTION_KEY_ID:transactionKeyId,SHARED_AUTHORIZATION_KEY:authorizationKeyText,SHARED_AUTHORIZATION_KEY_ID:authorizationKeyId}=env;
 let web,db;try{web=new URL(origin);db=new URL(databaseUrl);}catch{return invalid();}
 if(web.protocol!=='https:'||web.origin!==origin||web.username||web.password||web.hostname==='localhost'||web.hostname.endsWith('.localhost')||web.hostname==='127.0.0.1'||web.hostname==='[::1]')return invalid();
 // Do not allow a URL query to override pg TLS options. Credentials remain in
 // the connection string; callers must never log it or serialize this object.
 if(!['postgres:','postgresql:'].includes(db.protocol)||!db.hostname||!db.username||!db.password||!db.pathname||db.pathname==='/'||db.search||db.hash)return invalid();
 if(typeof googleClientId!=='string'||!client.test(googleClientId)||typeof googleClientSecret!=='string'||!(/^[\x21-\x7e]{1,1024}$/).test(googleClientSecret)||typeof derivClientId!=='string'||!deriv.test(derivClientId)||typeof derivAppId!=='string'||!deriv.test(derivAppId)||typeof transactionKeyId!=='string'||!id.test(transactionKeyId)||typeof authorizationKeyId!=='string'||!id.test(authorizationKeyId))return invalid();
 function key(value){
  if(typeof value!=='string'||!(/^[A-Za-z0-9_-]{43}$/).test(value))return null;
  const decoded=Buffer.from(value,'base64url');return decoded.length===32&&decoded.toString('base64url')===value?decoded:null;
 }
 const transactionKey=key(transactionKeyText),authorizationKey=key(authorizationKeyText);
 if(!transactionKey||!authorizationKey||crypto.timingSafeEqual(transactionKey,authorizationKey))return invalid();
 // Logging/JSON guard is defense in depth only: direct field access and error
 // details from libraries can still expose secrets; ingress and host logs need
 // independent review. Never include this object in logs or error responses.
 const result={origin,database:{connectionString:databaseUrl,ssl:{rejectUnauthorized:true}},googleClientId,googleClientSecret,derivClientId,derivAppId,transactionKey,transactionKeyId,authorizationKey,authorizationKeyId};
 Object.defineProperties(result,{toJSON:{value:()=> '[shared account configuration redacted]'},[inspect]:{value:()=> '[shared account configuration redacted]'}});
 return result;
}
module.exports={readSharedAccountConfig};
