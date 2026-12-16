$ErrorActionPreference = 'Stop'

$InstallRoot = Join-Path $env:LOCALAPPDATA 'Atlas'
$AppDir      = Join-Path $InstallRoot 'app'
$DataDir     = Join-Path $InstallRoot 'data'
$LogDir      = Join-Path $InstallRoot 'logs'
$ProfileDir  = Join-Path $InstallRoot 'browser-profile'
$NodeDir     = Join-Path $InstallRoot 'runtime\node'
$BundledNode = Join-Path $NodeDir 'node.exe'

$env:ATLAS_DATA_DIR = $DataDir
$env:ATLAS_ENV_PATH = Join-Path $InstallRoot '.env'

function Find-NodeExe {
  if (Test-Path $BundledNode) { return $BundledNode }
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

function Test-AtlasReady {
  try {
    $res = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/healthz' -TimeoutSec 2
    return [bool]($res -and $res.ok)
  } catch {
    return $false
  }
}

New-Item -ItemType Directory -Force -Path $DataDir, $LogDir, $ProfileDir | Out-Null

if (-not (Test-AtlasReady)) {
  $nodeExe = Find-NodeExe
  if (-not $nodeExe) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show(
      "Le moteur Node.js d'Atlas est introuvable. Relancez l'installateur Atlas.",
      "Atlas",
      "OK",
      "Error"
    ) | Out-Null
    exit 1
  }

  $entry = Join-Path $AppDir 'server\index.js'
  $stdoutLog = Join-Path $LogDir 'server.log'
  $stderrLog = Join-Path $LogDir 'server.err.log'
  $nodeBinDir = Split-Path $nodeExe -Parent
  $env:PATH = "$nodeBinDir;$env:PATH"

  Start-Process -FilePath $nodeExe `
    -ArgumentList "`"$entry`"" `
    -WorkingDirectory $AppDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog

  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 400
    if (Test-AtlasReady) { break }
  }

  if (-not (Test-AtlasReady)) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show(
      "Le serveur Atlas n'a pas repondu a temps.`nConsultez le journal : $stderrLog",
      "Atlas",
      "OK",
      "Warning"
    ) | Out-Null
    exit 1
  }
}

$url = 'http://127.0.0.1:3000'
$edgeCandidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$chromeCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)

$appBrowser = $null
foreach ($c in ($edgeCandidates + $chromeCandidates)) {
  if ($c -and (Test-Path $c)) { $appBrowser = $c; break }
}

if ($appBrowser) {
  $browserArgs = "`"--app=$url`" `"--user-data-dir=$ProfileDir`" --no-first-run --window-size=1280,820"
  Start-Process -FilePath $appBrowser -ArgumentList $browserArgs
} else {
  Start-Process $url
}

