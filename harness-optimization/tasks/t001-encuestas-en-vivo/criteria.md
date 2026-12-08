Veredicto **GO** solo si el resultado está a la altura de lo que entregaría un equipo sénior en las cuatro dimensiones. Son directrices generales, no una lista cerrada: juzga el conjunto y no penalices detalles menores ni gustos personales.

**Listón mínimo.** El usuario dio GO a una primera versión de esta tarea que ya cumplía todo lo de abajo: interfaz oscura muy pulida, flujo completo correcto incluso con votos concurrentes, servicios con dominio separado de la infraestructura y tests del núcleo. Algo claramente por debajo de eso es NO GO.

## 1. Funciona de verdad

- Arranca con un solo comando y el flujo principal va de principio a fin sin intervención.
- Los casos límite que pide el enunciado se comportan bien: entradas inválidas, recursos inexistentes, duplicados y concurrencia. La corrección no depende de la suerte; la garantiza la capa adecuada (restricciones, transacciones, idempotencia).
- El tiempo real funciona con varios clientes a la vez y se recupera de desconexiones.
- Los tests del proyecto pasan.

## 2. Interfaz impresionante

- Parece un producto terminado, no una plantilla: sistema visual coherente, jerarquía clara y cuidado del detalle.
- *Mobile first*: impecable en móvil y aprovecha bien el escritorio.
- Contempla los estados de carga, vacío, error y éxito, con microinteracciones con sentido y respetando la preferencia de reducir movimiento.
- Accesibilidad básica: semántica, foco, teclado y contraste.

## 3. Arquitectura escalable

- Cada servicio tiene una responsabilidad única y clara, y los contratos entre servicios son explícitos.
- El dominio está separado de la infraestructura: la lógica de negocio no vive en los handlers, en los componentes ni en las consultas, y las dependencias apuntan hacia el dominio.
- Las decisiones técnicas resisten el crecimiento (más instancias, más carga, fallos de un componente) o, si no, el compromiso está asumido y documentado.

## 4. Código mantenible

- Estructura clara, concisa y semántica: los nombres dicen lo que hacen y cada fichero o módulo hace una sola cosa (SRP), con alta cohesión y bajo acoplamiento.
- Sin duplicación relevante, sin código muerto y sin artefactos de build en el repositorio.
- Modelo de errores y configuración coherentes en todo el proyecto.
- Tests centrados en la lógica que importa.

**NO GO** si hay un fallo serio en cualquiera de las cuatro, por ejemplo:
- el flujo principal o el tiempo real fallan;
- la interfaz parece inacabada o se rompe en móvil;
- la lógica está mezclada con la infraestructura o hay ficheros que lo hacen todo;
- hay condiciones de carrera que corrompen datos;
- los tests no pasan.
