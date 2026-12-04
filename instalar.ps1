# Instalación de Nube en Windows 11 (x64). Compatible con PowerShell 5.1.
# Ejecútalo desde la carpeta de Nube:
#   powershell -ExecutionPolicy Bypass -File .\instalar.ps1
# Se detiene en el primer error. Con -SinPreguntas responde que sí a todo,
# salvo al acceso directo del escritorio.
param([switch]$SinPreguntas)

$ErrorActionPreference = 'Stop'
# Sin barra de progreso, Invoke-WebRequest y Expand-Archive van mucho más rápido en 5.1.
# curl.exe muestra su propio avance, así que las descargas no se quedan mudas.
$ProgressPreference = 'SilentlyContinue'
# PowerShell 5.1 no usa TLS 1.2 por defecto y GitHub lo exige.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Set-Location -LiteralPath $PSScriptRoot

# Último recurso: el release estable de whisper.cpp a veces solo trae el código fuente.
$urlDirectaDeWhisper = 'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip'
$prefijoDeWhisper = 'https://github.com/ggml-org/whisper.cpp/releases/download/'
$modeloDeVoz = 'modelos\ggml-small.bin'
$urlDelModeloDeVoz = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin'
# Huella publicada por whisper.cpp para ggml-small.bin.
$huellaDelModeloDeVoz = '55356645c2b361a969dfd0ef2c5a50d530afd8d5'
$modeloDeHablante = 'modelos\wespeaker_en_voxceleb_resnet34_LM.onnx'
# "recongition" es la errata real del tag de upstream; no se corrige.
$urlDelModeloDeHablante = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx'
# SHA-256 de ese archivo, calculada sobre la copia que baja instalar.sh de k2-fsa.
$huellaDelModeloDeHablante = 'e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012'
# El ONNX crudo de Hugging Face no trae los metadatos que exige sherpa-onnx.
$modeloIncompatibleDeHablante = 'modelos\voxceleb_resnet34_LM.onnx'
$carpetaDeWhisper = 'herramientas\whisper'

# Los programas externos no hacen fallar al script por sí solos: se revisa su código de salida.
function Comprobar-Salida($que) {
  if ($LASTEXITCODE -ne 0) { throw "$que falló (código $LASTEXITCODE)." }
}

# Descarga a un archivo parcial y lo renombra al terminar, para no dejar
# archivos a medias si se corta la conexión. Si se da la huella SHA-256, se
# comprueba antes de renombrar.
function Descargar($url, $destino, $huellaSha256 = $null) {
  $parcial = "$destino.parcial"
  $nombre = Split-Path -Leaf $destino
  Write-Host "Descargando $nombre desde $url"
  Write-Host "  destino: $destino"
  # En PowerShell 5.1 "curl" es un alias de Invoke-WebRequest: se llama a curl.exe.
  if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
    # curl.exe escribe su avance en stderr; en algunas consolas eso cuenta como error con 'Stop'.
    & { $ErrorActionPreference = 'Continue'; & curl.exe -L --fail --retry 3 -o $parcial $url }
    Comprobar-Salida "La descarga de $nombre"
  } else {
    Write-Host "Descargando $nombre, puede tardar varios minutos sin mostrar avance."
    Invoke-WebRequest -Uri $url -OutFile $parcial -UseBasicParsing
  }
  if ($huellaSha256) {
    $obtenida = (Get-FileHash -Algorithm SHA256 -LiteralPath $parcial).Hash
    if ($obtenida -ne $huellaSha256) {
      Remove-Item -LiteralPath $parcial -Force
      throw "La huella SHA-256 de $nombre no coincide con la esperada ($huellaSha256; obtuve $obtenida). Descarté el archivo. Vuelve a ejecutar este script."
    }
  }
  Move-Item -LiteralPath $parcial -Destination $destino -Force
}

# Busca el zip de whisper.cpp para Windows (CPU) en los releases más nuevos,
# nocturnos incluidos. Devuelve la URL, de qué release salió y la huella SHA-256
# que GitHub publica para el archivo (vacía si no la trae), o $null.
function Buscar-ZipDeWhisper {
  try {
    $releases = Invoke-RestMethod -Uri 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=20' -Headers @{ 'User-Agent' = 'Nube-instalador' }
  } catch {
    Write-Host "No pude consultar los releases de whisper.cpp ($($_.Exception.Message))."
    return $null
  }
  foreach ($release in $releases) {
    $candidatos = @($release.assets | Where-Object { $_.name -notmatch 'cuda|cublas|vulkan|arm64' })
    $asset = $candidatos | Where-Object { $_.name -eq 'whisper-bin-x64.zip' } | Select-Object -First 1
    if (-not $asset) {
      $asset = $candidatos | Where-Object { $_.name -match '^whisper-(blas-)?bin-x64\.zip$' } | Select-Object -First 1
    }
    # Solo se descarga de los releases del repositorio oficial.
    if ($asset -and $asset.browser_download_url.StartsWith($prefijoDeWhisper)) {
      return @{ Url = $asset.browser_download_url; Release = $release.tag_name; Archivo = $asset.name; Digest = $asset.digest }
    }
  }
  return $null
}

function Preguntar($pregunta, $porDefecto = $true) {
  if ($SinPreguntas) { return $porDefecto }
  return (Read-Host $pregunta) -match '^\s*[sSyY]'
}

# Los programas recién instalados no están en el PATH de esta ventana: se
# vuelve a leer del registro para no tener que abrir otra.
function Actualizar-Ruta {
  $env:Path = ([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User') | Where-Object { $_ }) -join ';'
}

# Si falta el programa y hay winget, ofrece instalarlo; si no, explica cómo.
function Asegurar-Programa($comando, $nombre, $idDeWinget) {
  if (Get-Command $comando -ErrorAction SilentlyContinue) { return }
  $manual = "Falta $nombre. Instálalo con: winget install $idDeWinget, cierra esta ventana, abre otra y vuelve a ejecutar este script."
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw $manual }
  Write-Host "Falta $nombre."
  if (-not (Preguntar '¿Lo instalo ahora con winget? (S/N)')) { throw $manual }
  & winget install -e --id $idDeWinget --accept-package-agreements --accept-source-agreements
  Comprobar-Salida "winget install $idDeWinget"
  Actualizar-Ruta
  if (-not (Get-Command $comando -ErrorAction SilentlyContinue)) {
    throw "Instalé $nombre, pero esta ventana todavía no lo encuentra. Cierra esta ventana, abre otra y vuelve a ejecutar este script."
  }
}

Asegurar-Programa 'node' 'Node.js' 'OpenJS.NodeJS.LTS'
Asegurar-Programa 'ollama' 'Ollama' 'Ollama.Ollama'

New-Item -ItemType Directory -Force -Path 'modelos', 'herramientas' | Out-Null

# whisper.cpp: el zip trae whisper-cli.exe y whisper-server.exe, a veces dentro de una carpeta Release.
$hayWhisper = (Test-Path "$carpetaDeWhisper\whisper-cli.exe") -or (Test-Path "$carpetaDeWhisper\Release\whisper-cli.exe")
if (-not $hayWhisper) {
  $zip = Join-Path $env:TEMP 'whisper-bin-x64.zip'
  $encontrado = Buscar-ZipDeWhisper
  if ($encontrado) {
    Write-Host "whisper.cpp: release $($encontrado.Release), archivo $($encontrado.Archivo)"
    $urlDeWhisper = $encontrado.Url
    $huellaDeWhisper = $null
    if ("$($encontrado.Digest)" -like 'sha256:*') {
      $huellaDeWhisper = "$($encontrado.Digest)".Substring('sha256:'.Length).ToUpperInvariant()
    } else {
      Write-Host 'GitHub no publicó la huella SHA-256 de este archivo; sigo sin comprobarla.'
    }
  } else {
    Write-Host 'No encontré un release con binarios; pruebo la dirección directa.'
    $urlDeWhisper = $urlDirectaDeWhisper
    $huellaDeWhisper = $null
    Write-Host 'No hay huella SHA-256 para esta dirección; sigo sin comprobarla.'
  }
  try {
    Descargar $urlDeWhisper $zip $huellaDeWhisper
  } catch {
    throw "No pude bajar whisper.cpp ($($_.Exception.Message)). Hazlo a mano: abre https://github.com/ggml-org/whisper.cpp/releases, baja whisper-bin-x64.zip de un release que lo tenga y descomprímelo en $carpetaDeWhisper. Luego vuelve a ejecutar este script."
  }
  Expand-Archive -LiteralPath $zip -DestinationPath $carpetaDeWhisper -Force
  Remove-Item -LiteralPath $zip
  foreach ($exe in 'whisper-cli.exe', 'whisper-server.exe') {
    if (-not ((Test-Path "$carpetaDeWhisper\$exe") -or (Test-Path "$carpetaDeWhisper\Release\$exe"))) {
      throw "El zip de whisper.cpp no trae $exe. Revisa la carpeta $carpetaDeWhisper."
    }
  }
}

if (-not (Test-Path $modeloDeVoz)) {
  Write-Host 'Modelo de reconocimiento de voz (unos 470 MB)...'
  Descargar $urlDelModeloDeVoz $modeloDeVoz
}
$huella = (Get-FileHash -Algorithm SHA1 -LiteralPath $modeloDeVoz).Hash
if ($huella -ne $huellaDelModeloDeVoz) {
  throw "El modelo de voz no coincide con el publicado. Bórralo ($modeloDeVoz) y vuelve a ejecutar este script."
}

if (Test-Path $modeloIncompatibleDeHablante) {
  Write-Host "Aviso: $modeloIncompatibleDeHablante es el ONNX crudo de Hugging Face; no sirve con sherpa-onnx y Nube no lo usa. Puedes borrarlo."
}
if (-not (Test-Path $modeloDeHablante)) {
  Write-Host 'Modelo que reconoce tu voz (unos 27 MB)...'
  Descargar $urlDelModeloDeHablante $modeloDeHablante $huellaDelModeloDeHablante
} elseif ((Get-FileHash -Algorithm SHA256 -LiteralPath $modeloDeHablante).Hash -ne $huellaDelModeloDeHablante) {
  throw "El modelo de hablante no coincide con el publicado. Bórralo ($modeloDeHablante) y vuelve a ejecutar este script."
}

# config.json es tuyo y no se sube al repositorio. Se crea a partir del ejemplo,
# que no trae nombres de modelos: Nube elige sola los que caben en este equipo.
if (-not (Test-Path 'config.json')) {
  Copy-Item 'config.ejemplo.json' 'config.json'
  Write-Host 'Creé config.json a partir de config.ejemplo.json. Escribe tu nombre en "usuario".'
}

# Ollama en Windows corre en segundo plano; si no responde, se arranca.
try {
  Invoke-WebRequest -Uri 'http://127.0.0.1:11434' -UseBasicParsing | Out-Null
} catch {
  Write-Host 'Arrancando Ollama...'
  # Minimizada y no oculta: los antivirus desconfían de los procesos sin ventana.
  Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Minimized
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

Write-Host 'Instalación terminada.'
Write-Host 'Volver a ejecutar este instalador es seguro: salta lo que ya está descargado.'

if (Preguntar '¿Creo un acceso directo a Nube en el escritorio? (S/N)' $false) {
  # GetFolderPath respeta el escritorio redirigido a OneDrive.
  $escritorio = [Environment]::GetFolderPath('Desktop')
  $acceso = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $escritorio 'Nube.lnk'))
  $acceso.TargetPath = Join-Path $PSScriptRoot 'iniciar.cmd'
  $acceso.WorkingDirectory = $PSScriptRoot
  $acceso.Save()
  Write-Host "Creé el acceso directo en $escritorio"
}

if (Preguntar '¿Abro Nube ahora? (S/N)') {
  & npm start
} else {
  Write-Host 'Para abrir Nube: doble clic en iniciar.cmd, o ejecuta npm start en esta carpeta.'
}
