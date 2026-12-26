"""Render 240x320 WebP wardrobe previews from the app's actual garment meshes.

Run after building the integrated app. Uses one browser context and one page;
--limit provides a small smoke run without deleting previously generated images.
"""
import argparse
import base64
import functools
import json
import threading
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from playwright.sync_api import sync_playwright


@contextmanager
def app_url(root, url):
    if url:
        yield url
        return
    handler = functools.partial(SimpleHTTPRequestHandler, directory=str(root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/"
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


SETUP = """async () => {
  if (typeof Environment !== 'undefined') Environment.setState({lighting:'soft',brightness:1,weather:'clear',curtains:'open'});
  resetPose();
  setLookPanel(false);
  STYLING.boots=false;document.getElementById('portraitBoots').checked=false;
  angle=goalAngle=pitch=goalPitch=0;
  return WardrobeGallery.thumbnailJobs();
}"""

CAPTURE = """async job => {
  const pick = (category,itemId) => WardrobeGallery.select({category,itemId});
  await pick('outfit','outfit:portrait');
  await pick('upper','upper:outfit');
  await pick('lower','lower:original');
  await pick('lower','skirt-cut:mini');
  await pick('lower','skirt-material:ink-pleated');
  await pick('stockings','stocking:ink');
  fabric.denier=25;document.getElementById('denier').value=25;syncFabric();
  await pick(job.category,job.itemId);
  // Isolate lower pieces with ordinary opaque upper clothing and no skirt.
  if (job.itemId.startsWith('lower:')) {
    const skirtToggle=lookPanel.querySelector('[data-toggle="skirt"]');
    skirtToggle.checked=false;skirtToggle.dispatchEvent(new Event('change',{bubbles:true}));
    await pick('stockings','stocking:none');
  }
  angle=goalAngle=pitch=goalPitch=0;applyView(job.view);positionCamera();
  await renderer.compileAsync(scene,camera);
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  let blob;
  if (typeof PhotoCapture !== 'undefined') blob=await PhotoCapture.capture({aspect:'3:4',longEdge:320});
  else {
    const output=document.createElement('canvas');output.width=240;output.height=320;
    const context=output.getContext('2d');
    const target=new THREE.WebGLRenderTarget(240,320),previous=renderer.getRenderTarget(),shot=camera.clone();
    const halfHeight=(shot.top-shot.bottom)/2,center=(shot.left+shot.right)/2;
    shot.left=center-halfHeight*.75;shot.right=center+halfHeight*.75;shot.updateProjectionMatrix();
    try {
      renderer.setRenderTarget(target);renderer.render(scene,shot);
      const pixels=new Uint8Array(240*320*4);renderer.readRenderTargetPixels(target,0,0,240,320,pixels);
      const image=context.createImageData(240,320);
      for(let y=0;y<320;y++)image.data.set(pixels.subarray((319-y)*240*4,(320-y)*240*4),y*240*4);
      context.putImageData(image,0,0);
    } finally { renderer.setRenderTarget(previous);target.dispose(); }
    blob=await new Promise(resolve=>output.toBlob(resolve,'image/webp',.88));
  }
  // Normalize PhotoCapture's output format without including any page controls.
  const bitmap=await createImageBitmap(blob),output=document.createElement('canvas');output.width=240;output.height=320;
  output.getContext('2d').drawImage(bitmap,0,0,240,320);bitmap.close();
  return output.toDataURL('image/webp',.88).split(',')[1];
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--url', help='Use an already running app instead of serving --root')
    parser.add_argument('--character', choices=['mella', 'tripo-06', 'tripo-07'])
    parser.add_argument('--limit', type=int, help='Maximum images per character for a smoke run')
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error('--limit must be positive')
    root = args.root.resolve()
    output = root / 'assets' / 'wardrobe'
    output.mkdir(parents=True, exist_ok=True)
    manifest_path = output / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {
        'version': 1, 'width': 240, 'height': 320, 'characters': {}
    }
    characters = [args.character] if args.character else ['mella', 'tripo-06', 'tripo-07']
    with app_url(root, args.url) as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True, args=['--use-angle=d3d11'])
        try:
            context = browser.new_context(viewport={'width': 960, 'height': 1280}, device_scale_factor=1)
            page = context.new_page()
            page.set_default_timeout(240000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
            page.add_init_script("""{
              const id=new URL(location.href).searchParams.get('wardrobeCharacter');
              if(id)sessionStorage.setItem('filament-character',JSON.stringify({version:2,id,characters:{}}));
            }""")
            for character in characters:
                # pagehide persists current state, so initialize the next character before scripts execute.
                parts = urlsplit(url)
                query = dict(parse_qsl(parts.query))
                query['wardrobeCharacter'] = character
                page.goto(urlunsplit(parts._replace(query=urlencode(query))), wait_until='domcontentloaded')
                page.wait_for_function("typeof WardrobeGallery !== 'undefined' && REAL_PARTS.ready && !REAL_PARTS.loading && !posePending()")
                if page.evaluate('CHARACTER.id') != character:
                    raise RuntimeError('Character did not switch to ' + character)
                jobs = page.evaluate(SETUP)
                entries = manifest['characters'].setdefault(character, {})
                for job in jobs[:args.limit] if args.limit else jobs:
                    filename = job['file']
                    if not filename.endswith('.webp') or any(c not in 'abcdefghijklmnopqrstuvwxyz0123456789-.' for c in filename):
                        raise ValueError('Invalid thumbnail filename: ' + filename)
                    destination = output / character / filename
                    destination.parent.mkdir(exist_ok=True)
                    data = base64.b64decode(page.evaluate(CAPTURE, job), validate=True)
                    if errors:
                        raise RuntimeError('Thumbnail render failed: ' + '\n'.join(errors))
                    if data[:4] != b'RIFF' or data[8:12] != b'WEBP':
                        raise ValueError('Browser did not produce WebP for ' + job['itemId'])
                    destination.write_bytes(data)
                    entries[job['itemId']] = filename
                    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
                    print(f"SAVED {character} {job['itemId']} 240x320 {len(data)} bytes {destination}", flush=True)
                # Reuse the same WebGL tab; no parallel contexts or model pages.
            context.close()
        finally:
            browser.close()
    print(f"MANIFEST {manifest_path}", flush=True)


if __name__ == '__main__':
    main()
