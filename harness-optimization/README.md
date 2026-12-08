# harness-optimization

Bucle de mejora que busca la configuración de Claude Code (modelo, esfuerzo, `CLAUDE.md`, settings, hooks, skills, subagentes…) que entrega **la misma calidad gastando la menor cuota posible**, y en segundo lugar en menos tiempo.

```
arnés vN ──► ejecutar tareas ──► juez ──► medir cuota/tokens/tiempo
   ▲                                              │
   └──── optimizador crea vN+1 (una hipótesis) ◄──┘
```

## Requisitos

- Claude CLI con sesión iniciada en la suscripción: `claude` en una terminal y `/login`.
- Docker en marcha (la tarea actual usa `docker compose`).
- Python 3.11+ (solo la biblioteca estándar).

## Uso

```bash
python3 loop/loop.py ui      # panel en http://localhost:8765/ui/ con el botón «Ejecutar siguiente paso»
python3 loop/loop.py next    # qué paso toca
python3 loop/loop.py step    # lanzar ese paso desde la terminal (equivale al botón)
```

Nada consume cuota hasta que lanzas un paso. Orden: calibración → revisión y `approve-baseline "<nota>"` → optimizar → evaluar → (confirmar) → optimizar…

El bucle termina tras `max_iterations` o `patience` iteraciones seguidas sin mejora (ver `loop.json`). Cada paso solo empieza si cabe en la ventana de 5 h; si no, espera al reinicio.

## Cómo se decide

- **Calidad (compuerta)**: un juez independiente, que no sabe qué arnés se usó, arranca la aplicación, la recorre (curl + Playwright, móvil y escritorio) y da **GO / NO GO** según `tasks/<id>/criteria.md`.
- **Cuota (KPI)**: % de la ventana de 5 h consumido por la ejecución (lectura antes y después), más tokens por modelo, coste equivalente, % semanal y tiempo.
- **Regla**: un candidato gana si es GO y consume al menos un `min_quota_gain` menos; con cuota similar, gana si es un `min_time_gain` más rápido. Antes de coronarlo se repite (`confirm_runs`) para descartar suerte.
- **Bitácora**: [LOGBOOK.md](LOGBOOK.md) recoge el análisis de trazas, los patrones, la decisión y el resultado de cada versión.

Más detalle y mapa del código en [AGENTS.md](AGENTS.md).
