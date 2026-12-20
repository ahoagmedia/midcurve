# Midcurve — developer install for Windows (run in PowerShell; no admin rights needed).
# Enables unsigned CEP extensions (PlayerDebugMode) and copies the extension into the user CEP folder.
param([switch]$Link)
$ErrorActionPreference = 'Stop'
$src = Join-Path (Split-Path -Parent $PSScriptRoot) 'extension'
$dest = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.ahoagmedia.midcurve'

foreach ($v in 9..13) {
  $key = "HKCU:\Software\Adobe\CSXS.$v"
  if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
  Set-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '1' -Type String
}

New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
if ($Link) { New-Item -ItemType Junction -Path $dest -Target $src | Out-Null } else { Copy-Item -Recurse $src $dest }

Write-Host "Installed to: $dest"
Write-Host "Restart After Effects, then open Window > Extensions > Midcurve Graph Editor."
