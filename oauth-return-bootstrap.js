'use strict';
// Execute synchronously in <head> before loading any external assets. The initial
// document request may already contain callback parameters; hosting logs need their
// own redaction policy. Browser-token OAuth is no longer accepted by the main app.
(()=>{
  const result={hadSync:false,failed:false};
  let safeURL='';
  try{
    const params=new URLSearchParams(location.search);
    const sensitiveKey=key=>/^(?:token\d*|acct\d*|cur\d*|sync|access_token|refresh_token|id_token|oauth_token|code|state|error(?:_description|_uri)?)$/i.test(key);
    const sensitive=[];
    for(const key of params.keys())if(sensitiveKey(key))sensitive.push(key);
    const hash=location.hash||'';
    const hashParams=new URLSearchParams(hash.startsWith('#')?hash.slice(1):hash);
    const unsafeHash=Array.from(hashParams.keys()).some(sensitiveKey);
    const hasOAuthReturn=sensitive.length>0||unsafeHash;
    if(hasOAuthReturn){
      try{sessionStorage.removeItem('dbx_oauth_state');}catch{}
    }
    result.hadSync=params.has('sync');
    if(sensitive.length||unsafeHash){
      sensitive.forEach(key=>params.delete(key));
      const remaining=params.toString();
      // A pathname beginning with // (or backslashes) becomes a network-path
      // reference. If replaceState rejects it, the fallback below would navigate
      // cross-origin. Collapse those leading separators to keep this same-origin.
      const safePath='/'+String(location.pathname||'').replace(/^[\\/]+/,'');
      safeURL=safePath+(remaining?'?'+remaining:'')+(unsafeHash?'':hash);
      history.replaceState(null,'',safeURL);
    }
    // Never expose a legacy implicit-flow token to app.js. Keep the return
    // visible only as a generic failure so the user can use the backend flow.
    result.failed=hasOAuthReturn;
  }catch(error){
    result.failed=true;
    if(safeURL)try{location.replace(safeURL);}catch{}
  }
  try{Object.defineProperty(window,'__derivOAuthReturn',{value:result,configurable:true});}
  catch(error){try{window.__derivOAuthReturn=result;}catch{}}
})();
