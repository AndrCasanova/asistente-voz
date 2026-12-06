# Nube

Nube es un personaje 3D de escritorio que conversa contigo por voz y hace tareas en tu computador: abre carpetas, mueve archivos, lee y crea documentos, escribe código y convierte una foto en una maqueta 3D. Todo corre en tu equipo: el oído (whisper.cpp), el modelo de lenguaje (Ollama) y la voz. No usa servicios en la nube ni cuentas, salvo que tú configures un modelo remoto. La única salida a internet es cuando le pides buscar algo en la web, y el generador de imágenes (solo en Mac) es una aplicación que habla con Nube por `127.0.0.1:7860`, dentro de tu equipo. [`SEGURIDAD.md`](SEGURIDAD.md) explica a dónde va cada dato.

## Requisitos

| | Windows | Mac |
|---|---|---|
| Sistema | Windows 10 u 11, 64 bits | macOS en Apple Silicon (M1 o posterior); no hay versión para Mac con Intel |
| Memoria | 8 GB mínimo, 16 GB recomendado | 8 GB mínimo, 16 GB recomendado |
| Espacio libre | Unos 15 GB | Unos 15 GB |
| Lo que instala el instalador por ti | winget te lo ofrece para Node.js y Ollama | Homebrew te lo ofrece para Node.js, whisper.cpp y Ollama |
| Internet | Solo para instalar | Solo para instalar |

El espacio sale de sumar lo que baja el instalador: el modelo de voz (unos 470 MB), el que reconoce tu voz (unos 27 MB) y los modelos de Ollama que elige para tu equipo, que son varios gigas. Con menos de 8 GB de memoria funciona con modelos más pequeños, pero no está probado.

## Instalar en Windows

1. Descarga el proyecto: en esta página pulsa Code > Download ZIP y descomprímelo (la carpeta se llama `asistente-voz-main`), o clónalo con `git clone https://github.com/AndrCasanova/asistente-voz.git`.
2. Haz doble clic en `instalar.cmd`.
3. Responde las preguntas del instalador. Si faltan Node.js u Ollama, te ofrece instalarlos con winget. Al final puede crear un acceso directo `Nube.lnk` en el escritorio y abrir Nube.
4. Para abrir Nube después, haz doble clic en `iniciar.cmd` o en el acceso directo.

### Si algo falla

- Windows avisa al abrir `instalar.cmd` porque viene de internet. Pulsa Más información > Ejecutar de todas formas. También sirve clic derecho > Propiedades > Desbloquear.
- Si dice que `instalar.ps1` «no se reconoce» o que no lo encuentra, casi siempre es el antivirus: lo bloqueó al abrirlo. Abre Seguridad de Windows > Protección antivirus y contra amenazas > Historial de protección, busca `instalar.ps1` y elige Restaurar o Permitir. Luego vuelve a hacer doble clic en `instalar.cmd`. Si abriste el ZIP sin descomprimirlo, primero haz clic derecho > Extraer todo.
- Si prefieres hacerlo a mano, abre PowerShell (no cmd), entra a la carpeta y ejecuta el instalador. Al copiar los comandos, no pegues el `PS C:\...>` del inicio de la línea.

  ```
  cd "$env:USERPROFILE\Downloads\asistente-voz-main"
  powershell -ExecutionPolicy Bypass -File .\instalar.ps1
  ```

  Si descomprimiste en otro lugar, usa esa ruta en el `cd`.
- Puedes volver a ejecutar el instalador cuando quieras: salta lo que ya está descargado.
- Si bajaste a mano `voxceleb_resnet34_LM.onnx` desde Hugging Face, no sirve. El instalador baja el correcto (`wespeaker_en_voxceleb_resnet34_LM.onnx`) y después puedes borrar el otro.
- Si el instalador dice que un modelo no coincide con el publicado, bórralo de la carpeta `modelos` y vuelve a ejecutarlo.

## Instalar en Mac

1. Descarga el proyecto: en esta página pulsa Code > Download ZIP y descomprímelo (la carpeta se llama `asistente-voz-main`), o clónalo con `git clone https://github.com/AndrCasanova/asistente-voz.git`.
2. Haz doble clic en `instalar.command`.
3. Responde las preguntas del instalador. Si falta Homebrew, te ofrece instalarlo; luego te dice qué falta entre Node.js, whisper.cpp y Ollama y te pregunta una vez si los instala. Al final puede crear un acceso directo `Nube.command` en el escritorio y abrir Nube.
4. Para abrir Nube después, haz doble clic en `iniciar.command` o en el acceso directo.

La primera vez, macOS pide permiso de micrófono. Queda a nombre de la aplicación desde la que se abre Nube (Terminal, iTerm o VS Code).

### Si algo falla

- macOS bloquea `instalar.command` e `iniciar.command` la primera vez porque no vienen de la tienda. Haz clic derecho sobre el archivo, elige Abrir y confirma en el aviso.
- Para ejecutar el instalador a mano, abre la Terminal, entra a la carpeta y ejecútalo:

  ```
  cd ~/Downloads/asistente-voz-main
  ./instalar.sh
  ```

  Si descomprimiste en otro lugar, usa esa ruta en el `cd`.
- Puedes volver a ejecutarlo cuando quieras: salta lo que ya está descargado.
- Si el instalador dice que un modelo no coincide con el publicado, bórralo de la carpeta `modelos` y vuelve a ejecutarlo.

## Primeros pasos

Nube solo responde cuando la nombran: di "Nube" o "Hey Nube" antes de la orden. También puedes escribirle en el campo de texto debajo del personaje, sin decir el nombre. Algunos ejemplos:

- "Nube, resume el PDF del parcial."
- "Nube, hazme un Word sobre el ciclo del agua y guárdalo en documentos."
- "Nube, mueve el informe de descargas a documentos."
- "Nube, quiero mandar un correo." Te pregunta a quién, el asunto y qué decir, y deja el correo abierto para que lo edites: en Mac en Mail y en Windows en Outlook clásico, o en Gmail si no hay. Cuando esté listo, "Nube, envíalo": con tu voz registrada (o por escrito) y tras confirmar, lo envía.
- "Nube, prográmame una calculadora en Python." Guarda el archivo y lo abre como texto; nunca lo ejecuta.
- "Nube, hazme una maqueta 3D de la foto del gato."
- Pulsa Mi voz y lee las cinco frases para que Nube te reconozca y no obedezca órdenes de otras voces.

El botón Ajustes abre una ventana con los datos de tu equipo, los modelos que usa Nube para cada tarea y los que puedes instalar. Tu nombre y tus carpetas se escriben en `config.json`, que el instalador crea a partir de `config.ejemplo.json`.

## Qué funciona en cada sistema

| Función | Windows | Mac |
|---|---|---|
| Conversar por voz y por escrito | Sí | Sí |
| Reconocer tu voz | Sí | Sí |
| Leer PDF, `.docx`, `.odt`, `.rtf`, `.md` y `.txt` | Sí | Sí |
| Leer `.doc` antiguo | No: guárdalo como `.docx` | Sí |
| Crear documentos de Word | Sí | Sí |
| Escribir código (se abre como texto, no se ejecuta) | Sí, en el Bloc de notas | Sí |
| Mover archivos, crear y abrir carpetas, mover a la papelera | Sí | Sí |
| Correo guiado (lo abre para editar; envía con "Nube, envíalo" si tu voz está registrada y confirmas) | Sí: Mail, o Gmail | Sí: Outlook clásico, o Gmail en el navegador |
| Buscar en internet | Sí | Sí |
| Maquetas 3D desde una foto | Sí | Sí |
| Crear imágenes | No | Sí, con Draw Things |
| Abrir aplicaciones | Sí: accesos del menú Inicio y apps de la Tienda | Sí |
| Cambiar el volumen | No | Sí |

Cuando pides algo que tu sistema no hace, Nube responde con una frase que lo dice.

## Más información

- [`docs/uso.md`](docs/uso.md): cómo funciona y todo lo que puedes pedirle.
- [`docs/configuracion.md`](docs/configuracion.md): `config.json`, la voz, las carpetas permitidas y los modelos según tu equipo.
- [`docs/desarrollo.md`](docs/desarrollo.md): estructura del proyecto, pruebas y cómo medir modelos y maquetas.
- [`SEGURIDAD.md`](SEGURIDAD.md): a dónde va cada dato, qué se revisó y qué riesgos quedan abiertos.
