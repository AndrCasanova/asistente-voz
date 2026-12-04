#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

MODELO_DE_VOZ=modelos/ggml-small.bin
# Huella publicada por whisper.cpp para ggml-small.bin.
HUELLA_DEL_MODELO=55356645c2b361a969dfd0ef2c5a50d530afd8d5
MODELO_DE_HABLANTE=modelos/wespeaker_en_voxceleb_resnet34_LM.onnx
# SHA-256 del modelo de hablante de k2-fsa (la misma que comprueba instalar.ps1).
HUELLA_DEL_MODELO_DE_HABLANTE=e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012

sha256() {
  if command -v shasum >/dev/null; then shasum -a 256 "$1" | cut -d' ' -f1; else sha256sum "$1" | cut -d' ' -f1; fi
}

if ! command -v brew >/dev/null; then
  echo "Falta Homebrew. Instálalo desde https://brew.sh y vuelve a ejecutar este script." >&2
  exit 1
fi

command -v node >/dev/null || brew install node
command -v whisper-cli >/dev/null || brew install whisper-cpp
command -v ollama >/dev/null || brew install ollama

mkdir -p modelos
if [ ! -f "$MODELO_DE_VOZ" ]; then
  echo "Descargando el modelo de reconocimiento de voz (unos 470 MB)..."
  curl -L --fail -o "$MODELO_DE_VOZ.parcial" \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
  mv "$MODELO_DE_VOZ.parcial" "$MODELO_DE_VOZ"
fi

if [ "$(shasum -a 1 "$MODELO_DE_VOZ" | cut -d' ' -f1)" != "$HUELLA_DEL_MODELO" ]; then
  echo "El modelo de voz no coincide con el publicado. Bórralo y vuelve a ejecutar este script." >&2
  exit 1
fi

if [ ! -f "$MODELO_DE_HABLANTE" ]; then
  echo "Descargando el modelo que reconoce tu voz (unos 27 MB)..."
  curl -L --fail -o "$MODELO_DE_HABLANTE.parcial" \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx
  if [ "$(sha256 "$MODELO_DE_HABLANTE.parcial")" != "$HUELLA_DEL_MODELO_DE_HABLANTE" ]; then
    rm -f "$MODELO_DE_HABLANTE.parcial"
    echo "El modelo de hablante descargado no coincide con la huella esperada. Vuelve a ejecutar este script." >&2
    exit 1
  fi
  mv "$MODELO_DE_HABLANTE.parcial" "$MODELO_DE_HABLANTE"
fi

if ! curl -s -o /dev/null http://localhost:11434; then
  brew services start ollama || open -a Ollama
  sleep 4
fi
# Los modelos de Ollama que corresponden a este equipo (los mismos que elige Ajustes).
for modelo in $(node scripts/recomendar.js | grep -v '^oido ' | cut -d' ' -f2 | sort -u); do
  ollama pull "$modelo"
done

# config.json es tuyo y no se sube al repositorio: se crea a partir del ejemplo.
if [ ! -f config.json ]; then
  cp config.ejemplo.json config.json
  echo 'Creé config.json a partir de config.ejemplo.json. Escribe tu nombre en "usuario".'
fi

npm install

echo "Instalación terminada. Abre el asistente con: npm start (o doble clic en iniciar.command)"

if [ -t 0 ]; then
  read -r -p "¿Abro Nube ahora? (s/n) " respuesta
  case "$respuesta" in
    [sS]*) npm start ;;
  esac
fi
