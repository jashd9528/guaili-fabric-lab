'use strict';
// Fetch in parallel, execute classic scripts in document order after the cover paints.
const studioLoader=(()=>{
  const cover=document.getElementById('studioLoading'),error=document.getElementById('error');
  const status=cover.querySelector('[data-asset="model"]'),progress=cover.querySelector('progress');
  function advance(value,message){
    if(message)status.textContent=message;
    if(value===progress.value)return;
    progress.value=value;status.nextElementSibling.textContent=value+'%';
  }
  function bootError(event){
    if(!error.hidden||!(event.target instanceof HTMLScriptElement||event instanceof ErrorEvent))return;
    error.hidden=false;error.setAttribute('role','alert');
    error.textContent='启动衣橱失败，请刷新页面重试。';
  }
  const scripts=document.querySelectorAll('link[rel="preload"][as="script"]');
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    advance(1,'启动 3D 视窗');
    window.addEventListener('error',bootError,true);
    scripts.forEach((link,i)=>{
      const script=document.createElement('script');
      script.async=false;script.src=link.href;
      script.onload=()=>{
        if(i===scripts.length-1)window.removeEventListener('error',bootError,true);
        else advance(1+Math.floor(9*(i+1)/scripts.length));
      };
      document.head.appendChild(script);
    });
  }));
  return {cover,status,advance,progress};
})();
