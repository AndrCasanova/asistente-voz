# Asistente de voz

Personaje de escritorio para macOS (y, en una primera fase, Windows 11) que escucha por el micrófono, responde con voz y ejecuta órdenes sencillas en el computador.

## Instalar y abrir

**Windows 11.** Haz doble clic en `instalar.cmd`. Si faltan Node.js u Ollama, el instalador ofrece instalarlos con winget. Al terminar puede crear un acceso directo a Nube en el escritorio y abrirla. Después, abre Nube con doble clic en `iniciar.cmd` o en ese acceso directo.

**Mac.** Haz doble clic en `instalar.command` y luego, cada vez que quieras abrir Nube, en `iniciar.command`. La primera vez macOS puede bloquearlos porque no vienen de la tienda: haz clic derecho sobre el archivo, elige Abrir y confirma en el aviso.

`instalar.sh` necesita [Homebrew](https://brew.sh). Instala whisper.cpp y Ollama, descarga el modelo de voz (unos 470 MB), el que reconoce tu voz (unos 27 MB) y los modelos de Ollama que `scripts/recomendar.js` elige para tu equipo (conversación, programación y visión).

La primera vez macOS pide permiso de micrófono. El permiso queda a nombre de la app desde la que se abre Nube (Terminal, iTerm o VS Code).

**Alternativa con la terminal.**

```
bash instalar.sh
npm start
```

En Windows, desde PowerShell (`-SinPreguntas` responde que sí a todo, salvo al acceso directo):

```
powershell -ExecutionPolicy Bypass -File .\instalar.ps1
npm start
```

## Instalar más modelos desde Ajustes

En Ajustes, debajo de cada tarea, aparece "Otros modelos que puedes instalar" con una etiqueta que dice si cabe en tu equipo. Pulsa Instalar y verás el avance; puedes cancelar. Al terminar, el modelo aparece en la lista para elegirlo. Solo se pueden bajar los modelos de esa lista. Los que no son los recomendados no están evaluados con las órdenes de Nube o las maquetas, y Nube nunca los elige sola. Los modelos de oído los descarga el instalador.

## Windows (fase 1)

Nube también abre en Windows 11 (x64). Esta primera fase cubre lo esencial; lo demás llega en la fase 2.

**Requisitos.** [Node.js](https://nodejs.org) (`winget install OpenJS.NodeJS.LTS`) y [Ollama](https://ollama.com) (`winget install Ollama.Ollama`). Cierra y abre PowerShell después de instalarlos.

**Instalar a mano.** Si prefieres PowerShell en lugar del doble clic:

1. Abre **PowerShell** (no cmd).
2. Ve a la carpeta de Nube. Si la descargaste de GitHub como zip y la descomprimiste en Descargas, se llama `asistente-voz-main`: `cd "$env:USERPROFILE\Downloads\asistente-voz-main"`. Si tiene otro nombre o está en otro lugar, usa la ruta real.
3. Ejecuta el instalador: `powershell -ExecutionPolicy Bypass -File .\instalar.ps1`
4. Cuando termine, abre el asistente con `npm start` desde esa misma carpeta.

Al copiar comandos, no incluyas el `PS C:\...>` ni el `>` del inicio de la línea.

`instalar.ps1` descarga whisper.cpp a `herramientas\whisper` (busca el zip de Windows en los releases del repositorio oficial; el release estable a veces solo trae el código fuente), el modelo de voz (unos 470 MB, con su huella comprobada) y el que reconoce tu voz (con su huella SHA-256), baja con `ollama pull` los modelos que `scripts/recomendar.js` elige para tu equipo e instala los paquetes de npm. Si no hay `config.json`, crea uno sin nombres de modelos para que Nube elija sola. Las descargas muestran su avance. Puedes volver a ejecutarlo sin problema: salta lo que ya está.

Si antes bajaste a mano `voxceleb_resnet34_LM.onnx` desde Hugging Face, no sirve con sherpa-onnx: vuelve a ejecutar el instalador, que baja el modelo correcto (`wespeaker_en_voxceleb_resnet34_LM.onnx`). Después puedes borrar el otro archivo.

**Qué funciona.** Conversar, oírte (whisper.cpp), hablar, reconocer tu voz, leer y crear archivos y documentos de Word, escribir código (se abre en el Bloc de notas, nunca se ejecuta) y maquetas 3D. Los PDF se leen con `pdfjs-dist` y los `.docx`, `.odt` y `.rtf`, con lectores propios; los `.doc` antiguos no: guárdalos como `.docx`.

**Qué todavía no.** Crear imágenes con Draw Things, abrir aplicaciones y cambiar el volumen. Nube responde con una frase que lo dice (fase 2).

**Voz en español.** Nube habla con las voces que trae Windows. Si no tienes ninguna en español, agrégala en Configuración > Hora e idioma > Voz. Si `tts.voz` coincide con parte del nombre de una voz instalada (por ejemplo `Sabina`) usa esa; si no, la primera en español.

**Rendimiento.** En un equipo con gráfica integrada (por ejemplo, Ryzen con Radeon), Ollama usa el procesador. Activar Vulkan es opcional y todavía experimental; Nube elige los modelos pensando en el procesador.

**Un `config.json` copiado de un Mac** con nombres de modelos los fija, aunque no quepan en este equipo. Lo mejor es dejarlo sin modelos o cambiarlos desde Ajustes. Las rutas `~/Desktop`, `~/Documents` y `~/Downloads` apuntan a las carpetas reales de Windows, aunque estén en OneDrive.

**Medir tiempos.** En PowerShell: `$env:ASISTENTE_TIEMPOS=1; npm start`.

## Cómo funciona

1. `entrada-de-voz.js` detecta por volumen cuándo empieza y termina una frase.
2. `stt.js` la transcribe con whisper.cpp, en el Mac.
3. `llm.js` pide la respuesta al modelo y la recibe palabra por palabra.
4. `tts.js` convierte cada frase en audio con la voz de macOS apenas está completa.
5. `salida-de-audio.js` reproduce las frases en orden y `personaje2d.js` abre la boca según el volumen.

Mientras el personaje piensa o habla, no escucha. Interrumpirlo a mitad de frase queda para la fase 4.

## Frase de activación

El personaje solo responde cuando lo nombran. Sirve "Nube", "Hey Nube", "Hola Nube" o cualquier frase que traiga el nombre. Todo lo demás que oiga lo transcribe en el Mac y lo descarta.

- "Nube, ¿qué hora es?" responde directamente.
- "Hey Nube" a secas contesta "¿Sí?" y espera la pregunta.
- Después de cada respuesta queda atenta `segundosDeConversacion` segundos (orejas levantadas) para seguir hablando sin nombrarla. Con `0` hay que nombrarla siempre.

Cuando oye algo y no reacciona, el globo muestra lo que entendió (se apaga con `"mostrarLoOido": false`). Si Whisper escribe el nombre de otra forma, agrégala en `config.json`:

```
"activacion": { "frase": "nube", "variantes": ["no ve", "nuevo"], "segundosDeConversacion": 12 }
```

Ya acepta sola las formas a una letra de distancia que empiecen igual ("nuve", "nubes"). Con `"frase": ""` responde a todo.

## Escribirle

Debajo del personaje hay un campo de texto: escribe y pulsa Enter. Lo escrito siempre es para ella, así que no hace falta la frase de activación, y entiende lo mismo que por voz (preguntas, órdenes, leer archivos, crear documentos e imágenes). Responde hablando, igual que siempre.

Mientras responde, el campo se desactiva; al terminar, el cursor vuelve a él para seguir escribiendo. Escape lo suelta. Cada mensaje admite hasta 500 caracteres.

## Órdenes

| Se le puede pedir | Ejemplo |
|---|---|
| Abrir una aplicación | "Oye Nube, abre Safari" |
| Crear una carpeta | "crea una carpeta llamada Tareas en Documentos" |
| Abrir una carpeta | "abre la carpeta de Descargas" |
| Mover algo a la papelera | "borra la carpeta Pruebas del escritorio" |
| Buscar en internet | "busca el clima en Popayán" |
| Cambiar el volumen | "baja el volumen", "quita el sonido" |

Las carpetas solo pueden estar en el escritorio, Documentos o Descargas; si no dices dónde, usa el escritorio.

Cómo se decide:

1. `ordenes.js` mira si la frase trae palabras de orden (abre, carpeta, busca, volumen...). Si no, va directo a la conversación.
2. Si las trae, le pide al modelo que la convierta en un JSON con una acción de la lista. El modelo no ejecuta nada ni redacta la respuesta.
3. `acciones.js` ejecuta la acción y devuelve la frase que se dice en voz alta. "Listo" solo se dice cuando el sistema terminó sin error.

Mover a la papelera pide confirmación: pregunta, y solo actúa si la respuesta siguiente es un sí. Lo movido se puede recuperar desde la papelera.

La primera vez que toque el escritorio, Documentos o Descargas, macOS pedirá permiso para la Terminal.

Para agregar una acción: su función en `acciones.js`, su nombre en las listas de `ordenes.js` y un ejemplo en las instrucciones del intérprete.

## Mover archivos y escribir correos

| Se le puede pedir | Ejemplo |
|---|---|
| Mover un archivo | "mueve el informe de descargas a documentos", "pasa la foto del viaje al escritorio" |
| Escribir un correo | "escríbele un correo a juan arroba gmail punto com diciendo que mañana llego tarde", "manda un mail a mamá preguntando cómo sigue" |

Mover pide confirmación. Busca cualquier tipo de archivo por nombre aproximado, en la carpeta que digas o, si no dices cuál, en todas las permitidas. Solo mueve archivos (no carpetas ni enlaces) entre las carpetas de `config.json`, y si el nombre ya existe en el destino no lo pisa: lo deja como `informe (2).pdf`.

Con el correo, Nube nunca envía nada: abre un borrador en tu aplicación de correo (con `mailto:`) con el destinatario, el asunto y el cuerpo que sacó de lo que dictaste. Tú lo revisas y lo envías. Si dices un nombre en vez de una dirección, lo busca en `correo.contactos` de `config.json`:

```json
"correo": {
  "contactos": { "mamá": "mama@ejemplo.com", "juan": "juan@gmail.com" }
}
```

Si el nombre no está, el borrador se abre sin destinatario y te lo dice. Los mensajes muy largos se recortan porque Windows no abre enlaces `mailto:` de más de unos 1.800 caracteres.

## Archivos, documentos e imágenes

| Se le puede pedir | Ejemplo |
|---|---|
| Leer o resumir un archivo | "Nube, resume el PDF del parcial", "¿qué dice notas.md sobre la reunión?" |
| Crear un documento de Word | "hazme un Word sobre el ciclo del agua y guárdalo en documentos" |
| Crear una imagen | "dibújame un lobo azul aullándole a la luna" |

**Carpetas permitidas.** Nube solo lee, crea y borra en las carpetas de `carpetas` en `config.json`. Puedes agregar las tuyas con el nombre que dirás en voz alta:

```
"carpetas": {
  "escritorio": "~/Desktop",
  "documentos": "~/Documents",
  "descargas": "~/Downloads",
  "diplomado": "~/Documents/Diplomado"
}
```

Deben estar dentro de tu carpeta personal; las que no, se ignoran y se avisa al abrir.

**Leer.** Entiende `.md`, `.txt`, `.pdf`, `.docx`, `.doc`, `.rtf` y `.odt`, sin instalar nada: los PDF se leen con PDFKit y los de Word con `textutil`, que vienen con macOS. Antes de buscar te pregunta («¿Busco «parcial» en Escritorio, Documentos y Descargas?»); se apaga con `"archivos": { "confirmarBusqueda": false }` en `config.json`. Si no dices la carpeta, busca en todas, y también en sus subcarpetas (hasta tres niveles; ignora las ocultas y los enlaces simbólicos). Busca por parecido: no importan tildes ni mayúsculas, perdona una letra mal escrita y entiende el tipo («el pdf del parcial»). Si encuentra varios parecidos, te dice hasta tres y te pregunta cuál leer: responde «el segundo», «dos», «el último» o parte del nombre o de la carpeta. De un archivo largo lee solo el comienzo (unas 1.800 palabras) y te lo dice. Los PDF escaneados no tienen texto y no se pueden leer.

**Documentos.** El modelo redacta unas 350 palabras con título, secciones y listas, y la app arma el `.docx` y lo abre. `documentos.tokens` limita el largo. Tarda entre 20 y 40 segundos con el modelo local.

**Imágenes.** Necesitan [Draw Things](https://drawthings.ai), gratis en la App Store:

1. Instálalo, ábrelo y descarga un modelo de **Stable Diffusion 1.5** (en 8 GB de memoria es lo que cabe).
2. En sus ajustes, activa el servidor HTTP en el puerto 7860.
3. Déjalo abierto mientras uses a Nube.

Antes de pintar, Nube saca de la memoria el modelo de lenguaje para hacerle espacio; la siguiente respuesta tarda un poco más mientras vuelve a cargarse. Cada imagen de 512×512 tarda entre 20 y 40 segundos en un M1. El tamaño y los pasos se cambian en `imagen`.

## Programar

- "Nube, prográmame una calculadora en Python"
- "Nube, hazme un script que renombre fotos y guárdalo en documentos"
- "Nube, escribe una página web con un botón que cambie de color"

Para el código usa otro modelo, `qwen2.5-coder:3b`, que Ollama carga solo cuando hace falta. Nube guarda el archivo en la carpeta permitida, con la extensión del lenguaje, y lo abre en el editor de texto. **Nunca lo ejecuta**: revísalo tú antes de correrlo.

Si no dices el lenguaje, escribe Python. El modelo se cambia en `codigo.modelo`; `qwen2.5-coder:7b` programa mejor pero en 8 GB de memoria no cabe junto con el resto. La licencia de la versión 3b es solo para uso no comercial; la 1.5b y la 7b son Apache 2.0.

## Maquetas 3D

Nube convierte una foto en una maqueta 3D hecha de piezas simples (cajas, esferas, cilindros, conos, toros y volúmenes que cambian de sección), y la muestra en una ventana que puedes girar con el ratón.

**Cómo pedirla.**

- Por voz o escribiendo: "hazme una maqueta 3D de la foto del gato", "convierte en 3D la foto perro de descargas". Nube busca una foto `.jpg`, `.jpeg` o `.png` con ese nombre en tus carpetas permitidas y te pregunta antes de empezar. Si no la encuentra, te ofrece diseñarla solo con lo que dijiste ("haz un modelo 3D de una silla").
- Arrastrando una foto PNG o JPG (hasta 8 MB) sobre la ventana de Nube. También te pregunta antes.
- Para cambiarla: "a la maqueta hazle la cabeza más grande". Ajusta la última maqueta de esta sesión sin volver a mirar la foto.

**Qué esperar.** En el laboratorio, con el modelo `qwen3-vl:4b-instruct` en un MacBook Air M1 de 8 GB, una maqueta tardó 281 s: solo el 62 % del modelo cupo en la GPU y escribió a 7,9 tokens por segundo. Nube la prepara para que quepa entera en la GPU (ver abajo); el tiempo real en tu Mac lo da `npm run medir-maqueta`. Mientras tanto Nube no conversa; el globo muestra cuántos tokens lleva y a qué ritmo, y un clic sobre el personaje cancela. Si el primer diseño no cumple las reglas, hace un segundo intento.

**Qué sale.** Es una aproximación hecha de piezas que diseña el modelo mirando la foto; no es fotogrametría y las partes ocultas son suposiciones (el visor muestra qué observó y qué infirió). Se guardan dos archivos en la carpeta de la foto (o en el escritorio si no hubo foto, o en la carpeta que digas): `Maqueta <nombre> <fecha>.glb`, con colores, que abren Vista Previa, Blender y casi cualquier visor 3D, y `Maqueta <nombre> <fecha>.json`, con el diseño validado.

**Configuración.** El modelo y el largo máximo se cambian en `config.json`; esto es lo que usa si no escribes nada:

```
"maqueta": {
  "modelo": "qwen3-vl:4b-instruct",
  "tokens": 3000,
  "ladoMaximo": 768,
  "reintentar": true
}
```

**Ajustes para un Mac de 8 GB.** En Apple Silicon la GPU usa la misma memoria que todo lo demás, y la parte del modelo que no cabe corre en la CPU, mucho más despacio. Por eso, mientras hace una maqueta, Nube:

- saca de la memoria todos los demás modelos de Ollama (el de conversación y el de programación, que Ollama deja cargado 5 minutos), el servidor de whisper y, al terminar, también el de visión;
- pausa el dibujo del personaje, que usa la misma GPU;
- reduce la foto a 768 px en su lado mayor (`ladoMaximo`): cada 32 × 32 px son un token de imagen, así que una foto de 768 × 576 cuesta unos 430 tokens;
- reserva solo el contexto que el pedido necesita, en vez de 8192 fijos: en este modelo cada token de contexto ocupa unos 144 KB, y 8192 son 1,2 GB;
- le pide al modelo el JSON en una sola línea, porque cada espacio y salto de línea es un token que escribe despacio.

Las imágenes usan el mismo modo de memoria libre: mientras Draw Things pinta, Nube suelta los modelos de Ollama, apaga el servidor de whisper y pausa el dibujo del personaje; al terminar vuelven el oído y el personaje, y Ollama carga el modelo de conversación cuando lo vuelves a necesitar. El visor de maquetas solo dibuja mientras la maqueta gira (unos segundos tras abrirla) o la mueves, y deja de girar si cambias de ventana.

Con `ASISTENTE_TIEMPOS=1 npm start` la terminal muestra, después de cada maqueta, la carga, la lectura y la escritura en tokens por segundo, el contexto reservado y el porcentaje del modelo que quedó en la GPU.

**Medir en tu Mac.** Con Nube cerrada, `npm run medir-maqueta -- foto.jpg --comparar` hace dos maquetas de la misma foto, una como el laboratorio y otra con estos ajustes, y muestra las dos mediciones lado a lado (tarda unos 10 minutos). Sin `--comparar` mide solo los ajustes de Nube.

**Opcional: caché más pequeña en Ollama.** Si aun así el modelo no queda al 100 % en la GPU, Ollama puede guardar la caché en 8 bits, que ocupa más o menos la mitad, con muy poca pérdida de precisión; solo funciona con Flash Attention activado. Es un ajuste de Ollama, no de Nube, y vale para todos los modelos:

```
launchctl setenv OLLAMA_FLASH_ATTENTION 1
launchctl setenv OLLAMA_KV_CACHE_TYPE q8_0
```

Después cierra Ollama desde la barra de menús y ábrelo otra vez. Para deshacerlo: `launchctl unsetenv OLLAMA_KV_CACHE_TYPE` y reinicia Ollama.

El modelo se descarga con `instalar.sh` o con `ollama pull qwen3-vl:4b-instruct`, y solo se usa en este equipo.

**Crédito.** Las instrucciones al modelo, el esquema, las reglas de validación y el compilador de piezas a mallas están copiados y portados a JavaScript (`src/main/maqueta.js`) del laboratorio_3d_ia del Diplomado en IA generativa local.

## Reconocer tu voz

Pulsa **Mi voz** y lee en voz alta las cinco frases que aparecen en el globo. Nube revisa cada frase (si salió muy corta, muy bajita o saturada, te pide repetirla) y, al final, si alguna sonó distinta a las demás, te pide repetir solo esa, hasta dos veces. Nube guarda una huella de tu voz y desde ese momento:

| `voz.verificar` | Qué pasa con otra voz |
|---|---|
| `"ordenes"` (por defecto) | Puede conversar, pero Nube no le obedece órdenes ni confirmaciones |
| `"siempre"` | Nube la ignora |
| `"nunca"` | No se comprueba |

Lo que escribes en la caja de texto siempre se obedece, porque viene de tu teclado.

Si Nube no te reconoce o reconoce a otros, ajusta `voz.umbral`. Por defecto es `"auto"`: usa el umbral calculado al registrarte (entre 0,45 y 0,70) o 0,55 si tu huella es antigua. También puedes fijar un número (más alto es más estricto); si ya tienes `0.55` en `config.json`, cámbialo a `"auto"` para aprovechar la calibración. Abre la app con `ASISTENTE_TIEMPOS=1 npm start` y la terminal muestra el puntaje de cada frase. Para que olvide tu voz, borra `voz.json`.

La huella es un dato biométrico: se queda en `voz.json`, cifrada con el llavero de macOS y legible solo por tu usuario, y no sale del equipo. Si no se puede leer, Nube niega las órdenes de voz y te pide registrarla de nuevo con **Mi voz**. No es una contraseña: una grabación de tu voz también pasa.

## Personalidad y memoria

- `personalidad` y `usuario` en `config.json` definen cómo habla y cómo te llama.
- "Nube, recuerda que..." guarda el dato en `memoria.json`, un archivo de texto en esta carpeta que puedes abrir y editar. "Olvida lo de..." lo quita y "olvida todo" lo vacía, con confirmación.
- Solo guarda lo que le pides recordar; el resto de la conversación se pierde al cerrar.
- `llm.tokensPorRespuesta` limita el largo de cada respuesta.

Un clic sobre el personaje mientras piensa o habla lo interrumpe.

## Rapidez

- Al abrir, la app arranca `whisper-server` (viene con whisper.cpp) y deja el modelo de voz cargado. Si no está instalado, usa `whisper-cli`, que lo carga en cada frase. Se apaga con `"servidor": ""` en `stt`.
- Para ver cuánto tarda cada etapa de un turno, abre con `ASISTENTE_TIEMPOS=1 npm start` y mira la Terminal.

## Comparar modelos

```
npm run evaluar
```

Pasa 24 frases por el modelo configurado y dice cuántas órdenes entendió, cuánto tardó y si respeta la etiqueta de emoción. Para probar otro modelo: descárgalo con `ollama pull`, cambia `llm.modelo` y vuelve a ejecutar.

## Modelo 3D

Si `personaje.modelo` en `config.json` apunta a un archivo VRM (ahora `reika.vrm`), la app lo muestra en lugar del dibujo. Necesita dos bibliotecas:

```
npm install three @pixiv/three-vrm
```

`personaje3d.js` mueve el modelo: la cabeza y los ojos siguen el cursor, la boca se abre con la voz y las emociones usan las expresiones estándar del VRM (happy, sad, angry, surprised). Del dibujo 2D solo quedan el aro de "escuchando" y los puntos de "pensando". Sin el archivo o sin las bibliotecas, se ve el dibujo de siempre.

El encuadre se ajusta con las constantes del comienzo de `personaje3d.js` (distancia de la cámara, altura y caída de los brazos).

## Reacciones del personaje

- Sigue el cursor con la mirada y la cabeza, esté donde esté en la pantalla.
- Un clic sobre el personaje es una caricia. Arrastrarlo mueve la ventana.
- El modelo abre cada respuesta con una etiqueta (`[alegre]`, `[triste]`, `[sorprendida]`, `[enojada]` o `[neutral]`) que cambia la expresión y no se lee en voz alta. La emoción se nota fuerte unos segundos y luego queda un rastro; la sorpresa se va del todo.
- Al abrir la app entra caminando desde la derecha y saluda. También saluda cuando le dices "hola". Si en macOS tienes activado "Reducir movimiento", aparece sin entrar.
- Con el modelo 3D mueve las manos: delante del pecho mientras habla, en el mentón mientras piensa y arriba cuando se sorprende. Si se alegra, da dos saltitos y festeja con las manos, como mucho una vez cada 20 segundos. Si se enoja, cruza los brazos hasta que se le pasa. Al saludar, festejar y hablar muestra la palma al frente, y los dedos quedan un poco doblados. Cada articulación se mueve como un resorte y la mano llega un instante después que el brazo, para que no se vea mecánico. Las poses están en `src/renderer/gestos.js`, en radianes; se ajustaron para `reika.vrm` y otro modelo puede necesitar otros números.
- La boca la abren las sílabas solo mientras habla. Mientras dura una emoción, las sílabas abren menos, porque en los modelos de VRoid la alegría y la sorpresa ya abren la boca.

`personaje2d.js` es lo único que sabe dibujar. El resto de la app le habla con `ponerEstado()`, `ponerEmocion()`, `mirarHacia()`, `acariciar()` y `nivelDeVoz`, así que un personaje 3D que ofrezca lo mismo lo puede reemplazar.

## Modelos según el equipo

Al abrir, Nube mira la memoria y la gráfica del equipo y elige un modelo para cada tarea. Si el recomendado no está descargado, usa el mejor de los instalados que quepa.

| Equipo | Conversación | Programación | Visión (maquetas) | Oído |
|---|---|---|---|---|
| Mac M1, 8 GB | llama3.2:3b | qwen2.5-coder:3b | qwen3-vl:4b-instruct | small |
| Windows con gráfica integrada, 16 GB | llama3.2:3b | qwen2.5-coder:7b | qwen3-vl:4b-instruct | small |
| 16 GB con GPU NVIDIA | llama3.2:3b | qwen2.5-coder:7b | qwen3-vl:8b-instruct | medium |
| 4 GB | llama3.2:1b | qwen2.5-coder:1.5b | qwen3-vl:2b-instruct | base |

La conversación no sube de llama3.2:3b por defecto: el intérprete de órdenes está evaluado con ese modelo. Las gráficas integradas de AMD e Intel en Windows se tratan como procesador, por eso la visión de 8b y el oído `medium` piden Apple Silicon o NVIDIA.

El botón **Ajustes** abre una ventana con los datos del equipo y un selector por tarea: "Automático" o un modelo instalado. Al pulsar Guardar el cambio se usa de inmediato, sin reiniciar. Lo elegido queda en `modelos.json` (no se sube a git); `"auto"` es lo mismo que no elegir:

```
{ "conversacion": "auto", "programacion": "qwen2.5-coder:7b", "vision": "auto", "oido": "base" }
```

Precedencia por tarea: `modelos.json` (incluido `"auto"`), después `config.json` (`llm.modelo`, `codigo.modelo`, `maqueta.modelo`, `stt.modelo`) y por último el automático. Para dejar que Nube elija sola donde `config.json` fija un modelo, elige "Automático" en Ajustes.

Lo que falte, Ajustes lo dice: para Ollama, `ollama pull nombre-del-modelo`; para el oído, el archivo `modelos/ggml-small.bin` (o `base`, `medium`) de whisper.cpp.

## Configuración

Todo está en `config.json`. Ese archivo es tuyo (tu nombre, tus carpetas) y no se sube al repositorio: `instalar.sh` e `instalar.ps1` lo crean a partir de `config.ejemplo.json`, y si falta, Nube arranca con el ejemplo. Escribe tu nombre en `"usuario"`.

Tampoco se suben `voz.json` (tu huella de voz), `memoria.json`, `modelos.json`, los modelos descargados ni tu personaje `.vrm`: están en `.gitignore`.

**Cambiar el cerebro.** Cualquier servicio con API compatible con OpenAI sirve. Cambia `baseUrl` y `modelo`. Fuera de este equipo la dirección debe ser `https://`, y la clave solo se lee de una variable de entorno, para que no quede en un archivo:

```
ASISTENTE_API_KEY=tu-clave npm start
```

**Cambiar la voz.** `say -v '?' | grep es_` lista las voces en español instaladas. En Ajustes del Sistema > Accesibilidad > Contenido hablado se descargan las versiones "mejorada" y "premium", que suenan bastante mejor que la básica.

**Si transcribe lento.** Cambia `stt.modelo` a `modelos/ggml-base.bin` (hay que descargarlo del mismo repositorio que usa `instalar.sh`). Es más rápido y entiende un poco peor.

## Seguridad

`SEGURIDAD.md` explica a dónde va cada dato, qué se revisó y qué riesgos quedan abiertos.

## Pruebas

```
npm test
```

Cubren el texto, la frase de activación, la interpretación de órdenes, las acciones sobre carpetas, la lectura de archivos, los documentos de Word, el cliente de imágenes y los controles de seguridad. Dos pruebas (PDF y Word) solo corren en macOS, porque usan PDFKit y `textutil`. Lo de Windows (rutas, lectores de documentos, voz con PowerShell, búsqueda de whisper.cpp) se prueba con funciones puras y dependencias inyectadas; el micrófono, la ventana, la voz y las acciones propias de cada sistema solo se pueden probar abriendo la app.
