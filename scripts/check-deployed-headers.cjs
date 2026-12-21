'use strict';
// Anonymous GET of a deployed static-site root. Sends no cookies, tokens or orders.
// This checks only the response received from the supplied HTTPS origin; it cannot
// verify provider-side logs, every edge, or OAuth callback query redaction.
function normalizeOrigin(value){
  let url;
  try{url=new URL(value);}catch{throw new Error('Provide an absolute HTTPS origin, for example https://example.com/');}
  if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname!=='/')){
    throw new Error('Use an HTTPS origin only: no credentials, path, query or fragment.');
  }
  return url.origin;
}
function header(headers,name){
  if(headers && typeof headers.get==='function') return String(headers.get(name)||'');
  return String(headers?.[name.toLowerCase()] ?? headers?.[name] ?? '');
}
function validateHeaders(headers){
  const errors=[],warnings=[];
  const csp=header(headers,'content-security-policy');
  if(!csp) errors.push('Content-Security-Policy is missing.');
  else{
    const directives=new Map();
    for(const part of csp.split(';')){
      const [rawName,...values]=part.trim().split(/\s+/),name=String(rawName||'').toLowerCase();
      if(!name)continue;
      if(directives.has(name)){
        errors.push(`Content-Security-Policy must not define ${name} more than once.`);
        directives.set(name,[...directives.get(name),...values.map(value=>value.toLowerCase())]);
      }else directives.set(name,values.map(value=>value.toLowerCase()));
    }
    for(const [directive,value] of [['default-src',"'self'"],['base-uri',"'self'"],['object-src',"'none'"],['frame-ancestors',"'self'"],['form-action',"'self'"]]){
      if(!directives.get(directive)?.includes(value)) errors.push(`Content-Security-Policy must include ${directive} ${value}.`);
    }
    for(const directive of ['script-src','script-src-elem']){
      const sources=directives.get(directive)||[];
      if(sources.length!==1 || sources[0]!=="'self'") errors.push(`Content-Security-Policy must allow only 'self' in ${directive}.`);
      if(sources.some(source=>["'unsafe-inline'","'unsafe-eval'","'wasm-unsafe-eval'"].includes(source))){
        errors.push(`Content-Security-Policy ${directive} must not allow unsafe script execution sources.`);
      }
    }
    const scriptAttributes=directives.get('script-src-attr')||[];
    if(scriptAttributes.length!==1 || scriptAttributes[0]!=="'none'") errors.push("Content-Security-Policy must set script-src-attr 'none'.");
    const expectedStyleSources=["'self'",'https://fonts.googleapis.com'];
    for(const directive of ['style-src','style-src-elem']){
      const sources=directives.get(directive)||[];
      if(sources.length!==expectedStyleSources.length || expectedStyleSources.some(source=>!sources.includes(source))){
        errors.push(`Content-Security-Policy must allow only 'self' and https://fonts.googleapis.com in ${directive}.`);
      }
      if(sources.includes("'unsafe-inline'")) errors.push(`Content-Security-Policy ${directive} must not allow unsafe inline styles.`);
    }
    const styleAttributes=directives.get('style-src-attr')||[];
    if(styleAttributes.length!==1 || styleAttributes[0]!=="'none'") errors.push("Content-Security-Policy must set style-src-attr 'none'.");
  }
  const hsts=header(headers,'strict-transport-security');
  const maxAge=Number(hsts.match(/(?:^|;)\s*max-age\s*=\s*(\d+)/i)?.[1]);
  if(!Number.isFinite(maxAge) || maxAge<31536000) errors.push('Strict-Transport-Security is missing or max-age is below one year.');
  const permissions=header(headers,'permissions-policy');
  if(!permissions) errors.push('Permissions-Policy is missing.');
  const referrer=header(headers,'referrer-policy').trim().toLowerCase();
  if(referrer!=='no-referrer') errors.push('Referrer-Policy is missing or is not no-referrer.');
  const frame=header(headers,'x-frame-options').trim().toLowerCase();
  if(!['sameorigin','deny'].includes(frame)) errors.push('X-Frame-Options is missing or is not SAMEORIGIN/DENY.');
  if(header(headers,'x-content-type-options').trim().toLowerCase()!=='nosniff') errors.push('X-Content-Type-Options is missing or is not nosniff.');
  if(!/\bno-cache\b/i.test(header(headers,'cache-control'))) errors.push('Cache-Control does not include no-cache.');
  return {ok:errors.length===0,errors,warnings};
}
async function main(){
  let origin;
  try{origin=normalizeOrigin(process.argv[2]||'');}
  catch(error){console.error(error.message);console.error('Usage: node scripts/check-deployed-headers.cjs https://your-static-site.example/');process.exitCode=2;return;}
  let response;
  try{
    response=await fetch(origin+'/',{
      method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000),
      headers:{accept:'text/html'}
    });
  }catch(error){console.error(`Could not fetch ${origin}/: ${error.name==='TimeoutError'?'request timed out':'network request failed'}.`);process.exitCode=1;return;}
  try{await response.body?.cancel();}catch{}
  if(response.status<200 || response.status>=300){
    console.error(`Expected a direct 2xx response from ${origin}/; received HTTP ${response.status}. Redirects are not followed.`);
    process.exitCode=1;return;
  }
  const result=validateHeaders(response.headers);
  for(const warning of result.warnings) console.warn(`WARNING: ${warning}`);
  if(result.errors.length){for(const error of result.errors) console.error(`FAIL: ${error}`);process.exitCode=1;return;}
  console.log(`Required static-site response headers are present at ${origin}/ (HTTP ${response.status}).`);
  console.log('This anonymous request does not verify CDN/WAF/observability logs, callback query redaction, or other edge responses.');
}
if(require.main===module) main().catch(()=>{console.error('Deployment header check failed.');process.exitCode=1;});
module.exports={normalizeOrigin,validateHeaders};
