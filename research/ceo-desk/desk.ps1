# UTF-8 wrapper for Windows PowerShell 5.1 and PowerShell 7+.
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$entry = Join-Path $PSScriptRoot 'desk.mjs'
& node $entry @args
exit $LASTEXITCODE
