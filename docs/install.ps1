# install.ps1 — One-command installer for WireGuardExt (Windows).
#
# Detects the architecture, downloads the host from the latest GitHub release,
# installs it (the .exe is self-installing: it copies itself to
# %LOCALAPPDATA%\wireguardext\, generates the Native Messaging manifest with the
# fixed extension ID and registers it in Chrome and Edge via HKCU, without
# administrator rights) and cleans up the temporary files.
#
# Usage:
#   irm https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.ps1 | iex
#
# (Run through Invoke-Expression, the Windows ExecutionPolicy does not block this
# command even if running scripts is disabled.)
#
# Manual installation (without PowerShell): download the .zip for your system from
# https://github.com/Surjo11/wireguardext/releases/latest, extract it and
# run  .\wireguardext-host.exe install.

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"  # faster download without a progress bar

$Repo = "Surjo11/wireguardext"

# --- Detect architecture ---
if (-not [Environment]::Is64BitOperatingSystem) {
    Write-Error "32-bit Windows is not supported."
    exit 1
}
$Arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "amd64" }
$AssetPrefix = "wireguardext-host-windows-$Arch"

# --- Find the latest release via the GitHub API ---
Write-Host "Looking up the latest release of $Repo..."
$Latest = Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest"
$Url = ($Latest.assets | Where-Object { $_.name -like "$AssetPrefix*" } | Select-Object -First 1).browser_download_url

if (-not $Url) {
    Write-Error "Asset '$AssetPrefix*' was not found in the latest release. Download it manually from: https://github.com/$Repo/releases/latest"
    exit 1
}

# --- Download, extract and install ---
$TmpDir = Join-Path $env:TEMP ("wireguardext-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir | Out-Null

try {
    $ZipPath = Join-Path $TmpDir "host.zip"
    Write-Host "Downloading..."
    Invoke-WebRequest -Uri $Url -OutFile $ZipPath

    Write-Host "Extracting..."
    Expand-Archive -Path $ZipPath -DestinationPath $TmpDir -Force

    Write-Host "Installing the host..."
    & (Join-Path $TmpDir "wireguardext-host.exe") install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host ""
    Write-Host "Installation finished. Reload the extension in chrome://extensions."
} finally {
    Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}