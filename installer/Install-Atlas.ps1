param(
  [switch]$AcceptTerms,
  [switch]$SkipOptional
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {

$InstallRoot = Join-Path $env:LOCALAPPDATA 'Atlas'
$AppDir      = Join-Path $InstallRoot 'app'
$DataDir     = Join-Path $InstallRoot 'data'
$RuntimeDir  = Join-Path $InstallRoot 'runtime'
$NodeDir     = Join-Path $RuntimeDir 'node'
$InstallerDir = Join-Path $AppDir 'installer'
$SourceRoot  = Split-Path $PSScriptRoot -Parent
$NodeVersion = 'v24.15.0'
$NodeZipUrl  = "https://nodejs.org/dist/$NodeVersion/node-$NodeVersion-win-x64.zip"

Write-Host ''
Write-Host '  ====================================================' -ForegroundColor Yellow
Write-Host '   Installation de A.T.L.A.S. (MVP Test Windows)' -ForegroundColor Yellow
Write-Host '  ====================================================' -ForegroundColor Yellow
Write-Host ''

$LicenseFile = Join-Path $SourceRoot 'legal\LICENSE-MVP-INSTALLER.txt'
if (-not $AcceptTerms) {
  Write-Host '--- AVERTISSEMENT LEGAL, CGU ET CONFIDENTIALITE (MVP v1.0-mvp) ---' -ForegroundColor Cyan
  if (Test-Path $LicenseFile) {
    Get-Content -Path $LicenseFile -Encoding UTF8 | ForEach-Object { Write-Host "  $_" }
  } else {
    Write-Host '  En installant A.T.L.A.S., vous acceptez les Mentions legales, les CGU (version test en l''etat), la Politique de confidentialite et la Charte Testeur.'
  }
  Write-Host ''
  $legalReply = Read-Host "Acceptez-vous ces conditions (Mentions legales, CGU, Confidentialite) pour installer Atlas ? [o/N]"
  if ($legalReply -notmatch '^(o|oui|y|yes)$') {
    Write-Host 'Installation annulee : acceptation des conditions requise.' -ForegroundColor Red
    exit 1
  }
}

# 1. Arreter une eventuelle instance existante
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*$AppDir*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 2. Verifier ou installer Node.js portable (sans droits administrateur requis)
$nodeExe = Join-Path $NodeDir 'node.exe'
$needPortableNode = -not (Test-Path $nodeExe)
if ($needPortableNode) {
  $sysNode = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($sysNode) {
    $ver = (& $sysNode.Source -v).Trim().TrimStart('v')
    $major = [int]($ver.Split('.')[0])
    if ($major -ge 22) {
      Write-Host "[1/5] Node.js v$ver detecte sur la machine." -ForegroundColor Green
      $nodeExe = $sysNode.Source
      $needPortableNode = $false
    }
  }
}

if ($needPortableNode) {
  Write-Host "[1/5] Telechargement automatique de Node.js $NodeVersion..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
  $nodeZip = Join-Path $env:TEMP "atlas-node-$NodeVersion.zip"
  $nodeTmp = Join-Path $env:TEMP ("atlas-node-extract-" + [guid]::NewGuid().ToString('N'))
  Invoke-WebRequest -Uri $NodeZipUrl -OutFile $nodeZip -UseBasicParsing
  Expand-Archive -Path $nodeZip -DestinationPath $nodeTmp -Force
  if (Test-Path $NodeDir) { Remove-Item $NodeDir -Recurse -Force }
  $extracted = Get-ChildItem -Path $nodeTmp -Directory | Select-Object -First 1
  Move-Item -Path $extracted.FullName -Destination $NodeDir
  Remove-Item $nodeZip, $nodeTmp -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host "[1/5] Node.js $NodeVersion installe dans $NodeDir." -ForegroundColor Green
}

$nodeBinDir = Split-Path $nodeExe -Parent
$npmCmd = Join-Path $nodeBinDir 'npm.cmd'
$env:PATH = "$nodeBinDir;$env:PATH"

# 3. Copier les fichiers propres d'Atlas (en preservant data/ et .env existants)
# Attention : lorsque l'installateur Inno Setup lance ce script depuis {app},
# $SourceRoot et $AppDir pointent vers le meme dossier — ne surtout pas supprimer $dst !
New-Item -ItemType Directory -Force -Path $InstallRoot, $AppDir, $DataDir | Out-Null
$normalizedSource = [System.IO.Path]::GetFullPath($SourceRoot).TrimEnd('\', '/')
$normalizedApp    = [System.IO.Path]::GetFullPath($AppDir).TrimEnd('\', '/')
$sameLocation     = [string]::Equals($normalizedSource, $normalizedApp, [System.StringComparison]::OrdinalIgnoreCase)

if ($sameLocation) {
  Write-Host "[2/5] Fichiers d'Atlas deja deployes dans $AppDir." -ForegroundColor Green
} else {
  Write-Host "[2/5] Copie des fichiers d'Atlas vers $AppDir..." -ForegroundColor Cyan
  $copyItems = @('public', 'server', 'installer', 'legal', 'package.json', 'package-lock.json', 'README.md')
  foreach ($item in $copyItems) {
    $src = Join-Path $SourceRoot $item
    $dst = Join-Path $AppDir $item
    if (Test-Path $src) {
      if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
      Copy-Item -Path $src -Destination $dst -Recurse -Force
    }
  }
}

$legalMarker = @{
  accepted = $true
  version = '1.0-mvp'
  source = 'installer'
  acceptedAt = (Get-Date).ToUniversalTime().ToString('o')
} | ConvertTo-Json
[System.IO.File]::WriteAllText((Join-Path $DataDir 'installer-legal.json'), $legalMarker, [System.Text.UTF8Encoding]::new($false))

# 4. Telechargement et installation automatique des bibliotheques npm
Write-Host '[3/5] Telechargement et installation des packages npm...' -ForegroundColor Cyan
Push-Location $AppDir
try {
  if (Test-Path (Join-Path $AppDir 'package-lock.json')) {
    & $npmCmd ci --omit=dev --no-audit --no-fund
  } else {
    & $npmCmd install --omit=dev --no-audit --no-fund
  }
  if ($LASTEXITCODE -ne 0) {
    throw "L'installation des dependances npm a echoue."
  }
} finally {
  Pop-Location
}
Write-Host '[3/5] Bibliotheques installees avec succes.' -ForegroundColor Green

# 5. Composants optionnels (installables maintenant ou plus tard depuis Parametres)
Write-Host ''
Write-Host '[4/5] Composants hors-ligne optionnels :' -ForegroundColor Cyan
Write-Host '  Vous pouvez les installer maintenant ou les ignorer et les installer plus tard en 1 clic dans Atlas (Parametres -> Composants optionnels).'
$installOptional = if ($SkipOptional) { 'n' } else { Read-Host 'Installer Ollama (qwen2.5-coder:3b) maintenant ? [o/N]' }
if ($installOptional -match '^(o|oui|y|yes)$') {
  try {
    Write-Host '  Installation d''Ollama en cours...' -ForegroundColor Cyan
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
      & winget install -e --id Ollama.Ollama --silent --accept-package-agreements --accept-source-agreements
    } else {
      $ollamaExeSetup = Join-Path $env:TEMP 'Atlas-OllamaSetup.exe'
      Invoke-WebRequest -Uri 'https://ollama.com/download/OllamaSetup.exe' -OutFile $ollamaExeSetup -UseBasicParsing
      Start-Process -FilePath $ollamaExeSetup -ArgumentList '/VERYSILENT','/NORESTART' -Wait
      Remove-Item $ollamaExeSetup -Force -ErrorAction SilentlyContinue
    }
    $ollamaCmd = Get-Command ollama -ErrorAction SilentlyContinue
    $ollamaExe = if ($ollamaCmd) { $ollamaCmd.Source } else { $null }
    if (-not $ollamaExe -and (Test-Path "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe")) {
      $ollamaExe = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
    }
    if ($ollamaExe) {
      Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden
      Start-Sleep -Seconds 3
      & $ollamaExe pull qwen2.5-coder:3b
    }
  } catch {
    Write-Warning "Ollama n'a pas pu etre installe maintenant ($($_.Exception.Message)). Vous pourrez le relancer dans Atlas -> Parametres."
  }
} else {
  Write-Host '  -> Ignore (installable plus tard dans Atlas -> Parametres).' -ForegroundColor DarkGray
}

# 6. Raccourcis Bureau / Menu Demarrer et entree Windows
Write-Host '[5/5] Creation des raccourcis et finalisation...' -ForegroundColor Cyan
$wsh = New-Object -ComObject WScript.Shell
$desktopDir = [Environment]::GetFolderPath('Desktop')
if ([string]::IsNullOrWhiteSpace($desktopDir)) { $desktopDir = Join-Path $env:USERPROFILE 'Desktop' }
$programsDir = [Environment]::GetFolderPath('Programs')
if ([string]::IsNullOrWhiteSpace($programsDir)) { $programsDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs' }
$startMenuDir = Join-Path $programsDir 'Atlas'
New-Item -ItemType Directory -Force -Path $desktopDir, $startMenuDir | Out-Null

$launcherVbs = Join-Path $InstallerDir 'Atlas.vbs'
$iconPath = Join-Path $InstallerDir 'atlas.ico'
$stopScript = Join-Path $InstallerDir 'Stop-Atlas.ps1'
$updateScript = Join-Path $InstallerDir 'Update-Atlas.ps1'
$uninstallScript = Join-Path $InstallerDir 'Uninstall-Atlas.ps1'

function New-AtlasShortcut($path, $target, $args, $desc, $icon = '') {
  $sc = $wsh.CreateShortcut($path)
  $sc.TargetPath = $target
  if ($args) { $sc.Arguments = $args }
  if ($icon -and (Test-Path $icon)) { $sc.IconLocation = "$icon,0" }
  $sc.WorkingDirectory = $AppDir
  $sc.Description = $desc
  $sc.Save()
}

New-AtlasShortcut (Join-Path $desktopDir 'Atlas.lnk') 'wscript.exe' "`"$launcherVbs`"" 'Lancer Atlas' $iconPath
New-AtlasShortcut (Join-Path $startMenuDir 'Atlas.lnk') 'wscript.exe' "`"$launcherVbs`"" 'Lancer Atlas' $iconPath
New-AtlasShortcut (Join-Path $startMenuDir 'Arreter Atlas.lnk') 'powershell.exe' "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$stopScript`"" 'Arreter le serveur Atlas' $iconPath
New-AtlasShortcut (Join-Path $startMenuDir 'Mettre a jour Atlas.lnk') 'powershell.exe' "-NoProfile -ExecutionPolicy Bypass -File `"$updateScript`"" 'Mettre a jour Atlas' $iconPath
New-AtlasShortcut (Join-Path $startMenuDir 'Desinstaller Atlas.lnk') 'powershell.exe' "-NoProfile -ExecutionPolicy Bypass -File `"$uninstallScript`"" 'Desinstaller Atlas' $iconPath

$regPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AtlasAssistant'
New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -Path $regPath -Name 'DisplayName' -Value 'Atlas — Assistant Stratégique'
Set-ItemProperty -Path $regPath -Name 'DisplayVersion' -Value '1.0.5-mvp'
Set-ItemProperty -Path $regPath -Name 'Publisher' -Value 'Exaucé Jackson L.'
if (Test-Path $iconPath) { Set-ItemProperty -Path $regPath -Name 'DisplayIcon' -Value "$iconPath,0" }
Set-ItemProperty -Path $regPath -Name 'InstallLocation' -Value $InstallRoot
Set-ItemProperty -Path $regPath -Name 'UninstallString' -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$uninstallScript`""

Write-Host ''
Write-Host "  Atlas est installe ! Raccourci cree sur votre Bureau : $desktopDir\Atlas.lnk" -ForegroundColor Green
Write-Host '  Ouverture de la configuration initiale...' -ForegroundColor Green
Start-Process 'wscript.exe' -ArgumentList "`"$launcherVbs`"" -WorkingDirectory $AppDir
} catch {
  Write-Host ''
  Write-Host "  [ERREUR D'INSTALLATION] $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  Verifiez votre connexion Internet (requise pour Node.js / packages npm) puis relancez Atlas-Setup.exe.' -ForegroundColor Yellow
  if (-not $SkipOptional) {
    try { Read-Host '  Appuyez sur Entree pour fermer cette fenetre' } catch { }
  }
  exit 1
}
