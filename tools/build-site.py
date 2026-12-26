"""Brand the generated page and cache classic scripts without changing their order."""
import hashlib
import html
import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[1]
config = json.loads((root / 'site-config.json').read_text(encoding='utf-8'))
page = (root / 'index.html').read_text(encoding='utf-8-sig')
static = root / 'static'
static.mkdir(exist_ok=True)


def emit(label, data, suffix='js'):
    name = f'{label}.{hashlib.sha256(data).hexdigest()[:16]}.{suffix}'
    (static / name).write_bytes(data)
    return './static/' + name


name, subtitle = (html.escape(config[k]) for k in ('name', 'subtitle'))
title = name + ' · ' + subtitle
page = re.sub(r'<title>.*?</title>', '<title>' + title + '</title>', page, count=1)
mark = (root / 'assets/brand/night-mark.svg').read_text(encoding='utf-8')
brand_mark = mark.replace('<svg ', '<svg class="brand-mark" aria-hidden="true" ', 1)
brand = f'<div class="brand">{brand_mark}<div class="brand-wordmark"><span>{name}</span><small>{subtitle}</small></div></div>'
page, brand_count = re.subn(r'<div class="brand">[\s\S]*?</div>', lambda _: brand, page, count=1)
if brand_count != 1:
    raise ValueError('Expected one brand lockup in the source page')
curtains = '<div id="windowCurtains" class="window-curtains" aria-hidden="true"><div class="curtain-panel curtain-left"></div><div class="curtain-panel curtain-right"></div></div>'
loading = f'''<div id="studioLoading">
  <div class="fitting-room">
    <div class="atelier-art" aria-hidden="true"></div>
    <div class="atelier-title">{subtitle}</div>
    <div class="atelier-line"><span data-asset="model" role="status">正在打开衣橱</span><span aria-hidden="true">0%</span></div>
    <progress max="100" value="0" aria-label="场景加载进度"></progress>
  </div>
</div>'''
page = page.replace('<canvas id="scene"', loading + curtains + '<canvas id="scene"', 1)
curtain_button = '<button id="curtainToggle" class="action" type="button" aria-controls="windowCurtains"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h18M4 4v16h6V4m10 0v16h-6V4M7 5v12m10-12v12"/></svg><span>关窗帘</span></button>'
page = page.replace('<div id="exploreActions"', curtain_button + '<div id="exploreActions"', 1)
page = page.replace('<div class="english">Filament</div>', f'<div class="english">{title}</div>')
page = page.replace('liyue_ai', html.escape(config['xHandle'], quote=True)).replace('liyue071714118@gmail.com', html.escape(config['email'], quote=True))
for key in ('sourceUrl', 'siteUrl'):
    if config[key] and urlsplit(config[key]).scheme != 'https':
        raise ValueError(key + ' must be an actual HTTPS address or empty')
if config['sourceUrl']:
    link = f'<a class="round" href="{html.escape(config["sourceUrl"], quote=True)}" target="_blank" rel="noopener noreferrer" title="GitHub 源代码" aria-label="在新标签页打开 GitHub 项目">GitHub</a>'
    page = page.replace('<button id="help"', link + '<button id="help"', 1)
if config['siteUrl']:
    page = page.replace('</head>', f'<link rel="canonical" href="{html.escape(config["siteUrl"], quote=True)}"></head>', 1)
guide = [
    ('开始与加载', '先读取人物和默认衣物。非默认衣物首次选择时贴合，期间保留上一套穿搭；失败可点重试。'),
    ('房间与环境', '独立工具栏提供环境、拍照、收藏、分享和玩水；桌面位于左上方，手机位于底部操作区上方。“环境”调整月光、暖光、柔光、亮度、天气与衣料表面效果。右上角窗帘开合中可再次点击反向。系统开启“减少动态效果”时直接切换。开启声音后操作天气可播放雨声。'),
    ('缩略图衣橱', '“角色 → 穿搭”保留原来的款式下拉框。也可展开“缩略图衣橱”，按套装、上装、下装或丝袜看图换装；卡片与原控件同步。'),
    ('拍照与场景簿', '“拍照”选择原画面、9:16、3:4 或 1:1，生成长边 2048 像素的 PNG。照片不含操作面板。“收藏”将镜头、服装、破损、回弹、掉落衣片和全部水效果一起保存在当前浏览器，可重命名、查看封面与删除。恢复后默认暂停，点击“继续模拟”接着运行。'),
    ('分享造型', '“分享”生成包含角色、外观、姿势、镜头与环境的链接；照片、破损、水滴和积水只留在本地场景簿中。'),
    ('玩水与时间', '独立工具栏的“玩水”打开衣料页的水效果。选泼水后，点击衣物或地面泼一次，按住连续泼，拖动改变落点；喷雾、吹干、擦水按住使用。画布聚焦时可用空格，Esc 退出工具。支持暂停与 0.25× 慢动作；清水不修复衣料。'),
    ('观察人物与脚底', '顶部切换下半身、上半身、全身、头部和脚底，快捷键为 Shift+1～5。脚底入口再次点击返回全身；在脚底视角也能继续旋转、平移向上观察。'),
    ('旋转、缩放与平移', '拖动空白背景或使用鼠标右键旋转。滚轮缩放，中键或 Alt 拖动平移；触屏双指开合缩放、并拢滑动平移。画布聚焦后方向键旋转，+、− 缩放，0 复位。'),
    ('角色与穿搭', '底部“角色”面板顶部可切换 Mella、Tripo 06 与 Tripo 07 长卷发适配版。捏脸、身材、发型及原生/常规选择分别保存。Tripo 首次使用原生套装和原站姿；选择常规衣物后可使用姿势库。常规穿搭、姿势与镜头跨角色保留。切换会重新加载模型并重置临时衣料形变。米杏蕾丝按钮一次选用配套上衣和下装。'),
    ('捏脸与发型', '首次进入捏脸区域才读取分块数据，完成前相关滑块暂不可用，人物仍可浏览。调整脸型、眼鼻唇及发长、蓬松度；恢复按钮回到原始设置。'),
    ('默认身材', '身材倍率 1.00× 保留当前角色载入网格的比例。“恢复默认身材”取消额外腰臀、腿围、身高和肩宽调整；小腹回到 0，垂坠回到中性值 0.35。Mella 默认不再叠加瘦腿预设。Tripo 原生套装保留源模型外观，常规换装使用适配人体。'),
    ('姿势与镜像', '打开姿势库后按类别或名称搜索，点选姿势、左右镜像或恢复默认站姿。“保持姿势换装”直接打开穿搭。计算中保留上一画面，连续选择以最后一次为准。'),
    ('衣料反馈', '在衣料面板选择拖拽、轻按或旋转观察，并调整面料、阻尼和回弹速度。触控笔可读取压力，鼠标使用固定输入强度。“显示丝袜”统一控制袜腿和补片。'),
    ('肩带与后扣', '选择“拖拽衣物”，抓住肩带或背面中央扣，沿任意方向拉远即可松开；衣料面板也有对应按钮。已松开的肩带可继续拖动。左右肩带与后扣独立：留有任一固定点就仍挂在身上，三处全松才会整件滑落。Ctrl/⌘+Z 撤销上一步，R 或 2 重新扣好并修复。'),
    ('撕裂、修复与键盘', '拖拽衣料并继续拉远可撕裂。丝袜（含大腿前后）、裙摆和上衣布片支持破损，肩带与后扣优先松开；上衣内外层同步开口，断口边缘回缩。拖动破口会旋转观察。破损按款式分别保留，修复会清除各款式的破损。R 或 2 修复，Ctrl/⌘+Z 撤销；画布聚焦后按住空格并用方向键拉动衣料，松开空格释放，1 固定或松开。输入框内不会触发模型快捷键。'),
    ('帮助与联系', f'右上角更多菜单提供 X、邮件和赞赏入口。邮箱：{html.escape(config["email"])}。支付宝入口仅展示赞赏原图，不自动发起支付。'),
]
dl = '<dl>' + ''.join(f'<dt>{a}</dt><dd>{b}</dd>' for a, b in guide) + '</dl>'
page = re.sub(r'(<dialog id="guide">[\s\S]*?)<dl>[\s\S]*?</dl>', lambda m: m[1] + dl, page, count=1)
image_path = html.escape(config['supportImage'], quote=True)
page = re.sub(r'<aside id="tipPreview"[\s\S]*?</aside>', '<aside id="tipPreview" hidden></aside>', page, count=1)
dialog = f'<dialog id="supportDialog" aria-labelledby="supportTitle"><form method="dialog"><h2 id="supportTitle">支持{title}</h2><button class="x" aria-label="关闭赞赏图片">×</button></form><p>支付宝赞赏原图 · 点击图片可放大</p><button type="button" id="supportZoom" aria-label="放大赞赏图片" aria-pressed="false"><img data-src="./{image_path}" alt="支付宝赞赏二维码原图"></button></dialog>'
page = page.replace('</body>', dialog + '</body>', 1)
support_start = page.index("const support=$('#support'),tipPreview=$('#tipPreview');")
support_end = page.index("$('#enterImmersive')", support_start)
page = page[:support_start] + """const support=$('#support'),tipPreview=$('#tipPreview');
function showTip(open){tipPreview.hidden=true;support.setAttribute('aria-expanded',String(open));}
support.addEventListener('click',()=>{
 const modal=document.getElementById('supportDialog'),image=modal.querySelector('img');
 if(!image.src)image.src=image.dataset.src;
 modal.showModal();support.setAttribute('aria-expanded','true');
});
""" + page[support_end:]
page = page.replace('aria-controls="tipPreview"', 'aria-controls="supportDialog"')
css = """#supportDialog{max-width:min(640px,94vw);max-height:90dvh;overflow:auto;padding:20px;border:1px solid var(--line);border-radius:12px;background:#f4f3ec;color:#283e47}
#supportDialog::backdrop{background:#14252cbb}#supportDialog form{position:relative;padding-right:34px}#supportDialog .x{position:absolute;right:0;top:0;font-size:26px}
#supportDialog p{font-size:12px}#supportZoom{display:block;width:100%;padding:0;background:white;cursor:zoom-in}#supportZoom img{display:block;width:100%;height:auto}
#supportZoom[aria-pressed=true]{width:1182px;cursor:zoom-out}#supportDialog button:focus-visible{outline:2px solid #4d7255;outline-offset:3px}
"""
page = page.replace('</head>', '<style>' + css + '</style></head>', 1)
environment = emit('night-environment', (root / 'assets/brand/night-environment.svg').read_bytes(), 'svg')
atelier = emit('atelier', (root / 'assets/brand/atelier.svg').read_bytes(), 'svg')
theme = (root / 'assets/brand/night-theme.css').read_text(encoding='utf-8').replace('@NIGHT_ENVIRONMENT@', Path(environment).name)
theme = theme.replace('@ATELIER@', Path(atelier).name)
theme_url = emit('night-theme', theme.encode('utf-8'), 'css')
page = page.replace('</head>', f'<link rel="stylesheet" href="{theme_url}"></head>', 1)
boot = """const supportDialog=document.getElementById('supportDialog'),supportZoom=document.getElementById('supportZoom');
supportZoom.addEventListener('click',()=>{const big=supportZoom.getAttribute('aria-pressed')!=='true';supportZoom.setAttribute('aria-pressed',String(big));supportZoom.setAttribute('aria-label',big?'缩小赞赏图片':'放大赞赏图片');});
supportDialog.addEventListener('click',e=>{if(e.target===supportDialog)supportDialog.close();});
supportDialog.addEventListener('close',()=>{support.setAttribute('aria-expanded','false');support.focus();});
const windowCurtains=document.getElementById('windowCurtains'),curtainToggle=document.getElementById('curtainToggle');
curtainToggle.addEventListener('click',()=>{
 const closed=windowCurtains.classList.toggle('is-closed');
 curtainToggle.querySelector('span').textContent=closed?'开窗帘':'关窗帘';
 curtainToggle.classList.toggle('is-active',closed);
});
if(document.getElementById('error').hidden)window.dispatchEvent(new Event('extensions-ready'));"""
page = page.replace("window.dispatchEvent(new Event('extensions-ready'));", boot)
counter = 0
textile_meta=json.loads((root/'assets/runtime/textiles.json').read_text())
drape_inputs = []


def externalize(match):
    global counter
    attrs, script = match[1], match[2]
    src = re.search(r'\bsrc="([^"]+)"', attrs)
    if src:
        relative = src[1].split('?')[0]
        if relative.startswith(('http:', 'https:')):
            raise ValueError('Unexpected remote script: ' + relative)
        script = (root / relative).read_text(encoding='utf-8-sig')
        label = Path(relative).stem
    else:
        label = 'core-' + str(counter)
    if label == 'ext0-characters':
        # Resolve the selected actor before WebGL, without changing the core script numbers.
        counter += 1
        return f'<script defer src="{emit(label, script.encode())}" onerror="{startup_error}"></script>'
    if label == 'ext17-wardrobe-gallery':
        thumbnails = root / 'assets/wardrobe/manifest.json'
        if thumbnails.exists():
            script = 'globalThis.WARDROBE_THUMBNAILS=' + json.dumps(json.loads(thumbnails.read_text(encoding='utf-8')), ensure_ascii=False) + ';\n' + script
    if 'function createTextiles(renderer)' in script:
        script='''const textileRequests=[];
function createTextiles(renderer){
 const files='''+json.dumps(textile_meta)+''';
 function texture(name){
  const data=files[name],map=new THREE.Texture();
  for(const key of ['wrapS','wrapT','minFilter','magFilter','colorSpace','flipY'])map[key]=data[key];
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  textileRequests.push(()=>new THREE.ImageLoader().loadAsync('./assets/runtime/'+data.file).then(image=>{map.image=image;map.needsUpdate=true;}));
  return map;
 }
 return {brushedWool:texture('wool'),stockings:[{name:'墨黑',ivory:0},{name:'珍珠白',ivory:1},{name:'黑色细网格',ivory:0,map:texture('fishnet'),repeat:[38,52]},{name:'白色蕾丝提花',ivory:1,map:texture('lace'),repeat:[5,10]}],skirts:[{name:'墨黑双线百褶短裙',short:'墨黑双线'},{name:'灰蓝格纹百褶短裙',short:'灰蓝格纹',map:texture('tartan-blue')},{name:'红黑格纹百褶短裙',short:'红黑格纹',map:texture('tartan-red')},{name:'白色短裙',short:'白色短裙'}]};
}'''
    if label in ('core-0', 'core-1'):
        drape_inputs.append(script)
    elif label == 'core-2':
        script = subprocess.run(
            ['node', root / 'tools/build-skirt-drape.cjs'],
            input=json.dumps([*drape_inputs, script], ensure_ascii=False),
            stdout=subprocess.PIPE, encoding='utf-8', check=True,
        ).stdout
    counter += 1
    url = emit(label, script.encode('utf-8'))
    return f'<link rel="preload" as="script" href="{url}">'


startup_error = "const e=document.getElementById('error');e.setAttribute('role','alert');e.textContent='启动衣橱失败，请刷新页面重试。';e.hidden=false;"
page = re.sub(r'<script\b([^>]*)>([\s\S]*?)</script>', externalize, page)
# Start preloading in document order, but give the static cover a paint before WebGL initialization.
startup = emit('studio-start', (root / 'studio-start.js').read_bytes())
page = page.replace('</body>', f'<script defer src="{startup}" onerror="{startup_error}"></script></body>', 1)
page=page.replace('</head>',''.join(f'<link rel="preload" as="image" crossorigin="anonymous" href="./assets/runtime/{item["file"]}">' for item in textile_meta.values())+'</head>',1)
icon = emit('night-mark', mark.encode('utf-8'), 'svg')
page = re.sub(r'<link rel="icon"[^>]*>', f'<link rel="icon" type="image/svg+xml" href="{icon}">', page, count=1)
page = re.sub(r'<link rel="apple-touch-icon"[^>]*>', '', page, count=1)
(root / 'index.html').write_text(page, encoding='utf-8')
(root / '_headers').write_text('''/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/assets/*
  Cache-Control: public, max-age=0, must-revalidate
/static/*
  Cache-Control: public, max-age=31536000, immutable
/assets/runtime/*
  Cache-Control: public, max-age=31536000, immutable
/assets/mella/portrait-base-*
  Cache-Control: public, max-age=31536000, immutable
''', encoding='utf-8')
print(f'SITE BUILD PASS: {title}; {counter-1} ordered script preloads; entry {len(page.encode())} bytes')
