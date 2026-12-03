const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const { rutaTemporal } = require('./temporal');
const { rutaDeWindows } = require('./sistema');

const SAY = '/usr/bin/say';
const ejecutarPorDefecto = promisify(execFile);

const PALABRAS_POR_MINUTO_BASE = 180;

// El texto nunca se arma dentro del guion: va por el entorno, y el guion es
// siempre el mismo. Elige la voz configurada o, si no está, la primera voz
// instalada en español.
const GUION_DE_WINDOWS = `
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Speech
  $voz = New-Object System.Speech.Synthesis.SpeechSynthesizer
  try {
    $instaladas = @($voz.GetInstalledVoices() | Where-Object { $_.Enabled })
    $elegida = $null
    if ($env:NUBE_VOZ) {
      $elegida = $instaladas | Where-Object { $_.VoiceInfo.Name.IndexOf($env:NUBE_VOZ, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First 1
    }
    if (-not $elegida) {
      $elegida = $instaladas | Where-Object { $_.VoiceInfo.Culture.Name -like 'es*' } | Select-Object -First 1
    }
    if (-not $elegida) { throw 'No hay ninguna voz en español instalada. Agrégala en Configuración > Hora e idioma > Voz.' }
    $voz.SelectVoice($elegida.VoiceInfo.Name)
    $voz.Rate = [Math]::Max(-10, [Math]::Min(10, [int]$env:NUBE_RITMO))
    $formato = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
    $voz.SetOutputToWaveFile($env:NUBE_SALIDA, $formato)
    $voz.Speak($env:NUBE_TEXTO)
  } finally {
    $voz.Dispose()
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

// System.Speech va de -10 a 10; 180 palabras por minuto es la velocidad normal.
function ritmoDeWindows(palabrasPorMinuto) {
  if (!Number.isFinite(palabrasPorMinuto)) return 0;
  const ritmo = Math.round(((palabrasPorMinuto - PALABRAS_POR_MINUTO_BASE) / PALABRAS_POR_MINUTO_BASE) * 10);
  return Math.max(-10, Math.min(10, ritmo));
}

async function sintetizarEnWindows(texto, tts, wav, { ejecutar, entorno }) {
  const powershell = rutaDeWindows(['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'], entorno);
  await ejecutar(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', GUION_DE_WINDOWS], {
    env: {
      ...entorno,
      NUBE_TEXTO: texto,
      NUBE_SALIDA: wav,
      NUBE_VOZ: tts.voz ?? '',
      NUBE_RITMO: String(ritmoDeWindows(tts.palabrasPorMinuto)),
    },
    windowsHide: true,
    timeout: 60_000,
  });
}

let turno = 0;

// `plataforma`, `ejecutar` y `entorno` se pueden reemplazar en las pruebas.
async function sintetizar(frase, tts, { plataforma = process.platform, ejecutar = ejecutarPorDefecto, entorno = process.env } = {}) {
  // Un guion inicial haría que `say` tomara el texto como una opción.
  const texto = frase.replace(/^[\s-]+/, '');
  const wav = rutaTemporal(`voz-${turno++}.wav`);
  if (plataforma === 'win32') {
    try {
      await sintetizarEnWindows(texto, tts, wav, { ejecutar, entorno });
      return await fs.readFile(wav);
    } catch (error) {
      throw new Error(`No pude generar la voz con Windows: ${(error.stderr || error.message).trim()}`);
    } finally {
      await fs.rm(wav, { force: true });
    }
  }
  const salida = ['-o', wav, '--file-format=WAVE', '--data-format=LEI16@22050'];
  const ritmo = ['-r', String(tts.palabrasPorMinuto)];
  try {
    try {
      await ejecutar(SAY, ['-v', tts.voz, ...ritmo, ...salida, texto]);
    } catch {
      // La voz configurada puede no estar descargada en este Mac; la del sistema siempre está.
      await ejecutar(SAY, [...ritmo, ...salida, texto]);
    }
    return await fs.readFile(wav);
  } catch (error) {
    throw new Error(`No pude generar la voz con "say": ${(error.stderr || error.message).trim()}`);
  } finally {
    await fs.rm(wav, { force: true });
  }
}

module.exports = { sintetizar, ritmoDeWindows };
