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

function Get-AtlasHealth([int]$Port) {
  try {
    return Invoke-RestMethod -Uri "http://127.0.0.1:$Port/healthz" -TimeoutSec 2
  } catch {
    return $null
  }
}

function Test-TcpPortInUse([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    $connected = $iar.AsyncWaitHandle.WaitOne(200, $false)
    if ($connected -and $client.Connected) {
      $client.EndConnect($iar)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

New-Item -ItemType Directory -Force -Path $DataDir, $LogDir, $ProfileDir | Out-Null

# Detecter si l'instance installee tourne deja ; si le port 3000 est pris par un autre serveur (ex: dev), choisir un port libre
$targetPort = $null
$needStart = $true
foreach ($candidatePort in @(3000, 3100, 3101, 3102, 3103, 3104, 3105)) {
  $health = Get-AtlasHealth -Port $candidatePort
  if ($health -and $health.ok -and $health.installed) {
    $targetPort = $candidatePort
    $needStart = $false
    break
  }
  if (-not $health -and -not (Test-TcpPortInUse -Port $candidatePort)) {
    $targetPort = $candidatePort
    break
  }
}
if (-not $targetPort) { $targetPort = 3110 }

$nodeProc = $null
if ($needStart) {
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
  $env:PORT = "$targetPort"
  $env:ATLAS_INSTALLED_APP = '1'
  $env:ATLAS_EXIT_ON_WINDOW_CLOSE = '1'

  $nodeProc = Start-Process -FilePath $nodeExe `
    -ArgumentList "`"$entry`"" `
    -WorkingDirectory $AppDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -PassThru

  $ready = $false
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 400
    $h = Get-AtlasHealth -Port $targetPort
    if ($h -and $h.ok) { $ready = $true; break }
  }

  if (-not $ready) {
    try { if ($nodeProc -and -not $nodeProc.HasExited) { Stop-Process -Id $nodeProc.Id -Force } } catch {}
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

$url = "http://127.0.0.1:$targetPort"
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
  $browserArgs = "`"--app=$url`" `"--user-data-dir=$ProfileDir`" --no-first-run --disable-background-mode --window-size=1280,820"
  $browserProc = Start-Process -FilePath $appBrowser -ArgumentList $browserArgs -PassThru

  if ($needStart -and $nodeProc -and $browserProc) {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $browserProc.WaitForExit()
    $browserRanLongEnough = $sw.Elapsed.TotalSeconds -ge 3

    # Laisser au serveur le temps de s'arreter proprement via /api/app/window-closing + WebSocket
    try { $null = $nodeProc.WaitForExit(2800) } catch {}

    if ($browserRanLongEnough -and -not $nodeProc.HasExited) {
      $stillOpen = $false
      try {
        $otherWindows = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction SilentlyContinue |
          Where-Object { $_.CommandLine -like "*$ProfileDir*" -and $_.CommandLine -notlike '*--type=*' }
        if ($otherWindows) { $stillOpen = $true }
      } catch {}
      if (-not $stillOpen) {
        try { Stop-Process -Id $nodeProc.Id -Force -ErrorAction SilentlyContinue } catch {}
      }
    }
  }
} else {
  Start-Process $url
}
