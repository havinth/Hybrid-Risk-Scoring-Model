$ErrorActionPreference = "Stop"

$agentRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$logDir = Join-Path $agentRoot "logs"
$stdoutLog = Join-Path $logDir "agent.out.log"
$stderrLog = Join-Path $logDir "agent.err.log"

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Set-Location $agentRoot

if (-not $env:PORT) {
  $env:PORT = "7788"
}

function Test-AgentResponding {
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:$env:PORT/api/status" -UseBasicParsing -TimeoutSec 3
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

while ($true) {
  if (Test-AgentResponding) {
    Start-Sleep -Seconds 30
    continue
  }

  $startedAt = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  Add-Content -Path $stdoutLog -Value "[$startedAt] Starting Hybrid Risk Local Agent on port $env:PORT"

  try {
    & node ".\server.js" 1>> $stdoutLog 2>> $stderrLog
    $exitCode = $LASTEXITCODE
  } catch {
    $exitCode = 1
    Add-Content -Path $stderrLog -Value $_.Exception.ToString()
  }

  $stoppedAt = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  Add-Content -Path $stderrLog -Value "[$stoppedAt] Agent exited with code $exitCode. Restarting in 5 seconds."
  Start-Sleep -Seconds 5
}
