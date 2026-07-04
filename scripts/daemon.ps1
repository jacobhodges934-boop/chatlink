# ChatLink daemon helper for Windows.
# Usage: .\scripts\daemon.ps1 [start|stop|status|doctor]

param([ValidateSet("start", "stop", "status", "doctor")][string]$Command = "status")

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$cliPath = "$repoRoot\mcp-server\dist\cli.js"

if (-not (Test-Path $cliPath)) {
    Write-Host "ChatLink is not built yet. Run:" -ForegroundColor Yellow
    Write-Host "  cd $repoRoot\mcp-server" -ForegroundColor Cyan
    Write-Host "  npm install" -ForegroundColor Cyan
    Write-Host "  npm run build" -ForegroundColor Cyan
    exit 1
}

node $cliPath $Command
