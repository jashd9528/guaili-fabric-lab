"""Real-pointer regression for garment supports, picking, undo and repair."""
import argparse
import json
import math
import traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser()
parser.add_argument('--url',default='http://127.0.0.1:8767/index.html')
parser.add_argument('--output',type=Path,required=True)
parser.add_argument('--expect-old',action='store_true')
parser.add_argument('--label',default='MODIFIED')
parser.add_argument('--style',default='outfit')
parser.add_argument('--mobile',action='store_true')
parser.add_argument('--pose')
args=parser.parse_args()
args.output.mkdir(parents=True,exist_ok=True)

# Candidate triangles come from the actual deformed garment. The final selection
# must pass the app's picker and a real mouse/touch pointerdown.
PROBE="""key=>{
 const side=key==='L'?1:-1,back=key==='B',panel=key==='panel',lined=LOOK.upperWear==='champagne';
 const mesh=(panel||back)?(lined?linedLace.upper.getObjectByName(back?'lined-underband':'lined-cup--1'):REAL_PARTS.parts.get('bodice')):
   (lined?linedLace.upper.getObjectByName('lined-shoulder-straps'):LOOK.upperWear==='outfit'?REAL_PARTS.parts.get('straps'):upperFabric.straps);
 const bit=back?4:panel?0:side>0?1:2,released=!!(upperFasteners.mask&bit),g=mesh.geometry,p=g.attributes.position,I=g.index,goals=[],seen=new Set();
 pickCloth({clientX:-100,clientY:-100});
 const proxy=POSE.id?posedClothProxy.get(mesh):clothProxies.find(m=>m.userData.garment===mesh);
 const skin=POSE.id?posedClothProxy.get(REAL_PARTS.upper):clothSkin;
 const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
 for(let i=0;i<I.count;i+=3){const ids=[I.getX(i),I.getX(i+1),I.getX(i+2)],c=new THREE.Vector3();
   for(const id of ids)c.add(new THREE.Vector3().fromBufferAttribute(p,id));c.divideScalar(3);
   if(back?(c.z>-.03||Math.abs(c.x)>.115||Math.abs(c.y-4.99)>.11):panel?(Math.abs(c.x+.34)>.14||c.z<.15||Math.abs(c.y-5.17)>.13):(c.x*side<=0||(!released&&c.y<5.43)))continue;
   goals.push({ids,c,score:Math.abs(c.x-(back?0:panel?-.34:.43*side))+Math.abs(c.y-(back?4.99:panel?5.17:5.68))*1.5});}
 goals.sort((a,b)=>a.score-b.score);
 for(const {ids,c} of goals){const cell=[c.x,c.y,c.z].map(v=>Math.round(v*35)).join();if(seen.has(cell))continue;seen.add(cell);
   const q=new THREE.Vector3();for(const id of ids)q.add(new THREE.Vector3().fromBufferAttribute(proxy.geometry.attributes.position,id));
   const a=q.divideScalar(3).applyMatrix4(proxy.matrixWorld).project(camera),x=rect.left+(a.x+1)*rect.width/2,y=rect.top+(1-a.y)*rect.height/2;
   if(x<20||x>innerWidth-20||y<160||y>innerHeight-160||document.elementFromPoint(x,y)!==canvas)continue;
   ray.setFromCamera(new THREE.Vector2(a.x,a.y),camera);
   const surface=ray.intersectObject(proxy)[0],occluder=ray.intersectObject(skin).find(visibleSkinHit);
   if(!surface||(occluder&&occluder.distance+.012<surface.distance))continue;
   const hit=pickCloth({clientX:x,clientY:y});if(hit?.mesh!==mesh||hit.fastener!==bit)continue;
   return {x,y,name:mesh.name,bit,scale:rect.height/camHeight};}
 return null;
}"""
STATE="""()=>{
 const f=upperFasteners,strap=LOOK.upperWear==='champagne'?linedLace.upper.getObjectByName('lined-shoulder-straps'):LOOK.upperWear==='outfit'?REAL_PARTS.parts.get('straps'):upperFabric.straps;
 const top=[-100,-100],p=strap.geometry.attributes.position;
 for(let i=0;i<p.count;i++){const side=p.getX(i)>0?0:1,q=POSE.id?posedClothPoint(strap,i):clothPoint(strap,new THREE.Vector3().fromBufferAttribute(p,i),i);top[side]=Math.max(top[side],q.y);}
 return {mask:f.mask,amount:f.amount.value.toArray(),holes:upperTextileOwner.holes.length,top,
   drop:!!f.drop,landed:!!f.drop?.group.userData.landed,pieces:f.drop?.pieces.length||0,
   status:document.querySelector('#condition span').textContent,pose:POSE.id};
}"""
rows,errors=[],[]
with sync_playwright() as api:
    browser=api.chromium.launch(channel='chrome',headless=True,args=['--use-angle=d3d11'])
    page=browser.new_page(viewport={'width':390,'height':844} if args.mobile else {'width':1000,'height':1000},has_touch=True)
    page.set_default_timeout(180000)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.on('response',lambda r:errors.append(f'HTTP {r.status}: {r.url}') if r.status>=400 else None)
    try:
        page.goto(args.url,wait_until='domcontentloaded')
        page.wait_for_function("typeof REAL_PARTS!=='undefined'&&REAL_PARTS.ready&&!REAL_PARTS.loading")
        page.select_option('#upperWear',args.style,force=True)
        page.wait_for_function('s=>LOOK.upperWear===s&&!upperSelector.disabled&&!wardrobeLoads.size',arg=args.style)
        page.evaluate('()=>{WaterEffects.setTool("none");stillAir.checked=true;repair();setLookPanel(false);}')
        if args.pose:
            page.evaluate('id=>applyPose(id)',args.pose)
            page.wait_for_function('id=>POSE.id===id&&!posePending()&&poseEnabled.value===1',arg=args.pose)
        def state():return page.evaluate(STATE)
        def record(name,condition,**data):
            rows.append({'name':name,'pass':bool(condition),**data})
            print(json.dumps(rows[-1],ensure_ascii=False),flush=True)
            assert condition,name
        def aim(key,required=True):
            # Hold the narrow target still between measuring its screen position and pointerdown.
            # Resume before moving the pointer so release/rebound/drop use the real animation loop.
            page.evaluate("back=>{StudioClock.paused=true;setLookPanel(false);applyView('upper');angle=goalAngle=back?Math.PI:0;pitch=goalPitch=0;positionCamera();renderSceneFrame();}",key=='B')
            hit=page.evaluate(PROBE,key)
            if hit is None and key in ['L','R']:
                for angle in [.65,-.65,1.15,-1.15,1.6,-1.6,2.2,-2.2]:
                    page.evaluate('a=>{angle=goalAngle=a;positionCamera();renderSceneFrame();}',angle)
                    hit=page.evaluate(PROBE,key)
                    if hit is not None:break
            assert hit or not required,'No visible target: '+key
            return hit
        def drag(key,dx,dy,short=False,touch=False,required=True):
            hit=aim(key,required)
            if hit is None:return None
            distance=hit['scale']*(.13 if short else .82)/math.hypot(dx,dy)
            if touch:
                cdp=page.context.new_cdp_session(page)
                try:
                    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':hit['x'],'y':hit['y'],'id':1}]})
                    grabbed=page.evaluate('HAPTICS.gesture?.fastener')
                    assert grabbed==hit['bit'],{'target':hit,'grabbed':grabbed,'state':page.evaluate('()=>({activePointer,cameraGesture,contacts:[...contacts]})')}
                    page.evaluate('()=>StudioClock.paused=false')
                    for i in range(1,11):
                        cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':hit['x']+dx*distance*i/10,'y':hit['y']+dy*distance*i/10,'id':1}]})
                    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
                finally:cdp.detach()
            else:
                page.mouse.move(hit['x'],hit['y']);page.mouse.down()
                assert page.evaluate('HAPTICS.gesture?.fastener')==hit['bit']
                page.evaluate('()=>StudioClock.paused=false')
                page.mouse.move(hit['x']+dx*distance,hit['y']+dy*distance,steps=10);page.mouse.up()
            page.wait_for_timeout(850)
            return state()
        aim('L');page.screenshot(path=str(args.output/'intact.png'))
        for key,direction,dx,dy in [('L','side',1,0),('R','up',0,-1),('L','diagonal',-1,.25),('R','down',0,1),('B','vertical',0,1)]:
            page.evaluate('()=>repair()');before=state()
            after=drag(key,dx,dy,touch=args.mobile)
            bit={'L':1,'R':2,'B':4}[key]
            legacy=args.expect_old and direction!='down'
            record(key+'-'+direction,after['mask']==(0 if legacy else bit) and after['holes']==(1 if legacy else 0) and not after['drop'],state=after)
            if direction=='side':
                aim('panel');page.screenshot(path=str(args.output/'side-pull.png'))
                if not legacy:record('single-support-sag',before['top'][0]-after['top'][0]>.2,delta=before['top'][0]-after['top'][0])
            page.keyboard.press('Control+z')
            undone=state();record('undo-'+direction,undone['mask']==0 and undone['holes']==0 and not undone['drop'])
        if not args.expect_old:
            page.evaluate('()=>repair()');gentle=drag('L',1,0,short=True,touch=args.mobile)
            record('gentle',gentle['mask']==0 and gentle['holes']==0)
            drag('L',0,1,touch=args.mobile)
            repeated=drag('L',1,0,touch=args.mobile,required=False)
            record('released-strap-still-pickable',repeated is not None and repeated['mask']==1 and repeated['holes']==0,state=repeated)
            page.keyboard.press('Control+z');record('repeat-preserves-undo',state()['mask']==0)
            page.evaluate('()=>repair()');panel=drag('panel',1,0,touch=args.mobile)
            record('panel-still-tears',panel['mask']==0 and panel['holes']==1)
            page.evaluate('()=>repair()')
            drag('L',1,0,touch=args.mobile);both=drag('R',0,-1,touch=args.mobile)
            record('rear-support-still-holds',both['mask']==3 and both['holes']==0 and not both['drop'])
            last=drag('B',0,1,touch=args.mobile)
            page.wait_for_function('upperFasteners.drop?.group.userData.landed===true')
            fallen=state();record('last-support-drops',fallen['mask']==7 and fallen['pieces']>0 and fallen['landed'],state=fallen)
            page.keyboard.press('Control+z');undone=state()
            record('drop-undo',undone['mask']==3 and not undone['drop'])
            page.keyboard.press('r');fixed=state()
            record('repair',fixed['mask']==0 and fixed['holes']==0 and fixed['amount']==[0,0,0] and not fixed['drop'])
        assert not errors,errors
    except Exception:
        errors.append(traceback.format_exc());page.screenshot(path=str(args.output/'failure.png'))
    finally:
        (args.output/'results.json').write_text(json.dumps({'checks':rows,'errors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
        browser.close()
passed=not errors and all(row['pass'] for row in rows)
print(f'{args.label} {"PASS" if passed else "FAIL"}: {sum(row["pass"] for row in rows)}/{len(rows)} checks; browser/test errors {len(errors)}',flush=True)
if not passed:
    print('\n'.join(errors),flush=True)
    raise SystemExit(1)
