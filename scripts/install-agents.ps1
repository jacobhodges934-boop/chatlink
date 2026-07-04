#!/usr/bin/env pwsh
# Optional helper to install Claude Code and/or OpenCode.
# Usage: .\scripts\install-agents.ps1 [-Agent claude|opencode|both]

param([ValidateSet("claude", "opencode", "both")][string]$Agent = "both")

$ErrorActionPreference = "Stop"

Write-Host "`n  ChatLink Agent Installer  (agent: $Agent)" -ForegroundColor Cyan
Write-Host "  =========================================`n" -ForegroundColor Cyan

function Require-Command {
    param($Name, $InstallHint)
    if ((Get-Command $Name -ErrorAction SilentlyContinue) -eq $null) {
        Write-Host "  FAIL  $Name not found. $InstallHint" -ForegroundColor Red
        exit 1
    }
}

Require-Command "node" "Install Node.js first: https://nodejs.org/"
Require-Command "npm" "Install Node.js with npm first: https://nodejs.org/"

$nodeMajor = [int](node -e "console.log(process.versions.node.split('.')[0])" 2>$null)
if ($nodeMajor -lt 18) {
    Write-Host "  FAIL  Node.js v$nodeMajor too old. Need v18+." -ForegroundColor Red
    exit 1
}

Write-Host "  OK   Node.js $(node -v)" -ForegroundColor Green
Write-Host "  OK   npm $(npm -v)" -ForegroundColor Green

function Install-ClaudeCode {
    Write-Host "`n[Claude Code]" -ForegroundColor Yellow
    if ($nodeMajor -lt 22) {
        Write-Host "  WARN Current Claude Code npm releases may recommend Node.js 22+. If install fails, upgrade Node.js and retry." -ForegroundColor Yellow
    }
    if ((Get-Command claude -ErrorAction SilentlyContinue) -ne $null) {
        Write-Host "  OK   already installed: $(claude --version 2>$null)" -ForegroundColor Green
        return
    }

    Write-Host "  Installing @anthropic-ai/claude-code globally..." -ForegroundColor White
    npm install -g "@anthropic-ai/claude-code@latest"

    if ((Get-Command claude -ErrorAction SilentlyContinue) -eq $null) {
        Write-Host "  WARN Installed package, but 'claude' is not on PATH yet. Restart your terminal and check again." -ForegroundColor Yellow
        return
    }
    Write-Host "  OK   installed: $(claude --version 2>$null)" -ForegroundColor Green
}

function Install-OpenCode {
    Write-Host "`n[OpenCode]" -ForegroundColor Yellow
    if ((Get-Command opencode -ErrorAction SilentlyContinue) -ne $null) {
        Write-Host "  OK   already installed: $(opencode --version 2>$null)" -ForegroundColor Green
        return
    }

    Write-Host "  Installing opencode-ai globally..." -ForegroundColor White
    npm install -g "opencode-ai@latest"

    if ((Get-Command opencode -ErrorAction SilentlyContinue) -eq $null) {
        Write-Host "  WARN Installed package, but 'opencode' is not on PATH yet. Restart your terminal and check again." -ForegroundColor Yellow
        return
    }
    Write-Host "  OK   installed: $(opencode --version 2>$null)" -ForegroundColor Green
}

switch ($Agent) {
    "claude" { Install-ClaudeCode }
    "opencode" { Install-OpenCode }
    "both" {
        Install-ClaudeCode
        Install-OpenCode
    }
}

Write-Host "`n  Done." -ForegroundColor Green
Write-Host "  This helper only installs agent CLIs. It does not configure API keys, browser login, or model routing." -ForegroundColor White
Write-Host "  Next, run ChatLink setup from the repo root, for example:" -ForegroundColor White
Write-Host "     .\scripts\install.ps1 -Client claude" -ForegroundColor Cyan
Write-Host "     .\scripts\install.ps1 -Client opencode" -ForegroundColor Cyan
Write-Host "     .\scripts\install.ps1 -Client shared" -ForegroundColor Cyan
Write-Host ""
