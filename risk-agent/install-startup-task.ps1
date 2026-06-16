$ErrorActionPreference = "Stop"

$taskName = "HybridRiskLocalAgent"
$agentRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$runner = Join-Path $agentRoot "run-agent.ps1"
$powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$startupFolder = [Environment]::GetFolderPath("Startup")
$startupLauncher = Join-Path $startupFolder "HybridRiskLocalAgent.vbs"

if (-not (Test-Path $runner)) {
  throw "Missing runner script: $runner"
}

$action = New-ScheduledTaskAction `
  -Execute $powershell `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runner`""

$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable

try {
  Register-ScheduledTask `
    -TaskName $taskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Keeps the Hybrid Risk Local Agent running at http://localhost:7788" `
    -Force | Out-Null

  Start-ScheduledTask -TaskName $taskName
  Write-Output "Installed Windows scheduled task $taskName."
} catch {
  $escapedRunner = $runner.Replace('"', '""')
  $launcher = @"
Set shell = CreateObject("WScript.Shell")
shell.Run "$powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$escapedRunner""", 0, False
"@
  Set-Content -Path $startupLauncher -Value $launcher -Encoding ASCII
  Start-Process -WindowStyle Hidden -FilePath $powershell -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $runner
  Write-Output "Task Scheduler was unavailable: $($_.Exception.Message)"
  Write-Output "Installed Startup launcher instead: $startupLauncher"
}

Start-Sleep -Seconds 4

try {
  $status = Invoke-WebRequest -Uri "http://localhost:7788/api/status" -UseBasicParsing -TimeoutSec 5
  Write-Output "Agent watchdog is active. Status endpoint returned HTTP $($status.StatusCode)."
} catch {
  Write-Output "Startup entry was installed, but the status endpoint did not respond yet: $($_.Exception.Message)"
  Write-Output "Check logs in: $(Join-Path $agentRoot "logs")"
}
