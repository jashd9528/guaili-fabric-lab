"""Exercise the real studio page. Evidence is kept in a named test run."""
import argparse
import json
import traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:8767/index.html')
parser.add_argument('--output', type=Path, required=True)
parser.add_argument('--character', default='mella')
parser.add_argument('--native', action='store_true')
parser.add_argument('--mobile', action='store_true')
parser.add_argument('--smoke', action='store_true')
parser.add_argument('--extended', action='store_true', help='Also check posed restore, all poses, capture resources and sustained water')
parser.add_argument('--archive-ui', action='store_true', help='Exercise collection save, cover, rename and confirmed deletion through the UI')
parser.add_argument('--pose-count', type=int, default=98)
parser.add_argument('--stability-seconds', type=int, default=120)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
errors, failed_requests, checks = [], [], []

with sync_playwright() as api:
    browser = api.chromium.launch(channel='chrome', headless=True, args=['--use-angle=d3d11'])
    context = browser.new_context(viewport={'width':390, 'height':844} if args.mobile else {'width':1440, 'height':900})
    page = context.new_page()
    def studio_action(action):
        page.click('[data-studio-action="'+action+'"]')
    page.set_default_timeout(180000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.on('response', lambda response: failed_requests.append({'url':response.url,'status':response.status}) if response.status>=400 else None)
    page.add_init_script("if(!sessionStorage.getItem('filament-character'))sessionStorage.setItem('filament-character',JSON.stringify({version:2,id:"+json.dumps(args.character)+",characters:{"+json.dumps(args.character)+":{nativeOutfit:"+json.dumps(args.native)+"}}}));")
    try:
        page.goto(args.url, wait_until='domcontentloaded')
        page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading")
        page.wait_for_timeout(1000)
        page.screenshot(path=str(args.output/'desktop.png'))
        info = page.evaluate("""() => ({ready:REAL_PARTS.ready,character:CHARACTER.id,
          modules:[typeof Environment,typeof WardrobeGallery,typeof PhotoCapture,typeof SceneArchive,typeof WaterEffects],
          environment:Environment.getState(),catalog:WardrobeGallery.catalog.length,
          clock:{...StudioClock},memory:{...renderer.info.memory},calls:renderer.info.render.calls,
          bodyPosition:body.position.toArray(),camera:camera.position.toArray(),water:WaterEffects.getStats(),
          controls:[...document.querySelectorAll('.studio-actions button')].map(b=>({text:b.textContent,disabled:b.disabled}))})""")
        checks.append({'name':'boot','result':info})
        assert info['character']==args.character and info['modules']==['object']*5,info
        if args.mobile:
            assert info['water']['capacity']=={'air':400,'drops':48},info['water']
        print('BOOT '+json.dumps(info,ensure_ascii=False),flush=True)
        snapshot = page.evaluate("""() => {const s=ClothSnapshot.exportState();ClothSnapshot.importState(s);return {owners:s.owners.length,legs:s.legs.length,drape:s.drape.pos.length};}""")
        checks.append({'name':'cloth-roundtrip','result':snapshot})
        print('CLOTH '+json.dumps(snapshot),flush=True)
        colors=page.evaluate("""async()=>{const paused=StudioClock.paused;StudioClock.paused=true;
          try{renderSceneFrame();const width=canvas.width,height=canvas.height,reference=document.createElement('canvas');
            reference.width=width;reference.height=height;const ctx=reference.getContext('2d');ctx.drawImage(canvas,0,0);
            const before=ctx.getImageData(0,0,width,height).data,blob=await PhotoCapture.capture({aspect:'original',longEdge:Math.max(width,height)}),bitmap=await createImageBitmap(blob);
            ctx.drawImage(bitmap,0,0);const after=ctx.getImageData(0,0,width,height).data;bitmap.close();let delta=0;
            for(let i=0;i<before.length;i++)if(i%4!==3)delta+=Math.abs(before[i]-after[i]);
            return {meanChannelDifference:delta/(width*height*3),dimensionsRestored:canvas.width===width&&canvas.height===height};
          }finally{StudioClock.paused=paused;}}""")
        assert colors['meanChannelDifference']<1 and colors['dimensionsRestored'],colors
        checks.append({'name':'photo-color-match','result':colors})
        studio_action('environment')
        page.select_option('#environmentLight','warm')
        page.screenshot(path=str(args.output/'environment.png'))
        page.locator('#environmentDialog .x').click()
        modal_before=page.evaluate("()=>{setLookPanel(innerWidth>700);WaterEffects.setTool('pour');return {bra:LOOK.bra,view:viewMode};}")
        studio_action('photo')
        page.click('#photoShutter')
        page.wait_for_function("document.getElementById('photoPreview').naturalWidth>0&&!PhotoCapture.busy")
        page.screenshot(path=str(args.output/'photo.png'))
        with page.expect_download() as download_info:
            page.click('#photoDownload')
        download_info.value.save_as(str(args.output/'photo-export.png'))
        page.keyboard.press('b');page.keyboard.press('Shift+5')
        assert page.evaluate('()=>({bra:LOOK.bra,view:viewMode})')==modal_before, 'Modal shortcuts changed the stage'
        page.keyboard.press('Escape')
        page.wait_for_function('!PhotoCapture.dialog.open', timeout=5000)
        assert page.evaluate("()=>lookPanel.open===(innerWidth>700)&&WaterEffects.isActive()"), 'Escape changed a control behind the modal'
        page.evaluate("()=>{setLookPanel(false);WaterEffects.setTool('none');}")
        checks.append({'name':'modal-keyboard-isolation','result':True})
        if not args.smoke:
            photos=page.evaluate("""async()=>{const result=[];for(const aspect of ['original','9:16','3:4','1:1']){
              const blob=await PhotoCapture.capture({aspect,longEdge:512}),bitmap=await createImageBitmap(blob);
              result.push({aspect,width:bitmap.width,height:bitmap.height,bytes:blob.size});bitmap.close();}return result;}""")
            assert [(p['width'],p['height']) for p in photos[1:]] == [(288,512),(384,512),(512,512)], photos
            checks.append({'name':'photo-dimensions','result':photos})
            selection=page.evaluate("""async()=>{const a=await WardrobeGallery.select({category:'upper',itemId:'upper:champagne'});
              await WardrobeGallery.select({category:'stockings',itemId:'stocking:pearl'});return WardrobeGallery.getSelection();}""")
            page.wait_for_function('!posePending()')
            checks.append({'name':'wardrobe-selection','result':selection})
            page.evaluate("()=>{setLookPanel(false);Environment.setState({lighting:'soft',weather:'light'});}")
            hit=page.evaluate("""()=>{const r=canvas.getBoundingClientRect();for(const yy of [.65,.7,.75,.8])for(const xx of [.48,.52,.44,.56]){
              const e={clientX:r.left+xx*r.width,clientY:r.top+yy*r.height};const h=pickCloth(e);
              if(h&&legs.some(l=>l.cloth===h.mesh))return {x:e.clientX,y:e.clientY};}return null;}""")
            assert hit, 'No visible stocking hit'
            page.evaluate("()=>WaterEffects.setTool('pour')")
            page.mouse.move(hit['x'],hit['y'])
            page.mouse.down()
            page.wait_for_timeout(1800)
            page.mouse.up()
            page.wait_for_timeout(500)
            water=page.evaluate('()=>WaterEffects.getStats()')
            assert water['wetVertices']>0, water
            checks.append({'name':'real-pointer-water','result':water})
            page.evaluate("""()=>{WaterEffects.setTool('none');StudioClock.paused=true;
              tearCloth(legs[0].cloth,new THREE.Vector2(.5,.6),new THREE.Vector3(0,-1,0));
              releaseUpperFastener(1);releaseUpperFastener(2);releaseUpperFastener(4);
              stepUpperFasteners(.3);renderSceneFrame();}""")
            page.screenshot(path=str(args.output/'wet-damaged-scene.png'))
            summary_script="""()=>{const c=ClothSnapshot.exportState(),w=WaterEffects.exportState();return {
              ownerHoles:c.owners.map(([k,o])=>[k,o.holes.length]),mask:c.fasteners.mask,
              drop:c.fasteners.drop?{time:c.fasteners.drop.time,pieces:c.fasteners.drop.pieces.length,first:Array.from(c.fasteners.drop.pieces[0].attributes.position.data.slice(0,9))}:null,
              water:WaterEffects.getStats(),wetSum:w.fields.reduce((s,f)=>s+f.wet.reduce((a,b)=>a+b,0),0),
              puddleSum:w.puddle.amount.reduce((a,b)=>a+b,0),clock:{...StudioClock},environment:Environment.getState(),selection:WardrobeGallery.getSelection()};}"""
            before=page.evaluate(summary_script)
            record_id=page.evaluate("async()=>{const r=await SceneArchive.save('自动验收 · 完整现场');return r.id;}")
            with page.expect_navigation(wait_until='domcontentloaded'):
                page.evaluate('(id)=>SceneArchive.restore(id)',record_id)
            page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading&&StudioClock.paused")
            after=page.evaluate(summary_script)
            page.screenshot(path=str(args.output/'restored-scene.png'))
            assert before['ownerHoles']==after['ownerHoles'], (before,after)
            assert before['mask']==after['mask']==7, (before,after)
            assert before['drop']==after['drop'], (before['drop'],after['drop'])
            assert abs(before['wetSum']-after['wetSum'])<.001, (before['wetSum'],after['wetSum'])
            assert abs(before['puddleSum']-after['puddleSum'])<.001
            assert before['selection']==after['selection']
            checks.append({'name':'full-scene-restore','result':{'before':before,'after':after}})
            page.evaluate('()=>{StudioClock.paused=false;StudioClock.scale=.25;}')
            initial=page.evaluate('()=>StudioClock.elapsed')
            page.wait_for_timeout(1000)
            advanced=page.evaluate('()=>StudioClock.elapsed')-initial
            assert 0<advanced<.6,advanced
            checks.append({'name':'slow-motion','result':advanced})
            page.evaluate('()=>{StudioClock.paused=true;WaterEffects.clear();repair();}')
            cleared=page.evaluate('()=>({water:WaterEffects.getStats(),holes:ClothSnapshot.exportState().owners.map(([,o])=>o.holes.length),mask:upperFasteners.mask})')
            assert cleared['water']['wetVertices']==0 and cleared['water']['puddleCells']==0 and not any(cleared['holes']) and cleared['mask']==0,cleared
            checks.append({'name':'independent-clear-repair','result':cleared})
            url=page.evaluate('()=>SceneArchive.createLookUrl()')
            page.goto(url,wait_until='domcontentloaded')
            page.reload(wait_until='domcontentloaded')
            page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading")
            assert page.evaluate('()=>WardrobeGallery.getSelection()')==before['selection']
            assert page.evaluate('location.hash')==''
            checks.append({'name':'share-look','result':{'length':len(url),'restored':True}})
            if args.extended:
                pose_result=page.evaluate("""async()=>{const poses=await loadPoseCatalog(),target=poses.find(p=>p.id==='full_single_P015');const applied=await Promise.race([applyPose(target.id,{frame:true}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('First pose timeout')),180000))]);
                  StudioClock.paused=true;upperFabric.contact.value.set(.2,5.1,.7);upperFabric.lift.value=.08;
                  upperFabric.target=0;upperFabric.velocity=-.15;upperFabric.view=viewMode;
                  shapeUniforms.sHipOffset.value.set(.01,0,.04);hipInteraction.velocity.set(0,0,-.1);
                  stillAir.checked=true;inspectionLight.value=1;document.getElementById('sideLight').checked=true;
                  Environment.setState({weather:'heavy',rainTime:6.25});return {id:POSE.id,expected:target.id,applied,enabled:poseEnabled.value,pending:posePending()};}""")
                assert not pose_result['pending'] and pose_result['id']==pose_result['expected'] and pose_result['enabled']==1,pose_result
                print('POSE RESTORE START '+json.dumps(pose_result),flush=True)
                motion_before=page.evaluate('()=>{const s=ClothSnapshot.exportState();return {upper:s.upper,hip:s.hip,controls:s.controls,rain:Environment.getState().rainTime};}')
                pose_record=page.evaluate("async()=>{const r=await SceneArchive.save('自动验收 · 姿势回弹');return r.id;}")
                page.evaluate('(url)=>history.replaceState(history.state,"",url)',url)
                with page.expect_navigation(wait_until='domcontentloaded'):
                    page.evaluate('(id)=>SceneArchive.restore(id)',pose_record)
                page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading&&StudioClock.paused")
                motion_after=page.evaluate('()=>{const s=ClothSnapshot.exportState();return {upper:s.upper,hip:s.hip,controls:s.controls,rain:Environment.getState().rainTime};}')
                assert page.evaluate('id=>POSE.id===id&&poseEnabled.value===1&&canPreviewPose()',pose_result['id']),page.evaluate('()=>({id:POSE.id,enabled:poseEnabled.value})')
                assert motion_before==motion_after,(motion_before,motion_after)
                assert page.evaluate('()=>!posePending()&&!PhotoCapture.busyReason()'),page.evaluate('()=>PhotoCapture.busyReason()')
                frozen=page.evaluate("""()=>{const s=ClothSnapshot.exportState();applyView('upper');angle=goalAngle=Math.PI/2;positionCamera();studioFrame(0);
                  const next=ClothSnapshot.exportState();return {before:[s.motion,s.upper,s.hip],after:[next.motion,next.upper,next.hip]};}""")
                assert frozen['before']==frozen['after'],frozen
                checks.append({'name':'paused-camera-keeps-motion','result':True})
                page.screenshot(path=str(args.output/'restored-pose.png'))
                checks.append({'name':'posed-scene-restore','result':{'pose':pose_result,'motion':motion_after}})
                pose_checks=[]
                for pose_id in page.evaluate('async count=>{const p=await loadPoseCatalog();return Array.from({length:Math.min(count,p.length)},(_,i)=>p[count===1?0:Math.round(i*(p.length-1)/(count-1))].id);}',args.pose_count):
                    pose_check=page.evaluate("""async id=>{const start=performance.now(),result=await Promise.race([applyPose(id,{frame:false}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Pose timeout: '+id)),180000))]);renderSceneFrame();
                      if(posePending()||POSE.id!==id||poseEnabled.value!==1)throw new Error('Pose not committed: '+id+' '+JSON.stringify(result));
                      return {id:POSE.id,ms:Math.round(performance.now()-start)};}""",pose_id)
                    pose_checks.append(pose_check)
                    print('POSE '+str(len(pose_checks))+' '+json.dumps(pose_check),flush=True)
                    page.screenshot(path=str(args.output/('pose-'+pose_id+'.png')))
                checks.append({'name':'selected-poses','result':pose_checks})
                print('POSES PASS '+str(len(pose_checks)),flush=True)
                memory=page.evaluate("""async()=>{resetPose();repair();WaterEffects.clear();StudioClock.paused=true;
                  await PhotoCapture.capture({aspect:'1:1',longEdge:128});
                  const before={...renderer.info.memory},checkpoint=ClothSnapshot.exportState(),wet=WaterEffects.exportState();
                  for(let i=0;i<20;i++){ClothSnapshot.importState(checkpoint);WaterEffects.importState(wet);await PhotoCapture.capture({aspect:'1:1',longEdge:128});}
                  return {before,after:{...renderer.info.memory}};}""")
                assert memory['before']==memory['after'],memory
                checks.append({'name':'twenty-capture-restore-resources','result':memory})
                page.evaluate("()=>{StudioClock.paused=false;StudioClock.scale=1;applyView('full');angle=goalAngle=0;pitch=goalPitch=.35;positionCamera();HAPTICS.enabled=true;WaterEffects.setTool('pour');}")
                floor_hit=page.evaluate("""()=>{const r=canvas.getBoundingClientRect(),ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),-Environment.floorY);
                  for(const x of [.36,.64,.25,.75])for(const y of [.84,.79,.9]){const e={clientX:r.left+x*r.width,clientY:r.top+y*r.height};
                    ray.setFromCamera(new THREE.Vector2(x*2-1,1-y*2),camera);const p=ray.ray.intersectPlane(plane,new THREE.Vector3());
                    if(p&&!pickCloth(e)&&Math.abs(p.x)<8&&Math.abs(p.z)<8)return {x:e.clientX,y:e.clientY};}return null;}""")
                assert floor_hit,'No visible floor target'
                page.mouse.move(floor_hit['x'],floor_hit['y']);page.mouse.down();page.wait_for_timeout(4000);page.mouse.up()
                page.wait_for_timeout(1000)
                puddles=page.evaluate('()=>WaterEffects.getStats()')
                assert puddles['puddleCells']>0,puddles
                page.screenshot(path=str(args.output/'floor-water.png'))
                checks.append({'name':'real-pointer-puddle','result':puddles})
                puddle_before=page.evaluate('()=>{StudioClock.paused=true;return Array.from(WaterEffects.exportState().puddle.amount);}')
                floor_record=page.evaluate("async()=>{const r=await SceneArchive.save('自动验收 · 地面积水');return r.id;}")
                with page.expect_navigation(wait_until='domcontentloaded'):
                    page.evaluate('(id)=>SceneArchive.restore(id)',floor_record)
                page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading&&StudioClock.paused")
                assert page.evaluate('()=>Array.from(WaterEffects.exportState().puddle.amount)')==puddle_before
                assert page.evaluate("()=>{WaterEffects.setTool('none');return HAPTICS.enabled;}")
                checks.append({'name':'puddle-and-water-tool-restore','result':{'cells':sum(value>0 for value in puddle_before),'priorHaptics':True}})
                page.evaluate('()=>{StudioClock.paused=false;}')
                page.evaluate("seconds=>{window.qaFrames=[];window.qaLast=performance.now();window.qaStart=qaLast;window.qaFrame=t=>{qaFrames.push(t-qaLast);qaLast=t;if(t-qaStart<seconds*1000)requestAnimationFrame(qaFrame);};requestAnimationFrame(qaFrame);}",args.stability_seconds)
                # Keep the real shared clock running for two minutes with periodic evidence.
                for elapsed_seconds in range(0,args.stability_seconds,30):
                    page.wait_for_timeout(min(30,args.stability_seconds-elapsed_seconds)*1000)
                    print('WATER STABILITY '+str(min(elapsed_seconds+30,args.stability_seconds))+'s '+json.dumps(page.evaluate('()=>WaterEffects.getStats()')),flush=True)
                stability=page.evaluate("""()=>{const sorted=qaFrames.slice().sort((a,b)=>a-b);return {frames:sorted.length,p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],water:WaterEffects.getStats(),memory:{...renderer.info.memory}};}""")
                assert stability['water']['air']<=stability['water']['capacity']['air'] and stability['water']['drops']<=stability['water']['capacity']['drops'],stability
                checks.append({'name':'water-stability-'+str(args.stability_seconds)+'s','result':stability})
                page.evaluate("()=>{WaterEffects.setTool('none');WaterEffects.clear();}")
        if args.archive_ui:
            studio_action('archive')
            page.click('#sceneNew')
            page.fill('#sceneNameInput','场景簿按钮验收')
            page.click('#sceneNameForm [type="submit"]')
            card=page.locator('.scene-card').filter(has=page.get_by_role('heading',name='场景簿按钮验收',exact=True))
            card.wait_for()
            card.locator('.scene-cover').click()
            page.wait_for_function("document.getElementById('sceneCoverImage').naturalWidth>0")
            page.screenshot(path=str(args.output/'collection-cover.png'))
            page.locator('#sceneCoverDialog .studio-close').click()
            card.locator('[data-action="rename"]').click()
            page.fill('#sceneNameInput','已重命名的场景')
            page.click('#sceneNameForm [type="submit"]')
            renamed=page.locator('.scene-card').filter(has=page.get_by_role('heading',name='已重命名的场景',exact=True))
            renamed.wait_for()
            page.locator('#sceneArchiveDialog .studio-close').click()
            page.reload(wait_until='domcontentloaded')
            page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading")
            studio_action('archive')
            renamed.wait_for()
            page.screenshot(path=str(args.output/'collection.png'))
            renamed.locator('[data-action="delete"]').click()
            assert renamed.count()==1 and renamed.locator('[data-action="delete"]').inner_text()=='确认删除'
            renamed.locator('[data-action="delete"]').click()
            renamed.wait_for(state='detached')
            page.locator('#sceneArchiveDialog .studio-close').click()
            page.reload(wait_until='domcontentloaded')
            page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading")
            studio_action('archive')
            page.wait_for_function("document.getElementById('sceneArchiveStatus').textContent!=='正在翻阅场景簿…'")
            assert renamed.count()==0
            page.locator('#sceneArchiveDialog .studio-close').click()
            checks.append({'name':'collection-ui-persistence','result':{'saved':True,'cover':True,'renamedAfterReload':True,'deleteRequiresConfirmation':True,'deletedAfterReload':True}})
        page.evaluate("()=>{setLookPanel(true);selectLookTab(document.getElementById('look-tab-wear'));}")
        assert page.locator('.studio-actions').is_visible() and page.locator('#outfitStyle').is_visible()
        assert page.locator('.look-tabs [role=tab]').count()==6
        checks.append({'name':'classic-panel','result':True})
        page.click('.wardrobe-details > summary')
        if page.locator('.wardrobe-gallery img').count():
            page.wait_for_function("[...document.querySelectorAll('.wardrobe-gallery img')].filter(i=>i.getBoundingClientRect().height&&i.getBoundingClientRect().top<innerHeight).every(i=>i.complete&&i.naturalWidth===240)")
            checks.append({'name':'wardrobe-thumbnails','result':page.locator('.wardrobe-gallery img').count()})
        page.screenshot(path=str(args.output/'wardrobe.png'))
        page.evaluate('()=>setLookPanel(false)')
        page.set_viewport_size({'width':390,'height':844})
        page.wait_for_timeout(800)
        page.screenshot(path=str(args.output/'mobile.png'))
        studio_action('water')
        page.screenshot(path=str(args.output/'mobile-water.png'))
        responsive=page.evaluate('({width:innerWidth,scrollWidth:document.documentElement.scrollWidth})')
        assert responsive['width']==responsive['scrollWidth'],responsive
        checks.append({'name':'responsive','result':responsive})
    except Exception as error:
        errors.append(traceback.format_exc())
        page.screenshot(path=str(args.output/'failure.png'))
        (args.output/'failure-text.txt').write_text(page.locator('body').inner_text(),encoding='utf-8')
    finally:
        report={'checks':checks,'errors':errors,'failedRequests':failed_requests}
        (args.output/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        browser.close()
    print(json.dumps(report,ensure_ascii=False),flush=True)
    if errors or failed_requests:
        raise SystemExit(1)
    print('STUDIO CHECK PASS: '+', '.join(check['name'] for check in checks))
