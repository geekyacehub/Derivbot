'use strict';
// Unmounted test-only UI: no real identity, broker access or trading.
(()=>{
 const status=document.getElementById('connection-status'),message=document.getElementById('link-action-status'),list=document.getElementById('account-list');
 const form=document.getElementById('link-form'),link=document.getElementById('link'),unlink=document.getElementById('unlink'),refresh=document.getElementById('refresh-link');
 const accountSelect=document.getElementById('mock-account'),openStream=document.getElementById('open-stream'),closeButton=document.getElementById('close-stream'),streamStatus=document.getElementById('stream-status');
 let busy=false,state='unknown',accounts=[],socket=null;
 function controls(){
  link.disabled=busy||state!=='reauthorize';unlink.disabled=busy||state!=='linked';refresh.disabled=busy;
  accountSelect.disabled=busy||state!=='linked'||!!socket||!accounts.length;
  openStream.disabled=busy||state!=='linked'||!!socket||accountSelect.value==='';closeButton.disabled=!socket;
 }
 function closeStream(){const old=socket;socket=null;if(old)try{old.close();}catch{}streamStatus.textContent='No simulated connection open.';controls();}
 function clear(){list.replaceChildren();accounts=[];accountSelect.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Select a test account';accountSelect.appendChild(placeholder);}
 async function check(){
  if(busy)return;closeStream();busy=true;state='unknown';controls();clear();status.textContent='Checking test connection…';
  try{
   const session=await fetch('/login/session',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   if(!session.ok)throw Error('session unavailable');
   const current=await session.json();if(typeof current.authenticated!=='boolean')throw Error('invalid session');
   if(!current.authenticated){state='signed-out';status.textContent='Sign in to this test device first.';return;}
   const response=await fetch('/linked-deriv/accounts',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   if(response.status===401){
    const result=await response.json();
    if(result.error==='Deriv authorization required.'){state='reauthorize';status.textContent='Simulated Deriv connection needed or expired.';return;}
    if(result.error==='Sign in required.'){state='signed-out';status.textContent='Sign in to this test device first.';return;}
    throw Error('unrecognized authorization response');
   }
   if(!response.ok)throw Error('account service unavailable');
   const result=await response.json();
   if(!Array.isArray(result.accounts)||result.accounts.length>100||result.accounts.some(a=>!a||typeof a.accountId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(a.accountId)||!['demo','real'].includes(a.mode)||typeof a.currency!=='string'||!/^[A-Z0-9]{2,12}$/.test(a.currency)))throw Error('invalid accounts');
   accounts=result.accounts.map(({accountId,mode,currency})=>({accountId,mode,currency}));
   accounts.forEach((account,index)=>{const text=`${account.mode==='demo'?'Demo':'Real'} · ${account.accountId} · ${account.currency}`;const item=document.createElement('li');item.textContent=text;list.appendChild(item);const option=document.createElement('option');option.value=String(index);option.textContent=text;accountSelect.appendChild(option);});
   state='linked';status.textContent=result.accounts.length?'Simulated Deriv connected.':'Simulated Deriv connected; no active accounts returned.';
  }catch{state='unknown';clear();status.textContent='Connection status unavailable. Try again; do not assume it is disconnected.';}
  finally{busy=false;controls();}
 }
 form.addEventListener('submit',event=>{if(busy||state!=='reauthorize'){event.preventDefault();return;}busy=true;controls();message.textContent='Opening simulated authorization…';});
 unlink.addEventListener('click',async()=>{
  if(busy||state!=='linked'||!window.confirm('Disconnect the simulated Deriv connection for all test devices?'))return;
  closeStream();busy=true;controls();message.textContent='Disconnecting simulated Deriv…';
  try{
   const response=await fetch('/linked-deriv/unlink',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   if(!response.ok||(await response.json()).linked!==false)throw Error('unconfirmed');
   message.textContent='Simulated disconnect confirmed.';
  }catch{message.textContent='Disconnect could not be confirmed. The connection may still exist.';}
  busy=false;await check();
 });
 refresh.addEventListener('click',()=>{message.textContent='';check();});
 accountSelect.addEventListener('change',controls);
 closeButton.addEventListener('click',closeStream);
 window.addEventListener('pagehide',closeStream);
 openStream.addEventListener('click',()=>{
  if(openStream.disabled||socket)return;
  const selected=accounts[Number(accountSelect.value)];if(!selected)return;
  const target=new URL('/shared/stream',location.href);target.protocol=target.protocol==='https:'?'wss:':'ws:';
  let ws;try{ws=new WebSocket(target.href);}catch{streamStatus.textContent='Simulated connection unavailable.';return;}
  socket=ws;controls();streamStatus.textContent='Opening simulated connection…';let ready=false;
  ws.addEventListener('open',()=>{if(socket===ws)ws.send(JSON.stringify({accountId:selected.accountId,mode:selected.mode}));});
  ws.addEventListener('message',event=>{
   if(socket!==ws||typeof event.data!=='string'||event.data.length>262144)return;
   let data;try{data=JSON.parse(event.data);}catch{ws.close();return;}
   if(!ready){
    if(data?.type!=='ready'||data.account?.accountId!==selected.accountId||data.account?.mode!==selected.mode){ws.close();return;}
    ready=true;streamStatus.textContent='Simulated connection ready; waiting for test price.';
    ws.send(JSON.stringify({ticks:'R_75',subscribe:1,req_id:1}));return;
   }
   if(data?.req_id===1&&data.tick?.symbol==='R_75'&&typeof data.tick.quote==='number'&&Number.isFinite(data.tick.quote))streamStatus.textContent=`Simulated price: ${data.tick.quote}`;
  });
  ws.addEventListener('error',()=>{if(socket===ws)streamStatus.textContent='Simulated connection unavailable.';});
  ws.addEventListener('close',()=>{if(socket!==ws)return;socket=null;streamStatus.textContent='Simulated connection closed.';controls();});
 });
 check();
})();
