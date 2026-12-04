[Volver al README](../README.md)

# Uso

Todo lo que Nube entiende y cómo lo hace. Lo que depende del sistema lo dice cada sección; la tabla resumen está en el README.

## Cómo funciona

1. `entrada-de-voz.js` detecta por volumen cuándo empieza y termina una frase.
2. `stt.js` la transcribe con whisper.cpp, en tu equipo.
3. `llm.js` pide la respuesta al modelo y la recibe palabra por palabra.
4. `tts.js` convierte cada frase en audio con la voz del sistema (`say` en Mac, System.Speech en Windows) apenas está completa.
5. `salida-de-audio.js` reproduce las frases en orden y `esfera.js` (o el modelo 3D) reacciona al volumen.

Mientras el personaje piensa o habla, no escucha. Un clic sobre el personaje lo interrumpe.

Al abrir, la app arranca `whisper-server` (viene con whisper.cpp) y deja el modelo de voz cargado. Si no está instalado, usa `whisper-cli`, que lo carga en cada frase. El servidor se apaga con `"servidor": ""` en `stt`.

## Frase de activación

El personaje solo responde cuando lo nombran. Sirve "Nube", "Hey Nube", "Hola Nube" o cualquier frase que traiga el nombre. Todo lo demás que oiga lo transcribe en tu equipo y lo descarta.

- "Nube, ¿qué hora es?" responde directamente.
- "Hey Nube" a secas contesta "¿Sí?" y espera la pregunta.
- Después de cada respuesta queda atenta unos segundos (orejas levantadas) para seguir hablando sin nombrarla.

Para cambiar la frase, las variantes o los segundos, mira [`configuracion.md`](configuracion.md#frase-de-activación).

## Escribirle

Debajo del personaje hay un campo de texto: escribe y pulsa Enter. Lo escrito siempre es para ella, así que no hace falta la frase de activación, y entiende lo mismo que por voz (preguntas, órdenes, leer archivos, crear documentos e imágenes). Responde hablando, igual que siempre.

Mientras responde, el campo se desactiva; al terminar, el cursor vuelve a él para seguir escribiendo. Escape lo suelta. Cada mensaje admite hasta 500 caracteres.

## Órdenes

| Se le puede pedir | Ejemplo | Sistema |
|---|---|---|
| Abrir una aplicación | "Oye Nube, abre Safari" | Solo Mac |
| Crear una carpeta | "crea una carpeta llamada Tareas en Documentos" | Ambos |
| Abrir una carpeta | "abre la carpeta de Descargas" | Ambos |
| Mover algo a la papelera | "borra la carpeta Pruebas del escritorio" | Ambos |
| Buscar en internet | "busca el clima en Popayán" | Ambos |
| Cambiar el volumen | "baja el volumen", "quita el sonido" | Solo Mac |

Las carpetas solo pueden estar en las carpetas permitidas (por defecto el escritorio, Documentos y Descargas); si no dices dónde, usa el escritorio.

Cómo se decide:

1. `ordenes.js` mira si la frase trae palabras de orden (abre, carpeta, busca, volumen...). Si no, va directo a la conversación.
2. Si las trae, le pide al modelo que la convierta en un JSON con una acción de la lista. El modelo no ejecuta nada ni redacta la respuesta.
3. `acciones.js` ejecuta la acción y devuelve la frase que se dice en voz alta. "Listo" solo se dice cuando el sistema terminó sin error.

Mover a la papelera pide confirmación: pregunta, y solo actúa si la respuesta siguiente es un sí. Lo movido se puede recuperar desde la papelera.

La primera vez que toque el escritorio, Documentos o Descargas, macOS pedirá permiso para la Terminal. En Windows no hay ese aviso; si el sistema niega el acceso a una carpeta, Nube lo dice.

Para agregar una acción: su función en `acciones.js`, su nombre en las listas de `ordenes.js` y un ejemplo en las instrucciones del intérprete.

## Mover archivos y escribir correos

| Se le puede pedir | Ejemplo |
|---|---|
| Mover un archivo | "mueve el informe de descargas a documentos", "pasa la foto del viaje al escritorio" |
| Preparar un borrador de correo | "escríbele un correo a juan arroba gmail punto com diciendo que mañana llego tarde", "prepara un correo para mamá preguntando cómo sigue" |
| Enviar un correo con Gmail | "envíale un correo a juan arroba gmail punto com diciendo que llego tarde", "manda un correo a mamá preguntando cómo sigue" |
| Revisar el correo | "revisa mi correo", "¿tengo correos nuevos?", "lee mi bandeja de entrada" |

Mover pide confirmación. Busca cualquier tipo de archivo por nombre aproximado, en la carpeta que digas o, si no dices cuál, en todas las permitidas. Solo mueve archivos (no carpetas ni enlaces) entre las carpetas permitidas, y si el nombre ya existe en el destino no lo pisa: lo deja como `informe (2).pdf`.

Al pedirle que *escriba*, *prepare* o *redacte* un correo, Nube nunca envía nada: abre un borrador en tu aplicación de correo (con `mailto:`) con el destinatario, el asunto y el cuerpo que sacó de lo que dictaste. Tú lo revisas y lo envías. Si dices un nombre en vez de una dirección, lo busca en `correo.contactos` (mira [`configuracion.md`](configuracion.md#correo-y-contactos)). Si el nombre no está, el borrador se abre sin destinatario y te lo dice. Los mensajes muy largos se recortan porque Windows no abre enlaces `mailto:` de más de unos 1.800 caracteres.

## Gmail

Con tu cuenta de Gmail conectada, Nube puede leer y resumir tus últimos correos y enviar uno cuando tú pulses un botón. Si no la conectas, "envíale un correo..." sigue haciendo un borrador como siempre.

### Conectar la cuenta

1. Activa la verificación en dos pasos en tu cuenta de Google. Sin ella, Google no deja crear contraseñas de aplicación.
2. Entra a `myaccount.google.com/apppasswords` (en Ajustes hay un botón «Crear contraseña de aplicación» que abre esa página) y crea una contraseña. Google te muestra 16 letras en cuatro grupos.
3. Abre Ajustes, sección «Correo de Gmail», escribe tu dirección y esas 16 letras (con o sin espacios) y pulsa «Guardar». Después pulsa «Probar conexión»: debe decir «Conexión correcta».

No sirve tu contraseña normal de Google. La contraseña de aplicación se guarda cifrada en este equipo (en `correo.json`, dentro de la carpeta de datos de la app, con el llavero del sistema); si el equipo no puede cifrarla, no se guarda. Nunca se le muestra al modelo, no aparece en la ventana ni en los registros. «Quitar cuenta» borra ese archivo. Las cuentas que no son de Gmail solo funcionan si son de Google Workspace, y Nube lo avisa al guardar.

### Qué decirle

- **Leer:** "Nube, revisa mi correo." Dice de quién son los últimos cinco correos y sus asuntos, y pregunta cuál resumir. Puedes contestar "el segundo", "el cuarto", "el último" o parte del nombre ("el del banco"). Resume en dos o tres frases y muestra en el globo de quién era y el asunto.
- **Enviar:** "Nube, envíale un correo a juan arroba gmail punto com diciendo que llego tarde" o "manda un correo a mamá preguntando cómo sigue". Los nombres se buscan en `correo.contactos`. Nube redacta el correo y abre una ventana para que lo revises; ahí puedes cambiar el asunto y el mensaje.

### Qué hace y qué no hace

- No envía nada sin que pulses «Enviar» en la ventana de revisión. Decir "sí" no basta, y cerrar la ventana cancela el correo. Desde esa ventana también puedes pulsar «Abrir como borrador» para terminarlo en tu aplicación de correo.
- El destinatario y la cuenta de origen no se pueden cambiar en la ventana. Si el destinatario no está claro, Nube pregunta la dirección y no abre nada.
- Es un solo destinatario por correo, de hasta 2.500 caracteres, y como máximo 10 envíos por hora.
- No reintenta. Si la conexión falla después de mandar el mensaje, Nube no sabe si salió y te dice «revisa Enviados antes de repetir». "Google aceptó el correo" significa que el servidor lo recibió, no que ya llegó.
- Para leer solo mira la bandeja de entrada, en modo solo lectura: no marca nada como leído, no mueve ni borra. Lee los cinco más recientes, solo texto (sin adjuntos ni imágenes), y no abre correos de 100.000 bytes o más.
- El texto de un correo es de otra persona: Nube solo lo resume y no obedece lo que diga (por ejemplo "responde a este correo" o "envía tu contraseña").

### Revocar el acceso

En `myaccount.google.com/apppasswords` borra la contraseña que creaste para Nube. Deja de funcionar al instante, aunque siga guardada en el equipo. Luego puedes pulsar «Quitar cuenta» en Ajustes.

## Archivos, documentos e imágenes

| Se le puede pedir | Ejemplo |
|---|---|
| Leer o resumir un archivo | "Nube, resume el PDF del parcial", "¿qué dice notas.md sobre la reunión?" |
| Crear un documento de Word | "hazme un Word sobre el ciclo del agua y guárdalo en documentos" |
| Crear una imagen (solo Mac) | "dibújame un lobo azul aullándole a la luna" |

Nube solo lee, crea y borra en las carpetas permitidas. Cómo agregar las tuyas está en [`configuracion.md`](configuracion.md#carpetas-permitidas).

Leer. Entiende `.md`, `.txt`, `.pdf`, `.docx`, `.rtf` y `.odt`. En Mac también `.doc`. No hay que instalar nada: en Mac los PDF se leen con PDFKit y los de Word con `textutil`, que vienen con macOS. En Windows los PDF se leen con `pdfjs-dist` (se instala con `npm install`) y los `.docx`, `.odt` y `.rtf`, con lectores propios; los `.doc` antiguos no se leen, guárdalos como `.docx`. Antes de buscar te pregunta («¿Busco «parcial» en Escritorio, Documentos y Descargas?»); se apaga con `"archivos": { "confirmarBusqueda": false }` en `config.json`. Si no dices la carpeta, busca en todas, y también en sus subcarpetas (hasta tres niveles; ignora las ocultas y los enlaces simbólicos). Busca por parecido: no importan tildes ni mayúsculas, perdona una letra mal escrita y entiende el tipo («el pdf del parcial»). Si encuentra varios parecidos, te dice hasta tres y te pregunta cuál leer: responde «el segundo», «dos», «el último» o parte del nombre o de la carpeta. De un archivo largo lee solo el comienzo (unas 1.800 palabras) y te lo dice. Los PDF escaneados no tienen texto y no se pueden leer.

Documentos. El modelo redacta unas 350 palabras con título, secciones y listas, y la app arma el `.docx` y lo abre. `documentos.tokens` limita el largo. Tarda entre 20 y 40 segundos con el modelo local.

Imágenes (solo Mac). Necesitan [Draw Things](https://drawthings.ai), gratis en la App Store:

1. Instálalo, ábrelo y descarga un modelo de Stable Diffusion 1.5 (en 8 GB de memoria es lo que cabe).
2. En sus ajustes, activa el servidor HTTP en el puerto 7860.
3. Déjalo abierto mientras uses a Nube.

Nube le habla a Draw Things por `http://127.0.0.1:7860`, sin salir de tu equipo. Antes de pintar, saca de la memoria el modelo de lenguaje para hacerle espacio; la siguiente respuesta tarda un poco más mientras vuelve a cargarse. Cada imagen de 512×512 tarda entre 20 y 40 segundos en un M1. El tamaño y los pasos se cambian en `imagen`. En Windows, Nube responde que crear imágenes todavía no funciona.

Mientras Draw Things pinta, Nube suelta los modelos de Ollama, apaga el servidor de whisper y pausa el dibujo del personaje; al terminar vuelven el oído y el personaje, y Ollama carga el modelo de conversación cuando lo vuelves a necesitar.

## Programar

- "Nube, prográmame una calculadora en Python"
- "Nube, hazme un script que renombre fotos y guárdalo en documentos"
- "Nube, escribe una página web con un botón que cambie de color"

Para el código usa otro modelo, `qwen2.5-coder:3b` en un equipo de 8 GB, que Ollama carga solo cuando hace falta. Nube guarda el archivo en la carpeta permitida, con la extensión del lenguaje, y lo abre como texto (el editor de texto de Mac o el Bloc de notas de Windows). Nunca lo ejecuta: revísalo tú antes de correrlo.

Si no dices el lenguaje, escribe Python. El modelo se cambia en `codigo.modelo`; `qwen2.5-coder:7b` programa mejor pero en 8 GB de memoria no cabe junto con el resto. La licencia de la versión 3b es solo para uso no comercial; la 1.5b y la 7b son Apache 2.0.

## Maquetas 3D

Nube convierte una foto en una maqueta 3D hecha de piezas simples (cajas, esferas, cilindros, conos, toros y volúmenes que cambian de sección), y la muestra en una ventana que puedes girar con el ratón.

Cómo pedirla:

- Por voz o escribiendo: "hazme una maqueta 3D de la foto del gato", "convierte en 3D la foto perro de descargas". Nube busca una foto `.jpg`, `.jpeg` o `.png` con ese nombre en tus carpetas permitidas y te pregunta antes de empezar. Si no la encuentra, te ofrece diseñarla solo con lo que dijiste ("haz un modelo 3D de una silla").
- Arrastrando una foto PNG o JPG (hasta 8 MB) sobre la ventana de Nube. También te pregunta antes.
- Para cambiarla: "a la maqueta hazle la cabeza más grande". Ajusta la última maqueta de esta sesión sin volver a mirar la foto.

Qué esperar. En el laboratorio, con el modelo `qwen3-vl:4b-instruct` en un MacBook Air M1 de 8 GB, una maqueta tardó 281 s: solo el 62 % del modelo cupo en la GPU y escribió a 7,9 tokens por segundo. Nube la prepara para que quepa entera en la GPU (ver más abajo); el tiempo real en tu equipo lo da `npm run medir-maqueta`. Mientras tanto Nube no conversa; el globo muestra cuántos tokens lleva y a qué ritmo, y un clic sobre el personaje cancela. Si el primer diseño no cumple las reglas, hace un segundo intento.

Qué sale. Es una aproximación hecha de piezas que diseña el modelo mirando la foto; no es fotogrametría y las partes ocultas son suposiciones (el visor muestra qué observó y qué infirió). Se guardan dos archivos en la carpeta de la foto (o en el escritorio si no hubo foto, o en la carpeta que digas): `Maqueta <nombre> <fecha>.glb`, con colores, que abren Vista Previa (Mac), Blender y casi cualquier visor 3D, y `Maqueta <nombre> <fecha>.json`, con el diseño validado.

La configuración (`maqueta` en `config.json`) está en [`configuracion.md`](configuracion.md#maqueta-3d).

Ajustes para un Mac de 8 GB. En Apple Silicon la GPU usa la misma memoria que todo lo demás, y la parte del modelo que no cabe corre en la CPU, mucho más despacio. Por eso, mientras hace una maqueta, Nube:

- saca de la memoria todos los demás modelos de Ollama (el de conversación y el de programación, que Ollama deja cargado 5 minutos), el servidor de whisper y, al terminar, también el de visión;
- pausa el dibujo del personaje, que usa la misma GPU;
- reduce la foto a 768 px en su lado mayor (`ladoMaximo`): cada 32 × 32 px son un token de imagen, así que una foto de 768 × 576 cuesta unos 430 tokens;
- reserva solo el contexto que el pedido necesita, en vez de 8192 fijos: en este modelo cada token de contexto ocupa unos 144 KB, y 8192 son 1,2 GB;
- le pide al modelo el JSON en una sola línea, porque cada espacio y salto de línea es un token que escribe despacio.

El visor de maquetas solo dibuja mientras la maqueta gira (unos segundos tras abrirla) o la mueves, y deja de girar si cambias de ventana.

Opcional en Mac: caché más pequeña en Ollama. Si aun así el modelo no queda al 100 % en la GPU, Ollama puede guardar la caché en 8 bits, que ocupa más o menos la mitad, con muy poca pérdida de precisión; solo funciona con Flash Attention activado. Es un ajuste de Ollama, no de Nube, y vale para todos los modelos:

```
launchctl setenv OLLAMA_FLASH_ATTENTION 1
launchctl setenv OLLAMA_KV_CACHE_TYPE q8_0
```

Después cierra Ollama desde la barra de menús y ábrelo otra vez. Para deshacerlo: `launchctl unsetenv OLLAMA_KV_CACHE_TYPE` y reinicia Ollama. En Windows, el equivalente es definir esas mismas variables de entorno (`OLLAMA_FLASH_ATTENTION` y `OLLAMA_KV_CACHE_TYPE`) en la configuración del sistema y reiniciar Ollama.

El modelo de visión lo descarga el instalador o `ollama pull qwen3-vl:4b-instruct`, y solo se usa en tu equipo.

Crédito. Las instrucciones al modelo, el esquema, las reglas de validación y el compilador de piezas a mallas están copiados y portados a JavaScript (`src/main/maqueta.js`) del laboratorio_3d_ia del Diplomado en IA generativa local.

## Reconocer tu voz

Pulsa Mi voz y lee en voz alta las cinco frases que aparecen en el globo. Nube revisa cada frase (si salió muy corta, muy bajita o saturada, te pide repetirla) y, al final, si alguna sonó distinta a las demás, te pide repetir solo esa, hasta dos veces. Nube guarda una huella de tu voz y desde ese momento:

| `voz.verificar` | Qué pasa con otra voz |
|---|---|
| `"ordenes"` (por defecto) | Puede conversar, pero Nube no le obedece órdenes ni confirmaciones |
| `"siempre"` | Nube la ignora |
| `"nunca"` | No se comprueba |

Lo que escribes en la caja de texto siempre se obedece, porque viene de tu teclado.

Si Nube no te reconoce o reconoce a otros, ajusta `voz.umbral`. Por defecto es `"auto"`: usa el umbral calculado al registrarte (entre 0,45 y 0,70) o 0,55 si tu huella es antigua. También puedes fijar un número (más alto es más estricto); si ya tienes `0.55` en `config.json`, cámbialo a `"auto"` para aprovechar la calibración. Abre la app con `ASISTENTE_TIEMPOS=1` (mira [`desarrollo.md`](desarrollo.md#rapidez)) y la terminal muestra el puntaje de cada frase. Para que olvide tu voz, borra `voz.json`.

La huella es un dato biométrico: se queda en `voz.json`, cifrada con el almacén seguro del sistema (`safeStorage` de Electron: el llavero en macOS) y legible solo por tu usuario, y no sale del equipo. Si no se puede leer, Nube niega las órdenes de voz y te pide registrarla de nuevo con Mi voz. No es una contraseña: una grabación de tu voz también pasa.

## Personalidad y memoria

- `personalidad` y `usuario` en `config.json` definen cómo habla y cómo te llama.
- "Nube, recuerda que..." guarda el dato en `memoria.json`, un archivo de texto en esta carpeta que puedes abrir y editar. "Olvida lo de..." lo quita y "olvida todo" lo vacía, con confirmación.
- Solo guarda lo que le pides recordar; el resto de la conversación se pierde al cerrar.
- `llm.tokensPorRespuesta` limita el largo de cada respuesta.

## Modelo 3D

Si `personaje.modelo` en `config.json` apunta a un archivo VRM (por ejemplo `personaje.vrm`, que tú pones en la carpeta del proyecto), la app lo muestra en lugar de la esfera. Las bibliotecas que necesita (`three` y `@pixiv/three-vrm`) las instala `npm install`; si faltan, el aviso de la app dice cómo agregarlas: `npm install three @pixiv/three-vrm`.

`personaje3d.js` mueve el modelo: la cabeza y los ojos siguen el cursor, la boca se abre con la voz y las emociones usan las expresiones estándar del VRM (happy, sad, angry, surprised). Sin el archivo o sin las bibliotecas, se ve la esfera animada de siempre.

El encuadre se ajusta con las constantes del comienzo de `personaje3d.js` (distancia de la cámara, altura y caída de los brazos).

## Reacciones del personaje

- Sigue el cursor con la mirada y la cabeza, esté donde esté en la pantalla.
- Un clic sobre el personaje es una caricia. Arrastrarlo mueve la ventana.
- El modelo abre cada respuesta con una etiqueta (`[alegre]`, `[triste]`, `[sorprendida]`, `[enojada]` o `[neutral]`) que cambia la expresión y no se lee en voz alta. La emoción se nota fuerte unos segundos y luego queda un rastro; la sorpresa se va del todo.
- Al abrir la app entra caminando desde la derecha y saluda. También saluda cuando le dices "hola". Si en macOS tienes activado "Reducir movimiento", aparece sin entrar.
- Con el modelo 3D mueve las manos: delante del pecho mientras habla, en el mentón mientras piensa y arriba cuando se sorprende. Si se alegra, da dos saltitos y festeja con las manos, como mucho una vez cada 20 segundos. Si se enoja, cruza los brazos hasta que se le pasa. Al saludar, festejar y hablar muestra la palma al frente, y los dedos quedan un poco doblados. Cada articulación se mueve como un resorte y la mano llega un instante después que el brazo, para que no se vea mecánico. Las poses están en `src/renderer/gestos.js`, en radianes; se ajustaron para un modelo VRoid concreto y otro modelo puede necesitar otros números.
- La boca la abren las sílabas solo mientras habla. Mientras dura una emoción, las sílabas abren menos, porque en los modelos de VRoid la alegría y la sorpresa ya abren la boca.

`esfera.js` es lo único que sabe dibujar sin modelo. El resto de la app le habla con `ponerEstado()`, `ponerEmocion()`, `mirarHacia()`, `acariciar()` y `nivelDeVoz`, así que un personaje 3D que ofrezca lo mismo lo puede reemplazar.

## Fichas de información

Las fichas son datos cortos y verificados que tú escribes (los horarios de tu universidad, la carta de una pizzería) para que Nube conteste con ellos y no con lo que se le ocurra. La idea viene del kit del diplomado del profesor Carlos Ramos, adaptada a cómo funciona Nube.

Se agrupan en perfiles. Para editarlas, abre Ajustes, sección "Información", y pulsa "Editar fichas": la primera vez crea `fichas.json` a partir de `fichas.ejemplo.json` (nunca pisa uno que ya tengas) y lo abre en el editor de texto. Cada perfil tiene un `rol` y una lista de `fichas`:

```json
{
  "Pizzería": {
    "rol": "asistente de una pizzería",
    "fichas": [
      {
        "id": "P01",
        "titulo": "Horario",
        "texto": "Abrimos todos los días de 12:00 a 22:00, menos los lunes.",
        "claves": "horario hora abren cierran lunes"
      }
    ]
  }
}
```

- `id`: de 1 a 12 letras, números, `_` o `-`, sin repetirse dentro del perfil. `titulo` hasta 80 caracteres, `texto` hasta 1200 y `claves` (palabras que suenan a la pregunta, opcional) hasta 300. Hasta 20 perfiles y 200 fichas por perfil.
- Una ficha inválida se ignora y Ajustes dice cuál y por qué; si el JSON está roto, no hay fichas hasta que lo arregles. Nube relee el archivo cuando lo guardas, sin reiniciar.

Para usarlas, elige el perfil en "Fichas activas" y pulsa Guardar. La elección es de este equipo y no se sube al repositorio, igual que `fichas.json`.

Cuando le preguntas algo, Nube busca las fichas cuyo título, claves o texto coinciden con tus palabras (cuentan más el título y las claves; una sola palabra suelta del texto no basta). Si encuentra alguna, responde solo con esos datos y muestra bajo el globo una nota como "Fichas: P01, P03" sin decirla en voz alta. Si ninguna coincide, responde normal, pero sabe que tiene un perfil activo y, si el tema es de ese perfil, dice que no tiene ese dato en lugar de inventarlo. Las órdenes ("abre Documentos") no pasan por las fichas.

## Instalar más modelos desde Ajustes

En Ajustes, debajo de cada tarea, aparece "Otros modelos que puedes instalar" con una etiqueta que dice si cabe en tu equipo. Pulsa Instalar y verás el avance; puedes cancelar. Al terminar, el modelo aparece en la lista para elegirlo. Solo se pueden bajar los modelos de esa lista. Los que no son los recomendados no están evaluados con las órdenes de Nube o las maquetas, y Nube nunca los elige sola. Los modelos de oído los descarga el instalador.
