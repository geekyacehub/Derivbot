'use strict';
// SQL-shaped fake for local behavioral tests only. It is not a PostgreSQL
// emulator; the dedicated PostgreSQL integration suite validates real SQL.
const {EventEmitter}=require('node:events');
const tables=['oauth_pending','oauth_session','deriv_order_intent'];
const columnRows=[
 ['oauth_pending','handle_hash','bytea',true],['oauth_pending','state_hash','bytea',true],['oauth_pending','status','text',true],['oauth_pending','key_id','text',true],['oauth_pending','created_ms','bigint',true],['oauth_pending','expires_ms','bigint',true],['oauth_pending','nonce','bytea',false],['oauth_pending','ciphertext','bytea',false],['oauth_pending','auth_tag','bytea',false],
 ['oauth_session','session_hash','bytea',true],['oauth_session','key_id','text',true],['oauth_session','created_ms','bigint',true],['oauth_session','expires_ms','bigint',true],['oauth_session','nonce','bytea',true],['oauth_session','ciphertext','bytea',true],['oauth_session','auth_tag','bytea',true],
 ['deriv_order_intent','order_id','uuid',true],['deriv_order_intent','account_id','text',true],['deriv_order_intent','mode','text',true],['deriv_order_intent','state','text',true],['deriv_order_intent','idempotency_key_hash','bytea',true],['deriv_order_intent','request_fingerprint','bytea',true],
 ['deriv_order_intent','currency','text',true],['deriv_order_intent','symbol','text',true],['deriv_order_intent','contract_type','text',true],['deriv_order_intent','duration','integer',true],['deriv_order_intent','barrier','smallint',false],['deriv_order_intent','requested_amount','numeric',true],
 ['deriv_order_intent','proposal_id','text',true],['deriv_order_intent','ask_price','numeric',true],['deriv_order_intent','quote_expires_ms','bigint',true],['deriv_order_intent','contract_id','text',false],['deriv_order_intent','created_at','timestamp with time zone',true],['deriv_order_intent','updated_at','timestamp with time zone',true],['deriv_order_intent','settled_at','timestamp with time zone',false]
].map(([relname,attname,data_type,attnotnull])=>({relname,attname,data_type,attnotnull}));
const constraintRows=[
 ['oauth_pending','oauth_pending_pkey','p'],['oauth_pending','oauth_pending_handle_hash_length','c'],['oauth_pending','oauth_pending_state_hash_length','c'],['oauth_pending','oauth_pending_status_valid','c'],['oauth_pending','oauth_pending_key_id_valid','c'],['oauth_pending','oauth_pending_created_valid','c'],['oauth_pending','oauth_pending_expiry_valid','c'],['oauth_pending','oauth_pending_payload_valid','c'],
 ['oauth_session','oauth_session_pkey','p'],['oauth_session','oauth_session_hash_length','c'],['oauth_session','oauth_session_key_id_valid','c'],['oauth_session','oauth_session_created_valid','c'],['oauth_session','oauth_session_expiry_valid','c'],['oauth_session','oauth_session_nonce_length','c'],['oauth_session','oauth_session_ciphertext_length','c'],['oauth_session','oauth_session_auth_tag_length','c'],
 ['deriv_order_intent','deriv_order_intent_pkey','p'],['deriv_order_intent','deriv_order_account_id_valid','c'],['deriv_order_intent','deriv_order_mode_valid','c'],['deriv_order_intent','deriv_order_state_valid','c'],['deriv_order_intent','deriv_order_idempotency_hash_length','c'],['deriv_order_intent','deriv_order_fingerprint_length','c'],['deriv_order_intent','deriv_order_currency_valid','c'],['deriv_order_intent','deriv_order_symbol_valid','c'],['deriv_order_intent','deriv_order_contract_valid','c'],['deriv_order_intent','deriv_order_duration_valid','c'],['deriv_order_intent','deriv_order_barrier_valid','c'],['deriv_order_intent','deriv_order_requested_amount_valid','c'],['deriv_order_intent','deriv_order_proposal_valid','c'],['deriv_order_intent','deriv_order_ask_price_valid','c'],['deriv_order_intent','deriv_order_quote_expiry_valid','c'],['deriv_order_intent','deriv_order_contract_id_valid','c'],['deriv_order_intent','deriv_order_barrier_matches_contract','c'],['deriv_order_intent','deriv_order_contract_state_matches','c'],['deriv_order_intent','deriv_order_settlement_state_matches','c']
].map(([relname,conname,contype])=>({relname,conname,contype,convalidated:true}));
const tradingIndexRows=[
 {relname:'deriv_order_one_blocking_per_account',indisunique:true,indisvalid:true,partial:true,definition:'CREATE UNIQUE INDEX deriv_order_one_blocking_per_account ON main_oauth.deriv_order_intent USING btree (account_id) WHERE state = ANY (ARRAY[\'prepared\', \'submitting\', \'uncertain\', \'open\'])',predicate:"state = ANY (ARRAY['prepared', 'submitting', 'uncertain', 'open'])"},
 {relname:'deriv_order_idempotency_per_account',indisunique:true,indisvalid:true,partial:false,definition:'CREATE UNIQUE INDEX deriv_order_idempotency_per_account ON main_oauth.deriv_order_intent USING btree (account_id, idempotency_key_hash)',predicate:''},
 {relname:'deriv_order_proposal_per_account',indisunique:true,indisvalid:true,partial:false,definition:'CREATE UNIQUE INDEX deriv_order_proposal_per_account ON main_oauth.deriv_order_intent USING btree (account_id, proposal_id)',predicate:''},
 {relname:'deriv_order_contract_per_account',indisunique:true,indisvalid:true,partial:true,definition:'CREATE UNIQUE INDEX deriv_order_contract_per_account ON main_oauth.deriv_order_intent USING btree (account_id, contract_id) WHERE (contract_id IS NOT NULL)',predicate:'(contract_id IS NOT NULL)'},
 {relname:'deriv_order_account_history',indisunique:false,indisvalid:true,partial:false,definition:'CREATE INDEX deriv_order_account_history ON main_oauth.deriv_order_intent USING btree (account_id, created_at DESC)',predicate:''}
];
const copy=value=>Buffer.isBuffer(value)?Buffer.from(value):value;
const copyRow=row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,copy(value)]));
const copyMap=map=>new Map([...map].map(([key,row])=>[key,copyRow(row)]));
const hex=value=>Buffer.from(value).toString('hex');
const same=(left,right)=>Buffer.isBuffer(left)&&Buffer.isBuffer(right)&&left.equals(right);

class FakeMainOAuthPool extends EventEmitter{
 constructor(config={},options={}){
  super();this.config=config;this.clock=options.clock||(()=>100000);this.ssl=options.ssl!==false;this.authorized=options.authorized!==false;this.roleSafe=options.roleSafe!==false;this.schemaReady=options.schemaReady!==false;
  this.pending=new Map();this.sessions=new Map();this.ended=0;this.closed=false;this.failNextMatch=null;this.failNextError=Error('synthetic database failure');
 }
 failNext(match,error=Error('synthetic database failure')){this.failNextMatch=match;this.failNextError=error;}
 async query(sql,args=[]){return this._query(sql,args,this);}
 async connect(){if(this.closed)throw Error('synthetic pool closed');return new FakeClient(this);}
 async end(){this.ended++;this.closed=true;}
 async _query(sql,args,state){
  if(this.closed)throw Error('synthetic pool closed');
  if(this.failNextMatch&&this.failNextMatch(sql,args)){this.failNextMatch=null;throw this.failNextError;}
  if(sql.includes('pg_stat_ssl'))return {rows:[{ssl:this.ssl}]};
  if(sql.includes('FROM pg_catalog.pg_roles r'))return {rows:this.schemaReady?[{rolname:'derivbot_main_oauth_runtime',safe:this.roleSafe}]:[]};
  if(sql.includes('SELECT c.relname,c.relkind'))return {rows:this.schemaReady?tables.map(relname=>({relname,relkind:'r'})):[]};
  if(sql.includes("has_schema_privilege(current_user,'main_oauth'"))return {rows:[{can_use:true,can_create:false}]};
  if(sql.includes("has_table_privilege(current_user,c.oid"))return {rows:tables.map(relname=>({relname,can_select:true,can_insert:true,can_update:true,can_delete:true,can_truncate:false,can_reference:false,can_trigger:false}))};
  if(sql.includes('format_type(a.atttypid'))return {rows:columnRows.map(copyRow)};
  if(sql.includes('co.conname'))return {rows:constraintRows.map(copyRow)};
  if(sql.includes('pg_get_indexdef'))return {rows:tradingIndexRows.map(copyRow)};
  if(sql.includes('AS exposed'))return {rows:[{exposed:false}]};
  if(sql==='SELECT 1 AS ready')return {rows:[{ready:1}]};
  if(sql.includes('pg_advisory_xact_lock'))return {rows:[]};
  const current=this.clock();
  if(sql.includes('DELETE FROM main_oauth.oauth_pending WHERE expires_ms')){
   const [now,keyId,retention]=args;
   for(const [id,row] of state.pending){
    const terminal=['completed','cancelled','failed'].includes(row.status);
    if(row.expires_ms<=now||row.key_id!==keyId||(terminal&&row.created_ms<=now-retention))state.pending.delete(id);
   }
   return {rows:[]};
  }
  if(sql.includes('DELETE FROM main_oauth.oauth_session WHERE expires_ms')){
   const [now,keyId]=args;
   for(const [id,row] of state.sessions)if(row.expires_ms<=now||row.key_id!==keyId)state.sessions.delete(id);
   return {rows:[]};
  }
  if(sql.includes('SELECT count(*)::bigint AS count FROM main_oauth.oauth_pending')){
   const [now,keyId]=args;return {rows:[{count:String([...state.pending.values()].filter(row=>['pending','exchanging'].includes(row.status)&&row.expires_ms>now&&row.key_id===keyId).length)}]};
  }
  if(sql.includes('SELECT count(*)::bigint AS count FROM main_oauth.oauth_session')){
   const [now,keyId]=args;return {rows:[{count:String([...state.sessions.values()].filter(row=>row.expires_ms>now&&row.key_id===keyId).length)}]};
  }
  if(sql.includes('INSERT INTO main_oauth.oauth_pending')){
   const [handle_hash,state_hash,key_id,created_ms,expires_ms,nonce,ciphertext,auth_tag]=args;
   if(expires_ms<=current||state.pending.has(hex(handle_hash)))return {rows:[]};
   const row={handle_hash:copy(handle_hash),state_hash:copy(state_hash),status:'pending',key_id,created_ms,expires_ms,nonce:copy(nonce),ciphertext:copy(ciphertext),auth_tag:copy(auth_tag)};
   state.pending.set(hex(handle_hash),row);return {rows:[{handle_hash:copy(handle_hash)}]};
  }
  if(sql.includes("UPDATE main_oauth.oauth_pending SET status='cancelled'")){
   const [handleHash]=args,row=state.pending.get(hex(handleHash));
   if(!row||!['pending','exchanging'].includes(row.status))return {rows:[]};
   row.status='cancelled';row.nonce=null;row.ciphertext=null;row.auth_tag=null;return {rows:[{handle_hash:copy(handleHash)}]};
  }
  if(sql.includes("UPDATE main_oauth.oauth_pending SET status='failed'")){
   const [handleHash]=args,row=state.pending.get(hex(handleHash));
   if(!row||row.status!=='exchanging')return {rows:[]};
   row.status='failed';row.nonce=null;row.ciphertext=null;row.auth_tag=null;return {rows:[{handle_hash:copy(handleHash)}]};
  }
  if(sql.includes("UPDATE main_oauth.oauth_pending SET status='exchanging'")){
   const [handleHash,stateHash,now]=args,row=state.pending.get(hex(handleHash));
   if(!row||!same(row.state_hash,stateHash)||row.status!=='pending'||row.expires_ms<=now||row.expires_ms<=current)return {rows:[]};
   row.status='exchanging';return {rows:[{key_id:row.key_id,expires_ms:String(row.expires_ms),nonce:copy(row.nonce),ciphertext:copy(row.ciphertext),auth_tag:copy(row.auth_tag)}]};
  }
  if(sql.includes("UPDATE main_oauth.oauth_pending SET status='completed'")){
   const [handleHash,now]=args,row=state.pending.get(hex(handleHash));
   if(!row||row.status!=='exchanging'||row.expires_ms<=now||row.expires_ms<=current)return {rows:[]};
   row.status='completed';row.nonce=null;row.ciphertext=null;row.auth_tag=null;return {rows:[{handle_hash:copy(handleHash)}]};
  }
  if(sql.includes('INSERT INTO main_oauth.oauth_session')){
   const [session_hash,key_id,created_ms,expires_ms,nonce,ciphertext,auth_tag]=args;
   if(expires_ms<=current||state.sessions.has(hex(session_hash)))return {rows:[]};
   state.sessions.set(hex(session_hash),{session_hash:copy(session_hash),key_id,created_ms,expires_ms,nonce:copy(nonce),ciphertext:copy(ciphertext),auth_tag:copy(auth_tag)});
   return {rows:[{session_hash:copy(session_hash)}]};
  }
  if(sql.includes('SELECT expires_ms FROM main_oauth.oauth_session')){
   const [sessionHash,keyId]=args,row=state.sessions.get(hex(sessionHash));
   return {rows:row&&row.key_id===keyId&&row.expires_ms>current?[{expires_ms:String(row.expires_ms)}]:[]};
  }
  if(sql.includes('SELECT key_id,expires_ms,nonce,ciphertext,auth_tag FROM main_oauth.oauth_session')){
   const [sessionHash,keyId]=args,row=state.sessions.get(hex(sessionHash));
   return {rows:row&&row.key_id===keyId&&row.expires_ms>current?[{...copyRow(row),expires_ms:String(row.expires_ms)}]:[]};
  }
  if(sql.includes('DELETE FROM main_oauth.oauth_session WHERE session_hash')){
   const [sessionHash]=args,id=hex(sessionHash),row=state.sessions.get(id);
   if(!row)return {rows:[]};state.sessions.delete(id);return {rows:[{session_hash:copy(sessionHash)}]};
  }
  throw Error('Unexpected synthetic SQL query');
 }
}
class FakeClient{
 constructor(pool){this.pool=pool;this.transaction=null;this.released=false;this.connection={stream:{encrypted:pool.ssl,authorized:pool.authorized}};}
 async query(sql,args=[]){
  if(sql==='BEGIN'){if(this.transaction)throw Error('nested fake transaction');this.transaction={pending:copyMap(this.pool.pending),sessions:copyMap(this.pool.sessions)};return {rows:[]};}
  if(sql==='COMMIT'){if(!this.transaction)throw Error('no fake transaction');this.pool.pending=this.transaction.pending;this.pool.sessions=this.transaction.sessions;this.transaction=null;return {rows:[]};}
  if(sql==='ROLLBACK'){this.transaction=null;return {rows:[]};}
  return this.pool._query(sql,args,this.transaction||this.pool);
 }
 release(){this.released=true;}
}
module.exports={FakeMainOAuthPool};
