param(
  [Parameter(Mandatory = $true)]
  [string]$Token,

  [string]$AgentName = "DVNA Windows Agent",
  [string]$ApiBaseUrl = "http://localhost:8080",
  [int]$ProjectId = 0
)

$headers = @{ Authorization = "Bearer $Token" }

if ($ProjectId -le 0) {
  $projectsResponse = Invoke-RestMethod `
    -Method Get `
    -Uri "$ApiBaseUrl/api/projects" `
    -Headers $headers

  $project = $projectsResponse.projects | Select-Object -First 1
  if (-not $project) {
    throw "No projects found for this token. Create a project first or use a token that has project access."
  }

  $ProjectId = [int]$project.id
}

$body = @{ name = $AgentName } | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBaseUrl/api/projects/$ProjectId/agents" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body $body |
ConvertTo-Json -Depth 10
