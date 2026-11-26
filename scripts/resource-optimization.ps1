# Read-only, bounded resource review. No command lines, paths, file names, accounts or app content exported.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$processNames=@('chrome','brave','Discord','msedge','vmmemWSL','Docker Desktop','com.docker.backend','claude','opencode','codex','node','java','idea64','Code','mysqld','OneDrive','Teams','ms-teams','msedgewebview2','MsMpEng','svchost')
$apps=@(
 @{id='mysql_docs';pattern='^MySQL Documents$'},
 @{id='mysql_samples';pattern='^MySQL Examples and Samples$'},
 @{id='mysql_installer';pattern='^MySQL Installer$'},
 @{id='mysql_shell';pattern='^MySQL Shell$'},
 @{id='mysql_workbench';pattern='^MySQL Workbench$'},
 @{id='mysql_server';pattern='^MySQL Server(?: |$)'},
 @{id='python_docs';pattern='^Python [0-9.]+ Documentation'},
 @{id='python_tests';pattern='^Python [0-9.]+ Test Suite'},
 @{id='onedrive';pattern='^Microsoft OneDrive$'},
 @{id='discord';pattern='^Discord$'},
 @{id='chrome';pattern='^Google Chrome$'},
 @{id='brave';pattern='^Brave(?: |$)'},
 @{id='docker';pattern='^Docker Desktop$'},
 @{id='intellij';pattern='^IntelliJ IDEA(?: |$)'},
 @{id='vscode';pattern='^Microsoft Visual Studio Code'},
 @{id='vs_build';pattern='^Visual Studio Build Tools'},
 @{id='webview';pattern='^Microsoft Edge WebView2'},
 @{id='office';pattern='^Microsoft Office LTSC'}
)
$os=Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5
$drive=Get-PSDrive -Name C
$procs=@(Get-Process -ErrorAction SilentlyContinue | Where-Object {$processNames -contains $_.ProcessName} | Group-Object ProcessName | ForEach-Object {
 [pscustomobject]@{name=$_.Name.ToLowerInvariant();count=$_.Count;workingSetMiB=[math]::Round(($_.Group|Measure-Object WorkingSet64 -Sum).Sum/1MB);privateMiB=[math]::Round(($_.Group|Measure-Object PrivateMemorySize64 -Sum).Sum/1MB)}
})
$paths=@('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*')
$registry=@(Get-ItemProperty $paths -ErrorAction SilentlyContinue)
$installed=@(foreach($a in $apps){
 $matches=@($registry|Where-Object {$_.DisplayName -match $a.pattern})
 if($matches.Count -gt 0){
  $est=@($matches|ForEach-Object {if($_.EstimatedSize -as [double]){[math]::Round([double]$_.EstimatedSize/1024,1)}}|Where-Object {$_ -gt 0 -and $_ -le 1048576})
  [pscustomobject]@{id=$a.id;entries=$matches.Count;estimatedMiB=if($est.Count -eq 1 -and $matches.Count -eq 1){$est[0]}else{$null}}
 }
})
function Measure-Cache($id,$path){
 $n=0;$bytes=[long]0;$dirs=0;$partial=$false;$sw=[Diagnostics.Stopwatch]::StartNew()
 try {
  if(-not [IO.Directory]::Exists($path)){return [pscustomobject]@{id=$id;present=$false;bytes=$null;partial=$false}}
  $root=[IO.DirectoryInfo]::new($path)
  if($root.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'linked root'}
  $stack=[Collections.Generic.Stack[IO.DirectoryInfo]]::new();$stack.Push($root)
  :scan while($stack.Count -gt 0){
   if($sw.ElapsedMilliseconds -gt 1500 -or $dirs -ge 1000){$partial=$true;break}
   $dir=$stack.Pop();$dirs++
   try {
    foreach($item in $dir.EnumerateFileSystemInfos()){
     if($sw.ElapsedMilliseconds -gt 1500 -or $n -ge 5000 -or $stack.Count -ge 1000){$partial=$true;break scan}
     $n++
     if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){$partial=$true;continue}
     if($item -is [IO.DirectoryInfo]){$stack.Push($item)}else{$bytes+=$item.Length}
    }
   } catch {$partial=$true}
  }
  return [pscustomobject]@{id=$id;present=$true;bytes=$bytes;partial=$partial}
 }catch{return [pscustomobject]@{id=$id;present=$true;bytes=$null;partial=$true}}
}
$caches=@()
if($env:LOCALAPPDATA){
 $caches+=Measure-Cache 'npm_cache' (Join-Path $env:LOCALAPPDATA 'npm-cache')
 $caches+=Measure-Cache 'pip_cache' (Join-Path $env:LOCALAPPDATA 'pip\Cache')
}
[pscustomobject]@{version=1;observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();ramTotalMiB=[math]::Floor($os.TotalVisibleMemorySize/1024);ramFreeMiB=[math]::Floor($os.FreePhysicalMemory/1024);diskFreeMiB=[math]::Floor($drive.Free/1MB);processes=$procs;installed=$installed;caches=$caches;readOnly=$true}|ConvertTo-Json -Depth 5 -Compress
