# Instalación de Nube en Windows 11 (x64). Compatible con PowerShell 5.1.
# Ejecútalo desde la carpeta de Nube:
#   powershell -ExecutionPolicy Bypass -File .\instalar.ps1
# Se detiene en el primer error.

$ErrorActionPreference = 'Stop'
# Sin barra de progreso, Invoke-WebRequest descarga mucho más rápido en 5.1.
$ProgressPreference = 'SilentlyContinue'
# PowerShell 5.1 no usa TLS 1.2 por defecto y GitHub lo exige.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Set-Location -LiteralPath $PSScriptRoot

$urlDeWhisper = 'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip'
$modeloDeVoz = 'modelos\ggml-small.bin'
$urlDelModeloDeVoz = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin'
# Huella publicada por whisper.cpp para ggml-small.bin.
$huellaDelModeloDeVoz = '55356645c2b361a969dfd0ef2c5a50d530afd8d5'
$modeloDeHablante = 'modelos\wespeaker_en_voxceleb_resnet34_LM.onnx'
$urlDelModeloDeHablante = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx'
$carpetaDeWhisper = 'herramientas\whisper'

# Los programas externos no hacen fallar al script por sí solos: se revisa su código de salida.
function Comprobar-Salida($que) {
  if ($LASTEXITCODE -ne 0) { throw "$que falló (código $LASTEXITCODE)." }
}

# Descarga a un archivo parcial y lo renombra al terminar, para no dejar
# archivos a medias si se corta la conexión.
function Descargar($url, $destino) {
  Invoke-WebRequest -Uri $url -OutFile "$destino.parcial" -UseBasicParsing
  Move-Item -LiteralPath "$destino.parcial" -Destination $destino -Force
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Falta Node.js. Instálalo con: winget install OpenJS.NodeJS.LTS, cierra esta ventana, abre otra y vuelve a ejecutar este script.'
}
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
  throw 'Falta Ollama. Instálalo con: winget install Ollama.Ollama, cierra esta ventana, abre otra y vuelve a ejecutar este script.'
}

New-Item -ItemType Directory -Force -Path 'modelos', 'herramientas' | Out-Null

# whisper.cpp: el zip trae whisper-cli.exe y whisper-server.exe, a veces dentro de una carpeta Release.
$hayWhisper = (Test-Path "$carpetaDeWhisper\whisper-cli.exe") -or (Test-Path "$carpetaDeWhisper\Release\whisper-cli.exe")
if (-not $hayWhisper) {
  Write-Host 'Descargando whisper.cpp...'
  $zip = Join-Path $env:TEMP 'whisper-bin-x64.zip'
  Descargar $urlDeWhisper $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $carpetaDeWhisper -Force
  Remove-Item -LiteralPath $zip
  $hayWhisper = (Test-Path "$carpetaDeWhisper\whisper-cli.exe") -or (Test-Path "$carpetaDeWhisper\Release\whisper-cli.exe")
  if (-not $hayWhisper) { throw "El zip de whisper.cpp no trae whisper-cli.exe. Revisa la carpeta $carpetaDeWhisper." }
}

if (-not (Test-Path $modeloDeVoz)) {
  Write-Host 'Descargando el modelo de reconocimiento de voz (unos 470 MB)...'
  Descargar $urlDelModeloDeVoz $modeloDeVoz
}
$huella = (Get-FileHash -Algorithm SHA1 -LiteralPath $modeloDeVoz).Hash
if ($huella -ne $huellaDelModeloDeVoz) {
  throw "El modelo de voz no coincide con el publicado. Bórralo ($modeloDeVoz) y vuelve a ejecutar este script."
}

if (-not (Test-Path $modeloDeHablante)) {
  Write-Host 'Descargando el modelo que reconoce tu voz (unos 27 MB)...'
  Descargar $urlDelModeloDeHablante $modeloDeHablante
  # No hay una huella publicada para comparar: se muestra para anotarla.
  Write-Host "Huella SHA-256 del modelo de hablante: $((Get-FileHash -Algorithm SHA256 -LiteralPath $modeloDeHablante).Hash)"
}

# config.json es tuyo y no se sube al repositorio. Se crea a partir del ejemplo,
# que no trae nombres de modelos: Nube elige sola los que caben en este equipo.
if (-not (Test-Path 'config.json')) {
  Copy-Item 'config.ejemplo.json' 'config.json'
  Write-Host 'Creé config.json a partir de config.ejemplo.json. Escribe tu nombre en "usuario".'
}

# Ollama en Windows corre en segundo plano; si no responde, se arranca.
try {
  Invoke-WebRequest -Uri 'http://localhost:11434' -UseBasicParsing | Out-Null
} catch {
  Write-Host 'Arrancando Ollama...'
  Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden
  Start-Sleep -Seconds 5
}

# Los modelos de Ollama que corresponden a este equipo. Con una NVIDIA se
# pasa --nvidia: recomendar.js no puede consultar la gráfica.
$argumentos = @()
$graficas = Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }
if ($graficas -match 'NVIDIA') { $argumentos += '--nvidia' }
$recomendados = & node scripts/recomendar.js @argumentos
Comprobar-Salida 'scripts/recomendar.js'
$modelos = $recomendados | Where-Object { $_ -notmatch '^oido ' } | ForEach-Object { ($_ -split ' ')[1] } | Sort-Object -Unique
foreach ($modelo in $modelos) {
  Write-Host "Descargando $modelo..."
  & ollama pull $modelo
  Comprobar-Salida "ollama pull $modelo"
}

& npm install
Comprobar-Salida 'npm install'

Write-Host 'Instalación terminada. Abre el asistente con: npm start'
