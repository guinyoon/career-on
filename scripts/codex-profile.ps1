param([ValidateSet('prepare','status')][string]$Mode='status')
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'GUINYOON-Codex-V1'
$cfg=Join-Path $root 'config.toml'
$expected=@'
forced_login_method = "chatgpt"
cli_auth_credentials_store = "file"
approval_policy = "never"
sandbox_mode = "read-only"
'@
if($Mode -eq 'prepare'){
 if(Test-Path -LiteralPath $root){throw 'Existing profile; use status, never overwrite credentials'}
 New-Item -ItemType Directory -Path $root|Out-Null
 [IO.File]::WriteAllText($cfg,$expected,[Text.UTF8Encoding]::new($false))
}
if(!(Test-Path -LiteralPath $root -PathType Container)){throw 'prepare profile first'}
$r=Get-Item -LiteralPath $root -Force
$c=Get-Item -LiteralPath $cfg -Force
if(($r.Attributes -band [IO.FileAttributes]::ReparsePoint) -or ($c.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $c.Length -gt 2048 -or [IO.File]::ReadAllText($cfg).Trim() -cne $expected.Trim()){throw 'Unexpected profile config'}
$env:CODEX_HOME=$root
foreach($k in @('OPENAI_API_KEY','CODEX_API_KEY','CODEX_ACCESS_TOKEN','OPENAI_BASE_URL','OPENAI_API_BASE','CODEX_HOME_OVERRIDE')){if(Test-Path ('Env:'+$k)){Remove-Item ('Env:'+$k)}}
$old=$ErrorActionPreference
$ErrorActionPreference='Continue'
try{$status=(& codex login status 2>&1|Out-String);$code=$LASTEXITCODE}finally{$ErrorActionPreference=$old}
[pscustomobject]@{profilePrepared=$true;chatgptLogin=($code -eq 0 -and $status -match '(?i)logged in using ChatGPT');existingPersonalProfileCopied=$false;modelCalled=$false;executionAuthorized=$false}|ConvertTo-Json -Compress
