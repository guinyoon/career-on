param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Workspace,[Parameter(Mandatory=$true)][switch]$ApplyDevelopment)
$ErrorActionPreference='Stop'
if(-not $ApplyDevelopment){throw 'explicit -ApplyDevelopment required'}
Add-Type -AssemblyName System.Security
$Root=(Resolve-Path -LiteralPath $Root -ErrorAction Stop).ProviderPath
$sealed=Join-Path $Root 'v1-candidate-roster.dpapi'
$info=Get-Item -LiteralPath $sealed
if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -lt 1 -or $info.Length -gt 32768){throw 'invalid sealed candidate roster'}
$raw=$null
try{
 $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($sealed),[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-CANDIDATES:'+$Workspace),[Security.Cryptography.DataProtectionScope]::CurrentUser)
 $json=[Text.Encoding]::UTF8.GetString($raw)
 $json | & node.exe (Join-Path $PSScriptRoot 'v1-academy-submit-development.mjs') $Root $Workspace --apply-development
 if($LASTEXITCODE -ne 0){throw 'development training submission failed'}
}finally{if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)};$json=$null;Remove-Variable json -ErrorAction SilentlyContinue}
