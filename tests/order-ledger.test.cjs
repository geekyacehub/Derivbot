'use strict';
const assert=require('node:assert/strict');
const {createOrderLedger}=require('../server/order-ledger.cjs');
(async()=>{
 const calls=[], ledger=createOrderLedger({query:async(sql,args)=>{calls.push({sql,args});return {rows:[]};}});
 const id={ownerId:'owner_1',accountId:'CR123',orderId:'order_1'};
 for(const invalid of [null,{...id,accountId:'cr123'},{...id,ownerId:'../owner'},{...id,orderId:'x; DROP TABLE x'}]) await assert.rejects(()=>ledger.prepare(invalid,'real'));
 await assert.rejects(()=>ledger.prepare(id,'virtual'));
 await assert.rejects(()=>ledger.update(id,'toString'));
 await assert.rejects(()=>ledger.update(id,'broker-accepted','1; DROP TABLE x'));
 await assert.rejects(()=>ledger.update(id,'mark-sending','123'));
 assert.equal(calls.length,0);
 await ledger.prepare(id,'real'); assert.deepEqual(calls[0].args,['owner_1','order_1','CR123','real']);
 assert.equal(await ledger.update(id,'mark-sending'),null);assert.match(calls[1].sql,/owner_id=\$1 AND order_id=\$2 AND account_id=\$3/);
 await ledger.update(id,'broker-settled','123');assert.equal(calls[2].args[5],'123');
 console.log('Unmounted order ledger parameter and input checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
