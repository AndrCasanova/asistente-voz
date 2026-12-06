[Volver al README](../README.md)

# Configuración

Casi todo está en `config.json`. Ese archivo es tuyo (tu nombre, tus carpetas) y no se sube al repositorio: `instalar.sh` e `instalar.ps1` lo crean a partir de `config.ejemplo.json`, y si falta, Nube arranca con el ejemplo. Escribe tu nombre en `"usuario"`. Los cambios se aplican al reiniciar Nube.

Un `config.json` copiado de un Mac a Windows (o al revés) puede traer nombres de modelos que no caben en el otro equipo y que Nube respeta aunque sobrepasen la memoria. Lo mejor es dejarlos vacíos o cambiarlos desde Ajustes.

## Frase de activación

```
"activacion": { "frase": "nube", "variantes": ["no ve", "nuevo"], "segundosDeConversacion": 12 }
```

- `frase`: el nombre con el que se llama al personaje. Con `""` responde a todo lo que oye.
- `variantes`: otras formas en que whisper.cpp puede escribir el nombre. Ya acepta sola las formas a una letra de distancia que empiecen igual ("nuve", "nubes").
- `segundosDeConversacion`: cuánto tiempo queda atenta después de cada respuesta para seguir sin nombrarla. Con `0` hay que nombrarla siempre.
- `mostrarLoOido`: cuando oye algo y no reacciona, el globo muestra lo que entendió. Se apaga con `false`; conviene apagarlo cuando la activación ya funcione bien, porque muestra también conversaciones ajenas.

## Presentación

```
"presentacion": "", "presentarseAlInicio": true
```

- Nube se presenta cuando se lo pides ("preséntate", "qué puedes hacer") y una vez sola la primera vez que se abre, cuando el micrófono ya está listo y no está en silencio. Si dices "cómo te llamas", responde su nombre y ofrece contarte lo que sabe hacer.
- `presentacion`: texto propio que dice en lugar del predeterminado, que se arma con tu nombre, la frase de activación y lo que funciona en tu sistema. Con `""` se usa el predeterminado.
- `presentarseAlInicio`: con `false` no se presenta sola al abrir (sigue haciéndolo cuando se lo pides). Para que lo haga otra vez, borra `estado.json` de la carpeta de datos de la app.

## Carpetas permitidas

Nube solo lee, crea, mueve y borra en las carpetas de `carpetas`. Puedes agregar las tuyas con el nombre que dirás en voz alta.

Mac:

```
"carpetas": {
  "escritorio": "~/Desktop",
  "documentos": "~/Documents",
  "descargas": "~/Downloads",
  "diplomado": "~/Documents/Diplomado"
}
```

Windows: se escribe igual, con `~/` o `~\`. Las rutas `~/Desktop`, `~/Documents` y `~/Downloads` apuntan a las carpetas reales que fija el sistema, aunque el escritorio o Documentos estén dentro de OneDrive o en otra unidad. También sirve una ruta completa, siempre que esté dentro de tu carpeta personal.

```
"carpetas": {
  "escritorio": "~/Desktop",
  "documentos": "~/Documents",
  "descargas": "~/Downloads",
  "clases": "~\\Documents\\Clases"
}
```

En JSON la barra invertida se escribe doble (`\\`); con barras normales (`/`) no hace falta.

Reglas en los dos sistemas: deben estar dentro de tu carpeta personal; no pueden ser carpetas ocultas (que empiezan con punto); y no pueden estar dentro de `Library` (Mac) o `AppData` (Windows), donde las aplicaciones guardan sus datos. Las que no cumplen se ignoran y la app lo avisa al abrir.

## La voz de Nube

La voz se elige con `tts.voz`; `tts.palabrasPorMinuto` fija el ritmo (185 por defecto).

Mac: `say -v '?' | grep es_` lista las voces en español instaladas. Pon el nombre en `tts.voz` (por defecto `Paulina`). En Ajustes del Sistema > Accesibilidad > Contenido hablado se descargan las versiones "mejorada" y "premium", que suenan bastante mejor que la básica. Si la voz elegida no está descargada, usa la del sistema.

Windows: Nube usa las voces que trae el sistema (System.Speech). No hace falta Accesibilidad ni ningún permiso. Para ver qué voces tienes, abre PowerShell y ejecuta:

```
Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices().VoiceInfo.Name
```

Si `tts.voz` coincide con parte del nombre de una voz instalada (por ejemplo `Sabina`, sin importar las mayúsculas), usa esa; si no, usa la primera voz en español que encuentre. El valor `Paulina` del ejemplo es una voz de Mac y en Windows no coincide con ninguna, así que Nube usa la primera en español. Si no hay ninguna, el error lo dice: agrégala en Configuración > Hora e idioma > Voz. Las voces en español que trae Windows dependen de la versión y del idioma instalado; la lista de arriba te muestra las que tienes.

## Cambiar el cerebro

Cualquier servicio con API compatible con OpenAI sirve. Cambia `llm.baseUrl` y `llm.modelo`. Fuera de este equipo la dirección debe ser `https://`, y la clave solo se lee de una variable de entorno, para que no quede en un archivo.

Mac:

```
ASISTENTE_API_KEY=tu-clave npm start
```

Windows (PowerShell):

```
$env:ASISTENTE_API_KEY='tu-clave'; npm start
```

Con un modelo fuera de tu equipo, lo que dices y los archivos que le pides leer sí salen del equipo. La app lo avisa al abrir.

## Si transcribe lento

Cambia `stt.modelo` a `modelos/ggml-base.bin`. Es más rápido y entiende un poco peor. Hay que descargarlo del mismo repositorio que usan los instaladores: `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin`, y guardarlo en la carpeta `modelos`. Se escribe con `/` en los dos sistemas.

## Maqueta 3D

Esto es lo que usa si no escribes nada:

```
"maqueta": {
  "modelo": "qwen3-vl:4b-instruct",
  "tokens": 3000,
  "ladoMaximo": 768,
  "reintentar": true
}
```

## Correo y contactos

`correo.abrirCon` elige la aplicación o la página donde se abre el correo ya redactado y desde la que, si lo pides, Nube lo envía. Valores:

| Valor | Mac | Windows |
|---|---|---|
| `"auto"` (por defecto) | Mail, si tiene al menos una cuenta; si no, Gmail en el navegador | Outlook clásico, si está instalado; si no, Gmail en el navegador |
| `"app"` | Igual que `"auto"` | Outlook clásico, si está instalado; si no, la app de correo predeterminada (`mailto:`) |
| `"mail"` | Mail | La app de correo predeterminada (`mailto:`) |
| `"outlook"` | La app de correo predeterminada (`mailto:`): Outlook no se automatiza en Mac | Outlook clásico, si está instalado; si no, `mailto:` |
| `"gmail"` | Gmail en el navegador | Gmail en el navegador |

Un valor que no esté en la lista cuenta como `"auto"`, igual que si falta `correo` o `abrirCon`. Nube comprueba una sola vez por sesión si hay cuenta en Mail (con `osascript`) o Outlook clásico (con `reg.exe`); si cambias de cuenta con Nube abierta, reinícialo. Si abrir el correo en Mail u Outlook falla (por ejemplo, por falta del permiso de Automatización), Nube lo abre en Gmail y te lo dice.

Nube envía un correo solo cuando se lo pides con "Nube, envíalo" desde el teclado o con tu voz verificada (tienes que haber pulsado Mi voz), después de leerte el asunto y recibir tu confirmación, y solo si ese correo estuvo abierto para que lo editaras. Con `mailto:` Nube no puede enviarlo: lo envías tú. Ninguna otra orden envía correos y no hay SMTP ni contraseñas: Nube maneja la aplicación que ya tienes con tu sesión iniciada.

Si dices un nombre en vez de una dirección, Nube lo busca en `correo.contactos`:

```json
"correo": {
  "abrirCon": "auto",
  "contactos": { "mamá": "mama@ejemplo.com", "juan": "juan@gmail.com" }
}
```

## Modelos según el equipo

Al abrir, Nube mira la memoria y la gráfica del equipo y elige un modelo para cada tarea. Si el recomendado no está descargado, usa el mejor de los instalados que quepa.

| Equipo | Conversación | Programación | Visión (maquetas) | Oído |
|---|---|---|---|---|
| Mac M1, 8 GB | llama3.2:3b | qwen2.5-coder:3b | qwen3-vl:4b-instruct | small |
| Windows con gráfica integrada, 16 GB | llama3.2:3b | qwen2.5-coder:7b | qwen3-vl:4b-instruct | small |
| 16 GB con GPU NVIDIA | llama3.2:3b | qwen2.5-coder:7b | qwen3-vl:8b-instruct | medium |
| 4 GB | llama3.2:1b | qwen2.5-coder:1.5b | qwen3-vl:2b-instruct | base |

La conversación no sube de llama3.2:3b por defecto: el intérprete de órdenes está evaluado con ese modelo. Las gráficas integradas de AMD e Intel en Windows se tratan como procesador, por eso la visión de 8b y el oído `medium` piden Apple Silicon o NVIDIA. En un equipo con gráfica integrada, Ollama usa el procesador; activar Vulkan es opcional y todavía experimental, y Nube elige los modelos pensando en el procesador.

El botón Ajustes abre una ventana con los datos del equipo y un selector por tarea: "Automático" o un modelo instalado. Al pulsar Guardar el cambio se usa de inmediato, sin reiniciar. Lo elegido queda en `modelos.json` (no se sube a git); `"auto"` es lo mismo que no elegir:

```
{ "conversacion": "auto", "programacion": "qwen2.5-coder:7b", "vision": "auto", "oido": "base" }
```

Precedencia por tarea: `modelos.json` (incluido `"auto"`), después `config.json` (`llm.modelo`, `codigo.modelo`, `maqueta.modelo`, `stt.modelo`) y por último el automático. Para dejar que Nube elija sola donde `config.json` fija un modelo, elige "Automático" en Ajustes.

Lo que falte, Ajustes lo dice: para Ollama, `ollama pull nombre-del-modelo`; para el oído, el archivo `modelos/ggml-small.bin` (o `base`, `medium`) de whisper.cpp.

## Archivos personales

`config.json`, `voz.json` (tu huella de voz), `memoria.json`, `modelos.json`, y los modelos descargados son tuyos y no se suben al repositorio (están en `.gitignore`). Tu personaje `.vrm` no está en `.gitignore`: si no quieres publicarlo, no lo agregues con `git add`. La lista completa está en [`desarrollo.md`](desarrollo.md#archivos-que-no-se-suben).
