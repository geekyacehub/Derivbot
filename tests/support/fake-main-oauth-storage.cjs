'use strict';
// Stands in for server/main-oauth-pg.cjs inside a spawned entry point. The real
// module opens a pool and verifies the schema, which needs a PostgreSQL server;
// this file only exists so the startup wiring after that point — the listener, the
// prune timer, the bind failure and the signal handlers — can be executed by a
// test. It is preloaded by tests/support/preload-fake-storage.cjs and is never
// loaded in production.
const {FakeMainOAuthPool}=require('./fake-main-oauth-db.cjs');
const ENDPOINT='https://oauth.derivbot.geekyacedigitalhub.com';
function readMainOAuthStorageConfig(env){
  if(!env||typeof env.OAUTH_MAIN_STORAGE_KEY!=='string')throw Error('Invalid fake storage configuration');
  return Object.freeze({
    key:Buffer.alloc(32,17),
    keyId:env.OAUTH_MAIN_STORAGE_KEY_ID||'v1',
    database:Object.freeze({connectionString:'postgresql://fake/db',ssl:false})
  });
}
async function openMainOAuthDatabase(){
  const pool=new FakeMainOAuthPool({}, {clock:()=>100000});
  return Object.freeze({pool,close:async()=>{pool.closed=true;process.stderr.write('fake-storage-closed\n');}});
}
function createMainOAuthManager({origin}){
  return Object.freeze({
    durable:true,
    redirectUri:`${origin||ENDPOINT}/auth/callback`,
    health:async()=>true,
    prune:async()=>{process.stderr.write('fake-storage-pruned\n');},
    begin:async()=>({ok:false}),complete:async()=>({ok:false}),cancel:async()=>({ok:false}),
    getSession:async()=>null,withAccessToken:async()=>false,logout:async()=>{}
  });
}
module.exports={readMainOAuthStorageConfig,openMainOAuthDatabase,createMainOAuthManager};
