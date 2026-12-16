$ErrorActionPreference = 'SilentlyContinue'

$InstallRoot = Join-Path $env:LOCALAPPDATA 'Atlas'
$desktopDir = [Environment]::GetFolderPath('Desktop')
if ([string]::IsNullOrWhiteSpace($desktopDir)) { $desktopDir = Join-Path $env:USERPROFILE 'Desktop' }
$programsDir = [Environment]::GetFolderPath('Programs')
if ([string]::IsNullOrWhiteSpace($programsDir)) { $programsDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs' }
$DesktopLink = Join-Path $desktopDir 'Atlas.lnk'
$StartMenuDir = Join-Path $programsDir 'Atlas'

Write-Host 'Arret d''Atlas...' -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'Stop-Atlas.ps1')

if (Test-Path $DesktopLink) { Remove-Item $DesktopLink -Force }
if (Test-Path $StartMenuDir) { Remove-Item $StartMenuDir -Recurse -Force }
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AtlasAssistant' -Force

$removeData = Read-Host 'Supprimer aussi vos donnees locales (memoire, taches, cles) ? [o/N]'
if ($removeData -match '^(o|oui|y|yes)$') {
  if (Test-Path $InstallRoot) { Remove-Item $InstallRoot -Recurse -Force }
} else {
  foreach ($sub in @('app', 'runtime', 'logs', 'browser-profile')) {
    $p = Join-Path $InstallRoot $sub
    if (Test-Path $p) { Remove-Item $p -Recurse -Force }
  }
}

Write-Host 'Atlas a ete desinstalle.' -ForegroundColor Green
Start-Sleep -Seconds 2

