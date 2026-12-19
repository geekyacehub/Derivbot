'use strict';
const assert=require('node:assert/strict');
const {createWorkerLease}=require('../server/worker-lease.cjs');
(async()=>{
 const calls=[],lease=createWorkerLease({query:async(sql,params)=>{calls.push({sql,params});return {rows:[]};}});
 const id={accountId:'CR100',workerId:'worker1'}, current={...id,fence:'1'};
 for(const bad of [null,{...id,accountId:'cr100'},{...id,workerId:'x;DROP TABLE x'}]) await assert.rejects(()=>lease.acquire(bad,10000));
 for(const ms of [0,9999,60001,1.2,NaN,'10000']) await assert.rejects(()=>lease.acquire(id,ms));
 for(const fence of [1,'0','-1','01','9223372036854775808','1;select',null]) await assert.rejects(()=>lease.renew({...id,fence},10000));
 assert.equal(calls.length,0);
 assert.equal(await lease.acquire(id,10000),null);assert.deepEqual(calls[0].params,['CR100','worker1',10000]);
 assert.equal(await lease.renew(current,60000),null);assert.deepEqual(calls[1].params,['CR100','worker1','1',60000]);
 assert.equal(await lease.release(current),null);assert.deepEqual(calls[2].params,['CR100','worker1','1']);
 const broken=createWorkerLease({query:async()=>{throw Error('DB unavailable');}});
 await assert.rejects(()=>broken.acquire(id,10000)); await assert.rejects(()=>broken.renew(current,10000));
 console.log('Unmounted worker lease validation checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
