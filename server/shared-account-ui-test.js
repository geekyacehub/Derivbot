'use strict';
// Unmounted test-only UI: no real identity, broker access or trading.
(()=>{
 const status=document.getElementById('connection-status'),message=document.getElementById('link-action-status'),list=document.getElementById('account-list');
 const form=document.getElementById('link-form'),link=document.getElementById('link'),unlink=document.getElementById('unlink'),refresh=document.getElementById('refresh-link');
 let busy=false,state='unknown';
 function controls(){link.disabled=busy||state!=='reauthorize';unlink.disabled=busy||state!=='linked';refresh.disabled=busy;}
 function clear(){list.replaceChildren();}
 async function check(){
  if(busy)return;busy=true;state='unknown';controls();clear();status.textContent='Checking test connection…';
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
   for(const account of result.accounts){const item=document.createElement('li');item.textContent=`${account.mode==='demo'?'Demo':'Real'} · ${account.accountId} · ${account.currency}`;list.appendChild(item);}
   state='linked';status.textContent=result.accounts.length?'Simulated Deriv connected.':'Simulated Deriv connected; no active accounts returned.';
  }catch{state='unknown';clear();status.textContent='Connection status unavailable. Try again; do not assume it is disconnected.';}
  finally{busy=false;controls();}
 }
 form.addEventListener('submit',event=>{if(busy||state!=='reauthorize'){event.preventDefault();return;}busy=true;controls();message.textContent='Opening simulated authorization…';});
 unlink.addEventListener('click',async()=>{
  if(busy||state!=='linked'||!window.confirm('Disconnect the simulated Deriv connection for all test devices?'))return;
  busy=true;controls();message.textContent='Disconnecting simulated Deriv…';
  try{
   const response=await fetch('/linked-deriv/unlink',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   if(!response.ok||(await response.json()).linked!==false)throw Error('unconfirmed');
   message.textContent='Simulated disconnect confirmed.';
  }catch{message.textContent='Disconnect could not be confirmed. The connection may still exist.';}
  busy=false;await check();
 });
 refresh.addEventListener('click',()=>{message.textContent='';check();});
 check();
})();
