param(
 [Parameter(Mandatory=$true)][string]$Root,
 [Parameter(Mandatory=$true)][string]$Workspace,
 [int]$Port=5190,
 [switch]$ConfirmRestart
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=(Resolve-Path -LiteralPath $Root).ProviderPath
$launcher=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'v1-founder-portal.ps1')).ProviderPath
$scriptPath=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'v1-founder-portal.mjs')).ProviderPath
$dbRoot=Join-Path $Root 'db'
if(!(Test-Path -LiteralPath $dbRoot -PathType Container)){throw 'staging database directory missing'}
$listeners=@(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
if($listeners.Count -eq 0){
 throw "No V1 portal listener exists on port $Port. This is a fresh start, not a restart. Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\v1-founder-portal.ps1 -Root $Root -Workspace $Workspace -Port $Port -RotateAdminSecret. Choose a new GUINYOON V1 admin secret at the secure prompt; the launcher stores it with Windows DPAPI."
}
if($listeners.Count -gt 1){throw "expected exactly one local portal listener on port $Port; found $($listeners.Count)"}
$listener=$listeners[0]
if($listener.LocalAddress -ne '127.0.0.1'){throw 'refusing to stop a non-loopback listener'}
$node=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
$expectedArgs='(?i)\s+"?'+[regex]::Escape($Root)+'"?\s+'+[regex]::Escape($Workspace)+'\s+'+[regex]::Escape([string]$Port)+'\s*$'
if(!$node -or $node.Name -ne 'node.exe' -or $node.CommandLine -notlike "*$scriptPath*" -or $node.CommandLine -notmatch $expectedArgs){throw 'listener is not the expected V1 founder portal process; nothing was stopped'}
$adminFile=Join-Path $Root 'v1-admin-credential.dpapi'
$entropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-ADMIN:'+$Workspace)
$adminRaw=$null;$protected=$null;$ptr=[IntPtr]::Zero;$secure=$null;$admin=$null
try{
 if(Test-Path -LiteralPath $adminFile){
  $info=Get-Item -LiteralPath $adminFile
  if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -lt 1 -or $info.Length -gt 4096){throw 'invalid sealed administrator credential'}
  $adminRaw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($adminFile),$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $admin=[Text.Encoding]::ASCII.GetString($adminRaw)
 }elseif($ConfirmRestart){
  $secure=Read-Host 'Enter the EXISTING GUINYOON V1 portal admin secret (NOT your Windows sign-in password; 20-128 letters, numbers, _ or -). It is never printed' -AsSecureString
  $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  $admin=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if($admin -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'GUINYOON V1 admin secret must be 20-128 ASCII letters, numbers, underscore or hyphen; no spaces or other symbols'}
 }else{
  Write-Output 'Preflight passed. No password was requested and no process was stopped.'
  Write-Output 'Run again with -ConfirmRestart to authenticate, back up the database, and restart.'
  exit 0
 }
 if($admin -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'invalid sealed administrator password'}
 if(!$ConfirmRestart){
  Write-Output 'Preflight passed. No process was stopped.'
  Write-Output 'Run again with -ConfirmRestart to verify the live session and restart.'
  exit 0
 }
 $base='http://127.0.0.1:'+$Port
 $headers=@{Authorization='Bearer '+$admin}
 $current=Invoke-RestMethod -Method Get -Uri ($base+'/api/portal/admin') -Headers $headers -TimeoutSec 5
 if($current.operation.state -ne 'stopped' -or $current.operation.busy){throw 'stop the current company operation from the portal before restarting'}
 if(!(Test-Path -LiteralPath $adminFile)){
  $adminRaw=[Text.Encoding]::ASCII.GetBytes($admin)
  $protected=[Security.Cryptography.ProtectedData]::Protect($adminRaw,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  [IO.File]::WriteAllBytes($adminFile,$protected)
 }
 $backupRoot=Join-Path $Root 'backups'
 New-Item -ItemType Directory -Force -Path $backupRoot|Out-Null
 $stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
 $backup=Join-Path $backupRoot ('db-before-v1-restart-'+$stamp)
 if(Test-Path -LiteralPath $backup){throw 'backup destination already exists'}
 Stop-Process -Id $node.ProcessId -Force
 $released=$false
 for($i=0;$i -lt 100;$i++){
  Start-Sleep -Milliseconds 100
  if(@(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue).Count -eq 0){$released=$true;break}
 }
 if(!$released){throw 'old portal did not release its listener; database was not copied'}
 Copy-Item -LiteralPath $dbRoot -Destination $backup -Recurse
 $logRoot=Join-Path $Root 'logs'
 New-Item -ItemType Directory -Force -Path $logRoot|Out-Null
 $stdout=Join-Path $logRoot ('v1-portal-'+$stamp+'.stdout.log')
 $stderr=Join-Path $logRoot ('v1-portal-'+$stamp+'.stderr.log')
 $args="-NoProfile -ExecutionPolicy Bypass -File `"$launcher`" -Root `"$Root`" -Workspace `"$Workspace`" -Port $Port"
 $started=Start-Process -FilePath 'powershell.exe' -ArgumentList $args -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
 $healthy=$false
 for($i=0;$i -lt 150;$i++){
  Start-Sleep -Milliseconds 200
  try{
   $check=Invoke-RestMethod -Method Get -Uri ($base+'/api/portal/admin') -Headers $headers -TimeoutSec 2
   if($check.operation.state -eq 'stopped' -and !$check.operation.busy){
    $month=Get-Date -Format 'yyyy-MM'
    $calendar=Invoke-RestMethod -Method Get -Uri ($base+'/api/portal/calendar?month='+$month) -Headers $headers -TimeoutSec 3
    if($null -ne $calendar.events -and $null -ne $calendar.projects){$healthy=$true;break}
   }
  }catch{}
  if($started.HasExited){break}
 }
 if(!$healthy){
  throw "new portal health check failed. Database backup: $backup. Logs: $stdout ; $stderr"
 }
 Write-Output "V1 portal restart succeeded on 127.0.0.1:$Port"
 Write-Output "Calendar API and founder admin health checks passed."
 Write-Output "Database backup: $backup"
 Write-Output "Logs: $stdout ; $stderr"
}finally{
 if($ptr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
 if($null -ne $secure){$secure.Dispose()}
 if($null -ne $adminRaw){[Array]::Clear($adminRaw,0,$adminRaw.Length)}
 if($null -ne $protected){[Array]::Clear($protected,0,$protected.Length)}
 Remove-Variable admin -ErrorAction SilentlyContinue
}
