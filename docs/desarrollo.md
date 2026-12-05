[Volver al README](../README.md)

# Desarrollo

## Estructura del proyecto

- `src/main/`: el proceso principal de Electron: voz, modelo de lenguaje, órdenes y acciones, lectura de archivos, documentos, maquetas y todo lo que depende del sistema (`sistema.js`).
- `src/renderer/`: la interfaz: la ventana del personaje (2D y 3D), el campo de texto, Ajustes y el visor de maquetas.
- `scripts/`: `iniciar.js` (lo que ejecuta `npm start`) y `recomendar.js` (qué modelos elige Nube para este equipo; lo usan los instaladores).
- `pruebas/`: las pruebas automáticas (`*.test.js`) y las herramientas de medición (`evaluar-modelo.js`, `medir-maqueta.js`).
- Raíz: `instalar.cmd`, `instalar.ps1` e `iniciar.cmd` (Windows); `instalar.command`, `instalar.sh` e `iniciar.command` (Mac); `config.ejemplo.json`; `.gitattributes`, que fija los finales de línea de los instaladores.

`package.json` apunta a `src/main/main.js` como `main`: Electron lo necesita, no lo cambies. Se necesita Node 22.12 o posterior, que es lo que pide Electron.

## Pruebas

```
npm test
```

Cubren el texto, la frase de activación, la interpretación de órdenes, las acciones sobre carpetas, la lectura de archivos, los documentos de Word, el cliente de imágenes, los instaladores y los controles de seguridad. Algunas pruebas solo corren en macOS (PDF y Word, porque usan PDFKit y `textutil`, y las de permisos de ejecución de los `.sh` y `.command`) y se omiten en Windows. Otras son de Windows y se prueban con funciones puras y dependencias inyectadas, así que corren en cualquier sistema. El micrófono, la ventana, la voz y las acciones propias de cada sistema solo se pueden probar abriendo la app.

Las pruebas de `pruebas/windows.test.js` revisan los instaladores y los lanzadores sin ejecutarlos: finales CRLF en los `.cmd` y en `instalar.ps1` (con BOM), finales LF y permiso de ejecución en los `.sh` y `.command`, que `instalar.sh` pase `bash -n` y que acepte `--sin-preguntas`.

## Comparar modelos

```
npm run evaluar
```

Pasa 24 frases por el modelo configurado y dice cuántas órdenes entendió, cuánto tardó y si respeta la etiqueta de emoción. Para probar otro modelo: descárgalo con `ollama pull`, cambia `llm.modelo` y vuelve a ejecutar.

## Medir la maqueta

Con Nube cerrada:

```
npm run medir-maqueta -- foto.jpg --comparar
```

Hace dos maquetas de la misma foto, una como el laboratorio y otra con los ajustes de Nube, y muestra las dos mediciones lado a lado (tarda unos 10 minutos). Sin `--comparar` mide solo los ajustes de Nube. Los ajustes están explicados en [`uso.md`](uso.md#maquetas-3d).

## Rapidez

Con `ASISTENTE_TIEMPOS=1` la terminal muestra cuánto tarda cada etapa de un turno, el puntaje de cada frase al reconocer tu voz y, después de cada maqueta, la carga, la lectura y la escritura en tokens por segundo, el contexto reservado y el porcentaje del modelo que quedó en la GPU.

Mac:

```
ASISTENTE_TIEMPOS=1 npm start
```

Windows (PowerShell):

```
$env:ASISTENTE_TIEMPOS=1; npm start
```

## Cómo funciona por dentro

El recorrido de una frase está en [`uso.md`](uso.md#cómo-funciona). Lo que cambia según el sistema está en `src/main/sistema.js` (abrir archivos, enlaces y el editor de texto, y qué funciones existen), `src/main/tts.js` (`say` o System.Speech) y `src/main/archivos.js` (carpetas y lectores de documentos). Las dependencias del sistema (plataforma, ejecutar programas, Electron) se pueden inyectar, por eso se prueban sin abrir la app. Dentro de `acciones.js`, `abrirAplicacionEnWindows` (accesos del menú Inicio, apps de la Tienda y alias) y `escribirCorreo` reciben sus dependencias por parámetros (entorno, lectura de carpetas, ejecución de programas, apertura de accesos y de enlaces), así que `pruebas/windows.test.js` y `pruebas/correo.test.js` las prueban desde el Mac. `correo.js` arma el `mailto:` (`armarMailto`) y el enlace de Gmail (`armarEnlaceDeGmail`), y `destinoDeCorreo` elige entre los dos según `correo.abrirCon` y el sistema.

Dos reglas que conviene mantener: los programas del sistema se llaman por su ruta completa y sin shell, y el texto que viene del micrófono o del modelo nunca se arma dentro de un comando (en Windows viaja por variables de entorno). El detalle está en [`SEGURIDAD.md`](../SEGURIDAD.md).

## Archivos que no se suben

Están en `.gitignore`:

- `node_modules/`
- `modelos/`: los modelos de voz descargados.
- `herramientas/`: whisper.cpp para Windows.
- `*.vroid`: los proyectos de VRoid Studio.
- `memoria.json`: lo que le pides recordar.
- `voz.json`: la huella de tu voz.
- `modelos.json`: los modelos que elegiste en Ajustes.
- `config.json`: tu configuración.
- `.env`, `*.log`, `*.parcial` (descargas a medias) y `.DS_Store`.
