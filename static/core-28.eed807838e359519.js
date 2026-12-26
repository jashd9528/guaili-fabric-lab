const supportDialog=document.getElementById('supportDialog'),supportZoom=document.getElementById('supportZoom');
supportZoom.addEventListener('click',()=>{const big=supportZoom.getAttribute('aria-pressed')!=='true';supportZoom.setAttribute('aria-pressed',String(big));supportZoom.setAttribute('aria-label',big?'缩小赞赏图片':'放大赞赏图片');});
supportDialog.addEventListener('click',e=>{if(e.target===supportDialog)supportDialog.close();});
supportDialog.addEventListener('close',()=>{support.setAttribute('aria-expanded','false');support.focus();});
const windowCurtains=document.getElementById('windowCurtains'),curtainToggle=document.getElementById('curtainToggle');
curtainToggle.addEventListener('click',()=>{
 const closed=windowCurtains.classList.toggle('is-closed');
 curtainToggle.querySelector('span').textContent=closed?'开窗帘':'关窗帘';
 curtainToggle.classList.toggle('is-active',closed);
});
if(document.getElementById('error').hidden)window.dispatchEvent(new Event('extensions-ready'));