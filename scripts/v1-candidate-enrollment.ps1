param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Workspace)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$Root=[IO.Path]::GetFullPath($Root)
$sealed=Join-Path $Root 'v1-candidate-roster.dpapi'
if(Test-Path -LiteralPath $sealed){throw 'candidate roster exists'}
$raw=$null
try {
 $json=& 'C:\Program Files\nodejs\node.exe' (Join-Path $PSScriptRoot 'v1-candidate-enrollment.mjs') enroll $Root $Workspace
 if($LASTEXITCODE -ne 0 -or !$json){throw 'enrollment failed'}
 $raw=[Text.Encoding]::UTF8.GetBytes($json)
 $cipher=[Security.Cryptography.ProtectedData]::Protect($raw,[Text.Encoding]::UTF8.GetBytes('GUINYOON-V1-CANDIDATES:'+$Workspace),[Security.Cryptography.DataProtectionScope]::CurrentUser)
 $file=[IO.File]::Open($sealed,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$file.Write($cipher,0,$cipher.Length)}finally{$file.Dispose()}
 Write-Output 'Candidate credentials sealed. No employee activated.'
}finally{if($null -ne $raw){[Array]::Clear($raw,0,$raw.Length)};Remove-Variable json -ErrorAction SilentlyContinue}
