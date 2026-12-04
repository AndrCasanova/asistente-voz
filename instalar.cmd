@echo off
cd /d "%~dp0"

rem Doble clic dentro del ZIP: Windows saca solo este archivo a una carpeta temporal.
echo "%~dp0" | find /i "\AppData\Local\Temp\" >nul
if not errorlevel 1 (
  echo Estas abriendo instalar.cmd desde dentro del ZIP.
  echo Primero descomprimelo: clic derecho en el ZIP, "Extraer todo", y luego haz doble clic en instalar.cmd dentro de la carpeta extraida.
  pause
  exit /b 1
)

if not exist "%~dp0instalar.ps1" (
  echo No encuentro instalar.ps1 en esta carpeta.
  echo Si descomprimiste todo el ZIP, es probable que el antivirus lo haya bloqueado o puesto en cuarentena.
  echo Revisa Seguridad de Windows, Proteccion antivirus y contra amenazas, Historial de proteccion.
  echo Si aparece instalar.ps1, elige Restaurar o Permitir y vuelve a hacer doble clic en instalar.cmd.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
if errorlevel 1 (
  echo.
  if not exist "%~dp0instalar.ps1" (
    echo instalar.ps1 desaparecio mientras se abria: casi seguro el antivirus lo bloqueo.
    echo Revisa Seguridad de Windows, Proteccion antivirus y contra amenazas, Historial de proteccion.
    echo Si aparece instalar.ps1, elige Restaurar o Permitir y vuelve a hacer doble clic en instalar.cmd.
  ) else (
    echo La instalacion no termino. Lee el mensaje de arriba, corrigelo y vuelve a hacer doble clic en instalar.cmd.
  )
) else (
  echo.
  echo Para abrir Nube haz doble clic en iniciar.cmd.
)
pause
