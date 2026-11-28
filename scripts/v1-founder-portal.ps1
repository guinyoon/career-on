param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Workspace,[int]$Port=5190,[switch]$Check)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=(Resolve-Path -LiteralPath $Root).ProviderPath
$sealed=Join-Path $Root 'v1-management-credential.dpapi'
$info=Get-Item -LiteralPath $sealed
if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -lt 1 -or $info.Length -gt 4096){throw 'invalid sealed credential'}
$entropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-MANAGEMENT:'+ $Workspace)
$raw=$null;$workerRaw=$null;$candidateRaw=$null;$ptr=[IntPtr]::Zero;$secret=$null
try{
 if(!$Check){
 $secret=Read-Host 'Choose a local administrator password (20-128 letters, numbers, _ or -)' -AsSecureString
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
 $admin=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
 if($admin -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'invalid administrator password'}
 }else{$admin=$null}
 $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($sealed),$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 $token=[Text.Encoding]::ASCII.GetString($raw)
 $workers=@();$candidates=$null
 $workerFile=Join-Path $Root 'v1-worker-roster.dpapi'
 $candidateFile=Join-Path $Root 'v1-candidate-roster.dpapi'
 if(Test-Path -LiteralPath $workerFile){
  $i=Get-Item -LiteralPath $workerFile
  if($i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $i.Length -lt 1 -or $i.Length -gt 8192){throw 'invalid worker roster'}
  $workerRaw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($workerFile),[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-WORKERS:'+$Workspace),[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $workers=@(ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($workerRaw)))
 }
 if(Test-Path -LiteralPath $candidateFile){
  $i=Get-Item -LiteralPath $candidateFile
  if($i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $i.Length -lt 1 -or $i.Length -gt 32768){throw 'invalid candidate roster'}
  $candidateRaw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($candidateFile),[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-CANDIDATES:'+$Workspace),[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $candidates=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($candidateRaw))
 }
 $payload=@{adminSecret=$admin;managementToken=$token;workerTokens=$workers;candidateRoster=$candidates}|ConvertTo-Json -Compress -Depth 8
 $argsList=@($Root,$Workspace,$Port)
 if($Check){$argsList+='--check'}
 $payload | & node.exe (Join-Path $PSScriptRoot 'v1-founder-portal.mjs') @argsList
 if($LASTEXITCODE -ne 0){throw 'portal failed'}
}finally{
 if($ptr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
 if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)}
 if($null -ne $secret){$secret.Dispose()}
 if($null -ne $workerRaw){[Array]::Clear($workerRaw,0,$workerRaw.Length)}
 if($null -ne $candidateRaw){[Array]::Clear($candidateRaw,0,$candidateRaw.Length)}
 Remove-Variable admin,token,payload,workers,candidates -ErrorAction SilentlyContinue
}
