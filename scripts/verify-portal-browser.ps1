$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
$candidates = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe')
)
$browser = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
if (-not $browser) { throw 'Chrome or Edge Chromium was not found. Set GUINYOON_BROWSER_EXE and run the browser test directly.' }
Push-Location $repo
try {
    $env:GUINYOON_BROWSER_TEST = '1'
    $env:GUINYOON_BROWSER_EXE = $browser
    & node.exe --test .\test\manual-company-portal.browser.test.mjs .\test\portal-workspace.browser.test.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Founder portal browser test failed.' }
} finally {
    Remove-Item Env:\GUINYOON_BROWSER_TEST, Env:\GUINYOON_BROWSER_EXE -ErrorAction SilentlyContinue
    Pop-Location
}
