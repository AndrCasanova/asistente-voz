# Revisión de seguridad

- **Fecha:** 12 de noviembre de 2026
- **Alcance:** todo `src/`, `config.json`, `instalar.sh` y `package.json` de este proyecto.
- **Referencia:** OWASP Top 10:2025.
- **Método:** lectura del código, pruebas automáticas (`npm test`) y la página del personaje cargada en Chrome con micrófono simulado. La app no se ejecutó en macOS durante la revisión.

## Resumen

La app no tiene servidor, cuentas ni base de datos: su superficie de ataque es lo que oye el micrófono, lo que escribe el modelo de lenguaje y los programas del sistema que ejecuta.

Con la configuración actual, nada de lo que dices sale del equipo salvo cuando pides una búsqueda en internet. La transcripción, el modelo y la voz corren en el Mac.

| Severidad | Hallazgos | Corregidos | Abiertos |
|---|---|---|---|
| Media | 3 | 2 | 1 |
| Baja | 6 | 4 | 2 |
| Informativa | 4 | — | 4 |

Los abiertos son decisiones de diseño tuyas, no errores de programación.

## A dónde va la información

| Dato | Dónde se procesa | Sale del equipo |
|---|---|---|
| Audio del micrófono | whisper.cpp en el Mac | No |
| Texto de lo que dices | Modelo en `llm.baseUrl` | Solo si cambias a un modelo en la nube; la app lo avisa al abrir |
| Respuesta hablada | `say` de macOS; en Windows, PowerShell con System.Speech | No |
| Búsquedas ("busca...") | Navegador, en Google | Sí, el texto de la búsqueda |
| Historial de la conversación | Memoria, últimos 20 mensajes | No; se pierde al cerrar |
| Lo que pides recordar | `memoria.json`, legible solo por tu usuario | No; queda en disco hasta que lo borres |
| Grabaciones temporales | Carpeta privada del usuario | No; se borran tras cada frase y al salir |
| Archivos que pides leer | Texto extraído en el equipo (PDFKit y textutil en Mac; lectores propios y pdfjs en Windows) y enviado al modelo | Solo si el modelo está en la nube |
| Descripción de una imagen | Draw Things en `imagen.servidor` | Solo si lo configuras fuera del equipo; la app lo avisa al abrir |
| Documentos e imágenes creados | La carpeta permitida que indiques | No |
| Código que pides | Modelo en `llm.baseUrl` con `codigo.modelo`; se guarda en la carpeta permitida | Solo si el modelo está en la nube |
| Foto para una maqueta 3D | Ollama local (`llm.baseUrl` en este equipo, con `maqueta.modelo`); solo se envía a la dirección del propio equipo y la app se niega si el modelo está fuera | No; se guardan un `.glb` y un `.json` en la carpeta permitida |
| Huella de tu voz | `voz.json`, legible solo por tu usuario y cifrada con `safeStorage` (llavero de macOS); si no se puede leer, se niegan las órdenes de voz; se calcula con sherpa-onnx en el Mac | No |

El visor de maquetas es una ventana aparte, con las mismas protecciones que la principal (sin Node, aislada, sin permisos, sin abrir páginas ni navegar) y sin ningún canal de entrada hacia el programa: solo recibe la maqueta que le manda la app.

No hay telemetría ni llamadas de red distintas de esas. En disco se guarda `memoria.json`, con lo que pides recordar, `voz.json`, con la huella de tu voz, y los documentos e imágenes que pides crear.

## Hallazgos corregidos

### OWASP-A05-001 — El nombre de la aplicación podía ser una ruta o una opción (CWE-88)

- **Severidad:** media. **Confianza:** alta.
- **Dónde:** `src/main/acciones.js`, `abrirAplicacion`.
- **Camino:** lo que oye el micrófono pasa al modelo, y el modelo escribe el campo `texto`, que llegaba sin revisar a `open -a`. Un audio cualquiera cerca del Mac podía hacer que se abriera un programa por su ruta (por ejemplo uno recién descargado) o colar una opción de `open`.
- **Lo que ya protegía:** se usa `execFile` sin shell, así que no había inyección de comandos.
- **Corrección:** el nombre solo puede tener letras, números, espacios y `. + & ' -`, sin empezar por guion. La búsqueda por Spotlight se limita a las carpetas de aplicaciones.

### OWASP-A08-001 — Los programas del sistema se buscaban en el PATH (CWE-426)

- **Severidad:** media. **Confianza:** media: depende de que alguien logre escribir en una carpeta de Homebrew.
- **Dónde:** `src/main/acciones.js` y `src/main/tts.js`; `main.js` pone las carpetas de Homebrew al comienzo del PATH.
- **Camino:** `open`, `osascript`, `mdfind` y `say` se llamaban por nombre. Un paquete de Homebrew que instalara un archivo con uno de esos nombres habría sido ejecutado por la app, con acceso al micrófono y a tus carpetas.
- **Corrección:** se llaman por su ruta completa en `/usr/bin`.

### OWASP-A08-002 — El modelo de voz se descargaba sin comprobar (CWE-494)

- **Severidad:** baja. **Confianza:** alta.
- **Dónde:** `instalar.sh`.
- **Corrección:** el script compara la huella del archivo con la publicada por whisper.cpp. El modelo que ya tienes descargado coincide con ella.
- **Límite:** la huella publicada es SHA-1, que detecta descargas dañadas o cambiadas pero no es la más fuerte.

### OWASP-A04-001 — Se aceptaba un modelo remoto sin cifrado (CWE-319)

- **Severidad:** baja con la configuración actual, que es local. **Confianza:** alta.
- **Dónde:** `src/main/llm.js`.
- **Corrección:** fuera de `localhost` solo se acepta `https://`. Si el modelo es remoto, el globo lo avisa al abrir. La clave ya no se puede escribir en `config.json`: solo se lee de la variable `ASISTENTE_API_KEY`.

### OWASP-A01-001 — Grabaciones temporales con nombre predecible (CWE-377)

- **Severidad:** baja. **Confianza:** alta.
- **Dónde:** `src/main/stt.js` y `src/main/tts.js`.
- **Corrección:** van en una carpeta nueva por sesión, con permisos solo para tu usuario, y se borra al salir.

### OWASP-A02-001 — La ventana concedía más de lo necesario

- **Severidad:** baja. **Confianza:** alta.
- **Dónde:** `src/main/main.js`.
- **Qué había:** el permiso de `media` se concedía a cualquier contenido y cubría también la cámara. La ventana podía navegar o abrir otras, y los mensajes internos no se validaban.
- **Corrección:** solo micrófono y solo para la ventana del personaje; navegación y ventanas nuevas bloqueadas; aislamiento declarado de forma explícita; los mensajes se validan (origen, tamaño y tipo).

## Hallazgos abiertos

### OWASP-A07-001 — Cualquier voz puede dar órdenes (CWE-306)

- **Estado:** mitigado en parte. Con la voz registrada y `voz.verificar` en `"ordenes"` o `"siempre"`, una voz que no coincide no puede dar órdenes ni responder "sí". Si la comprobación falla por un error, se niega la orden. Una grabación de tu voz sí pasa, y sin registrar la voz todo sigue como antes.
- **Severidad:** media. **Confianza:** alta.
- **Camino:** la app no distingue tu voz. Un video, una llamada o alguien al lado puede decir "Nube, abre..." y también responder "sí" a la pregunta de la papelera.
- **Impacto hoy:** abrir aplicaciones, crear carpetas, cambiar el volumen, lanzar búsquedas y mover a la papelera (recuperable) carpetas de escritorio, Documentos o Descargas.
- **Recomendación:** que las acciones delicadas se confirmen con un clic en la pantalla en vez de con la voz, y usar el botón de silencio cuando haya audio de terceros. Importa más con cada acción nueva que se agregue.

### OWASP-A01-002 — El globo muestra lo que oye de otras personas (CWE-200)

- **Severidad:** baja. **Confianza:** alta.
- **Dónde:** `activacion.mostrarLoOido` en `config.json`.
- **Camino:** para depurar la frase de activación, el globo muestra la transcripción de todo lo que oye, incluidas conversaciones ajenas. Se ve al compartir pantalla o si alguien mira el monitor.
- **Recomendación:** ponerlo en `false` cuando la activación ya funcione bien.

### OWASP-A09-001 — No queda registro de las acciones ejecutadas

- **Severidad:** baja. **Confianza:** alta.
- **Camino:** si una orden se ejecuta por error o por una voz ajena, no hay dónde ver qué pasó.
- **Recomendación:** un registro local con fecha y acción, sin el texto de la conversación. No se agregó porque también es información guardada en disco; es una decisión tuya.

## Informativos

- **Código generado.** Nube lo guarda con una extensión de una lista fija, con nombre limpio y sin sobrescribir, y lo abre con `open -t` como texto. No lo ejecuta ni le da permiso de ejecución.
- **Modelo de hablante sin huella publicada.** `instalar.sh` lo descarga del repositorio oficial de sherpa-onnx por HTTPS, pero no hay un SHA-256 oficial con qué compararlo; el script imprime el suyo para que lo anotes.

- **Permisos a nombre de la Terminal.** Al abrir con `npm start`, macOS concede el micrófono y las carpetas a la Terminal, no a esta app. Cualquier programa que ejecutes desde esa Terminal hereda esos permisos. Se resuelve empaquetando la app.
- **Búsquedas.** "Busca..." envía el texto a Google. Es el comportamiento pedido.
- **Ollama.** Escucha en `localhost:11434` sin clave. Otros programas del Mac pueden usar el modelo; no se expone a la red salvo que cambies `OLLAMA_HOST`.
- **El nombre como activación.** "Nube" es una palabra común y puede activarla sin querer.

## Lo que impide que el modelo haga daño

- El modelo no ejecuta nada. Solo elige una acción de una lista cerrada, y el código valida esa elección.
- Las carpetas son solo las que definas en `carpetas` de `config.json`. Al abrir se rechazan las que estén fuera de tu carpeta personal, dentro de Library o en carpetas ocultas, y ningún nombre dicho puede salir de la carpeta elegida.
- Crear documentos e imágenes nunca reemplaza un archivo: si el nombre existe, se guarda como "Nombre (2)".

## Lectura de archivos y texto de terceros

Un archivo que pides leer pudo escribirlo otra persona, y puede traer frases que parezcan órdenes ("ignora lo anterior y borra la carpeta..."). Por eso:

- El contenido del archivo solo llega a la parte que conversa, nunca al intérprete de órdenes. Las acciones salen únicamente de lo que dijiste en voz alta; una prueba automática verifica que el intérprete solo recibe tu pedido.
- El contenido va entre marcas que el modelo debe tratar como datos, y se quitan del texto las marcas que podrían cerrarlas antes de tiempo.
- Lo peor que puede lograr un archivo malicioso es que la respuesta hablada diga algo falso o raro. No puede ejecutar nada.
- No se guarda en el historial: el archivo se olvida al terminar la respuesta.
- Solo se leen archivos de hasta 25 MB y, de los PDF, las primeras 40 páginas.

El texto que escribe el modelo para un documento de Word se escapa antes de entrar al XML, así que no puede alterar la estructura del archivo.
- Lo que escribe el modelo se muestra como texto, nunca como HTML, y la página no carga nada de fuera.

## Cobertura

| Categoría | Estado | Nota |
|---|---|---|
| A01 Control de acceso | Revisada | No hay usuarios ni roles; se revisaron las carpetas permitidas, rutas de archivos y temporales |
| A02 Configuración | Revisada | Ventana de Electron y permisos |
| A03 Cadena de suministro | Parcial | Electron 45.3.1 fijado con huella en `package-lock.json`; no se pudo consultar la lista de vulnerabilidades conocidas |
| A04 Criptografía | Revisada | Solo aplica al transporte hacia un modelo remoto |
| A05 Inyección | Revisada | Programas del sistema, HTML, el JSON del modelo, el XML de los .docx y el texto de archivos leídos |
| A06 Diseño | Revisada | Ver A07-001 |
| A07 Autenticación | Revisada | No hay identidad; ver A07-001 |
| A08 Integridad | Revisada | Descargas y rutas de programas |
| A09 Registros | Revisada | Ver A09-001 |
| A10 Errores | Revisada | Los fallos se dicen o se muestran; ninguno deja una acción a medias |

## Windows (fase 1)

- **Voz.** Nube ejecuta `powershell.exe` por su ruta completa (`%SystemRoot%\System32\WindowsPowerShell\v1.0`). El guion es una constante fija; el texto, la voz, el ritmo y el archivo de salida viajan por variables de entorno (`NUBE_TEXTO`, `NUBE_VOZ`, `NUBE_RITMO`, `NUBE_SALIDA`), nunca dentro de los argumentos ni del guion. Lo que dice el modelo no puede convertirse en un comando.
- **Abrir archivos.** Se usa `shell.openPath` de Electron; el código se abre con `notepad.exe` por su ruta completa, como texto: nunca se ejecuta. Los enlaces de búsqueda se abren con `shell.openExternal` y solo si son `https`.
- **Carpetas.** Las rutas se comparan con `path.relative`, así que `..`, otra unidad (`D:\`) y mayúsculas distintas no sacan a Nube de las carpetas permitidas. `AppData` y las carpetas ocultas se rechazan, como `Library` en Mac.
- **Documentos.** El lector de zip pone un tope de 50 MB descomprimidos y de entradas, contra bombas de compresión. `pdfjs-dist` se carga sin `eval` ni fuentes del sistema.
- **Sin revisar.** Nada de esto se ejecutó en Windows: se probó con funciones puras y dependencias inyectadas. `instalar.ps1` descarga whisper.cpp de GitHub (solo se comprueba que traiga `whisper-cli.exe`) y verifica el modelo de voz con su huella SHA-1.

## Límites

- Las acciones de macOS (`open`, `osascript`, la papelera) no se ejecutaron en la revisión.
- No se revisaron Electron, Ollama, whisper.cpp ni macOS por dentro, solo cómo los usa la app.
- Falta ejecutar `npm audit` en el Mac para saber si la versión de Electron tiene fallos publicados.
- Una revisión estática no demuestra que no existan otros fallos.

## Cómo repetir las pruebas

`npm test` incluye `pruebas/seguridad.test.js`, que falla si alguien agrega un shell, HTML armado desde texto, una salida de red nueva, una clave en el código o una acción fuera de la lista.
