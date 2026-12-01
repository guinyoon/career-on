param(
 [Parameter(Mandatory=$true)][string]$Root,
 [Parameter(Mandatory=$true)][string]$Workspace,
 [Parameter(Mandatory=$true)][ValidateSet('Prepare','Activate','Abort','CopyToken')][string]$Mode,
 [ValidateRange(1024,65535)][int]$Port=5190
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=(Resolve-Path -LiteralPath $Root -ErrorAction Stop).ProviderPath
$authorityDir=Join-Path $Root 'review-authority'
$adminSealed=Join-Path $Root 'v1-admin-credential.dpapi'
$node=Join-Path $PSScriptRoot 'v1-review-authority.mjs'

function Invoke-AuthorityNode([string]$Action,[hashtable]$Payload){
 $json=$Payload | ConvertTo-Json -Compress -Depth 8
 $output=$json | & 'C:\Program Files\nodejs\node.exe' $node $Root $Workspace $Action
 if($LASTEXITCODE -ne 0){throw 'V1 authority operation failed; no credential was printed.'}
 return (($output -join [Environment]::NewLine) | ConvertFrom-Json)
}
function Read-FounderAdminPassword {
 $hasStored=Test-Path -LiteralPath $adminSealed
 $entropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-ADMIN:'+$Workspace)
 $protected=$null;$expectedRaw=$null;$newRaw=$null;$newProtected=$null;$secure=$null;$ptr=[IntPtr]::Zero;$entered=$null;$expected=$null;$temp=$null
 try{
  if($hasStored){
   $item=Get-Item -LiteralPath $adminSealed
   if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 4096){throw 'Invalid sealed founder credential.'}
   $protected=[IO.File]::ReadAllBytes($adminSealed)
   $expectedRaw=[Security.Cryptography.ProtectedData]::Unprotect($protected,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
   $expected=[Text.Encoding]::ASCII.GetString($expectedRaw)
  }
  $secure=Read-Host 'Founder admin password 확인' -AsSecureString
  $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  $entered=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if($entered -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'Invalid founder admin password format.'}
  if($hasStored){
   if(![String]::Equals($entered,$expected,[StringComparison]::Ordinal)){throw 'Founder admin password mismatch.'}
  }else{
   $headers=@{Authorization='Bearer '+$entered}
   try{$response=Invoke-WebRequest -UseBasicParsing -Uri ("http://127.0.0.1:$Port/api/portal/admin/verify") -Headers $headers -TimeoutSec 5 -ErrorAction Stop}
   catch{throw 'Founder admin password could not be verified. Restart the updated local portal and retry.'}
   if($response.StatusCode -ne 200){throw 'Founder admin password verification failed.'}
   $newRaw=[Text.Encoding]::ASCII.GetBytes($entered)
   $newProtected=[Security.Cryptography.ProtectedData]::Protect($newRaw,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
   $temp=Join-Path $Root ('v1-admin-credential.'+[guid]::NewGuid().ToString('N')+'.tmp')
   [IO.File]::WriteAllBytes($temp,$newProtected)
   [IO.File]::Move($temp,$adminSealed);$temp=$null
  }
 }finally{
  if($ptr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
  if($null -ne $secure){$secure.Dispose()}
  foreach($bytes in @($protected,$expectedRaw,$newRaw,$newProtected)){if($null -ne $bytes -and $bytes -is [byte[]]){[Array]::Clear($bytes,0,$bytes.Length)}}
  if($null -ne $temp -and (Test-Path -LiteralPath $temp)){Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue}
  Remove-Variable entered,expected,secure -ErrorAction SilentlyContinue
 }
}
function Confirm([string]$Prompt){
 $answer=Read-Host ($Prompt+' (확인하려면 YES 입력)')
 if($answer -cne 'YES'){throw 'Required human attestation was not confirmed.'}
}
function Read-AuthorityMetadata([string]$PrincipalId){
 if($PrincipalId -notmatch '^v1-human-(assessor|approver)-[a-f0-9-]{12}$'){throw 'Invalid authority principal ID.'}
 $path=Join-Path $authorityDir ($PrincipalId+'.json')
 if(!(Test-Path -LiteralPath $path)){throw 'Authority metadata not found.'}
 $item=Get-Item -LiteralPath $path
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 8192){throw 'Invalid authority metadata file.'}
 return Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
}
function Read-AuthorityToken([string]$PrincipalId){
 $path=Join-Path $authorityDir ($PrincipalId+'.dpapi')
 if(!(Test-Path -LiteralPath $path)){throw 'DPAPI authority credential not found.'}
 $item=Get-Item -LiteralPath $path
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 4096){throw 'Invalid DPAPI authority credential.'}
 $entropy=[Text.Encoding]::UTF8.GetBytes("GUINYOON-V1-HUMAN-AUTHORITY:$($Workspace):$($PrincipalId)")
 $protected=[IO.File]::ReadAllBytes($path);$raw=$null
 try{
  $raw=[Security.Cryptography.ProtectedData]::Unprotect($protected,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $token=[Text.Encoding]::ASCII.GetString($raw)
  if($token -notmatch '^[A-Za-z0-9_-]{43}$'){throw 'Invalid protected authority token.'}
  return $token
 }finally{
  if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)}
  if($null -ne $protected){[Array]::Clear($protected,0,$protected.Length)}
 }
}

if($Mode -eq 'Prepare'){
 $role=(Read-Host '실제 담당 역할 (assessor / approver)').Trim().ToLowerInvariant()
 if($role -notin @('assessor','approver')){throw 'Role must be assessor or approver.'}
 $displayName=Read-Host '실제 담당자 이름'
 $affiliation=Read-Host '소속'
 $identityRef=Read-Host '신원 확인 증빙 참조 (문서명/확인 기록)'
 $independenceRef=Read-Host '이해상충·독립성 확인 기록 참조'
 $payload=@{role=$role;displayName=$displayName;affiliation=$affiliation;identityRef=$identityRef;independenceRef=$independenceRef}
 if($role -eq 'assessor'){$payload.competenceRef=Read-Host '평가 역량·경력 증빙 참조'}
 else{$payload.authorityRef=Read-Host '승인 권한 증빙 참조'}
 $result=Invoke-AuthorityNode 'prepare' $payload
 $tokenBytes=$null;$protected=$null;$temp=$null
 try{
  if(!(Test-Path -LiteralPath $authorityDir)){[IO.Directory]::CreateDirectory($authorityDir)|Out-Null}
  $tokenPath=Join-Path $authorityDir ($result.principalId+'.dpapi')
  if(Test-Path -LiteralPath $tokenPath){throw 'Authority credential already exists.'}
  $entropy=[Text.Encoding]::UTF8.GetBytes("GUINYOON-V1-HUMAN-AUTHORITY:$($Workspace):$($result.principalId)")
  $tokenBytes=[Text.Encoding]::ASCII.GetBytes([string]$result.token)
  $protected=[Security.Cryptography.ProtectedData]::Protect($tokenBytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $temp=Join-Path $authorityDir ($result.principalId+'.'+[guid]::NewGuid().ToString('N')+'.tmp')
  [IO.File]::WriteAllBytes($temp,$protected)
  [IO.File]::Move($temp,$tokenPath);$temp=$null
  [pscustomobject]@{status='prepared_inactive';principalId=$result.principalId;role=$role;displayName=$displayName;credentialStorage='Windows DPAPI CurrentUser';tokenPrinted=$false;activationRequired=$true}|ConvertTo-Json -Compress
 }catch{
  try{$null=Invoke-AuthorityNode 'abort' @{principalId=$result.principalId}}catch{}
  $orphanTokenPath=Join-Path $authorityDir ($result.principalId+'.dpapi')
  if(Test-Path -LiteralPath $orphanTokenPath){
   $orphan=Get-Item -LiteralPath $orphanTokenPath
   if(!$orphan.PSIsContainer -and !($orphan.Attributes -band [IO.FileAttributes]::ReparsePoint)){Remove-Item -LiteralPath $orphanTokenPath -Force}
  }
  throw
 }finally{
  if($null -ne $tokenBytes){[Array]::Clear($tokenBytes,0,$tokenBytes.Length)}
  if($null -ne $protected){[Array]::Clear($protected,0,$protected.Length)}
  if($null -ne $temp -and (Test-Path -LiteralPath $temp)){Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue}
  Remove-Variable result,payload,tokenBytes,protected -ErrorAction SilentlyContinue
 }
}elseif($Mode -eq 'Activate'){
 $principalId=Read-Host '활성화할 authority principal ID'
 $meta=Read-AuthorityMetadata $principalId
 if($meta.status -ne 'prepared_inactive'){throw 'Authority is not awaiting activation.'}
 Read-FounderAdminPassword
 Confirm '담당자의 신원을 실제 증빙과 대조해 확인했습니까?'
 Confirm '이해상충 여부와 다른 역할 담당자와의 독립성을 확인했습니까?'
 $payload=@{principalId=$principalId;token=(Read-AuthorityToken $principalId);identityVerified=$true;independenceVerified=$true;competenceVerified=$false;authorityVerified=$false;adminAttestationVerified=$true}
 if($meta.role -eq 'assessor'){Confirm '평가 역량·경력 증빙을 실제로 확인했습니까?';$payload.competenceVerified=$true}
 else{Confirm '최종 승인 권한을 실제로 확인했습니까?';$payload.authorityVerified=$true}
 $result=Invoke-AuthorityNode 'activate' $payload
 [pscustomobject]@{status=$result.status;principalId=$result.principalId;role=$result.role;displayName=$result.displayName;tokenPrinted=$false;independenceIsFounderAttested=$true}|ConvertTo-Json -Compress
 Remove-Variable payload,result,meta -ErrorAction SilentlyContinue
}elseif($Mode -eq 'Abort'){
 $principalId=Read-Host '폐기할 비활성 authority principal ID'
 Read-FounderAdminPassword
 $result=Invoke-AuthorityNode 'abort' @{principalId=$principalId}
 $tokenPath=Join-Path $authorityDir ($principalId+'.dpapi')
 if(Test-Path -LiteralPath $tokenPath){
  $item=Get-Item -LiteralPath $tokenPath
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 4096){throw 'Invalid DPAPI authority credential file.'}
  Remove-Item -LiteralPath $tokenPath -Force
 }
 [pscustomobject]@{principalId=$result.principalId;aborted=$true;active=$false;credentialRemoved=$true}|ConvertTo-Json -Compress
}elseif($Mode -eq 'CopyToken'){
 $principalId=Read-Host '전달할 활성 authority principal ID'
 Read-FounderAdminPassword
 $meta=Read-AuthorityMetadata $principalId
 if($meta.status -ne 'active_attested'){throw 'Only an active attested authority token can be copied.'}
 $token=Read-AuthorityToken $principalId
 try{Set-Clipboard -Value $token;[pscustomobject]@{principalId=$principalId;role=$meta.role;copiedToLocalClipboard=$true;tokenPrinted=$false}|ConvertTo-Json -Compress}
 finally{$token=$null;Remove-Variable token,meta -ErrorAction SilentlyContinue}
}
