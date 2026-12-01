$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class GuinyoonAwakeClock
{
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool QueryUnbiasedInterruptTime(out UInt64 unbiasedTime);
}
'@

while ($true) {
    [UInt64]$ticks = 0
    if (-not [GuinyoonAwakeClock]::QueryUnbiasedInterruptTime([ref]$ticks)) {
        exit 2
    }
    [UInt64]$milliseconds = [UInt64]($ticks / 10000)
    [Console]::Out.WriteLine($milliseconds.ToString([Globalization.CultureInfo]::InvariantCulture))
    [Console]::Out.Flush()
    Start-Sleep -Milliseconds 100
}
