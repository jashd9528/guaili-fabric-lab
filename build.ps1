# 从 original.html 生成 index.html（注入扩展脚本），可重复执行
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
& node (Join-Path $root 'tools/build-shape-regions.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Shape-region build failed' }
$src = Join-Path $root 'original.html'
$out = Join-Path $root 'index.html'
$html = Get-Content $src -Raw -Encoding UTF8
$html = $html.Replace('</head>', '<style>#scene{visibility:hidden}</style></head>')
# Deferred scripts can yield between files; the legacy scene must stay hidden until fitting completes.
$html = $html.Replace('const body=new THREE.Group();scene.add(body);', 'const body=new THREE.Group();body.visible=false;scene.add(body);')
# The local copy must not inherit the source site's analytics endpoint.
$html = [regex]::Replace($html, '<script\b[^>]*src="https://static\.cloudflareinsights\.com/[^>]*>\s*</script>', '')
# Original cloth shortcuts must not consume keys used inside role controls.
$shortcutGuard = 'if(guide.open||materials.contains(e.target)||e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;'
if (-not $html.Contains($shortcutGuard)) { throw 'Original cloth shortcut guard changed; inspect the injection target.' }
$html = $html.Replace($shortcutGuard, 'if(guide.open||materials.contains(e.target)||e.target.closest(''input,textarea,select,[contenteditable=true]'')||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.repeat)return;')
$html = $html.Replace('!e.target.matches(''input,textarea,[contenteditable=true]'')', '!e.target.closest(''input,textarea,select,[contenteditable=true]'')')
# ext6 builds both swatch lists after extending the wardrobe. Skip the discarded first pass.
foreach ($call in @('buildSwatches($(''#stockingSwatches''),wardrobe.stockings,''color'');', 'buildSwatches($(''#skirtSwatches''),wardrobe.skirts,''skirt'');')) {
  if (-not $html.Contains($call)) { throw ('Swatch initialization changed: ' + $call) }
  $html = $html.Replace($call, '')
}
# The weave and lighting are identical across a row of fabric choices. Keep the
# original sampling and colour formulas; release the shared grid after the list.
$weave = @'
function swatchWeave(W,H){
 const grid=new Float64Array(W*H*5);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const u=x/W,v=y/H,phase=u*13+v*3+.65*Math.sin(u*7-v*2);
  const crest=Math.cos(phase),i=(y*W+x)*5;
  grid[i]=.84+.13*crest-.12*Math.max(0,Math.cos(phase+.7))**6;
  grid[i+1]=2*Math.cos(y*2.76+phase)+1.5*Math.cos(x*2.22+.76*Math.sin(y*2.7));
  grid[i+2]=Math.max(0,crest)**3;
  grid[i+3]=Math.sin(phase);
  grid[i+4]=Math.sin(phase+.5);
 }
 return grid;
}
function paintSwatch(canvas,style,isSkirt,index,grid,W,H){
 canvas.width=W;canvas.height=H;
'@
$drawing = $html.IndexOf('function paintSwatch(canvas,style,isSkirt,index){')
$context = $html.IndexOf(' const ctx=canvas.getContext(''2d''),img=ctx.createImageData(W,H);')
$lighting = $html.IndexOf('  const u=x/W,v=y/H,phase=u*13+v*3+.65*Math.sin(u*7-v*2);')
$pixel = $html.IndexOf('  const p=4*(y*W+x);', $lighting)
if ($drawing -lt 0 -or $context -le $drawing -or $lighting -le $context -or $pixel -le $lighting) { throw 'Swatch renderer changed.' }
$html = $html.Substring(0,$drawing) + $weave + "`n" + $html.Substring($context,$lighting-$context) +
  '  const u=x/W,v=y/H,i=(y*W+x)*5,shade=grid[i],thread=grid[i+1];' + "`n" + $html.Substring($pixel)
# Paint the 43px swatches at panel scale, preserving the active chip's source rectangle.
foreach ($patch in @(
  @('function buildSwatches(container,styles,key){', 'function buildSwatches(container,styles,key){const W=180,H=70,grid=swatchWeave(W,H);'),
  @('key===''skirt'',index);', 'key===''skirt'',index,grid,W,H);'),
  @('u*repeats[0]+.035*Math.sin(phase)', 'u*repeats[0]+.035*grid[i+3]'),
  @('v*repeats[1]+.054*Math.sin(phase+.5)', 'v*repeats[1]+.054*grid[i+4]'),
  @('!index&&Math.abs(v+.06*Math.sin(phase)', '!index&&Math.abs(v+.06*grid[i+3]'),
  @('(isSkirt?4:10)*Math.max(0,crest)**3', '(isSkirt?4:10)*grid[i+2]'),
  @('drawImage(swatch,70,0,120,140,', 'drawImage(swatch,35,0,60,70,')
)) {
  if (-not $html.Contains($patch[0])) { throw ('Swatch drawing changed: ' + $patch[0]) }
  $html = $html.Replace($patch[0], $patch[1])
}
# Keep the portrait crisp on desktop without allocating a 2x mobile framebuffer.
$html = $html.Replace('Math.min(devicePixelRatio||1,2)', 'Math.min(devicePixelRatio||1,matchMedia(''(max-width:700px)'').matches?1.25:2)')
# Camera presets select framing only; all inspection gestures keep the full body available.
$cameraPatches = @(
  @('zoomFactor=clamp(factor,1,8);', 'zoomFactor=clamp(factor,.1,8);'),
  @('id="magnification" type="range" min="1" max="8"', 'id="magnification" type="range" min="0.1" max="8"'),
  @('goalPitch=clamp(orbit.pitch+(e.clientY-orbit.y)*.0021,-.13,.17);', 'goalPitch=clamp(orbit.pitch+(e.clientY-orbit.y)*.0021,-1.5,1.5);'),
  @('goalPitch=clamp(goalPitch+.04,-.13,.17);', 'goalPitch=clamp(goalPitch+.04,-1.5,1.5);'),
  @('goalPitch=clamp(goalPitch-.04,-.13,.17);', 'goalPitch=clamp(goalPitch-.04,-1.5,1.5);'),
  @('(e.button===1||(e.button===0&&e.altKey))&&!cameraGesture', '(e.button===1||(e.button===0&&(e.altKey||e.shiftKey)))&&!cameraGesture')
)
foreach ($patch in $cameraPatches) {
  if (-not $html.Contains($patch[0])) { throw ('Camera input changed; inspect the injection target: ' + $patch[0]) }
  $html = $html.Replace($patch[0], $patch[1])
}
# Hidden loading geometry is not interactive; resume the same solver once fitting finishes.
$loadingGuard = 'requestAnimationFrame(animate);if(document.hidden){lastClock=0;return;}'
if (-not $html.Contains($loadingGuard)) { throw 'Animation entry changed; inspect the loading guard.' }
$html = $html.Replace($loadingGuard, 'requestAnimationFrame(animate);if(document.hidden||!body.visible){lastClock=0;return;}if(typeof REAL_PARTS!==''undefined''&&REAL_PARTS.loading){positionCamera();renderSceneFrame();lastClock=0;return;}')
# Body uniforms can preview the committed pose while fitting; rest solvers must not move staged inputs.
$poseTick = 'tickReflex(dt);'
if (-not $html.Contains($poseTick)) { throw 'Animation pose boundary changed.' }
$html = $html.Replace($poseTick, 'if(typeof POSE!==''undefined''&&(POSE.id||POSE.busy)){if(!POSE.busy||POSE.livePreview)renderSceneFrame();return;}tickReflex(dt);')
# One simulation clock; camera navigation remains responsive while paused.
$clockPatches = @(
  @('const dt=lastClock?Math.min((ms-lastClock)/1000,.055):1/60;', 'const realDt=lastClock?Math.min((ms-lastClock)/1000,.055):1/60;const dt=StudioClock.paused?0:realDt*StudioClock.scale;'),
  @('if(lastClock&&!grab&&!drape.active&&!orbit&&Math.abs(goalPitch-pitch)<.001&&Math.abs(goalAngle-angle)<.001&&ms-lastClock<32)return;', ''),
  @('const smooth=reduced?1:1-Math.exp(-dt*(orbit?28:12));', 'studioFrame(dt);const smooth=reduced?1:1-Math.exp(-realDt*(orbit?28:12));'),
  @('const windTime=(ms-windEpoch)*.001;', 'const windTime=elapsed;'),
  @('silkLightPhase.value=reduced?0:(ms*.00068)%TAU;', 'silkLightPhase.value=reduced?0:(elapsed*.68)%TAU;'),
  # Only the template leg skins sample the two yarn shadow maps.
  @('yarnShadows();renderer.render(scene,camera);', 'if(legs.some(leg=>leg.skin.visible))yarnShadows();renderSceneFrame();')
)
foreach ($patch in $clockPatches) {
  if (-not $html.Contains($patch[0])) { throw ('Studio clock injection target missing: ' + $patch[0]) }
  $html = $html.Replace($patch[0], $patch[1])
}
$drapeReturn = 'return {begin,step,flush,reset,pinPosition,get pinch(){return pinch;}'
if (-not $html.Contains($drapeReturn)) { throw 'Drape export changed; inspect the fitting boundary.' }
$drapeFit = @'
return {exportState(){return {pos:pos.slice(),prev:prev.slice(),awake};},importState(saved){
 if(saved.pos.length!==pos.length||saved.prev.length!==prev.length)throw new Error('Skirt checkpoint topology mismatch');
 pos.set(saved.pos);prev.set(saved.prev);awake=saved.awake;pinch=null;dirty=true;flush();
},fit(map){
 for(const values of [rest,pos,prev,renderRest,calmPose])map(values);
 for(let e=0;e<restLength.length;e++){const a=edges[e*2]*3,b=edges[e*2+1]*3;restLength[e]=Math.hypot(rest[a]-rest[b],rest[a+1]-rest[b+1],rest[a+2]-rest[b+2]);}
 for(let col=0;col<=hemSegments;col++){const k=(attr.count-rowWidth+col)*3;waistAngles[col]=unwrap(azimuth(renderRest[k],renderRest[k+2]),col/hemSegments*TAU);}
 dirty=true;flush();
},begin,step,flush,reset,pinPosition,get pinch(){return pinch;}
'@
$html = $html.Replace($drapeReturn, $drapeFit.Trim())
$hullReturn = 'return {centerZ,sample,deposit,clear:()=>contact.fill(0)};'
if (-not $html.Contains($hullReturn)) { throw 'Dress hull export changed; inspect the fitting boundary.' }
$hullFit = @'
return {centerZ,sample,deposit,clear:()=>contact.fill(0),fit(map){
 for(let j=0;j<=Y;j++)for(let a=0;a<=A;a++){
  const k=j*(A+1)+a,y=minY+(maxY-minY)*j/Y,sn=sine[a%A],cs=cosine[a%A];
  for(const values of [radii,hanging]){const p=map(sn*values[k],y,centerZ+cs*values[k]);values[k]=Math.hypot(p[0],p[2]-centerZ);}
 }
 contact.fill(0);
}};
'@
$html = $html.Replace($hullReturn, $hullFit.Trim())
$scripts = ($html -split '<script src=').Count - 1
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss')
$tags = @(
  'ext0-characters.js',
  'assets/mella/shape-field.js',
  'assets/mella/shoe-fit.js',
  'ext1-shape.js',
  'ext2-body.js',
  'ext3-wear.js',
  'ext4-ui.js',
  'ext5-realparts.js',
  'ext6-styling.js',
  'ext7-mella-fit.js',
  'ext8-upper-wear.js',
  'ext9-lower-wear.js',
  'ext10-lace-set.js',
  'ext11-cloth.js',
  'ext12-reference.js',
  'ext13-textile-damage.js',
  'ext14-pose.js',
  'ext15-wardrobe-loading.js'
  'studio-runtime.js'
  'ext16-environment.js'
  'ext17-wardrobe-gallery.js'
  'ext18-capture.js'
  'ext19-scenes.js'
  'ext20-water.js'
) | ForEach-Object { '<script src="' + $_ + '?v=' + $stamp + '"></script>' }
$inject = ($tags -join "`n") + "`n<script>window.dispatchEvent(new Event('extensions-ready'));</script>"
if ($html -notmatch '</body>') { throw 'original.html 缺少 </body>' }
$html = $html -replace '</body>', ($inject + "`n</body>")
$html | Set-Content -Path $out -Encoding UTF8 -NoNewline
& python -X utf8 (Join-Path $root 'tools/build-site.py')
if ($LASTEXITCODE -ne 0) { throw 'Site build failed' }
Write-Host ("built index.html  size={0} bytes  scripts_before={1}" -f (Get-Item $out).Length, $scripts)
