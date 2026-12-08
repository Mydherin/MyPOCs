# Bitácora de optimización del arnés

Cada versión deja aquí el análisis de trazas que la motivó, los patrones detectados, la decisión tomada y su resultado.

## Calibración 1 — «Pulso» básico (descartada como baseline)

**Resultado:** GO del juez y del usuario. Cuota 5h 25 % (plan Pro) · semanal 2 % · coste eq. $3,28 · 14 min · solo Opus 5.5, sin subagentes, 36 llamadas a herramientas · 91 k tokens de salida, 2,55 M de caché leída.
**Revisión manual:** probado de extremo a extremo (validación, 404, duplicados, 30 votos concurrentes + 10 duplicados simultáneos contados exactamente, SSE en vivo, móvil y escritorio). Arquitectura hexagonal en `polls` (dominio, puertos, repositorios Postgres/memoria, `FOR UPDATE` + `ON CONFLICT`), `live` con hub versionado, SPA por features. Puntos débiles: publicación sin outbox, estado de `live` en memoria (una sola réplica), `web/dist` en el repo.
**Decisión:** la tarea se resolvió casi de un tirón y sin depuración real: demasiado fácil para distinguir arneses. Se sube la dificultad técnica (réplicas de `live`, outbox, reanudación con `Last-Event-ID`, cierre programado, gráfico temporal, UI optimista, e2e con Playwright) manteniendo el objetivo de ≤ 35 % de cuota. Las directrices de GO/NO GO de esta revisión pasan a `criteria.md`. Datos en `runs/_calibration/c1-pulso-basico/`.

