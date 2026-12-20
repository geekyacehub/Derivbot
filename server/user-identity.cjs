'use strict';

// Unmounted identity-mapping prototype, NOT an identity provider or token
// verifier. A future reviewed OIDC middleware must validate the signature,
// issuer, audience, expiry, nonce and all applicable claims BEFORE calling it.
// Never use untrusted browser-provided issuer/subject as verified claims.
const {randomUUID}=require('node:crypto');
function validIssuer(value){
  if(typeof value!=='string' || Buffer.byteLength(value)>512) return false;
  try{
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password && !url.search && !url.hash && (url.href===value || (url.pathname==='/' && url.href===value+'/'));
  }catch{return false;}
}
const validSubject=value=>typeof value==='string' && /^[\x21-\x7e]{1,255}$/.test(value);
function createUserIdentityMapper({db,allowedIssuers}={}){
  if(!db || typeof db.query!=='function' || !Array.isArray(allowedIssuers) || allowedIssuers.length<1 || allowedIssuers.length>10 || allowedIssuers.some(v=>!validIssuer(v)) || new Set(allowedIssuers).size!==allowedIssuers.length) throw Error('Invalid identity mapper configuration');
  const allow=new Set(allowedIssuers);
  async function resolveVerifiedSubject({issuer,subject}={}){
    if(!allow.has(issuer) || !validSubject(subject)) throw Error('Invalid verified identity');
    // The uniqueness constraint coordinates concurrent first sign-ins. On a
    // conflict, a separate read (normally a new READ COMMITTED statement) sees
    // the winning row without updating any identity. The runtime role must not
    // be able to update or delete identities; admin writes/restores remain risks.
    const inserted=await db.query(`INSERT INTO app_identity (user_id,issuer,subject) VALUES ($1,$2,$3)
      ON CONFLICT (issuer,subject) DO NOTHING RETURNING user_id`,[randomUUID(),issuer,subject]);
    if(inserted.rows.length>1)throw Error('Identity mapping unavailable');
    const result=inserted.rows.length===1?inserted:await db.query('SELECT user_id FROM app_identity WHERE issuer=$1 AND subject=$2',[issuer,subject]);
    if(result.rows.length!==1 || typeof result.rows[0].user_id!=='string') throw Error('Identity mapping unavailable');
    return result.rows[0].user_id;
  }
  return {resolveVerifiedSubject};
}
module.exports={createUserIdentityMapper};
