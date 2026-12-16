$ErrorActionPreference = 'SilentlyContinue'
$InstallRoot = Join-Path $env:LOCALAPPDATA 'Atlas'
$AppDir = Join-Path $InstallRoot 'app'

Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$AppDir*" -or $_.CommandLine -like '*server\index.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

