# AGENTS.md — harness-optimization

## Objetivo

Bucle de mejora automático que busca la mejor configuración (arnés) de Claude Code para tareas de desarrollo grandes.

- **Calidad**: compuerta GO / NO GO. El resultado tiene que ser impresionante (interfaz pulida y *mobile first*, buenos patrones, funciona); no se puntúa con más detalle.
- **Consumo de cuota** de la suscripción: el KPI que se optimiza y se mide con detalle.
- **Tiempo**: solo desempata.

## Ciclo (paso a paso)

El bucle **no corre solo**: cada paso se prepara automáticamente, pero lo lanza el usuario (botón «Ejecutar siguiente paso» del panel o `python3 loop/loop.py step`). Así controla cuándo se gasta cuota. `next_step()` en `loop/loop.py` decide qué toca:

1. `calibrate`: ejecuta `v000` (Claude Code de serie) y la juzga.
2. `approve` (en el chat, no desde el panel): el usuario revisa la calibración (`review v000`) y, con su OK, `approve-baseline` la fija como referencia. Si la envergadura no encaja (objetivo: ≤ 35 % de la ventana de 5 h con plan Pro), se ajusta la tarea, se archiva la calibración en `runs/_calibration/` y se repite.
3. `optimize`: el optimizador analiza las trazas, anota en la bitácora y crea vN+1 con una hipótesis.
4. `evaluate`: ejecuta vN+1, juez GO/NO GO, mide y compara con el campeón. Si parece mejor, pasa a `confirming`.
5. `confirm`: la repite para descartar suerte y la acepta o la descarta.
6. Vuelta al paso 3 hasta `max_iterations` o `patience` iteraciones seguidas sin mejora (`done`, con cierre en la bitácora).

## Mapa

| Ruta | Qué es |
|---|---|
| `loop.json` | Configuración: tareas activas, umbrales, topes de cuota y modelos de juez/optimizador. |
| `LOGBOOK.md` | Bitácora: análisis de trazas, patrones, decisión y resultado de cada versión. La escribe el optimizador (análisis y decisión) y el bucle (resultado). |
| `loop/loop.py` | Entrada (ver su docstring): `ui`, `next`, `step`, `review`, `approve-baseline`, `doctor`, `eval`. Máquina de pasos (`next_step`/`step`), agregación, regla de aceptación (`compare`), bitácora y servidor del panel. |
| `loop/run.py` | Una ejecución: workspace aislado, `claude -p`, control de cuota, métricas y `digest`. |
| `loop/judge.py`, `prompts/judge.md` | Juez GO/NO GO. |
| `loop/optimize.py`, `prompts/optimizer.md` | Optimizador. |
| `loop/quota.py` | Lectura del % de cuota (ventanas de 5 h y 7 días). El endpoint limita la frecuencia: caché de 60 s y lecturas `fresh` solo para medir. |
| `loop/common.py` | Rutas, entorno limpio y lanzador de `claude -p`. |
| `tasks/<id>/` | `prompt.md` (lo que ve el agente), `criteria.md` (para el juez), `task.json` (`kind`: `greenfield` o `codebase`, `fixture`, `timeout_min`). |
| `harnesses/vNNN-slug/` | `harness.json` (`parent`, `model`, `effort`, `extra_args`), `overlay/` (se copia en la raíz del workspace) e `hypothesis.md`. |
| `runs/versions.json` | KPIs agregados por versión; `runs/state.json` es el estado en vivo. |
| `runs/<v>/<tarea>/r<n>/` | `metrics.json`, `digest.json`, `judge.json` y transcripts (estos no se versionan). |
| `ui/index.html` | Panel de seguimiento (`python3 loop/loop.py ui`). |

## Reglas

- Las ejecuciones corren en `~/.cache/harness-optimization/ws/`, **fuera del repositorio**, con entorno limpio (`clean_env`) y `--setting-sources project,local`: nada de este repo ni de la configuración del usuario puede contaminar una medida.
- La métrica de consumo es el **% de la ventana de 5 h** medido antes y después de cada ejecución. Un paso solo empieza si cabe en la ventana; si una ejecución choca con el límite, se descarta y se repite tras el reinicio. Mientras corre el bucle no se debe usar Claude con la misma cuenta.
- Un arnés cambia **una sola hipótesis** respecto a su padre.
- Si cambia la versión del CLI, las comparaciones con ejecuciones anteriores dejan de ser equivalentes: hay que volver a medir el campeón.
- No leas `runs/**/*.jsonl` enteros: son enormes. Usa `digest.json`, `grep` o `jq`.
- Añadir una tarea: crea `tasks/<id>/` con sus tres ficheros (y `fixture/` si es `codebase`) y añádela a `loop.json`. Todas las tareas activas cuentan en el GO y en el consumo de cada versión.
- Sin dependencias externas: Python de la biblioteca estándar y un único HTML.

## Decisiones pendientes

- Calibración 2 (tarea endurecida) pendiente de lanzar por el usuario; la revisará en el chat antes de aprobar el baseline.
