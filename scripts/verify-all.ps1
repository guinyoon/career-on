$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repo

$node = node --version
if ($LASTEXITCODE -ne 0 -or $node -notmatch '^v22\.') { throw 'Node.js 22.x is required.' }

$programFilesX86 = (Get-Item -LiteralPath 'Env:ProgramFiles(x86)' -ErrorAction SilentlyContinue).Value
$chromeCandidates = @(
  (Join-Path $env:ProgramFiles 'Google/Chrome/Application/chrome.exe'),
  (Join-Path $programFilesX86 'Microsoft/Edge/Application/msedge.exe'),
  (Join-Path $env:ProgramFiles 'BraveSoftware/Brave-Browser/Application/brave.exe')
)
$chrome = $chromeCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $chrome) { throw 'A local Chromium browser is required for the full integration suite.' }

& python -I -c 'import pypdf'
if ($LASTEXITCODE -ne 0) { throw 'System Python with pypdf is required for PDF integration tests.' }

$stagingPython = Join-Path $repo '.enterprise-staging/tools-venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $stagingPython)) { throw 'The isolated staging Python 3.12 environment is missing.' }
& $stagingPython -I -c 'import sys,docx,pptx,openpyxl,PIL; assert sys.version_info[:2] == (3,12)'
if ($LASTEXITCODE -ne 0) { throw 'The pinned five-format renderer dependencies are unavailable.' }

$ffmpeg = Join-Path $env:LOCALAPPDATA 'Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.1-full_build/bin'
if (-not (Test-Path (Join-Path $ffmpeg 'ffmpeg.exe')) -or -not (Test-Path (Join-Path $ffmpeg 'ffprobe.exe'))) {
  throw 'The pinned local FFmpeg tools are required for the synthetic video-render test.'
}

docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop must be running.' }
$expectedImage = 'sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
$actualImage = docker image inspect $expectedImage --format '{{.Id}}'
if ($LASTEXITCODE -ne 0 -or $actualImage.Trim() -ne $expectedImage) {
  throw 'The exact pinned offline Node image is not present. This script never pulls images.'
}

$flagNames = @('GUINYOON_BROWSER_TEST','GUINYOON_BROWSER_EXE','GUINYOON_SYNTHETIC_DELIVERY_TEST','GUINYOON_PDF_TEST','GUINYOON_DOCKER_TEST','GUINYOON_WINDOWS_AWAKE_CLOCK_TEST','GUINYOON_CREDENTIAL_VAULT_TEST')
$previousFlags = @{}
foreach ($name in $flagNames) { $previousFlags[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
try {
  $env:GUINYOON_BROWSER_TEST = '1'
  $env:GUINYOON_BROWSER_EXE = $chrome
  $env:GUINYOON_SYNTHETIC_DELIVERY_TEST = '1'
  $env:GUINYOON_PDF_TEST = '1'
  $env:GUINYOON_DOCKER_TEST = '1'
  $env:GUINYOON_WINDOWS_AWAKE_CLOCK_TEST = '1'
  $env:GUINYOON_CREDENTIAL_VAULT_TEST = '1'
  Write-Host 'Running full local verification with all optional synthetic integration gates.'
  npm.cmd run verify
  if ($LASTEXITCODE -ne 0) { throw "Verification failed with exit code $LASTEXITCODE." }
} finally {
  $testBrowsers = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'chrome.exe' -and ($_.CommandLine -like '*guinyoon-company-viewer-*' -or $_.CommandLine -like '*guinyoon-messenger-browser-*') }
  foreach ($process in $testBrowsers) { Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue }
  Get-ChildItem $env:TEMP -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'guinyoon-company-viewer-*' -or $_.Name -like 'guinyoon-messenger-browser-*' } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  foreach ($name in $flagNames) { [Environment]::SetEnvironmentVariable($name,$previousFlags[$name],'Process') }
}
