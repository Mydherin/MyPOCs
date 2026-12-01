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

Esta POC busca la mejor combinación de modelo y tecnología para transcribir voz a texto **en local**, sobre todo en **castellano**, con una calidad cercana a la de los servicios en la nube y la mayor compatibilidad posible entre plataformas.

### Experiencia de referencia

La referencia es el dictado por voz de **Claude Code**: mientras el usuario habla, la transcripción aparece en tiempo real en el campo de texto, a una velocidad similar y con la máxima fidelidad a lo que dice.

### Uso previsto

La solución debe servir como patrón reutilizable: un backend que se consume desde una **SPA** y una **PWA**.

### Estado actual

El proyecto está en fase de definición. Todavía no se ha hecho la investigación, no se ha elegido ninguna tecnología y no hay código.

## Requisitos funcionales

- **RF-01. Dictado:** el usuario puede hablar y obtener la transcripción en un campo de texto.
- **RF-02. Tiempo real:** el texto aparece progresivamente mientras el usuario habla, sin esperar a que termine.
- **RF-03. Castellano:** es el idioma principal y la prioridad al evaluar la calidad.
- **RF-04. Fidelidad:** la transcripción refleja con la máxima fidelidad lo que dice el usuario.
- **RF-05. SPA y PWA:** el dictado se puede usar desde ambos tipos de cliente.

## Requisitos no funcionales

- **RNF-01. Calidad:** debe acercarse todo lo posible a la de los modelos de voz a texto en la nube.
- **RNF-02. Velocidad:** debe ser similar a la del dictado de Claude Code.
- **RNF-03. Equipos comunes:** debe funcionar en máquinas normales, incluido un equipo Linux x64 usando solo la CPU.
- **RNF-04. Multiplataforma:** debe ser compatible con el mayor número posible de plataformas, incluidas Linux x64 y ARM (por ejemplo, Mac).
- **RNF-05. Estabilidad:** el buffer no debe saturarse mientras se dicta.

## Requisitos técnicos

- **RT-01. Modelo local:** la transcripción se ejecuta con un modelo local, sin depender de un servicio de voz a texto en la nube.
- **RT-02. Backend:** la solución necesita un backend que puedan consumir la SPA y la PWA.
- **RT-03. Streaming:** el flujo completo, desde la captura del audio hasta la actualización del campo de texto, debe permitir la transcripción en tiempo real.
- **RT-04. Gestión del buffer:** hay que controlar el buffer de principio a fin para que no se sature, también cuando el audio llegue más rápido de lo que se procesa. La solución debe ser compatible con la fidelidad exigida en RF-04.
- **RT-05. Investigación previa:** antes de elegir la tecnología, hay que investigar a fondo qué modelos locales funcionan mejor. La investigación debe:
  - usar fuentes actuales y citarlas, sin basarse solo en el conocimiento previo del agente;
  - evaluar la combinación completa de modelo y motor de ejecución, no solo el modelo;
  - comparar la calidad en castellano, la velocidad en tiempo real, el consumo de recursos y la compatibilidad con las plataformas de RNF-03 y RNF-04;
  - distinguir los resultados publicados de los medidos en esta POC, e indicar el hardware usado en cada medición.

## Decisiones pendientes

- Modelo y motor de ejecución.
- Tecnología del backend y protocolo de comunicación con los clientes.
- Tecnología de la SPA y la PWA.
- Estrategia de streaming y de gestión del buffer.
- Objetivos medibles de calidad, velocidad y consumo de recursos, y cómo comprobarlos.
- Equipos de referencia para las pruebas.
- Dónde se ejecutará el backend respecto a los clientes: en el mismo equipo o en otro.
