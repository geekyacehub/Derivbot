'use strict';
const assert=require('node:assert/strict');
const {normalizeOrigin,validateHeaders}=require('../scripts/check-deployed-headers.cjs');
assert.equal(normalizeOrigin('https://example.test/'),'https://example.test');
assert.equal(normalizeOrigin('https://example.test:8443/'),'https://example.test:8443');
for(const url of ['http://example.test/','javascript:alert(1)','https://user:pass@example.test/','https://example.test/path','https://example.test/?token=secret','https://example.test/#fragment','']){
 assert.throws(()=>normalizeOrigin(url),undefined,url);
}
const complete=new Map([
 ['content-security-policy',"default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self'; script-src-elem 'self'; script-src-attr 'none'; style-src 'self' https://fonts.googleapis.com; style-src-elem 'self' https://fonts.googleapis.com; style-src-attr 'none'"],
 ['strict-transport-security','max-age=31536000'],['permissions-policy','camera=(), geolocation=()'],
 ['referrer-policy','no-referrer'],['x-frame-options','SAMEORIGIN'],['x-content-type-options','nosniff'],['cache-control','no-cache']
]);
let result=validateHeaders({get:name=>complete.get(name)});
assert.equal(result.ok,true);assert.deepEqual(result.errors,[]);assert.deepEqual(result.warnings,[]);
const unsafeStyles=new Map(complete);unsafeStyles.set('content-security-policy',complete.get('content-security-policy').replace("style-src 'self' https://fonts.googleapis.com","style-src 'self' 'unsafe-inline' https://fonts.googleapis.com"));
result=validateHeaders({get:name=>unsafeStyles.get(name)});assert.equal(result.ok,false);assert.match(result.errors.join(' '),/style-src must allow only|must not allow unsafe inline styles/);
const missingStyleAttributePolicy=new Map(complete);missingStyleAttributePolicy.set('content-security-policy',complete.get('content-security-policy').replace("; style-src-attr 'none'",''));
result=validateHeaders({get:name=>missingStyleAttributePolicy.get(name)});assert.equal(result.ok,false);assert.match(result.errors.join(' '),/style-src-attr 'none'/);
for(const [directive,unsafe] of [
 ['script-src',"'unsafe-inline'"],['script-src-elem',"'unsafe-inline'"],
 ['script-src',"'unsafe-eval'"],['script-src-elem',"'unsafe-eval'"],
 ['script-src',"'wasm-unsafe-eval'"],['script-src-elem',"'wasm-unsafe-eval'"]
]){
 const unsafeHeader=new Map(complete);
 unsafeHeader.set('content-security-policy',complete.get('content-security-policy').replace(`${directive} 'self'`,`${directive} 'self' ${unsafe}`));
 result=validateHeaders({get:name=>unsafeHeader.get(name)});
 assert.equal(result.ok,false,`${directive} must reject ${unsafe}`);
 assert.ok(result.errors.some(error=>error.includes(`${directive} must not allow unsafe script execution sources`)),`${directive} reports unsafe execution source ${unsafe}`);
}
const remoteScript=new Map(complete);
remoteScript.set('content-security-policy',complete.get('content-security-policy').replace("script-src 'self'","script-src 'self' https:") );
result=validateHeaders({get:name=>remoteScript.get(name)});assert.equal(result.ok,false);assert.match(result.errors.join(' '),/allow only 'self' in script-src/);
const duplicateScript=new Map(complete);
duplicateScript.set('content-security-policy',complete.get('content-security-policy').replace("script-src-elem 'self'","script-src 'self' 'unsafe-inline'; script-src-elem 'self'"));
result=validateHeaders({get:name=>duplicateScript.get(name)});assert.equal(result.ok,false);assert.match(result.errors.join(' '),/script-src more than once/);
const missing=new Map(complete);missing.delete('permissions-policy');missing.set('strict-transport-security','max-age=60');missing.set('x-content-type-options','');
result=validateHeaders({get:name=>missing.get(name)});assert.equal(result.ok,false);
const missingText=result.errors.join(' ');
for(const label of ['Permissions-Policy','Strict-Transport-Security','X-Content-Type-Options']) assert.ok(missingText.includes(label),label+' should be reported');
console.log('Anonymous deployment security-header checker checks passed');
