#Requires -Version 5.1
<#
.SYNOPSIS
  Start Quantum Forecast locally on Windows.

.DESCRIPTION
  Runs the Vite dev server on http://localhost:8080
  Open that URL in your browser (Chrome/Edge).

.EXAMPLE
  cd $env:USERPROFILE\Downloads\quantum-forecast
  powershell -ExecutionPolicy Bypass -File .\scripts\windows\Start-QuantumForecast.ps1
#>

$ErrorActionPreference = "Stop"

# Resolve project root (two levels up from scripts/windows)
$ProjectDir = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $ProjectDir

if (-not (Test-Path (Join-Path $ProjectDir "package.json"))) {
  Write-Host "package.json not found. Run Setup-QuantumForecast.ps1 first." -ForegroundColor Red
  exit 1
}

if (-not (Test-Path (Join-Path $ProjectDir "node_modules"))) {
  Write-Host "node_modules missing — running npm install..." -ForegroundColor Yellow
  npm install
}

Write-Host ""
Write-Host "=== Quantum Forecast ===" -ForegroundColor Cyan
Write-Host "Starting at http://localhost:8080" -ForegroundColor Green
Write-Host "Leave this window OPEN while you use the app." -ForegroundColor Yellow
Write-Host "Press Ctrl+C to stop." -ForegroundColor Yellow
Write-Host ""

# Open browser after short delay in background job
Start-Job -ScriptBlock {
  Start-Sleep -Seconds 4
  Start-Process "http://localhost:8080"
} | Out-Null

npm run dev
