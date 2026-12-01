[CmdletBinding()]
param(
    [ValidateSet('run','install','status','uninstall')]
    [string]$Mode = 'status',
    [string]$Root = '',
    [string]$Workspace = 'v1-rehearsal'
)
$ErrorActionPreference = 'Stop'
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ([string]::IsNullOrWhiteSpace($Root)) { $Root = Join-Path $repoRoot '.enterprise-staging' }
$Root = [IO.Path]::GetFullPath($Root)
$expectedRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot '.enterprise-staging'))
if ($Root.TrimEnd('\') -ine $expectedRoot.TrimEnd('\')) { throw 'Only the isolated V1 staging root is permitted.' }
if ($Workspace -cne 'v1-rehearsal') { throw 'Only the explicitly isolated V1 rehearsal workspace is permitted.' }

$taskName = 'GUINYOON-V1-AutoCompany'
$cycleScript = Join-Path $PSScriptRoot 'v1-company-cycle.ps1'
$cycleCli = Join-Path $PSScriptRoot 'v1-company-cycle.mjs'
$intakeCli = Join-Path $PSScriptRoot 'v1-intake-monitor.mjs'
$briefCli = Join-Path $PSScriptRoot 'v1-company-brief.mjs'
$trendCli = Join-Path $PSScriptRoot 'v1-trend-monitor.mjs'
$opportunityCli = Join-Path $PSScriptRoot 'v1-opportunity-radar.mjs'
$node = 'C:\Program Files\nodejs\node.exe'
$env:NODE_NO_WARNINGS = '1'
$logDir = Join-Path $Root 'automation'
$logPath = Join-Path $logDir 'company-cycle.jsonl'
$lockPath = Join-Path $logDir 'company-cycle.lock'
$schedulerPath = Join-Path $logDir 'scheduler-state.json'

function Assert-PlainFile([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1) {
        throw 'Expected an ordinary non-empty file.'
    }
}
function Get-StagingStatus {
    $raw = & $node $cycleCli status $Root $Workspace 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Staging status unavailable.' }
    $status = (($raw | Out-String).Trim() | ConvertFrom-Json -ErrorAction Stop)
    if ($status.workspace -cne $Workspace -or $status.activeManager -ne $true -or
        $status.modelEnabled -ne $false -or $status.externalAuthorized -ne $false -or
        $status.productionAuthorized -ne $false) {
        throw 'Staging safety contract mismatch.'
    }
    return $status
}
function Write-JsonLine([object]$Record) {
    if (-not (Test-Path -LiteralPath $logDir -PathType Container)) {
        New-Item -ItemType Directory -Path $logDir | Out-Null
    }
    $dir = Get-Item -LiteralPath $logDir -Force
    if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Automation log directory is not ordinary.' }
    if (Test-Path -LiteralPath $logPath) {
        Assert-PlainFile $logPath
        if ((Get-Item -LiteralPath $logPath).Length -gt 5MB) {
            $backup = $logPath + '.1'
            if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force }
            Move-Item -LiteralPath $logPath -Destination $backup
        }
    }
    $line = (ConvertTo-Json -InputObject $Record -Depth 8 -Compress) + [Environment]::NewLine
    [IO.File]::AppendAllText($logPath, $line, [Text.UTF8Encoding]::new($false))
}
function Read-JsonObjects([string[]]$Lines) {
    $objects = @()
    foreach ($line in $Lines) {
        $value = ([string]$line).Trim()
        if (-not $value.StartsWith('{')) { continue }
        try { $objects += ($value | ConvertFrom-Json -ErrorAction Stop) } catch {}
    }
    return $objects
}
function Save-SchedulerState([object]$State) {
    if (-not (Test-Path -LiteralPath $logDir -PathType Container)) {
        New-Item -ItemType Directory -Path $logDir | Out-Null
    }
    $dir = Get-Item -LiteralPath $logDir -Force
    if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Automation state directory is not ordinary.' }
    $tmp = $schedulerPath + '.tmp'
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
    [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $State -Depth 8) + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $tmp -Destination $schedulerPath -Force
}
function Get-TaskSnapshot {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($null -eq $task) { return @{ exists = $false; enabled = $false; state = 'NOT_INSTALLED' } }
    $info = Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction SilentlyContinue
    return @{
        exists = $true
        enabled = [bool]$task.Settings.Enabled
        state = [string]$task.State
        lastRunTime = if ($info) { $info.LastRunTime.ToString('o') } else { $null }
        lastTaskResult = if ($info) { [int]$info.LastTaskResult } else { $null }
        principal = [string]$task.Principal.UserId
        logonType = [string]$task.Principal.LogonType
        startWhenAvailable = [bool]$task.Settings.StartWhenAvailable
        wakeToRun = [bool]$task.Settings.WakeToRun
        disallowStartIfOnBatteries = [bool]$task.Settings.DisallowStartIfOnBatteries
        stopIfGoingOnBatteries = [bool]$task.Settings.StopIfGoingOnBatteries
        multipleInstances = [string]$task.Settings.MultipleInstances
        executionTimeLimit = [string]$task.Settings.ExecutionTimeLimit
        triggerCount = @($task.Triggers).Count
        actionCount = @($task.Actions).Count
    }
}

switch ($Mode) {
    'status' {
        $staging = Get-StagingStatus
        $task = Get-TaskSnapshot
        $logBytes = if (Test-Path -LiteralPath $logPath -PathType Leaf) { (Get-Item -LiteralPath $logPath).Length } else { 0 }
        $last = $null
        if ($logBytes -gt 0 -and $logBytes -le 5MB) {
            Assert-PlainFile $logPath
            $last = Get-Content -LiteralPath $logPath -Tail 1 | ConvertFrom-Json -ErrorAction Stop
        }
        [pscustomobject]@{
            mode = 'status'; workspace = $Workspace; task = $task
            staging = @{ projects = $staging.counts.project; tasks = $staging.counts.task; candidates = $staging.counts.employee; activeManager = $staging.activeManager }
            lastAutomationCycle = $last
            policy = @{ intervalMinutes = $null; dailyOfficialIntake = $false; trendCaptureIntervalHours = $null; opportunityResearchCandidateGeneration = $false; dailyManagementBrief = $false; runOnlyWhileLoggedIn = $true; acPowerRequired = $true; wakeToRun = $false; startWhenAvailable = $false; manualStartRequired = $true; trigger = 'founder_admin_start_button' }
            logBytes = $logBytes
            modelCalled = $false; externalModelExecutionAuthorized = $false
            externalSubmissionAuthorized = $false; additionalSpendAuthorizedKrw = 0
        } | ConvertTo-Json -Depth 10
    }
    'run' {
        throw 'Unattended one-off cycles are disabled by founder policy. Use the authenticated admin portal Start button.'
        if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Pinned Node.js runtime unavailable.' }
        Assert-PlainFile (Join-Path $Root 'v1-management-credential.dpapi')
        Assert-PlainFile (Join-Path $Root 'v1-candidate-roster.dpapi')
        $staging = Get-StagingStatus
        if (-not (Test-Path -LiteralPath (Join-Path $Root 'intake-monitor\GUINYOON-INTAKE-MONITOR') -PathType Leaf) -or
            -not (Test-Path -LiteralPath (Join-Path $Root 'notices') -PathType Container)) {
            throw 'Read-only intake monitor staging is not initialized.'
        }
        if (-not (Test-Path -LiteralPath $logDir -PathType Container)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
        $lock = $null
        $step = 'preflight'
        try {
            try { $lock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }
            catch [IO.IOException] {
                [pscustomobject]@{ status = 'already_running'; modelCalled = $false; externalAuthorized = $false } | ConvertTo-Json -Compress
                exit 0
            }
            $started = [DateTimeOffset]::Now
            $step = 'management_cycle'
            $cycleLines = @(& $cycleScript -Root $Root -Workspace $Workspace 2>&1 | ForEach-Object { $_.ToString() })
            $cycleExit = $LASTEXITCODE
            if ($cycleExit -ne 0) { throw 'Management cycle failed.' }
            $objects = @(Read-JsonObjects $cycleLines)
            $cycle = $objects | Where-Object {
                $_.PSObject.Properties.Name -contains 'at' -and
                $_.PSObject.Properties.Name -contains 'queued' -and
                $_.PSObject.Properties.Name -contains 'dispatch'
            } | Select-Object -First 1
            if ($null -eq $cycle -or $cycle.workspace -cne $Workspace -or
                $cycle.modelCalled -ne $false -or $cycle.externalAuthorized -ne $false -or
                $cycle.paidBudget -ne 0 -or $cycle.productionAuthorized -ne $false) {
                throw 'Management cycle contract mismatch.'
            }
            $academy = $objects | Where-Object { $_.PSObject.Properties.Name -contains 'jobs' -and $_.PSObject.Properties.Name -contains 'skipped' } | Select-Object -First 1
            if ($null -ne $academy -and ($academy.modelCalled -ne $false -or $academy.executionAuthorized -ne $false -or $academy.additionalSpendAuthorizedKrw -ne 0)) {
                throw 'Academy queue contract mismatch.'
            }

            $step = 'intake_report'
            $kstNow = [DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(9))
            $kstDay = $kstNow.ToString('yyyy-MM-dd')
            $intakeRun = Join-Path (Join-Path $Root 'intake-monitor') $kstDay
            $intakeReport = Join-Path $intakeRun 'report.json'
            $intakeStatus = 'unavailable'
            $intakeSummary = @{ collected = 0; review = 0; skipped = 0 }
            if (Test-Path -LiteralPath $intakeRun -PathType Container) {
                if (Test-Path -LiteralPath $intakeReport -PathType Leaf) {
                    Assert-PlainFile $intakeReport
                    if ((Get-Item -LiteralPath $intakeReport).Length -gt 65536) { throw 'Intake report exceeds limit.' }
                    $intake = [IO.File]::ReadAllText($intakeReport, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
                } else { $intake = $null }
            } else {
                & $node $intakeCli run $Root 'under19' | Out-Null
                $intakeExit = $LASTEXITCODE
                if ($intakeExit -eq 0 -and (Test-Path -LiteralPath $intakeReport -PathType Leaf)) {
                    Assert-PlainFile $intakeReport
                    if ((Get-Item -LiteralPath $intakeReport).Length -gt 65536) { throw 'Intake report exceeds limit.' }
                    $intake = [IO.File]::ReadAllText($intakeReport, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
                } else { $intake = $null }
            }
            if ($null -ne $intake -and $intake.day -ceq $kstDay -and $intake.ageBand -ceq 'under19' -and
                $intake.modelCalled -eq $false -and $intake.submissionAuthorized -eq $false -and
                $intake.additionalSpendAuthorizedKrw -eq 0 -and $intake.productionAuthorized -eq $false) {
                $intakeStatus = [string]$intake.status
                if ($intake.summary) {
                    $intakeSummary = @{ collected = [int]$intake.summary.collected; review = [int]$intake.summary.review; skipped = [int]$intake.summary.skipped }
                }
            } else { $intakeStatus = 'interrupted_review_required' }

            $step = 'trend_report'
            $trendHour = $kstNow.Hour
            $trendStart = [int]([Math]::Floor($trendHour / 6) * 6)
            $trendBucket = ('{0:D2}-{1:D2}' -f $trendStart, ($trendStart + 6))
            $trendRun = Join-Path (Join-Path $Root 'trend-monitor') ($kstDay + '-' + $trendBucket)
            $trendReportPath = Join-Path $trendRun 'report.json'
            $trend = $null
            if (Test-Path -LiteralPath $trendRun -PathType Container) {
                if (Test-Path -LiteralPath $trendReportPath -PathType Leaf) {
                    Assert-PlainFile $trendReportPath
                    if ((Get-Item -LiteralPath $trendReportPath).Length -gt 65536) { throw 'Trend report exceeds limit.' }
                    $trend = [IO.File]::ReadAllText($trendReportPath, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
                }
            } else {
                & $node $trendCli run $Root *> $null
                $trendExit = $LASTEXITCODE
                if ($trendExit -eq 0 -and (Test-Path -LiteralPath $trendReportPath -PathType Leaf)) {
                    Assert-PlainFile $trendReportPath
                    if ((Get-Item -LiteralPath $trendReportPath).Length -gt 65536) { throw 'Trend report exceeds limit.' }
                    $trend = [IO.File]::ReadAllText($trendReportPath, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
                }
            }
            $trendStatus = 'interrupted_review_required'
            $trendCandidates = 0
            if ($null -ne $trend -and $trend.day -ceq $kstDay -and $trend.bucket -ceq $trendBucket -and
                $trend.source -ceq 'https://trends.google.com/trending/rss?geo=KR' -and
                $trend.modelCalled -eq $false -and $trend.externalAuthorized -eq $false -and
                $trend.additionalSpendAuthorizedKrw -eq 0 -and $trend.productionAuthorized -eq $false -and
                $trend.marketDemandValidated -eq $false) {
                $trendStatus = [string]$trend.status
                $trendCandidates = [int]$trend.summary.items
            }

            $step = 'opportunity_radar'
            $opportunityRun = Join-Path (Join-Path $Root 'opportunities') ($kstDay + '-' + $trendBucket)
            $opportunityReportPath = Join-Path $opportunityRun 'report.json'
            $opportunity = $null
            if (Test-Path -LiteralPath $opportunityRun -PathType Container) {
                if (Test-Path -LiteralPath $opportunityReportPath -PathType Leaf) {
                    Assert-PlainFile $opportunityReportPath
                    if ((Get-Item -LiteralPath $opportunityReportPath).Length -gt 65536) { throw 'Opportunity report exceeds limit.' }
                    $opportunity = [IO.File]::ReadAllText($opportunityReportPath, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
                }
            } else {
                & $node $opportunityCli run $Root *> $null
                $opportunityExit = $LASTEXITCODE
                if ($opportunityExit -eq 0 -and (Test-Path -LiteralPath $opportunityReportPath -PathType Leaf)) {
                    Assert-PlainFile $opportunityReportPath
                    if ((Get-Item -LiteralPath $opportunityReportPath).Length -gt 65536) { throw 'Opportunity report exceeds limit.' }
                    $opportunity = [IO.File]::ReadAllText($opportunityReportPath, [Text.Encoding]::UTF8) | ConvertFrom-Json -ErrorAction Stop
                }
            }
            $opportunityStatus = 'interrupted_review_required'
            $opportunitiesCreated = 0
            if ($null -ne $opportunity -and $opportunity.day -ceq $kstDay -and $opportunity.bucket -ceq $trendBucket -and
                $opportunity.modelCalled -eq $false -and $opportunity.externalAuthorized -eq $false -and
                $opportunity.projectCreated -eq $false -and $opportunity.taskCreated -eq $false -and
                $opportunity.taskGrantCreated -eq $false -and $opportunity.customerContactAuthorized -eq $false -and
                $opportunity.marketValidated -eq $false -and $opportunity.additionalSpendAuthorizedKrw -eq 0) {
                $opportunityStatus = [string]$opportunity.status
                $opportunitiesCreated = [int]$opportunity.created
            }

            $step = 'daily_brief'
            $briefLines = @(& $node $briefCli $Root $Workspace 2>&1 | ForEach-Object { $_.ToString() })
            $briefExit = $LASTEXITCODE
            if ($briefExit -ne 0) { throw 'Daily company brief generation failed.' }
            $briefObjects = @(Read-JsonObjects $briefLines)
            $brief = $briefObjects | Where-Object { $_.PSObject.Properties.Name -contains 'digest' -and $_.PSObject.Properties.Name -contains 'path' } | Select-Object -First 1
            if ($null -eq $brief -or $brief.workspace -cne $Workspace -or $brief.modelCalled -ne $false -or
                $brief.externalAuthorized -ne $false -or $brief.additionalSpendAuthorizedKrw -ne 0) {
                throw 'Daily company brief contract mismatch.'
            }

            $step = 'audit_write'
            $record = [ordered]@{
                at = $started.ToString('o')
                status = if ($cycle.dispatch.status -eq 'reconciliation_required') { 'attention_required' } else { 'completed' }
                workspace = $Workspace
                cycleAt = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$cycle.at).ToString('o')
                queued = [int]$cycle.queued
                openIssues = [int]$cycle.openIssues
                dispatchStatus = [string]$cycle.dispatch.status
                configuredWorkers = [int]$cycle.dispatch.configured
                availableWorkers = [int]$cycle.dispatch.available
                resultReady = [int]$cycle.dispatch.resultReady
                academyRequestsCreated = if ($academy) { [int]$academy.created } else { 0 }
                academyAwaitingReview = if ($academy) { @($academy.skipped | Where-Object { $_.status -eq 'awaiting_review' }).Count } else { 0 }
                intakeStatus = $intakeStatus
                intake = $intakeSummary
                trendStatus = $trendStatus
                trendCandidates = $trendCandidates
                opportunityStatus = $opportunityStatus
                opportunitiesCreated = $opportunitiesCreated
                briefPath = [string]$brief.path
                briefDigest = [string]$brief.digest
                modelCalled = $false
                externalAuthorized = $false
                additionalSpendAuthorizedKrw = 0
                productionAuthorized = $false
            }
            Write-JsonLine $record
            [pscustomobject]$record | ConvertTo-Json -Depth 8
        }
        catch {
            $failure = [ordered]@{
                at = [DateTimeOffset]::Now.ToString('o')
                status = 'failed_review_required'
                workspace = $Workspace
                failureClass = $_.Exception.GetType().Name
                failureStep = $step
                modelCalled = $false
                externalAuthorized = $false
                additionalSpendAuthorizedKrw = 0
                productionAuthorized = $false
            }
            try { Write-JsonLine $failure } catch {}
            [Console]::Error.WriteLine('Automatic company cycle stopped safely; inspect the local audit record.')
            exit 1
        }
        finally {
            if ($null -ne $lock) { $lock.Dispose() }
        }
    }
    'install' {
        throw 'Scheduled auto-start is disabled by founder policy. Use the authenticated admin portal Start button.'
        if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Pinned Node.js runtime unavailable.' }
        Assert-PlainFile (Join-Path $Root 'v1-management-credential.dpapi')
        Assert-PlainFile (Join-Path $Root 'v1-candidate-roster.dpapi')
        $staging = Get-StagingStatus
        if (-not (Test-Path -LiteralPath (Join-Path $Root 'intake-monitor\GUINYOON-INTAKE-MONITOR') -PathType Leaf) -or
            -not (Test-Path -LiteralPath (Join-Path $Root 'notices') -PathType Container)) {
            throw 'Read-only intake monitor staging is not initialized.'
        }
        if (-not (Test-Path -LiteralPath $cycleScript -PathType Leaf) -or -not (Test-Path -LiteralPath $intakeCli -PathType Leaf) -or -not (Test-Path -LiteralPath $briefCli -PathType Leaf) -or -not (Test-Path -LiteralPath $trendCli -PathType Leaf) -or -not (Test-Path -LiteralPath $opportunityCli -PathType Leaf) -or
            -not (Test-Path -LiteralPath (Join-Path $Root 'trend-monitor\GUINYOON-TREND-MONITOR') -PathType Leaf) -or
            -not (Test-Path -LiteralPath (Join-Path $Root 'opportunities\GUINYOON-OPPORTUNITY-RADAR') -PathType Leaf)) {
            throw 'Current source scripts unavailable.'
        }
        $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        if ($null -ne $existing) {
            $expectedScript = [IO.Path]::GetFullPath($PSCommandPath)
            $actionMatches = @($existing.Actions | Where-Object { $_.Arguments.IndexOf($expectedScript, [StringComparison]::OrdinalIgnoreCase) -ge 0 }).Count -eq 1
            $principalSid = $null
            try { $principalSid = (New-Object Security.Principal.NTAccount($existing.Principal.UserId)).Translate([Security.Principal.SecurityIdentifier]).Value } catch {}
            $principalMatches = $principalSid -eq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
            if (-not $actionMatches -or -not $principalMatches) { throw 'Existing task is not owned by this installer; refusing replacement.' }
        }
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $psExe = Join-Path $PSHOME 'powershell.exe'
        $scriptPath = [IO.Path]::GetFullPath($PSCommandPath)
        $arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $scriptPath + '" -Mode run -Root "' + $Root + '" -Workspace "' + $Workspace + '"'
        $xmlPs = [Security.SecurityElement]::Escape($psExe)
        $xmlArgs = [Security.SecurityElement]::Escape($arguments)
        $xmlWork = [Security.SecurityElement]::Escape($repoRoot)
        $xmlSid = [Security.SecurityElement]::Escape($sid)
        $now = [DateTimeOffset]::Now
        $midnight = $now.ToString('yyyy-MM-dd') + 'T00:00:00' + $now.ToString('zzz')
        $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>GUINYOON deterministic internal company operations, daily official intake, six-hour Google Trends RSS capture and local daily brief. Runs only for the logged-in user, on AC power, without waking the device or replaying missed cycles. No model calls, paid actions or submissions.</Description></RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$xmlSid</UserId>
      <Repetition><Interval>PT5M</Interval><Duration>P1D</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
    </LogonTrigger>
    <CalendarTrigger>
      <StartBoundary>$midnight</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
      <Repetition><Interval>PT5M</Interval><Duration>P1D</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author"><UserId>$xmlSid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>true</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>true</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT4M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec><Command>$xmlPs</Command><Arguments>$xmlArgs</Arguments><WorkingDirectory>$xmlWork</WorkingDirectory></Exec>
  </Actions>
</Task>
"@
        Register-ScheduledTask -TaskName $taskName -Xml $xml -Force | Out-Null
        $task = Get-ScheduledTask -TaskName $taskName
        if (-not $task.Settings.Enabled -or $task.Settings.StartWhenAvailable -or $task.Settings.WakeToRun -or
            -not $task.Settings.DisallowStartIfOnBatteries -or -not $task.Settings.StopIfGoingOnBatteries -or
            $task.Principal.LogonType -ne 3 -or $task.Principal.RunLevel -ne 0 -or
            $task.Settings.MultipleInstances -ne 2 -or $task.Settings.ExecutionTimeLimit -ne 'PT4M' -or
            @($task.Triggers).Count -ne 2 -or @($task.Actions).Count -ne 1) {
            Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
            throw 'Installed scheduler policy did not match the required fail-closed settings.'
        }
        Save-SchedulerState @{
            installedAt = [DateTimeOffset]::Now.ToString('o')
            taskName = $taskName
            enabled = $true
            intervalMinutes = 5
            trigger = 'current_user_logon_and_daily_repetition'
            runOnlyWhileLoggedIn = $true
            acPowerRequired = $true
            wakeToRun = $false
            startWhenAvailable = $false
            maximumExecutionMinutes = 4
            dailyOfficialIntake = $true
            trendCaptureIntervalHours = 6
            opportunityResearchCandidateGeneration = $true
            dailyManagementBrief = $true
            scope = 'isolated V1 staging / v1-rehearsal'
            modelCalled = $false
            externalModelExecutionAuthorized = $false
            externalSubmissionAuthorized = $false
            additionalSpendAuthorizedKrw = 0
        }
        Start-ScheduledTask -TaskName $taskName
        [pscustomobject]@{ installed = $true; startedInitialCycle = $true; taskName = $taskName; intervalMinutes = 5; acPowerRequired = $true; wakeToRun = $false; startWhenAvailable = $false; modelCalled = $false; externalAuthorized = $false; additionalSpendAuthorizedKrw = 0 } | ConvertTo-Json -Compress
    }
    'uninstall' {
        $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        if ($null -eq $existing) {
            [pscustomobject]@{ removed = $false; reason = 'not_installed' } | ConvertTo-Json -Compress
            break
        }
        $expectedScript = [IO.Path]::GetFullPath($PSCommandPath)
        if (@($existing.Actions | Where-Object { $_.Arguments -like ('*' + $expectedScript + '*') }).Count -ne 1) {
            throw 'Existing task is not owned by this installer; refusing removal.'
        }
        Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        [pscustomobject]@{ removed = $true; taskName = $taskName } | ConvertTo-Json -Compress
    }
}
