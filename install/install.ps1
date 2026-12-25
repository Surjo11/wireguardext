# install.ps1 — development wrapper for installing the WireGuardExt host.
#
# The host binary does the installation itself ("install" subcommand, see
# host/install.go): it copies the .exe to %LOCALAPPDATA%\wireguardext\, generates
# the Native Messaging manifest with the fixed extension ID
# (ngfheojelhaaceelejicpkdfagmhkoam) and registers it in Chrome and Edge (HKCU,
# without administrator rights). This script only locates the binary (or builds
# it with Go if needed) and passes it the subcommand.
#
# Usage (PowerShell):
#   .\install.ps1                       # installs with the fixed extension ID
#   .\install.ps1 --extension-id <id>   # overrides the ID (development)
#
# End users: you do not need this script or PowerShell. Download the release
# .zip, extract it and run  .\wireguardext-host.exe install
# (or use the one-command installer:  irm https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.ps1 | iex).
#
# ---------------------------------------------------------------------------
# Not allowed to run this script? (error "cannot be loaded because running
# scripts is disabled on this system")
#
# Windows ships with a restricted ExecutionPolicy by default. Options:
#
#   A) Run it this once without changing the global policy (recommended):
#        powershell -ExecutionPolicy Bypass -File .\install.ps1
#
#   B) Skip it altogether: the .exe binary is self-installing, so PowerShell is
#      not needed. Extract the release .zip and run:
#        .\wireguardext-host.exe install
# ---------------------------------------------------------------------------

param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Rest
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$ProjectDir = Split-Path -Parent $ScriptDir

# --- Locate the host binary ---
# Search order: next to this script (release package), in host\ (development
# tree) and, as a last resort, build it with Go.
$HostBin = $null
foreach ($cand in @(
        (Join-Path $ScriptDir "wireguardext-host.exe"),
        (Join-Path $ProjectDir "host\wireguardext-host.exe"),
        (Join-Path $ScriptDir "wireguardext-host"),
        (Join-Path $ProjectDir "host\wireguardext-host"))) {
    if (Test-Path $cand) { $HostBin = $cand; break }
}

if (-not $HostBin) {
    if (Get-Command go -ErrorAction SilentlyContinue) {
        Write-Host "Building the host with Go..." -ForegroundColor Yellow
        $out = Join-Path $ProjectDir "host\wireguardext-host.exe"
        Push-Location (Join-Path $ProjectDir "host")
        go build -o $out .
        Pop-Location
        $HostBin = $out
    } else {
        Write-Error "Neither the host binary nor Go to build it was found. Download the release package: https://github.com/Surjo11/wireguardext/releases/latest"
        exit 1
    }
}

& $HostBin install @Rest
exit $LASTEXITCODE