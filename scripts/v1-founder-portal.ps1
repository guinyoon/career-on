param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Workspace,[int]$Port=5190)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=(Resolve-Path -LiteralPath $Root).ProviderPath
$sealed=Join-Path $Root 'v1-management-credential.dpapi'
$info=Get-Item -LiteralPath $sealed
if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $info.Length -lt 1 -or $info.Length -gt 4096){throw 'invalid sealed credential'}
$entropy=[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-LOCAL-MANAGEMENT:'+ $Workspace)
$raw=$null;$ptr=[IntPtr]::Zero
try{
 $secret=Read-Host 'Choose a local administrator password (20-128 letters, numbers, _ or -)' -AsSecureString
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
 $admin=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
 if($admin -notmatch '^[A-Za-z0-9_-]{20,128}$'){throw 'invalid administrator password'}
 $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($sealed),$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 $token=[Text.Encoding]::ASCII.GetString($raw)
 $payload=@{adminSecret=$admin;managementToken=$token}|ConvertTo-Json -Compress
 $payload | & 'C:\Program Files\nodejs\node.exe' (Join-Path $PSScriptRoot 'v1-founder-portal.mjs') $Root $Workspace $Port
 if($LASTEXITCODE -ne 0){throw 'portal failed'}
}finally{
 if($ptr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
 if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)}
 if($null -ne $secret){$secret.Dispose()}
 Remove-Variable admin,token,payload -ErrorAction SilentlyContinue
}
