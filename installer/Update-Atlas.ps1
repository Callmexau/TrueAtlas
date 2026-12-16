$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$InstallRoot = Join-Path $env:LOCALAPPDATA 'Atlas'
$AppDir      = Join-Path $InstallRoot 'app'
$NodeDir     = Join-Path $InstallRoot 'runtime\node'
$RepoZipUrl  = 'https://github.com/Callmexau/TrueAtlas/archive/refs/heads/main.zip'

Write-Host '[Atlas] Telechargement de la derniere version...' -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'Stop-Atlas.ps1')

$tmpZip = Join-Path $env:TEMP 'atlas-update.zip'
$tmpDir = Join-Path $env:TEMP ('atlas-update-' + [guid]::NewGuid().ToString('N'))
Invoke-WebRequest -Uri $RepoZipUrl -OutFile $tmpZip -UseBasicParsing
Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
$repoFolder = Get-ChildItem -Path $tmpDir -Directory | Select-Object -First 1

foreach ($item in @('public', 'server', 'installer', 'legal', 'package.json', 'package-lock.json', 'README.md')) {
  $src = Join-Path $repoFolder.FullName $item
  $dst = Join-Path $AppDir $item
  if (Test-Path $src) {
    if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
    Copy-Item -Path $src -Destination $dst -Recurse -Force
  }
}

Remove-Item $tmpZip, $tmpDir -Recurse -Force -ErrorAction SilentlyContinue

$nodeExe = if (Test-Path (Join-Path $NodeDir 'node.exe')) { Join-Path $NodeDir 'node.exe' } else { (Get-Command node.exe).Source }
$npmCmd = Join-Path (Split-Path $nodeExe -Parent) 'npm.cmd'
$env:PATH = "$(Split-Path $nodeExe -Parent);$env:PATH"

Push-Location $AppDir
try {
  & $npmCmd ci --omit=dev --no-audit --no-fund
} finally {
  Pop-Location
}

Write-Host '[Atlas] Mise a jour terminee. Redemarrage...' -ForegroundColor Green
Start-Process 'wscript.exe' -ArgumentList "`"$(Join-Path $AppDir 'installer\Atlas.vbs')`""

