#!/usr/bin/env pwsh
# ChatLink one-click installer for Windows
# Usage: .\scripts\install.ps1 [-Client claude|opencode|shared]

param([ValidateSet("claude", "opencode", "shared")][string]$Client = "claude")

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

Write-Host "`n  ChatLink Installer  (client: $Client)" -ForegroundColor Cyan
Write-Host "  ======================================`n" -ForegroundColor Cyan

Write-Host "[1/5] Checking Node.js..." -ForegroundColor Yellow
try {
    $nodeVersion = node -v 2>$null
    $nodeMajor = [int](node -e "console.log(process.versions.node.split('.')[0])" 2>$null)
    if ($nodeMajor -lt 18) {
        Write-Host "  FAIL  Node.js v$nodeMajor too old. Need v18+." -ForegroundColor Red
        exit 1
    }
    Write-Host "  OK   Node.js $nodeVersion" -ForegroundColor Green
} catch {
    Write-Host "  FAIL  Node.js not found. Install Node.js 18+ first." -ForegroundColor Red
    exit 1
}

Write-Host "[2/5] Checking AI coding agents..." -ForegroundColor Yellow
$hasClaude = (Get-Command claude -ErrorAction SilentlyContinue) -ne $null
$hasOpenCode = (Get-Command opencode -ErrorAction SilentlyContinue) -ne $null

if ($Client -eq "claude" -or $Client -eq "shared") {
    if ($hasClaude) { Write-Host "  OK   Claude Code found" -ForegroundColor Green }
    else { Write-Host "  WARN Claude Code not found. Install it before using this client." -ForegroundColor Yellow }
}
if ($Client -eq "opencode" -or $Client -eq "shared") {
    if ($hasOpenCode) { Write-Host "  OK   OpenCode found" -ForegroundColor Green }
    else { Write-Host "  WARN OpenCode CLI not found. Install it before using this client." -ForegroundColor Yellow }
}

Write-Host "[3/5] Installing dependencies and building..." -ForegroundColor Yellow
Push-Location "$repoRoot\mcp-server"
try {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "ChatLink build failed. Check the npm output." }
} finally {
    Pop-Location
}
Write-Host "  OK   MCP Server built" -ForegroundColor Green

Write-Host "[4/5] Configuring MCP clients..." -ForegroundColor Yellow
$serverPath = "$repoRoot\mcp-server\dist\index.js"
$connectorPath = "$repoRoot\mcp-server\dist\cli.js"
$mergeScript = "$repoRoot\scripts\merge-opencode-config.mjs"

function Merge-OpenCodeConfig {
    param([string]$ConfigPath, [ValidateSet("solo", "shared")][string]$Mode)
    $version = "auto"
    if ($hasOpenCode) {
        $version = (& opencode --version | Select-Object -Last 1)
        if ($LASTEXITCODE -ne 0 -or -not $version) { throw "Cannot read OpenCode version." }
    }
    if (-not (Test-Path -LiteralPath $ConfigPath) -and (Test-Path -LiteralPath ($ConfigPath + "c"))) {
        $ConfigPath += "c"
    }
    & node $mergeScript --config $ConfigPath --mode $Mode --server $serverPath --connector $connectorPath --version $version
    if ($LASTEXITCODE -ne 0) { throw "Failed to update OpenCode config." }
    & node "$repoRoot\mcp-server\scripts\check-tools.mjs" $Mode
    if ($LASTEXITCODE -ne 0) { throw "Config written. MCP tool discovery failed. Check ChatLink service versions and port ownership." }
}

function Register-ClaudeSolo {
    if (-not $hasClaude) { return }
    claude mcp remove chatlink 2>$null | Out-Null
    claude mcp add chatlink -- node "$serverPath" 2>&1 | Out-Null
    Write-Host "  OK   Claude Code: solo stdio" -ForegroundColor Green
}

function Register-ClaudeShared {
    if (-not $hasClaude) { return }
    claude mcp remove chatlink 2>$null | Out-Null
    claude mcp add chatlink -- node "$connectorPath" connect 2>&1 | Out-Null
    Write-Host "  OK   Claude Code: shared connector" -ForegroundColor Green
}

function Register-OpenCodeSolo {
    $cfg = "$env:USERPROFILE\.config\opencode\opencode.json"
    Merge-OpenCodeConfig $cfg "solo"
    if ($hasOpenCode) { Write-Host "  OK   OpenCode: solo local command" -ForegroundColor Green }
    else { Write-Host "  OK   OpenCode config written. Install OpenCode before use." -ForegroundColor Yellow }
}

function Register-OpenCodeShared {
    $cfg = "$env:USERPROFILE\.config\opencode\opencode.json"
    Merge-OpenCodeConfig $cfg "shared"
    if ($hasOpenCode) { Write-Host "  OK   OpenCode: shared connector" -ForegroundColor Green }
    else { Write-Host "  OK   OpenCode config written. Install OpenCode before use." -ForegroundColor Yellow }
}

switch ($Client) {
    "claude" { Register-ClaudeSolo }
    "opencode" { Register-OpenCodeSolo }
    "shared" {
        Register-ClaudeShared
        Register-OpenCodeShared
    }
}

Write-Host "[5/5] Opening extension settings..." -ForegroundColor Yellow
$chromePath = "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
$edgePath = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edgePath)) { $edgePath = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }

if (Test-Path $chromePath) { Start-Process $chromePath "chrome://extensions" }
if (Test-Path $edgePath) { Start-Process $edgePath "edge://extensions" }

Write-Host "`n  Done!" -ForegroundColor Green
Write-Host "  1. Enable Developer Mode in the extensions page." -ForegroundColor White
Write-Host "  2. Click 'Load unpacked' and select:" -ForegroundColor White
Write-Host "     $repoRoot\chrome-extension" -ForegroundColor Cyan
Write-Host "  3. Open ChatGPT, Gemini, DeepSeek, or Grok." -ForegroundColor White
Write-Host "  4. Restart the configured agent." -ForegroundColor White
Write-Host "  5. Ask your agent to check ChatLink extension status." -ForegroundColor White
Write-Host ""
