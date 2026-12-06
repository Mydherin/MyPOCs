# local-speech-to-text

POC para encontrar la mejor forma de transcribir voz a texto **en local**, sobre todo en castellano con anglicismos. La referencia es la transcripción de Claude. Los requisitos y el plan están en [AGENTS.md](AGENTS.md).

Por ahora solo está la **fase 1**: grabar pruebas y guardar cada audio junto a su transcripción de Claude. Todavía no hay ningún modelo ni transcripción local.

| Carpeta | Contenido |
|---|---|
| `spa-stt/` | SPA para grabar y consultar las pruebas (React, Vite, TypeScript y Tailwind CSS). |
| `core/` | API HTTP que guarda las pruebas en disco (TypeScript, Node.js y Fastify). |

## Instalación

Necesitas Node.js 24.3 o posterior (o 22.18 o posterior dentro de la versión 22), npm y un navegador actualizado. Desde esta carpeta:

```bash
npm --prefix core ci
```

```bash
npm --prefix spa-stt ci
```

## Arranque

Usa dos terminales, ambas en esta carpeta. En la primera, arranca el core:

```bash
npm --prefix core run dev
```

En la segunda, la SPA:

```bash
npm --prefix spa-stt run dev
```

Abre <http://localhost:5173>. El core escucha en `http://127.0.0.1:4100`. Usa siempre la misma dirección para la SPA, porque el navegador guarda el permiso del micrófono por separado para `localhost` y `127.0.0.1`.

Para usar la versión compilada, ejecuta `npm run build` en ambas carpetas. Después, usa `npm start` en `core/` y `npm run preview` en `spa-stt/`.

### Configuración

Todo es opcional. Son variables de entorno:

| Variable | Valor por defecto | Uso |
|---|---|---|
| `CORE_HOST` | `127.0.0.1` | Dirección en la que escucha el core. El core no tiene autenticación: no lo expongas a la red. |
| `CORE_PORT` | `4100` | Puerto del core. |
| `CORE_DATA_DIR` | `core/data` | Carpeta de datos. Una ruta relativa parte de `core/`. Si la cambias, comprueba que está fuera de Git. |
| `CORE_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Orígenes que pueden usar la API desde el navegador, separados por comas. |
| `VITE_CORE_URL` | `http://127.0.0.1:4100` | Dirección del core para la SPA. En la versión compilada, se define al compilar. |

## Cómo grabar una prueba

> **Privacidad:** la SPA y el core guardan los datos solo en tu equipo, pero Claude envía a Anthropic el audio que le dictas. No dictes información sensible.

1. Abre la SPA, pulsa **Empezar a grabar** y acepta el permiso del micrófono. Espera a que el estado cambie a «Grabando».
2. Cambia de ventana y dicta a Claude. No cierres ni recargues la SPA. El título de la pestaña muestra el tiempo y los avisos.
3. Copia la transcripción de Claude **sin corregirla**.
4. Vuelve a la SPA, detén la grabación y escucha el audio.
5. Pega el texto. Si los conoces, indica también el proyecto y la rama de Git desde los que has dictado. Guarda la prueba.

Si usas Claude Code en la terminal, usa `/voice hold` con `autoSubmit` desactivado. Así puedes copiar el texto antes de enviarlo. Comprueba que la copia no incluye el símbolo del prompt ni saltos de línea que añada la terminal: la SPA guarda exactamente lo que pegas.

Si falla el guardado, la grabación y el texto siguen en la página mientras no la cierres ni la recargues. Puedes reintentarlo sin crear duplicados. **Hasta que guardas la prueba, el audio solo está en la memoria del navegador.**

### Comprobación antes de crear el catálogo

Está **pendiente de hacer con el usuario** y debe hacerse con su micrófono, su navegador y su versión de Claude:

1. Empieza a grabar en la SPA y comprueba que el nivel se mueve al hablar.
2. Cambia a Claude de forma que la SPA deje de verse y dicta durante unos 30 segundos. Comprueba que Claude transcribe lo que dices.
3. Vuelve a la SPA. El tiempo debe haber seguido avanzando y no debe haber avisos.
4. Detén la grabación y escúchala entera. Deben oírse el principio, el final y todo lo que has dictado, sin cortes.
5. Abre **Ajustes del micrófono** y revisa el micrófono y los filtros. «El navegador no lo indica» no confirma que un filtro esté desactivado.
6. Pega el texto, guarda la prueba y compárala con el original en el catálogo.
7. Repítelo con la SPA en una pestaña oculta y con la ventana minimizada. Para terminar, haz una sesión de 10 minutos.

El audio de la SPA puede no ser idéntico al que recibe Claude, porque cada aplicación abre el micrófono por su cuenta.

## Captura y límites

- **Filtros:** la SPA pide al navegador que desactive la cancelación de eco, la reducción de ruido y la ganancia automática. Guarda los ajustes que el navegador dice haber aplicado.
- **Formato:** guarda las muestras de Web Audio en un WAV PCM float de 32 bits, sin compresión. Pide un solo canal, pero admite dos. Para no convertir el audio, usa la frecuencia que indica el micrófono. Si el navegador usa otra, muestra un aviso y la guarda. Si no indica la del micrófono, no se puede saber si ha habido una conversión. El navegador o el sistema también pueden procesar el audio antes de entregarlo.
- **Límites:** 15 minutos y 512 MiB por prueba. Se aplica el primero que se alcance. Diez minutos en mono a 48 kHz ocupan unos 115 MB. La SPA avisa cuando queda un minuto y, al llegar al límite, se detiene y conserva el audio. La transcripción puede ocupar hasta 256 KiB.
- **Buffer:** un AudioWorklet envía bloques de 100 ms y espera a que la página confirme cada uno. Si se acumulan 30 segundos sin confirmar, deja de grabar, avisa y conserva los bloques ya capturados.
- **Avisos:** la SPA detecta si se pierde el micrófono, si se interrumpe la captura, si no hay señal, si la señal pasa de golpe a cero durante al menos 5 ms, si falta un bloque o si la duración del audio difiere en más de 0,5 segundos del tiempo transcurrido. Los avisos se guardan con la prueba. No pueden detectar todas las pérdidas, así que conviene escuchar cada grabación.
- **Carga del equipo:** en una prueba sintética de 10 minutos, el audio incluyó un hueco de 10 ms relleno con silencio mientras el equipo instalaba dependencias y ejecutaba pruebas. Lo más probable es que el navegador entregara el audio con retraso, pero no se ha confirmado. Por eso se añadió el aviso de cortes. Evita las tareas pesadas mientras grabas y repite las pruebas que tengan este aviso.

## Datos

Cada prueba es una carpeta. Por defecto se guardan en `core/data/`, que Git ignora:

```text
core/data/
├── recordings/
│   └── <id>/
│       ├── audio.wav        Audio original
│       ├── transcript.txt   Texto de Claude en UTF-8, tal como se pegó
│       └── metadata.json    Formato, contexto y datos de la captura
└── staging/                 Guardados en curso; no son pruebas
```

El core prepara la prueba completa en `staging/`, sincroniza los archivos con el disco y la mueve a `recordings/` en una sola operación. Así, un fallo no deja una prueba a medias en el catálogo. Los restos de más de una hora se borran al arrancar.

Al consultar una prueba, el core comprueba los metadatos, el hash del texto y el tamaño del audio. Las carpetas dañadas se muestran aparte. Este comando comprueba también el hash de cada audio:

```bash
npm --prefix core run catalog:verify
```

La aplicación no permite borrar pruebas. Para borrar una, elimina su carpeta completa de `recordings/`. No edites los archivos: si lo haces, la prueba se considerará dañada.

### `metadata.json`

El formato está definido en [core/src/schema.ts](core/src/schema.ts). Esta es la versión 1:

| Campo | Contenido |
|---|---|
| `schemaVersion` | Versión del formato: `1`. |
| `id`, `createdAt` | UUID de la prueba y fecha de guardado en UTC. |
| `context.project`, `context.gitBranch` | Proyecto y rama de Git, o `null` si no se conocen. Se quitan los espacios del principio y del final. |
| `transcript` | Archivo, origen (`claude`), codificación, tamaño en bytes y SHA-256. |
| `audio` | Archivo, contenedor (`wav`), códec (`pcm_f32le`), `sampleRate`, `channels`, `bitsPerSample`, `frames` (muestras por canal), duración, tamaño en bytes y SHA-256. |
| `capture.startedAt`, `capture.wallClockSeconds` | Inicio de la captura en UTC y tiempo transcurrido según el reloj. |
| `capture.capturedFrames` | Muestras por canal que contó la SPA. El core comprueba que el WAV tiene las mismas. |
| `capture.stopReason` | `user` si la detuvo el usuario. Los demás valores indican por qué se detuvo sola. |
| `capture.requestedSettings` | Ajustes que se pidieron al navegador. |
| `capture.appliedSettings` | Ajustes que el navegador dice haber aplicado. Si falta uno, no lo ha indicado. `sampleRate` es la frecuencia del micrófono; la del archivo está en `audio.sampleRate`. |
| `capture.incidents` | Hasta 100 avisos, cada uno con su tipo, el segundo del audio y, a veces, un detalle. |
| `capture.userAgent` | Navegador usado. |

### Cómo cargar las pruebas

El futuro evaluador puede leer las carpetas directamente o usar la API:

| Petición | Respuesta |
|---|---|
| `GET /api/v1/config` | Límites de las grabaciones. |
| `GET /api/v1/recordings` | `items` contiene los metadatos de las pruebas y el principio de cada texto. `invalid` contiene las carpetas dañadas. |
| `GET /api/v1/recordings/:id` | Metadatos y texto completo, en `transcriptText`. |
| `GET /api/v1/recordings/:id/audio` | Audio original. Admite peticiones parciales (`Range`). |
| `POST /api/v1/recordings` | Guarda una prueba en formato `multipart/form-data`: primero el campo `metadata`, con el JSON que define `newRecordingSchema`, y después el archivo `audio`. |

Al guardar, la API responde `201` si crea la prueba, `200` si ya existía con el mismo contenido y `409` si el identificador ya está en uso con otro audio, texto o contexto. Los errores tienen el formato `{ "code": "…", "message": "…" }`. La API rechaza los hosts y los orígenes no permitidos. Los programas que no envían la cabecera `Origin`, como un script local, pueden usarla.

Si lees `transcript.txt` directamente, ábrelo como bytes y decodifícalo en UTF-8 para que no cambien los saltos de línea. En Python: `Path("transcript.txt").read_bytes().decode("utf-8")`.

Para convertir una **copia** del audio a PCM mono de 16 bits a 16 kHz con FFmpeg, que se instala aparte:

```bash
ffmpeg -i audio.wav -ac 1 -ar 16000 -c:a pcm_s16le audio-16k.wav
```

## Pruebas

Este comando comprueba los tipos, ejecuta el lint y las pruebas, y compila el core:

```bash
npm --prefix core run check
```

Este hace lo mismo con la SPA:

```bash
npm --prefix spa-stt run check
```

Las pruebas usan datos sintéticos. Las del core los guardan en carpetas temporales, así que nunca tocan el catálogo real. Las de la SPA ejecutan el AudioWorklet real con un micrófono y un Web Audio simulados, por lo que no sustituyen a la comprobación con un micrófono de verdad.
