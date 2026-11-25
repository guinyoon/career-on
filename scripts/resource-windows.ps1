# Read-only, no personal activity content, no process list or device identifiers.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$result=@{cpuModel=$null;physicalCores=$null;logicalCores=$null;gpuModels=@();ac=$null;batteryPercent=$null;idleSeconds=$null;gpuPercent=$null;cpuTempC=$null;gpuTempC=$null}
try {
 $cpu=@(Get-CimInstance Win32_Processor -OperationTimeoutSec 3)
 $result.cpuModel=($cpu.Name -join '; ')
 $result.physicalCores=($cpu | Measure-Object NumberOfCores -Sum).Sum
 $result.logicalCores=($cpu | Measure-Object NumberOfLogicalProcessors -Sum).Sum
 $result.gpuModels=@(Get-CimInstance Win32_VideoController -OperationTimeoutSec 3 | ForEach-Object {$_.Name})
}catch{}
try {
 Add-Type -AssemblyName System.Windows.Forms
 $p=[System.Windows.Forms.SystemInformation]::PowerStatus
 if($p.PowerLineStatus.ToString() -eq 'Online'){$result.ac=$true}
 elseif($p.PowerLineStatus.ToString() -eq 'Offline'){$result.ac=$false}
 if($p.BatteryLifePercent -ge 0 -and $p.BatteryLifePercent -le 1){$result.batteryPercent=[math]::Round($p.BatteryLifePercent*100,1)}
}catch{}
try {
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GuinyoonIdle {
 [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }
 [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII info);
 [DllImport("kernel32.dll")] public static extern uint WTSGetActiveConsoleSessionId();
 public static double Seconds() {
  LII x=new LII(); x.cbSize=(uint)Marshal.SizeOf(x);
  if(!GetLastInputInfo(ref x))return -1;
  return unchecked((uint)Environment.TickCount-x.dwTime)/1000.0;
 }
}
'@
 $sid=[System.Diagnostics.Process]::GetCurrentProcess().SessionId
 if($sid -gt 0 -and $sid -eq [GuinyoonIdle]::WTSGetActiveConsoleSessionId()){
  $seconds=[GuinyoonIdle]::Seconds()
  if($seconds -ge 0){$result.idleSeconds=[math]::Round($seconds,1)}
 }
}catch{}
# Intel/other GPU utilization and temperature deliberately unknown until a validated adapter exists.
$result | ConvertTo-Json -Compress -Depth 3
