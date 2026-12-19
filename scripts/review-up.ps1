# 원격 검토용 실제 앱을 띄우고 외부 링크를 출력한다(체험 서버 5188과 분리, 가상 데이터만).
# 구성: Mungs 서버 127.0.0.1:5392 ← review-proxy 127.0.0.1:5390 ← cloudflared 임시 터널.
# 이미 떠 있는 검토용 프로세스는 먼저 끈다. 화면은 미리 빌드한다:
#   cd web; npx vite build --outDir ../.tools/review/dist --emptyOutDir
# 사용: powershell -ExecutionPolicy Bypass -File scripts\review-up.ps1
# 호출한 터미널·도구가 끝나도 살아 있도록 WMI(Win32_Process.Create)로 자기 자신을 분리 실행한다.
param([switch]$Detached)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$review = Join-Path $root '.tools\review'
if (-not $Detached) {
  $urlFile = Join-Path $review 'url.txt'
  if (Test-Path $urlFile) { Remove-Item $urlFile -Force }
  $cmd = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" -Detached'
  $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd; CurrentDirectory = $root }
  if ($r.ReturnValue -ne 0) { throw "분리 실행 실패: $($r.ReturnValue)" }
  for ($i = 0; $i -lt 80 -and -not (Test-Path $urlFile); $i++) { Start-Sleep -Milliseconds 750 }
  if (-not (Test-Path $urlFile)) { throw '검토 링크를 받지 못했어요. .tools\review\logs를 확인하세요.' }
  Start-Sleep -Seconds 2
  "검토 링크  " + (Get-Content $urlFile -Raw).Trim()
  return
}
$logs = Join-Path $review 'logs'
New-Item -ItemType Directory -Force $logs, (Join-Path $review 'data') | Out-Null

Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq 'cloudflared.exe' -and $_.CommandLine -match '127\.0\.0\.1:5390') -or
  ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'review-proxy\.mjs') -or
  ($_.Name -eq 'dotnet.exe' -and $_.CommandLine -match 'Mungs\.dll' -and (Get-NetTCPConnection -OwningProcess $_.ProcessId -LocalPort 5392 -State Listen -ErrorAction SilentlyContinue))
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
Start-Sleep -Seconds 1

$env:ASPNETCORE_URLS = 'http://127.0.0.1:5392'
$env:ASPNETCORE_WEBROOT = Join-Path $review 'dist'
$env:MUNGS_DATA_DIR = Join-Path $review 'data'
$env:MUNGS_PHONE_IPS = ''
$env:MUNGS_TAILNET_HOST = ''
$env:Logging__LogLevel__Default = 'Warning'
Start-Process -FilePath (Join-Path $root '.tools\dotnet\dotnet.exe') -ArgumentList 'bin/Release/net10.0/Mungs.dll' `
  -WorkingDirectory (Join-Path $root 'server') -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $logs 'server.log') -RedirectStandardError (Join-Path $logs 'server.err.log')

$tunnelLog = Join-Path $logs 'tunnel.log'
if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force }
Start-Process -FilePath (Join-Path $root '.tools\cloudflared\cloudflared.exe') `
  -ArgumentList 'tunnel','--no-autoupdate','--http-host-header','127.0.0.1:5390','--url','http://127.0.0.1:5390','--logfile',$tunnelLog `
  -WindowStyle Hidden

$url = $null
for ($i = 0; $i -lt 40 -and -not $url; $i++) {
  Start-Sleep -Milliseconds 750
  if (Test-Path $tunnelLog) { $url = (Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1).Matches.Value }
}
if (-not $url) { throw '터널 주소를 받지 못했어요. .tools\review\logs\tunnel.log를 확인하세요.' }

$env:REVIEW_ORIGIN = $url
Start-Process -FilePath (Join-Path $root '.tools\node\node.exe') -ArgumentList 'scripts/review-proxy.mjs','5390','5392' `
  -WorkingDirectory $root -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $logs 'proxy.log') -RedirectStandardError (Join-Path $logs 'proxy.err.log')
Start-Sleep -Seconds 1
[IO.File]::WriteAllText((Join-Path $review 'url.txt'), $url)
