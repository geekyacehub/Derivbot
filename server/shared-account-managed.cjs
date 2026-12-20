'use strict';
// Candidate wiring only: no automatic environment loading, migrations, socket
// listener, trading or live-account readiness. Use synthetic data in tests.
// Ingress, abuse controls, pool monitoring, key custody, recovery and security
// review are outstanding. Do not deploy or supply real credentials yet.
const {openSharedAccountDatabase}=require('./shared-account-database.cjs');
const {createSharedAccountAssembly}=require('./shared-account-assembly.cjs');
async function createManagedSharedAccount({env,assets,PoolClass,googleFetch,brokerFetch,accountFetch,tls}={}){
 let database;
 try{
  database=await openSharedAccountDatabase({env,...(PoolClass===undefined?{}:{PoolClass})});
  const server=await createSharedAccountAssembly({env,db:database.pool,assets,googleFetch,brokerFetch,accountFetch,tls,healthy:database.healthy,healthProbe:database.probe});
  let closing;
  const close=()=>{
   if(!closing)closing=(async()=>{
    try{await server.shutdownUpgrades();}
    finally{
     try{if(server.listening)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
     finally{await database.close();}
    }
   })();
   return closing;
  };
  return Object.freeze({server,healthy:database.healthy,close});
 }catch{
  if(database)await database.close();
  throw Error('Shared account service unavailable');
 }
}
module.exports={createManagedSharedAccount};
