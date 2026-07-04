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
npm install 2>&1 | Out-Null
npm run build 2>&1 | Out-Null
Pop-Location
Write-Host "  OK   MCP Server built" -ForegroundColor Green

Write-Host "[4/5] Configuring MCP clients..." -ForegroundColor Yellow
$serverPath = "$repoRoot\mcp-server\dist\index.js"
$connectorPath = "$repoRoot\mcp-server\dist\cli.js"

function Merge-McpConfig {
    param($ConfigPath, $McpEntry)
    $dir = Split-Path -Parent $ConfigPath
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
    $cfg = @{}
    if (Test-Path $ConfigPath) {
        try {
            $raw = Get-Content $ConfigPath -Raw
            $stripped = $raw -replace '//.*$', '' -replace '/\*[\s\S]*?\*/', ''
            $cfg = $stripped | ConvertFrom-Json -ErrorAction SilentlyContinue
            if (-not $cfg) { $cfg = @{} }
        } catch { $cfg = @{} }
    }
    $mcpServers = @{}
    if ($cfg.mcpServers) {
        $cfg.mcpServers.PSObject.Properties | ForEach-Object { $mcpServers[$_.Name] = $_.Value }
    }
    $mcpServers["chatlink"] = $McpEntry
    $cfg | Add-Member -NotePropertyName "mcpServers" -NotePropertyValue $mcpServers -Force
    $cfg | ConvertTo-Json -Depth 5 | Set-Content $ConfigPath -Encoding UTF8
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
    if (-not $hasOpenCode) { return }
    $cfg = "$env:USERPROFILE\.config\opencode\opencode.json"
    $entry = @{ type = "local"; command = "node"; args = @($serverPath) }
    Merge-McpConfig $cfg $entry
    Write-Host "  OK   OpenCode: solo local command" -ForegroundColor Green
}

function Register-OpenCodeShared {
    if (-not $hasOpenCode) { return }
    $cfg = "$env:USERPROFILE\.config\opencode\opencode.json"
    $entry = @{ type = "local"; command = "node"; args = @($connectorPath, "connect") }
    Merge-McpConfig $cfg $entry
    Write-Host "  OK   OpenCode: shared connector" -ForegroundColor Green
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
