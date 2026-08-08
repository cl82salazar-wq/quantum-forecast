#Requires -Version 5.1
<#
.SYNOPSIS
  One-time setup for Quantum Forecast on Windows (PowerShell).

.DESCRIPTION
  - Checks Node.js 20+
  - Clones the repo if missing
  - Runs npm install
  - Allows scripts for the current user if needed

.EXAMPLE
  # From anywhere:
  irm https://raw.githubusercontent.com/cl82salazar-wq/quantum-forecast/main/scripts/windows/Setup-QuantumForecast.ps1 | iex

  # Or after clone:
  cd $env:USERPROFILE\Downloads\quantum-forecast
  powershell -ExecutionPolicy Bypass -File .\scripts\windows\Setup-QuantumForecast.ps1
#>

$ErrorActionPreference = "Stop"
$RepoUrl = "https://github.com/cl82salazar-wq/quantum-forecast.git"
$RepoName = "quantum-forecast"
$TargetRoot = Join-Path $env:USERPROFILE "Downloads"
$ProjectDir = Join-Path $TargetRoot $RepoName

Write-Host ""
Write-Host "=== Quantum Forecast · Windows setup ===" -ForegroundColor Cyan
Write-Host ""

function Test-Command($Name) {
  return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

# Execution policy for npm scripts (CurrentUser only)
try {
  $pol = Get-ExecutionPolicy -Scope CurrentUser
  if ($pol -eq "Restricted" -or $pol -eq "AllSigned") {
    Write-Host "Setting ExecutionPolicy RemoteSigned for CurrentUser..." -ForegroundColor Yellow
    Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser -Force
  }
} catch {
  Write-Host "Could not change ExecutionPolicy (ok if already fine): $_" -ForegroundColor Yellow
}

# Node
if (-not (Test-Command "node")) {
  Write-Host "Node.js is not installed." -ForegroundColor Red
  Write-Host "1) Open https://nodejs.org  (LTS)" -ForegroundColor Yellow
  Write-Host "2) Install it, CLOSE this PowerShell window, open a NEW one, run this script again." -ForegroundColor Yellow
  exit 1
}
$nodeVer = node -v
Write-Host "Node: $nodeVer" -ForegroundColor Green

# Git
if (-not (Test-Command "git")) {
  Write-Host "Git is not installed." -ForegroundColor Red
  Write-Host "1) Open https://git-scm.com/download/win" -ForegroundColor Yellow
  Write-Host "2) Install with defaults, CLOSE PowerShell, open a NEW one, run this script again." -ForegroundColor Yellow
  exit 1
}
Write-Host "Git: $(git --version)" -ForegroundColor Green

# Clone or update
if (-not (Test-Path $ProjectDir)) {
  if (-not (Test-Path $TargetRoot)) {
    New-Item -ItemType Directory -Path $TargetRoot | Out-Null
  }
  Write-Host "Cloning into $ProjectDir ..." -ForegroundColor Cyan
  Set-Location $TargetRoot
  git clone $RepoUrl
} else {
  Write-Host "Project already exists at $ProjectDir" -ForegroundColor Green
  Set-Location $ProjectDir
  Write-Host "Pulling latest..." -ForegroundColor Cyan
  git pull --ff-only 2>$null
}

Set-Location $ProjectDir
Write-Host "Installing npm packages (this can take a few minutes)..." -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) {
  Write-Host "npm install failed." -ForegroundColor Red
  exit 1
}

Write-Host ""
Write-Host "Setup complete." -ForegroundColor Green
Write-Host "Next: start the app with:" -ForegroundColor Cyan
Write-Host "  cd $ProjectDir" -ForegroundColor White
Write-Host "  powershell -ExecutionPolicy Bypass -File .\scripts\windows\Start-QuantumForecast.ps1" -ForegroundColor White
Write-Host ""
