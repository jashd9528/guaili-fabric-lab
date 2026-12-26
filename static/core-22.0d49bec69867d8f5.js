const supportDialog=document.getElementById('supportDialog'),supportZoom=document.getElementById('supportZoom');
supportZoom.addEventListener('click',()=>{const big=supportZoom.getAttribute('aria-pressed')!=='true';supportZoom.setAttribute('aria-pressed',String(big));supportZoom.setAttribute('aria-label',big?'缩小赞赏图片':'放大赞赏图片');});
supportDialog.addEventListener('click',e=>{if(e.target===supportDialog)supportDialog.close();});
supportDialog.addEventListener('close',()=>{support.setAttribute('aria-expanded','false');support.focus();});
window.dispatchEvent(new Event('extensions-ready'));