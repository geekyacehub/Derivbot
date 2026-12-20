'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createDeviceSessions,SESSION_SECONDS}=require('../server/device-session.cjs');
(async()=>{
 const calls=[],db={query:async(sql,args)=>{calls.push({sql,args});return {rows:sql.startsWith('INSERT')?[{expires_at:'test'}]:[]};}};
 const store=createDeviceSessions(db),userId='00000000-0000-4000-8000-000000000001';
 for(const bad of ['abc','00000000-0000-0000-0000-000000000000',null])await assert.rejects(()=>store.issue(bad));
 assert.equal(await store.lookup('bad'),null);assert.equal(await store.revoke('bad'),false);assert.equal(calls.length,0);
 const a=await store.issue(userId),b=await store.issue(userId);assert.notEqual(a.token,b.token);assert.equal(a.maxAge,SESSION_SECONDS);
 assert.equal(calls[0].args[0].length,32);assert.deepEqual(calls[0].args[0],crypto.createHash('sha256').update(a.token,'ascii').digest());
 assert.equal(JSON.stringify(calls).includes(a.token),false);
 await store.lookup(a.token);await store.revoke(a.token);assert.deepEqual(calls[2].args[0],calls[0].args[0]);
 console.log('Unmounted device session checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
