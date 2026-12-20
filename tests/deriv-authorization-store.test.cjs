'use strict';
// Mock database and synthetic bearer tokens only; no provider credentials.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createDerivAuthorizationStore}=require('../server/deriv-authorization-store.cjs');
(async()=>{
 const user=crypto.randomUUID(),other=crypto.randomUUID(),key=crypto.randomBytes(32),rows=new Map();
 const db={query:async(sql,args)=>{
  if(sql.startsWith('INSERT')&&sql.includes('ON CONFLICT (user_id) DO UPDATE')){const row={version:args[1],state:'unlinked'};rows.set(args[0],row);return {rows:[{version:row.version}]};}
  if(sql.startsWith('INSERT')){if(rows.has(args[0]))return {rows:[]};const row={version:args[1],key_id:args[2],expires_ms:String(args[3]),nonce:args[4],ciphertext:args[5],auth_tag:args[6],state:'active'};rows.set(args[0],row);return {rows:[{version:row.version}]};}
  if(sql.startsWith('UPDATE')&&sql.includes("state='unlinked'")){const row=rows.get(args[0]);if(!row||row.state!=='active'||row.version!==args[1])return {rows:[]};rows.set(args[0],{version:args[2],state:'unlinked'});return {rows:[{version:args[2]}]};}
  if(sql.startsWith('UPDATE')){const old=rows.get(args[0]);if(!old||old.version!==args[7])return {rows:[]};const row={version:args[1],key_id:args[2],expires_ms:String(args[3]),nonce:args[4],ciphertext:args[5],auth_tag:args[6],state:'active'};rows.set(args[0],row);return {rows:[{version:row.version}]};}
  if(sql.startsWith('SELECT version,state'))return {rows:rows.has(args[0])?[rows.get(args[0])]:[]};
  if(sql.startsWith('SELECT')){const row=rows.get(args[0]);return {rows:row&&row.state==='active'?[row]:[]};}
  throw Error('Unexpected query');
 }};
 for(const invalid of [null,Buffer.alloc(31),'password'])assert.throws(()=>createDerivAuthorizationStore({db,keyId:'key1',key:invalid}));
 const store=createDerivAuthorizationStore({db,keyId:'key1',key});
 for(const bad of ['',null,'\nsecret','x'.repeat(8193)])await assert.rejects(()=>store.put({userId:user,token:bad,expiresMs:Date.now()+10000,expectedVersion:null}));
 const first=await store.put({userId:user,token:'mock-secret',expiresMs:Date.now()+60000,expectedVersion:null});assert.ok(first.version);
 assert.equal(JSON.stringify(rows.get(user)).includes('mock-secret'),false);assert.equal(rows.get(user).ciphertext.includes(Buffer.from('mock-secret')),false);
 let observed;const read=await store.withToken(user,async(token,meta)=>{observed=token;assert.equal(meta.version,first.version);return 'must-not-escape';});
 assert.equal(observed,'mock-secret');assert.deepEqual(read,{ok:true,version:first.version});
 assert.deepEqual(await store.withToken(user,()=>{throw Error('mock-secret must not escape');}),{ok:false,error:'unavailable'});
 assert.equal(await store.put({userId:user,token:'second',expiresMs:Date.now()+60000,expectedVersion:null}),null);
 const second=await store.put({userId:user,token:'second',expiresMs:Date.now()+60000,expectedVersion:first.version});assert.ok(second.version);
 assert.equal(await store.invalidate(user,first.version),false);assert.equal((await store.withToken(user,()=>{})).ok,true);
 const actual=rows.get(user);rows.set(other,actual);assert.deepEqual(await store.withToken(other,()=>{throw Error('must not be called');}),{ok:false,error:'unavailable'});
 rows.set(user,{...actual,expires_ms:String(Number(actual.expires_ms)+1000)});assert.deepEqual(await store.withToken(user,()=>{throw Error('must not be called');}),{ok:false,error:'unavailable'});rows.set(user,actual);
 const wrongKey=createDerivAuthorizationStore({db,keyId:'key1',key:crypto.randomBytes(32)});assert.deepEqual(await wrongKey.withToken(user,()=>{}),{ok:false,error:'unavailable'});
 assert.equal(await store.invalidate(user,second.version),true);assert.deepEqual(await store.withToken(user,()=>{}),{ok:false,error:'reauthorize'});
 const tomb=await store.status(user);assert.equal(tomb.state,'unlinked');assert.notEqual(tomb.version,second.version);
 assert.equal(await store.put({userId:user,token:'stale',expiresMs:Date.now()+60000,expectedVersion:second.version}),null);
 const rebound=await store.put({userId:user,token:'fresh',expiresMs:Date.now()+60000,expectedVersion:tomb.version});assert.ok(rebound);
 const unlinked=await store.unlink(user);assert.equal((await store.status(user)).version,unlinked.version);
 assert.equal(await store.put({userId:user,token:'stale',expiresMs:Date.now()+60000,expectedVersion:rebound.version}),null);
 console.log('Experimental encrypted authorization store checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
