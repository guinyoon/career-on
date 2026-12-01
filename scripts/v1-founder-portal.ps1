param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Workspace,[int]$Port=5190,[switch]$Check,[switch]$RotateAdminSecret,[switch]$Background,[switch]$BackgroundChild,[switch]$BackgroundStatus,[switch]$StopBackground)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=(Resolve-Path -LiteralPath $Root).ProviderPath
$sealed=Join-Path $Root 'v1-management-credential.dpapi'
$info=Get-Item -LiteralPath $sealed
if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -lt 1 -or $info.Length -gt 4096){throw 'invalid sealed credential'}
$entropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-MANAGEMENT:'+ $Workspace)
$raw=$null;$workerRaw=$null;$candidateRaw=$null;$adminRaw=$null;$adminProtected=$null;$adminTemp=$null;$adminBackup=$null;$ptr=[IntPtr]::Zero;$secret=$null;$admin=$null
$adminSealed=Join-Path $Root 'v1-admin-credential.dpapi'
$adminEntropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-ADMIN:'+$Workspace)
if(($Background -and ($BackgroundChild -or $Check -or $BackgroundStatus -or $StopBackground)) -or ($BackgroundChild -and ($Check -or $BackgroundStatus -or $StopBackground)) -or (($BackgroundStatus -or $StopBackground) -and ($Background -or $BackgroundChild -or $Check))){throw 'conflicting background portal modes'}
if($Background){
 if(!(Test-Path -LiteralPath $adminSealed -PathType Leaf)){throw 'Run the foreground portal once to initialize the DPAPI admin credential before background launch.'}
 $logDir=Join-Path $Root 'automation';if(!(Test-Path -LiteralPath $logDir -PathType Container)){New-Item -ItemType Directory -Path $logDir | Out-Null}
 $probe=[Net.Sockets.TcpClient]::new();$inUse=$false
 try{$probe.Connect('127.0.0.1',$Port);$inUse=$true}catch{}finally{$probe.Dispose()}
 if($inUse){throw 'The portal port is already in use; inspect the existing local portal before starting another.'}
 $stamp=[DateTimeOffset]::Now.ToString('yyyyMMdd-HHmmss-fff')
 $hostOut=Join-Path $logDir ('founder-portal-host-'+$stamp+'.out.log')
 $hostErr=Join-Path $logDir ('founder-portal-host-'+$stamp+'.err.log')
 $psExe=(Get-Process -Id $PID).Path
 $childArgs='-NoProfile -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Root "'+$Root+'" -Workspace "'+$Workspace+'" -Port '+$Port+' -BackgroundChild'
 $child=Start-Process -FilePath $psExe -ArgumentList $childArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput $hostOut -RedirectStandardError $hostErr
 $ready=$false;$deadline=[DateTimeOffset]::UtcNow.AddSeconds(20)
 while([DateTimeOffset]::UtcNow -lt $deadline -and !$child.HasExited){
  $client=[Net.Sockets.TcpClient]::new()
  try{$pending=$client.BeginConnect('127.0.0.1',$Port,$null,$null);if($pending.AsyncWaitHandle.WaitOne(200)){$client.EndConnect($pending);$ready=$true;break}}catch{}finally{$client.Dispose()}
  Start-Sleep -Milliseconds 150
 }
 if(!$ready){if(!$child.HasExited){& taskkill.exe /PID $child.Id /T /F | Out-Null};throw 'Background portal did not become ready; inspect its host error log.'}
 $hostState=@{schemaVersion=1;hostPid=$child.Id;port=$Port;url=('http://127.0.0.1:'+$Port);workspace=$Workspace;startedAt=[DateTimeOffset]::Now.ToString('o');mode='hidden_background';operationStarted=$false;modelCalled=$false;externalAuthorized=$false;additionalSpendAuthorizedKrw=0}
 $hostStatePath=Join-Path $logDir 'founder-portal-background.json';$hostTemp=$hostStatePath+'.tmp'
 [IO.File]::WriteAllText($hostTemp,($hostState|ConvertTo-Json -Depth 5)+[Environment]::NewLine,[Text.UTF8Encoding]::new($false))
 Move-Item -LiteralPath $hostTemp -Destination $hostStatePath -Force
 [pscustomobject]$hostState|ConvertTo-Json -Depth 5
 return
}
if(($BackgroundChild -or $BackgroundStatus -or $StopBackground) -and !(Test-Path -LiteralPath $adminSealed -PathType Leaf)){throw 'Background mode requires a pre-existing DPAPI admin credential.'}
try{
 if(!$Check){
  if((Test-Path -LiteralPath $adminSealed) -and !$RotateAdminSecret){
   $i=Get-Item -LiteralPath $adminSealed
   if($i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $i.Length -lt 1 -or $i.Length -gt 4096){throw 'invalid sealed administrator credential'}
   $adminRaw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($adminSealed),$adminEntropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
   $admin=[Text.Encoding]::ASCII.GetString($adminRaw)
  }else{
   $prompt=if($RotateAdminSecret){'Choose a NEW GUINYOON V1 portal admin secret (20-128 letters, numbers, _ or -; NOT your Windows password)'}else{'Enter the EXISTING GUINYOON V1 portal admin secret (NOT your Windows password; it will be DPAPI-protected for future restarts)'}
   $secret=Read-Host $prompt -AsSecureString
   $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
   $admin=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
   if($admin -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'GUINYOON V1 admin secret must be 20-128 ASCII letters, numbers, underscore or hyphen'}
   $adminRaw=[Text.Encoding]::ASCII.GetBytes($admin)
   $adminProtected=[Security.Cryptography.ProtectedData]::Protect($adminRaw,$adminEntropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
   $adminTemp=Join-Path $Root ('v1-admin-credential.'+[guid]::NewGuid().ToString('N')+'.tmp')
   [IO.File]::WriteAllBytes($adminTemp,$adminProtected)
   if(Test-Path -LiteralPath $adminSealed){
    if(!$RotateAdminSecret){throw 'administrator credential already exists; refusing replacement'}
    $adminBackup=Join-Path $Root ('v1-admin-credential.'+[guid]::NewGuid().ToString('N')+'.bak')
    [IO.File]::Replace($adminTemp,$adminSealed,$adminBackup)
    Remove-Item -LiteralPath $adminBackup -Force
    $adminBackup=$null
   }else{
    [IO.File]::Move($adminTemp,$adminSealed)
   }
   $adminTemp=$null
  }
  if($admin -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'invalid sealed administrator password'}
 }
 if($BackgroundStatus -or $StopBackground){
  $origin='http://127.0.0.1:'+$Port;$headers=@{Authorization='Bearer '+$admin}
  if($StopBackground){$headers['Origin']=$origin;Invoke-RestMethod -Method Post -Uri ($origin+'/api/portal/shutdown') -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec 8|ConvertTo-Json -Depth 6}
  else{$data=Invoke-RestMethod -Method Get -Uri ($origin+'/api/portal/admin') -Headers $headers -TimeoutSec 5;[pscustomobject]@{portal='running';operation=$data.operation;backgroundMode=($data.operation.founderHeartbeatRequired -eq $false);modelExecutionAuthorized=$data.operation.modelExecutionAuthorized;externalAuthorized=$data.operation.externalAuthorized;additionalSpendAuthorizedKrw=$data.operation.additionalSpendAuthorizedKrw}|ConvertTo-Json -Depth 8}
  return
 }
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
 if($BackgroundChild){$argsList+='--background'}
 if($BackgroundChild){
  $nodeLog=Join-Path (Join-Path $Root 'automation') 'founder-portal.log'
  $payload | & node.exe (Join-Path $PSScriptRoot 'v1-founder-portal.mjs') @argsList *> $nodeLog
 }else{
  $payload | & node.exe (Join-Path $PSScriptRoot 'v1-founder-portal.mjs') @argsList
 }
 if($LASTEXITCODE -ne 0){throw 'portal failed'}
}finally{
 if($ptr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
 if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)}
 if($null -ne $secret){$secret.Dispose()}
 if($null -ne $workerRaw){[Array]::Clear($workerRaw,0,$workerRaw.Length)}
 if($null -ne $candidateRaw){[Array]::Clear($candidateRaw,0,$candidateRaw.Length)}
 if($null -ne $adminRaw){[Array]::Clear($adminRaw,0,$adminRaw.Length)}
 if($null -ne $adminProtected){[Array]::Clear($adminProtected,0,$adminProtected.Length)}
 if($null -ne $adminTemp -and (Test-Path -LiteralPath $adminTemp)){Remove-Item -LiteralPath $adminTemp -Force -ErrorAction SilentlyContinue}
 if($null -ne $adminBackup -and (Test-Path -LiteralPath $adminBackup)){Remove-Item -LiteralPath $adminBackup -Force -ErrorAction SilentlyContinue}
 Remove-Variable admin,token,payload,workers,candidates,prompt -ErrorAction SilentlyContinue
}
