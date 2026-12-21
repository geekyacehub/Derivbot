'use strict';
// Execute synchronously in <head> before loading any external assets. The initial
// document request may already contain the callback query; hosting logs need their
// own redaction policy. Never send the token or query values to another endpoint.
(()=>{
  const result={token:'',hadSync:false,failed:false};
  let safeURL='';
  try{
    const params=new URLSearchParams(location.search);
    const tokenValues=params.getAll('token1');
    const stateValues=params.getAll('state');
    const hasOAuthReturn=tokenValues.length>0||stateValues.length>0||params.has('error');
    let expectedState='';
    if(hasOAuthReturn){
      try{expectedState=sessionStorage.getItem('dbx_oauth_state')||'';sessionStorage.removeItem('dbx_oauth_state');}catch{}
    }
    const sensitiveKey=key=>/^(?:token\d*|acct\d*|cur\d*|sync|access_token|refresh_token|id_token|oauth_token|code|state|error(?:_description|_uri)?)$/i.test(key);
    const sensitive=[];
    for(const key of params.keys()) if(sensitiveKey(key)) sensitive.push(key);
    result.hadSync=params.has('sync');
    const hash=location.hash||'';
    const hashParams=new URLSearchParams(hash.startsWith('#')?hash.slice(1):hash);
    const unsafeHash=Array.from(hashParams.keys()).some(sensitiveKey);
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
    const stateMatches=expectedState!==''&&stateValues.length===1&&stateValues[0]===expectedState;
    if(tokenValues.length===1&&tokenValues[0]&&stateMatches) result.token=tokenValues[0];
    else if(hasOAuthReturn) result.failed=true;
  }catch(error){
    result.failed=true;
    if(safeURL) try{location.replace(safeURL);}catch{}
  }
  try{Object.defineProperty(window,'__derivOAuthReturn',{value:result,configurable:true});}
  catch(error){try{window.__derivOAuthReturn=result;}catch{}}
})();
