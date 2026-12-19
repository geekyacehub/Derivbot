'use strict';
const assert=require('node:assert/strict');
const {createUserIdentityMapper}=require('../server/user-identity.cjs');
(async()=>{
 const calls=[],db={query:async(sql,args)=>{calls.push({sql,args});return {rows:[{user_id:'00000000-0000-4000-8000-000000000001'}]};}};
 for(const issuer of ['http://example.com','https://user:pass@example.com','https://example.com/?x=1','https://example.com/#fragment','javascript:foo']) assert.throws(()=>createUserIdentityMapper({db,allowedIssuers:[issuer]}));
 assert.throws(()=>createUserIdentityMapper({db,allowedIssuers:['https://id.example','https://id.example']}));
 const mapper=createUserIdentityMapper({db,allowedIssuers:['https://id.example','https://id.example/']});
 for(const claims of [{issuer:'https://evil.example',subject:'123'},{issuer:'https://id.example',subject:''},{issuer:'https://id.example',subject:'x\ny'},{issuer:'https://id.example',subject:'a'.repeat(256)}]) await assert.rejects(()=>mapper.resolveVerifiedSubject(claims));
 assert.equal(calls.length,0);
 assert.equal(await mapper.resolveVerifiedSubject({issuer:'https://id.example',subject:'ABC-1'}),'00000000-0000-4000-8000-000000000001');
 assert.equal(calls[0].args[1],'https://id.example');assert.equal(calls[0].args[2],'ABC-1');
 assert.match(calls[0].args[0],/^[0-9a-f-]{36}$/);assert.match(calls[0].sql,/ON CONFLICT \(issuer,subject\)/);
 const down=createUserIdentityMapper({db:{query:async()=>{throw Error('unavailable')}},allowedIssuers:['https://id.example']});
 await assert.rejects(()=>down.resolveVerifiedSubject({issuer:'https://id.example',subject:'abc'}));
 console.log('Unmounted identity mapper validation checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
