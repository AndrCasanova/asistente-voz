#!/bin/bash
# Instalación de Nube en Mac (Apple Silicon). Ejecútalo desde la carpeta de Nube:
#   ./instalar.sh
# Se detiene en el primer error. Con --sin-preguntas responde que sí a todo,
# salvo al acceso directo del escritorio.
set -euo pipefail
cd "$(dirname "$0")"

SIN_PREGUNTAS=0
for argumento in "$@"; do
  case "$argumento" in
    --sin-preguntas) SIN_PREGUNTAS=1 ;;
    *)
      echo "Opción desconocida: $argumento. Solo existe --sin-preguntas." >&2
      exit 1
      ;;
  esac
done

MODELO_DE_VOZ=modelos/ggml-small.bin
# Huella publicada por whisper.cpp para ggml-small.bin.
HUELLA_DEL_MODELO=55356645c2b361a969dfd0ef2c5a50d530afd8d5
MODELO_DE_HABLANTE=modelos/wespeaker_en_voxceleb_resnet34_LM.onnx
# SHA-256 del modelo de hablante de k2-fsa (la misma que comprueba instalar.ps1).
HUELLA_DEL_MODELO_DE_HABLANTE=e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012
# El ONNX crudo de Hugging Face no trae los metadatos que exige sherpa-onnx.
MODELO_INCOMPATIBLE_DE_HABLANTE=modelos/voxceleb_resnet34_LM.onnx

sha256() {
  if command -v shasum >/dev/null; then shasum -a 256 "$1" | cut -d' ' -f1; else sha256sum "$1" | cut -d' ' -f1; fi
}

# preguntar "texto" [s|n]: el segundo argumento es la respuesta por defecto
# con --sin-preguntas. Sin terminal y sin esa opción la respuesta es no:
# nadie confirmó que se instale nada.
preguntar() {
  local por_defecto="${2:-s}"
  if [ "$SIN_PREGUNTAS" = 1 ]; then
    [ "$por_defecto" = s ]
    return
  fi
  [ -t 0 ] || return 1
  local respuesta
  read -r -p "$1 (s/n) " respuesta
  case "$respuesta" in
    [sSyY]*) return 0 ;;
    *) return 1 ;;
  esac
}

# Un Homebrew recién instalado no está en el PATH de esta sesión.
cargar_brew() {
  local ruta
  for ruta in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [ -x "$ruta" ]; then
      eval "$("$ruta" shellenv)"
      return
    fi
  done
}

if ! command -v brew >/dev/null; then
  cargar_brew
fi
if ! command -v brew >/dev/null; then
  echo "Falta Homebrew."
  if ! preguntar "¿Lo instalo ahora con el instalador oficial de https://brew.sh?"; then
    echo "Falta Homebrew. Instálalo desde https://brew.sh y vuelve a ejecutar este script." >&2
    exit 1
  fi
  if [ "$SIN_PREGUNTAS" = 1 ]; then export NONINTERACTIVE=1; fi
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  cargar_brew
  if ! command -v brew >/dev/null; then
    echo "Instalé Homebrew, pero esta terminal todavía no lo encuentra. Cierra esta ventana, abre otra y vuelve a ejecutar este script." >&2
    exit 1
  fi
fi

faltan=()
formulas=()
if ! command -v node >/dev/null; then faltan+=("Node.js"); formulas+=(node); fi
if ! command -v whisper-cli >/dev/null; then faltan+=("whisper.cpp"); formulas+=(whisper-cpp); fi
if ! command -v ollama >/dev/null; then faltan+=("Ollama"); formulas+=(ollama); fi
if [ "${#formulas[@]}" -gt 0 ]; then
  lista="${faltan[*]}"
  lista="${lista// /, }"
  echo "Faltan: $lista."
  if ! preguntar "¿Los instalo con Homebrew?"; then
    echo "Instálalos con: brew install ${formulas[*]} y vuelve a ejecutar este script." >&2
    exit 1
  fi
  brew install "${formulas[@]}"
fi

mkdir -p modelos
if [ ! -f "$MODELO_DE_VOZ" ]; then
  echo "Descargando el modelo de reconocimiento de voz (unos 470 MB)..."
  curl -L --fail -o "$MODELO_DE_VOZ.parcial" \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
  mv "$MODELO_DE_VOZ.parcial" "$MODELO_DE_VOZ"
fi

if [ "$(shasum -a 1 "$MODELO_DE_VOZ" | cut -d' ' -f1)" != "$HUELLA_DEL_MODELO" ]; then
  echo "El modelo de voz no coincide con el publicado. Bórralo ($MODELO_DE_VOZ) y vuelve a ejecutar este script." >&2
  exit 1
fi

if [ -f "$MODELO_INCOMPATIBLE_DE_HABLANTE" ]; then
  echo "Aviso: $MODELO_INCOMPATIBLE_DE_HABLANTE es el ONNX crudo de Hugging Face; no sirve con sherpa-onnx y Nube no lo usa. Puedes borrarlo."
fi
if [ ! -f "$MODELO_DE_HABLANTE" ]; then
  echo "Descargando el modelo que reconoce tu voz (unos 27 MB)..."
  curl -L --fail -o "$MODELO_DE_HABLANTE.parcial" \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx
  if [ "$(sha256 "$MODELO_DE_HABLANTE.parcial")" != "$HUELLA_DEL_MODELO_DE_HABLANTE" ]; then
    rm -f "$MODELO_DE_HABLANTE.parcial"
    echo "La huella SHA-256 del modelo de hablante no coincide con la esperada ($HUELLA_DEL_MODELO_DE_HABLANTE). Vuelve a ejecutar este script." >&2
    exit 1
  fi
  mv "$MODELO_DE_HABLANTE.parcial" "$MODELO_DE_HABLANTE"
elif [ "$(sha256 "$MODELO_DE_HABLANTE")" != "$HUELLA_DEL_MODELO_DE_HABLANTE" ]; then
  echo "El modelo de hablante no coincide con el publicado. Bórralo ($MODELO_DE_HABLANTE) y vuelve a ejecutar este script." >&2
  exit 1
fi

# config.json es tuyo y no se sube al repositorio: se crea a partir del ejemplo.
if [ ! -f config.json ]; then
  cp config.ejemplo.json config.json
  echo 'Creé config.json a partir de config.ejemplo.json. Escribe tu nombre en "usuario".'
fi

if ! curl -s -o /dev/null http://localhost:11434; then
  echo "Arrancando Ollama..."
  brew services start ollama || open -a Ollama
  sleep 4
fi
# Los modelos de Ollama que corresponden a este equipo (los mismos que elige Ajustes).
for modelo in $(node scripts/recomendar.js | grep -v '^oido ' | cut -d' ' -f2 | sort -u); do
  echo "Descargando $modelo..."
  ollama pull "$modelo"
done

npm install

echo "Instalación terminada."
echo "Volver a ejecutar este instalador es seguro: salta lo que ya está descargado."

if preguntar "¿Creo un acceso directo a Nube en el escritorio?" n; then
  acceso="$HOME/Desktop/Nube.command"
  printf '#!/bin/bash\ncd "%s"\nnpm start\n' "$PWD" > "$acceso"
  chmod +x "$acceso"
  echo "Creé el acceso directo en $acceso"
fi

if preguntar "¿Abro Nube ahora?"; then
  npm start
else
  echo "Para abrir Nube: doble clic en iniciar.command, o ejecuta npm start en esta carpeta."
fi
