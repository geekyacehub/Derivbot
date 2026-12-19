'use strict';

// Unmounted, process-local, read-only integration experiment. This is NOT a
// persistent credential vault, authenticated route, or production service.
// `userId` must come from a currently authenticated device session; `session`
// must come from a completed Deriv OAuth callback bound to that same user.
// Neither may be accepted directly from browser-provided JSON. A real linking
// workflow needs CSRF protection, account ownership verification, persistent
// revocation, audit, bounded cleanup, secure server-side credential storage and
// independent review. Never return OAuth session handles or broker tokens.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SESSION=/^[A-Za-z0-9_-]{43}$/;
const MAX_LINKS=1000;
const validUser=value=>typeof value==='string'&&UUID.test(value);
function createDerivLink({manager,accounts}={}){
 if(!manager||typeof manager.getSession!=='function'||typeof manager.logout!=='function'||!accounts||typeof accounts.list!=='function')throw Error('Invalid link configuration');
 const links=new Map();
 function bind(userId,session){
  if(!validUser(userId)||typeof session!=='string'||!SESSION.test(session)||!manager.getSession(session))return false;
  const previous=links.get(userId);
  // Do not allow the same bearer-backed OAuth session to be assigned to two
  // users. A future persistent implementation must enforce this atomically.
  for(const [owner,existing] of links)if(owner!==userId&&existing===session)return false;
  if(!previous&&links.size>=MAX_LINKS)return false;
  links.set(userId,session);
  if(previous&&previous!==session)manager.logout(previous);
  return true;
 }
 function unlink(userId){
  if(!validUser(userId))return false;
  const existing=links.get(userId);if(!existing)return false;
  links.delete(userId);manager.logout(existing);return true;
 }
 async function list(userId){
  if(!validUser(userId))return {ok:false,error:'authentication'};
  const session=links.get(userId);if(!session)return {ok:false,error:'reauthorize'};
  if(!manager.getSession(session)){if(links.get(userId)===session)links.delete(userId);return {ok:false,error:'reauthorize'};}
  let result;
  try{result=await accounts.list(session);}catch{return {ok:false,error:'unavailable'};}
  // An old response cannot authorize or invalidate a newly linked session.
  if(links.get(userId)!==session)return {ok:false,error:'changed'};
  if(!manager.getSession(session)||(!result.ok&&result.error==='session')){
   links.delete(userId);manager.logout(session);return {ok:false,error:'reauthorize'};
  }
  if(!result.ok)return {ok:false,error:'unavailable'};
  return {ok:true,accounts:result.accounts};
 }
 return {bind,unlink,list};
}
module.exports={createDerivLink};
