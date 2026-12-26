'use strict';
const PhotoCapture = (() => {
  let capturing=false,preview=null,previewUrl=null,opener;
  const dialog=document.createElement('dialog');
  dialog.id='photoDialog';dialog.className='studio-dialog';dialog.setAttribute('aria-labelledby','photoTitle');
  dialog.innerHTML=`<header class="studio-dialog-head"><div><small>NIGHT STUDIO / 01</small><h2 id="photoTitle">留住这一刻</h2></div><button type="button" class="studio-close" aria-label="关闭拍照窗口">×</button></header>
    <div class="photo-layout"><div class="photo-preview"><img id="photoPreview" alt="当前场景照片预览" hidden><p id="photoPlaceholder">选择比例，拍下此刻的光与衣料。</p></div>
    <div class="photo-controls"><label for="photoAspect">照片比例</label><select id="photoAspect"><option value="original">原始画面</option><option value="9:16">9:16 · 竖屏</option><option value="3:4">3:4 · 肖像</option><option value="1:1">1:1 · 方形</option></select><p class="studio-muted">PNG · 长边 2048 像素<br>保留当前镜头，居中裁切。</p><button id="photoShutter" class="studio-primary" type="button">拍摄照片</button><div class="photo-result-actions"><button id="photoDownload" type="button" disabled>下载 PNG</button><button id="photoSaveScene" type="button" disabled>保存为场景</button></div><p id="photoStatus" class="studio-status" role="status" aria-live="polite"></p></div></div>`;
  document.body.appendChild(dialog);
  const style=document.createElement('style');
  style.textContent=`
    .studio-dialog{box-sizing:border-box;width:min(920px,calc(100vw - 32px));max-height:calc(100dvh - 40px);padding:28px;border:1px solid #5c554d;border-radius:20px;background:#171b22;color:#eee6db;box-shadow:0 24px 100px #0009;overflow:auto;color-scheme:dark}
    .studio-dialog::backdrop{background:#090c14c7;backdrop-filter:blur(8px)}.studio-dialog[open]{display:block}
    .studio-dialog-head{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;margin-bottom:24px}.studio-dialog h2{margin:6px 0 0;font-family:Georgia,'Songti SC','SimSun',serif;font-size:28px;font-weight:400;letter-spacing:.08em}.studio-dialog small{font-size:10px;letter-spacing:.22em;color:#c3a581}
    .studio-dialog button,.studio-dialog input,.studio-dialog select{min-height:44px;border:1px solid #4a4d54;border-radius:9px;padding:10px 14px;background:#222731;color:#eee6db;font:inherit;font-size:13px}.studio-dialog button:hover:not(:disabled){background:#353a43;border-color:#c3a581}.studio-dialog button:disabled{opacity:.4;cursor:wait}.studio-dialog :focus-visible{outline:2px solid #e3b985;outline-offset:3px}
    .studio-dialog .studio-close{width:44px;flex-shrink:0;padding:0;font-size:26px;background:transparent}.studio-dialog .studio-primary{background:#d2b08a;color:#1b1c20;border-color:#d2b08a;font-weight:600}.studio-dialog .studio-primary:hover:not(:disabled){background:#e6c7a6;color:#15171a}
    .studio-muted{font-size:12px;line-height:1.75;color:#aaa9b0}.studio-status{font-size:12px;line-height:1.7;min-height:21px;color:#d7b995}.studio-status[role=alert]{color:#f3ae9a}
    .photo-layout{display:grid;grid-template-columns:minmax(0,1fr) 220px;gap:26px}.photo-preview{display:flex;justify-content:center;align-items:center;min-height:340px;max-height:65dvh;background:#0d1119;border:1px solid #323640;border-radius:12px;overflow:hidden}.photo-preview img{display:block;max-width:100%;max-height:65dvh;object-fit:contain}.photo-preview img[hidden]{display:none}.photo-preview p{font-size:13px;color:#9d9fa8;padding:20px;text-align:center}.photo-controls{display:flex;flex-direction:column;align-items:stretch;gap:10px}.photo-controls label{font-size:12px;color:#c7c1b8}.photo-controls .studio-muted{margin:2px 0 14px}.photo-result-actions{display:grid;gap:8px}.photo-result-actions button{text-align:center}
    @media(max-width:600px){.studio-dialog{width:calc(100vw - 20px);max-height:calc(100dvh - 20px);padding:18px;border-radius:14px}.studio-dialog-head{margin-bottom:16px}.studio-dialog h2{font-size:23px}.photo-layout{grid-template-columns:1fr;gap:16px}.photo-preview{min-height:180px;max-height:43dvh}.photo-preview img{max-height:43dvh}.photo-controls{gap:8px}.photo-controls .studio-muted{margin:0}.photo-result-actions{grid-template-columns:1fr 1fr}}
  `;
  document.head.appendChild(style);
  const aspectControl=dialog.querySelector('#photoAspect'),shutter=dialog.querySelector('#photoShutter'),downloadButton=dialog.querySelector('#photoDownload'),saveButton=dialog.querySelector('#photoSaveScene');
  const image=dialog.querySelector('#photoPreview'),placeholder=dialog.querySelector('#photoPlaceholder'),status=dialog.querySelector('#photoStatus');
  function busyReason() {
    if (capturing) return '正在生成照片…';
    if (!REAL_PARTS.ready||REAL_PARTS.loading||REAL_PARTS.faceLoading||upperSelector.disabled||lowerSelector.disabled) return '请等待角色与衣物加载完成。';
    if (typeof WardrobeGallery!=='undefined'&&WardrobeGallery.busy()) return '请等待换装完成。';
    if (posePending()) return '请等待姿势准备完成。';
    if (activePointer!==null||cameraGesture||keyboard||upperFabric.pointer!==null||hipInteraction.pointer!==null||HAPTICS.gesture) return '请先结束当前拖动。';
    if (grab?.pinned||dressPinned||drape.pinch) return '请先松开固定中的衣料。';
    if (grab) return '请等待衣料回弹完成。';
    if (Object.keys(SHAPE).some(key=>Math.abs(SHAPE[key]-SHAPE_TWEEN[key])>.001)) return '请等待形体调整完成。';
    return '';
  }
  function syncState() {
    const reason=busyReason();
    for(const entry of document.querySelectorAll('[data-studio-action="photo"],[data-studio-action="share"],#sceneNew')) {
      if(entry.disabled!==!!reason)entry.disabled=!!reason;
      entry.title=reason||'';
    }
    if (opener) { opener.disabled=!!reason;opener.title=reason||'拍照'; }
    shutter.disabled=!!reason;aspectControl.disabled=capturing;
    dialog.querySelector('.studio-close').disabled=capturing;
  }
  async function renderCapture({aspect='original',longEdge=2048}={},withState=false) {
    const reason=busyReason();
    if (reason) throw new Error(reason);
    if (!['original','9:16','3:4','1:1'].includes(aspect)||!Number.isInteger(longEdge)||longEdge<64||longEdge>4096) throw new Error('照片尺寸无效');
    capturing=true;syncState();
    const wasPaused=StudioClock.paused;
    const previousTarget=renderer.getRenderTarget(),viewport=renderer.getViewport(new THREE.Vector4()),scissor=renderer.getScissor(new THREE.Vector4()),scissorTest=renderer.getScissorTest(),clearAlpha=renderer.getClearAlpha();
    const previousSize=renderer.getSize(new THREE.Vector2()),previousPixelRatio=renderer.getPixelRatio();
    StudioClock.paused=true;
    try {
      const snapshot=withState?{
        character:CHARACTER.captureState(),environment:Environment.getState(),cloth:ClothSnapshot.exportState(),water:WaterEffects.exportState(),
        clock:{paused:wasPaused,scale:StudioClock.scale,elapsed:StudioClock.elapsed}
      }:null;
      const shot=camera.clone();
      const originalWidth=shot.right-shot.left,originalHeight=shot.top-shot.bottom;
      const ratio=aspect==='original'?originalWidth/originalHeight:Number(aspect.split(':')[0])/Number(aspect.split(':')[1]);
      const cropWidth=Math.min(originalWidth,originalHeight*ratio),cropHeight=cropWidth/ratio;
      const centerX=(shot.left+shot.right)/2,centerY=(shot.top+shot.bottom)/2;
      shot.left=centerX-cropWidth/2;shot.right=centerX+cropWidth/2;shot.top=centerY+cropHeight/2;shot.bottom=centerY-cropHeight/2;shot.updateProjectionMatrix();shot.updateMatrixWorld();
      const width=ratio>=1?longEdge:Math.round(longEdge*ratio),height=ratio>=1?Math.round(longEdge/ratio):longEdge;
      const pixels=new Uint8Array(width*height*4);
      // Reuse the display framebuffer's exact color pipeline for custom and standard materials.
      // Restore its size synchronously, before the browser can paint the temporary capture frame.
      try {
        renderer.setPixelRatio(1);renderer.setSize(width,height,false);
        renderer.setClearAlpha(1);renderer.setScissorTest(false);
        renderSceneFrame(shot);
        const gl=renderer.getContext();gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      } finally {
        renderer.setPixelRatio(previousPixelRatio);renderer.setSize(previousSize.x,previousSize.y,false);
        renderer.setRenderTarget(previousTarget);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);renderer.setClearAlpha(clearAlpha);
        renderSceneFrame(camera,previousTarget);
      }
      const output=document.createElement('canvas');output.width=width;output.height=height;
      const context=output.getContext('2d'),frame=context.createImageData(width,height),stride=width*4;
      for (let y=0;y<height;y++) frame.data.set(pixels.subarray((height-y-1)*stride,(height-y)*stride),y*stride);
      for (let i=3;i<frame.data.length;i+=4) frame.data[i]=255;
      context.putImageData(frame,0,0);
      const cover=await new Promise((resolve,reject)=>output.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG 生成失败，请重试。')),'image/png'));
      output.width=output.height=0;
      return withState?{...snapshot,cover}:cover;
    } finally {
      try { renderer.setRenderTarget(previousTarget);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);renderer.setClearAlpha(clearAlpha); }
      finally { StudioClock.paused=wasPaused;capturing=false;syncState(); }
    }
  }
  function releasePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl=null;preview=null;image.removeAttribute('src');image.hidden=true;placeholder.hidden=false;downloadButton.disabled=saveButton.disabled=true;
  }
  async function takePhoto() {
    status.setAttribute('role','status');status.textContent='正在显影…';downloadButton.disabled=saveButton.disabled=true;
    try {
      const next=await renderCapture({aspect:aspectControl.value},true);
      releasePreview();preview=next;previewUrl=URL.createObjectURL(next.cover);image.src=previewUrl;image.hidden=false;placeholder.hidden=true;
      downloadButton.disabled=saveButton.disabled=false;status.textContent='照片已就绪。可下载图片，或保存完整场景。';
    } catch (error) { status.setAttribute('role','alert');status.textContent=error.message;downloadButton.disabled=saveButton.disabled=!preview; }
  }
  function download(blob,name='夜色衣橱-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png') {
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);
    try { link.click(); } finally { link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000); }
  }
  function open() {
    opener=document.activeElement;status.textContent=busyReason();status.setAttribute('role','status');syncState();dialog.showModal();
  }
  shutter.addEventListener('click',takePhoto);
  aspectControl.addEventListener('change',()=>{releasePreview();status.textContent='比例已更改，点击拍摄照片。';});
  downloadButton.addEventListener('click',()=>{if(preview)download(preview.cover);});
  saveButton.addEventListener('click',()=>{if(preview)SceneArchive.openSave(preview);});
  dialog.querySelector('.studio-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(capturing)event.preventDefault();});
  dialog.addEventListener('close',()=>{releasePreview();opener?.focus({preventScroll:true});});
  window.addEventListener('pagehide',releasePreview);
  for (const event of ['extensions-ready','wardrobe-ready','pointerup','pointercancel']) window.addEventListener(event,syncState);
  return {capture:options=>renderCapture(options),captureScene:options=>renderCapture(options,true),open,download,syncState,get busy(){return capturing;},busyReason,dialog};
})();
window.PhotoCapture=PhotoCapture;
