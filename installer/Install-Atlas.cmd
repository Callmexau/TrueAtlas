@echo off
title Installation de A.T.L.A.S.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Atlas.ps1"
if errorlevel 1 (
  echo.
  echo L'installation a rencontre une erreur.
  pause
)

