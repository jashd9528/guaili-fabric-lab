# 从 original.html 生成 index.html（注入扩展脚本），可重复执行
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $root 'original.html'
$out = Join-Path $root 'index.html'
$html = Get-Content $src -Raw -Encoding UTF8
$scripts = ($html -split '<script src=').Count - 1
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss')
$tags = @(
  'ext1-shape.js',
  'ext2-body.js',
  'ext3-wear.js',
  'ext4-ui.js',
  'ext5-realparts.js'
) | ForEach-Object { '<script src="' + $_ + '?v=' + $stamp + '"></script>' }
$inject = ($tags -join "`n")
if ($html -notmatch '</body>') { throw 'original.html 缺少 </body>' }
$html = $html -replace '</body>', ($inject + "`n</body>")
$html | Set-Content -Path $out -Encoding UTF8 -NoNewline
Write-Host ("built index.html  size={0} bytes  scripts_before={1}" -f (Get-Item $out).Length, $scripts)
