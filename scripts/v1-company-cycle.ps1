param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Workspace,[switch]$Provision)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=[IO.Path]::GetFullPath($Root)
$script=Join-Path $PSScriptRoot 'v1-company-cycle.mjs'
$node='C:\Program Files\nodejs\node.exe'
$sealed=Join-Path $Root 'v1-management-credential.dpapi'
$rosterFile=Join-Path $Root 'v1-worker-roster.dpapi'
$rosterEntropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-WORKERS:'+ $Workspace)
$rosterRaw=$null
$entropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-MANAGEMENT:'+ $Workspace)
$raw=$null
try {
 if($Provision){
  if(Test-Path -LiteralPath $sealed){throw 'credential file exists'}
  $token=& $node $script provision $Root $Workspace
  if($LASTEXITCODE -ne 0 -or $token -notmatch '^[A-Za-z0-9_-]{43}$'){throw 'provision failed'}
  $raw=[Text.Encoding]::ASCII.GetBytes($token)
  $cipher=[Security.Cryptography.ProtectedData]::Protect($raw,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $file=[IO.File]::Open($sealed,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$file.Write($cipher,0,$cipher.Length)}finally{$file.Dispose()}
  Write-Output 'Management credential sealed for current Windows user.'
 }else{
  $info=Get-Item -LiteralPath $sealed
  if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -lt 1 -or $info.Length -gt 4096){throw 'invalid sealed credential'}
  $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($sealed),$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $token=[Text.Encoding]::ASCII.GetString($raw)
  if($token -notmatch '^[A-Za-z0-9_-]{43}$'){throw 'invalid token'}
  if(Test-Path -LiteralPath $rosterFile){
   $rosterInfo=Get-Item -LiteralPath $rosterFile
   if($rosterInfo.PSIsContainer -or ($rosterInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $rosterInfo.Length -lt 1 -or $rosterInfo.Length -gt 8192){throw 'invalid sealed worker roster'}
   $rosterRaw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($rosterFile),$rosterEntropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
   $rosterJson=[Text.Encoding]::UTF8.GetString($rosterRaw)
   $envelope='{"token":"'+$token+'","workerTokens":'+$rosterJson+'}'
   $envelope | & $node $script run $Root $Workspace
  }else{
   $token | & $node $script run $Root $Workspace
  }
  if($LASTEXITCODE -ne 0){throw 'management cycle failed'}
  # Separate lane: prepare current education requests after durable management tick.
  if(Test-Path -LiteralPath (Join-Path $Root 'v1-candidate-roster.dpapi')){
   & (Join-Path $PSScriptRoot 'v1-academy-queue.ps1') -Root $Root -Workspace $Workspace
   if($LASTEXITCODE -ne 0){throw 'academy queue preparation failed'}
  }
 }
}finally{if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)};if($null -ne $rosterRaw){[Array]::Clear($rosterRaw,0,$rosterRaw.Length)};Remove-Variable token,rosterJson,envelope -ErrorAction SilentlyContinue}
