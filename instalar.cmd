@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
if errorlevel 1 (
  echo.
  echo La instalacion no termino. Lee el mensaje de arriba, corrigelo y vuelve a hacer doble clic en instalar.cmd.
) else (
  echo.
  echo Para abrir Nube haz doble clic en iniciar.cmd.
)
pause
