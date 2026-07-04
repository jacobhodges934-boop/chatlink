# ChatLink Setup - simple default for Claude Code
# Usage: .\scripts\setup.ps1

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

Write-Host "`n  ChatLink Setup`n" -ForegroundColor Cyan

Write-Host "[1/3] Building MCP Server..." -ForegroundColor Yellow
Push-Location "$repoRoot\mcp-server"
npm install 2>&1 | Out-Null
npm run build 2>&1 | Out-Null
Pop-Location

$serverPath = "$repoRoot\mcp-server\dist\index.js"

Write-Host "[2/3] Registering Claude Code solo mode..." -ForegroundColor Yellow
try {
    claude mcp remove chatlink 2>$null | Out-Null
    claude mcp add chatlink -- node "$serverPath" 2>&1 | Out-Null
    Write-Host "  OK   Claude Code: stdio -> $serverPath" -ForegroundColor Green
} catch {
    Write-Host "  SKIP Claude Code not found." -ForegroundColor Yellow
    Write-Host "       To install agents first, run: .\scripts\install-agents.ps1 -Agent both" -ForegroundColor Yellow
    Write-Host "       For OpenCode only, run: .\scripts\install.ps1 -Client opencode" -ForegroundColor Yellow
}

Write-Host "[3/3] Opening extension settings..." -ForegroundColor Yellow
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { $edge = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }
$chrome = "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
foreach ($browser in @($chrome, $edge)) {
    if (Test-Path $browser) {
        $url = if ($browser -like "*chrome*") { "chrome://extensions" } else { "edge://extensions" }
        Start-Process $browser $url
    }
}

Write-Host "`n  Done. Now:" -ForegroundColor Green
Write-Host "  1. Enable Developer Mode, then Load unpacked:" -ForegroundColor White
Write-Host "     $repoRoot\chrome-extension" -ForegroundColor Cyan
Write-Host "  2. Open ChatGPT, Gemini, DeepSeek, or Grok." -ForegroundColor White
Write-Host "  3. Restart Claude Code." -ForegroundColor White
Write-Host "  4. To use Claude Code + OpenCode together, run:" -ForegroundColor White
Write-Host "     .\scripts\install.ps1 -Client shared" -ForegroundColor Cyan
Write-Host ""
