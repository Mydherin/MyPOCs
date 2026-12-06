# AGENTS.md: local-speech-to-text

## Directrices para el agente

### Este documento está vivo

- **La última petición del usuario siempre prevalece sobre este documento.** Si se contradicen, sigue la petición y corrige el documento.
- **Actualiza este archivo después de cada petición del usuario**, antes de dar la tarea por terminada, para que refleje lo que el usuario ha pedido o decidido.
- Integra cada cambio en la sección que corresponda y sustituye lo que quede obsoleto. No lo conviertas en un historial de cambios ni dejes instrucciones contradictorias.
- No presentes como requisito o decisión algo que el usuario no haya pedido o aprobado. Lo que falte por resolver va en «Decisiones pendientes».

### Git

- Trabaja siempre directamente en `main`. No crees ramas separadas.

## Contexto

### Objetivo

Esta POC busca la mejor solución para transcribir voz a texto **en local**, sobre todo en **castellano con anglicismos**, con una precisión equivalente a la de Claude y la mayor compatibilidad posible entre plataformas.

No se compara solo el modelo, sino la solución completa: modelos, motor, protocolo, forma de enviar y procesar el audio y demás parámetros ajustables. El objetivo es obtener la máxima precisión sin perder velocidad ni eficiencia.

### Experiencia de referencia

La referencia es el dictado por voz de **Claude Code**: mientras el usuario habla, la transcripción aparece en tiempo real en el campo de texto, a una velocidad similar y con la máxima fidelidad a lo que dice.

**Al usuario le basta con igualar la precisión de Claude.** Por eso, la transcripción de Claude, tal como la genera, es el texto de referencia de las pruebas. El usuario no la corrige a mano. Los resultados miden el parecido con Claude, no la precisión absoluta: si Claude se equivoca, ese error también forma parte de la referencia.

### Uso previsto

La solución debe servir como patrón reutilizable: un backend que se consume desde una **SPA** y una **PWA**.

### Arquitectura

`local-speech-to-text/` es la raíz del monorepositorio de esta POC. Cada artefacto tiene su propia carpeta en esa raíz:

| Artefacto | Responsabilidad | Cuándo se crea |
|---|---|---|
| `spa-stt/` | SPA. Empieza con la grabación y el catálogo; el dictado en tiempo real se añade después. | Fase 1 |
| `core/` | Microservicio de las grabaciones y el catálogo. No incluye nada de voz a texto. | Fase 1 |
| Microservicio de voz a texto (nombre pendiente) | Todo lo relacionado con la transcripción, en Python. | Fase 3 |

### Plan de trabajo

1. **SPA y core:** se crean `spa-stt/` y `core/` **solo con lo necesario para las grabaciones**. Se hace en una sesión nueva.
2. **Catálogo de pruebas:** el usuario y el agente graban juntos varias pruebas mientras el usuario dicta a Claude. Después, el usuario entrega el catálogo. **Hasta entonces no se crea el microservicio de voz a texto ni se descarga o prueba ningún modelo.**
3. **Voz a texto:** se crea el microservicio en Python con las dos configuraciones de RT-06.
4. **Comparación y ajuste:** se comparan con Claude y se ajustan los parámetros de RT-09.

### Estado actual

- **Fase 1:** `spa-stt/` y `core/` están creados. Permiten grabar y guardar pruebas, y consultarlas en el catálogo. Se han comprobado con pruebas automatizadas y, en el navegador integrado, con una señal sintética. El [README](README.md) explica cómo arrancarlos, el formato de los datos y cómo cargar las pruebas.
- **Pendiente antes de crear el catálogo:** hacer con el usuario la comprobación de RT-10, siguiendo los pasos del README. Todavía no se ha probado un micrófono real, ni su uso a la vez que Claude, ni la grabación con la SPA en segundo plano.
- **Riesgo conocido:** en una prueba sintética de 10 minutos, hubo un hueco de 10 ms relleno con silencio mientras el equipo estaba ocupado. Lo más probable es que ocurriera en el navegador, antes de llegar al AudioWorklet, pero no se ha confirmado. Ahora la SPA avisa de estos cortes, aunque no se ha comprobado si ocurren con un micrófono real.
- **Siguiente fase:** la 2. Todavía no hay pruebas reales en el catálogo, código de voz a texto ni mediciones propias.

### Implementación de la fase 1

El agente eligió estos detalles. **No son requisitos del usuario** y se pueden cambiar:

- **Core:** usa Fastify y guarda los datos en archivos, sin base de datos. Cada prueba es una carpeta de `core/data/recordings/` con `audio.wav`, `transcript.txt` y `metadata.json`. Se prepara en `core/data/staging/` y se publica al moverla en una sola operación. No cambies el formato de `metadata.json` sin actualizar `schemaVersion` ni sin tener en cuenta las pruebas ya guardadas.
- **Audio:** un AudioWorklet captura el audio, que se guarda como WAV PCM float de 32 bits con la frecuencia de Web Audio. Si el navegador indica la del micrófono, se intenta usar la misma. El audio solo se convertirá a 16 kHz al evaluarlo, sin modificar el original.
- **Límites:** 15 minutos y 512 MiB por grabación, 256 KiB por transcripción y 30 segundos de audio sin confirmar entre el AudioWorklet y la página.
- **Texto:** se envía dentro de un JSON porque un campo de `multipart/form-data` cambiaría los saltos de línea. `spa-stt/src/lib/verbatim.ts` evita que el `<textarea>` cambie los CRLF.
- **Versiones:** se usa TypeScript 6.0 porque la versión instalada de `typescript-eslint` no admite TypeScript 7. Se usa jsdom 29 porque la 30 no admite Node.js 24.3.

### Conclusiones de la investigación

Son resultados publicados por terceros y se revisaron el 1 de diciembre de 2026. **Orientan las pruebas, pero no demuestran qué precisión tendrá esta POC.**

- **Referencia:** la [documentación de Claude Code](https://code.claude.com/docs/en/voice-dictation) no indica qué modelo usa. [Un registro público](https://github.com/anthropics/claude-code/issues/66805) muestra `deepgram-nova3`, pero no es una confirmación oficial. Claude Code ajusta la transcripción al vocabulario de programación y añade como pistas el nombre del proyecto y la rama de Git.
- **Nemotron:** es un modelo de streaming que reutiliza el contexto ya procesado. En castellano, [NVIDIA publica](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b) un WER del 4,26 % en FLEURS con bloques de 560 ms y el idioma indicado.
- **Parakeet:** no es adecuado para el texto en directo, pero puede corregir cada frase al terminar. Con el método de transcribe.cpp (FLEURS en español, Q8), obtiene un WER del [3,65 %](https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/parakeet-tdt-0.6b-v3.md), frente al [6,30 %](https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/nemotron-3.5-asr-streaming-0.6b.md) de Nemotron en modo offline. Estas cifras no son comparables con la de NVIDIA, y las diferencias de formato pueden influir en el resultado.
- **Anglicismos:** no se han encontrado pruebas fiables de ninguno de los dos modelos con anglicismos dentro de frases en castellano. Parakeet no permite fijar el idioma y hay [un caso sin confirmar](https://github.com/anomalyco/hex/issues/948) de castellano transcrito en inglés. Su corrección también podría estropear anglicismos que Nemotron había acertado.
- **Hotwords (pistas de vocabulario):** sherpa-onnx las admite con [Nemotron en streaming](https://github.com/k2-fsa/sherpa-onnx/pull/3895) y con Parakeet. Solo ayudan con los términos de la lista, deben usar los [mismos fragmentos que el modelo](https://github.com/k2-fsa/sherpa-onnx/pull/4088) y, con demasiado peso, pueden introducir palabras que no se han dicho. Con Nemotron también pueden cambiar texto ya mostrado.
- **Alternativas:** [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp) es el otro motor candidato y Canary 1B v2, la alternativa a Parakeet. [Nemotron Labs Unified](https://huggingface.co/nvidia/nemotron-labs-unified-asr-0.6b) podría sustituir a ambos modelos, pero su soporte multilingüe en sherpa-onnx sigue [pendiente](https://github.com/k2-fsa/sherpa-onnx/pull/4141).

## Requisitos funcionales

- **RF-01. Dictado:** el usuario puede hablar y obtener la transcripción en un campo de texto.
- **RF-02. Tiempo real:** el texto aparece progresivamente mientras el usuario habla, sin esperar a que termine.
- **RF-03. Castellano:** es el idioma principal y la prioridad al evaluar la calidad.
- **RF-04. Fidelidad:** la transcripción refleja con la máxima fidelidad lo que dice el usuario. En las pruebas, se mide con la referencia de RT-07.
- **RF-05. SPA y PWA:** el dictado se puede usar desde ambos tipos de cliente.
- **RF-06. Anglicismos:** al hablar en castellano, los anglicismos (por ejemplo, «single page application») se reconocen y se escriben correctamente. Es un requisito muy importante.
- **RF-07. Interfaz de dictado:** la SPA muestra la transcripción en tiempo real en un cuadro de diálogo visualmente cuidado. No forma parte de la fase 1.
- **RF-08. Grabación:** la SPA tiene un menú para hacer varias grabaciones. El usuario inicia una grabación, dicta a Claude mientras se graba el micrófono del equipo, la detiene y pega la transcripción de Claude.
- **RF-09. Catálogo de pruebas:** cada audio se guarda junto a su transcripción de Claude, **sin modificarla ni pedir una versión corregida a mano**. Los pares guardados se pueden consultar y cargar para las pruebas.
- **RF-10. Contexto de la prueba:** cada prueba guarda el proyecto y la rama de Git desde los que se dictó a Claude, si se conocen, porque Claude Code los usa como pistas.

## Requisitos no funcionales

- **RNF-01. Calidad:** la precisión debe ser equivalente a la de Claude.
- **RNF-02. Velocidad:** debe ser similar a la del dictado de Claude Code.
- **RNF-03. Equipos comunes:** debe funcionar en máquinas normales, incluido un equipo Linux x64 usando solo la CPU.
- **RNF-04. Multiplataforma:** debe ser compatible con el mayor número posible de plataformas, incluidas Linux x64 y ARM (por ejemplo, Mac).
- **RNF-05. Estabilidad:** el buffer no debe saturarse mientras se dicta.
- **RNF-06. Equilibrio:** los ajustes buscan la máxima precisión sin perder velocidad ni eficiencia.
- **RNF-07. Escalabilidad y mantenimiento:** la solución debe ser eficiente, escalable y fácil de mantener.
- **RNF-08. Privacidad:** la SPA y `core/` guardan las grabaciones y transcripciones solo en el equipo del usuario y fuera de Git. Claude envía a Anthropic el audio que se le dicta, así que las pruebas no deben incluir información sensible.

## Requisitos técnicos

### Artefactos

- **RT-01. Modelo local:** la solución transcribe con modelos locales, sin depender de un servicio de voz a texto en la nube. Claude solo se usa como referencia.
- **RT-02. Servicios:** la SPA y la PWA deben poder consumir los servicios. Las grabaciones y la transcripción van en microservicios separados, como se indica en «Arquitectura».
- **RT-03. SPA:** usa React, Vite, TypeScript y Tailwind CSS, además de:
  - Zustand para gestionar el estado;
  - TanStack Query para las llamadas al servidor;
  - TanStack Router para las rutas.
- **RT-04. Core:** usa TypeScript sobre Node.js. El usuario dejó la elección del lenguaje al agente, que eligió el mismo que en la SPA para facilitar el mantenimiento. La SPA accede a las grabaciones y al catálogo por HTTP.
- **RT-05. Voz a texto:** todo lo relacionado con la transcripción va en un microservicio aparte, en Python.

### Pruebas y evaluación

- **RT-06. Configuraciones iniciales:** con **sherpa-onnx** como motor, se comparan:
  - Nemotron 3.5 ASR Streaming 0.6B solo;
  - Nemotron 3.5 ASR Streaming 0.6B para el texto en directo, con Parakeet TDT 0.6B v3 para corregir cada frase al terminar. La corrección solo se mantiene si mejora el resultado.

  Se parte de la versión 2.0.3 de sherpa-onnx, que incluye la corrección de las [pérdidas de voz en modelos TDT](https://github.com/k2-fsa/sherpa-onnx/pull/4084), y de bloques de 560 ms para Nemotron.
- **RT-07. Comparación con Claude:** ambas configuraciones se prueban con los mismos audios y se comparan con la transcripción original de Claude. Se mide:
  - la diferencia general con el texto de Claude, con y sin formato;
  - los anglicismos, por separado, según la transcripción de Claude;
  - la latencia p50 y p95, el consumo de recursos, los cambios en el texto visible y el audio acumulado sin procesar, también en sesiones de 10 minutos.
- **RT-08. Validez de las pruebas:**
  - Se reservan audios que no se usan para hacer ajustes.
  - Los anglicismos se prueban con y sin hotwords. Los términos incluidos en la lista y los que no lo están se miden por separado.
  - Con Nemotron se comparan los idiomas `es-ES` y `auto`.
  - Las pruebas se hacen tanto en Linux x64 usando solo la CPU como en Mac, y se indica el hardware usado en cada medición.
- **RT-09. Parámetros ajustables:** se pueden comparar y ajustar los modelos, el motor, el protocolo, la forma de enviar y procesar el audio y cualquier otro parámetro que influya en el resultado. Se registra la configuración completa de cada prueba para poder repetirla. La implementación debe permitir cambiar estos elementos sin rehacer toda la solución.

### Audio y streaming

- **RT-10. Captura para el catálogo:** el navegador graba el micrófono del equipo y solicita desactivar la cancelación de eco, la reducción de ruido y la ganancia automática. Antes de crear el catálogo, se comprueba con el usuario que la SPA y Claude pueden usar el micrófono a la vez y que la grabación continúa al cambiar de ventana. El audio grabado puede no ser idéntico al que recibe Claude.
- **RT-11. Streaming:** el flujo completo, desde la captura del audio hasta la actualización del campo de texto, debe permitir la transcripción en tiempo real. La propuesta inicial es usar WebSocket con audio PCM mono de 16 bits a 16 kHz y mensajes JSON. Se puede cambiar según los resultados (RT-09).
- **RT-12. Gestión del buffer:** hay que controlar el buffer de principio a fin para que no se sature, también cuando el audio llegue más rápido de lo que se procesa:
  - Las colas tienen límite y se confirma la recepción del audio.
  - Nunca se descarta audio sin avisar. Sí se pueden descartar textos provisionales antiguos.
  - El texto en directo tiene prioridad sobre la corrección final.
  - El detector de voz (VAD) solo marca el final de frase; no elimina audio.

### Investigación

- **RT-13. Nuevas investigaciones:** si hay que evaluar otros modelos, motores o protocolos, la investigación debe:
  - usar fuentes actuales y citarlas, sin basarse solo en el conocimiento previo del agente;
  - evaluar la combinación completa de modelo y motor de ejecución, no solo el modelo;
  - comparar la calidad en castellano, los anglicismos, la velocidad en tiempo real, el consumo de recursos y la compatibilidad con las plataformas de RNF-03 y RNF-04;
  - distinguir los resultados publicados de los medidos en esta POC, e indicar el hardware usado en cada medición.

## Decisiones pendientes

- Configuración definitiva, según los resultados de las pruebas.
- Nombre y framework del microservicio de voz a texto. Para el framework, la propuesta es FastAPI.
- Ajustes definitivos del protocolo, el streaming y el buffer.
- Cómo conseguir que se reconozcan los anglicismos, incluida la lista de hotwords.
- Umbrales para considerar que la precisión, la velocidad y el consumo son suficientes.
- Equipos concretos para las pruebas.
- Tecnología de la PWA y si compartirá código con la SPA.
- Dónde se ejecutará el backend definitivo respecto a los clientes: en el mismo equipo o en otro.
