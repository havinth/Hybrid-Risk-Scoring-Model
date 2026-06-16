$ErrorActionPreference = "Stop"

$taskName = "HybridRiskLocalAgent"
$startupLauncher = Join-Path ([Environment]::GetFolderPath("Startup")) "HybridRiskLocalAgent.vbs"

$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($task) {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output "Removed scheduled task $taskName."
} else {
  Write-Output "Scheduled task $taskName is not installed."
}

if (Test-Path $startupLauncher) {
  Remove-Item -LiteralPath $startupLauncher -Force
  Write-Output "Removed Startup launcher $startupLauncher."
} else {
  Write-Output "Startup launcher is not installed."
}
