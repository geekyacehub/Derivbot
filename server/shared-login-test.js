'use strict';
// Isolated simulated-provider test page. No credentials, identity claims or
// tokens are read by JavaScript; the server maintains an HttpOnly cookie.
(()=>{
 const status=document.getElementById('session-status'),message=document.getElementById('action-status');
 const signin=document.getElementById('signin'),signout=document.getElementById('signout'),refresh=document.getElementById('refresh'),form=document.getElementById('signin-form');
 let busy=false;
 function controls(authenticated){signin.disabled=busy;signout.disabled=busy||!authenticated;refresh.disabled=busy;}
 async function checkSession(){
  if(busy)return;busy=true;controls(false);status.textContent='Checking test session…';
  try{
   const response=await fetch('/login/session',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   if(!response.ok)throw Error('Unavailable');
   const result=await response.json();
   if(typeof result.authenticated!=='boolean')throw Error('Invalid response');
   status.textContent=result.authenticated?'A test session is active on this device.':'No test session is active on this device.';
   busy=false;controls(result.authenticated);
  }catch{status.textContent='Test session unavailable. Try again; do not use real credentials.';busy=false;signin.disabled=true;signout.disabled=true;refresh.disabled=false;}
 }
 form.addEventListener('submit',event=>{if(busy||signin.disabled){event.preventDefault();return;}busy=true;controls(false);message.textContent='Opening the simulated sign-in flow…';});
 signout.addEventListener('click',async()=>{
  if(busy)return;busy=true;controls(false);message.textContent='Signing out this test device…';
  try{
   const response=await fetch('/login/logout',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   if(!response.ok)throw Error('Unavailable');
   const result=await response.json();if(result.authenticated!==false)throw Error('Invalid response');
   message.textContent='Sign-out requested for this test device.';
  }catch{message.textContent='Sign-out could not be confirmed. Try again; the session may still be active.';}
  busy=false;await checkSession();
 });
 refresh.addEventListener('click',()=>{message.textContent='';checkSession();});
 // A callback redirects here with a generic outcome, never provider details.
 const outcome=new URL(location.href).searchParams.get('status');
 if(outcome==='failed')message.textContent='Simulated sign-in did not complete.';
 else if(outcome==='complete')message.textContent='Simulated sign-in returned; checking this device.';
 checkSession();
})();
