Construye desde cero **Pulso**, una aplicación de encuestas en vivo preparada para producción, que arranque en local con `docker compose up --build`.

## Arquitectura

- **polls**: microservicio REST con PostgreSQL para crear encuestas y registrar votos.
- **live**: microservicio que envía los resultados en tiempo real a los navegadores mediante Server-Sent Events. Se despliegan **dos réplicas detrás de un balanceador**, y cualquier cliente debe recibir todos los cambios esté conectado a la réplica que esté.
- Los cambios viajan de `polls` a `live` mediante Redis, sin que `live` consulte la base de datos de `polls`.
- **web**: SPA en React + TypeScript.

## Funcionalidad

1. Crear encuestas con pregunta, de 2 a 8 opciones, respuesta única o múltiple y una fecha de cierre opcional. Al cerrarse, la encuesta deja de aceptar votos y todos los clientes lo ven al instante.
2. Compartir la encuesta por enlace y votar sin login, con un identificador anónimo de dispositivo. Un dispositivo vota una sola vez por encuesta, aunque envíe peticiones simultáneas.
3. Resultados en vivo con animaciones fluidas y un **gráfico de evolución de los votos en el tiempo** que también se actualiza en directo.
4. El voto se refleja en la interfaz de forma optimista y se revierte con un aviso claro si el servidor lo rechaza.
5. Página de inicio con las encuestas recientes y su actividad en directo.

## Fiabilidad

- **Ningún voto confirmado puede quedar sin difundir**, aunque Redis no esté disponible en ese momento: cuando vuelva, los clientes deben acabar viendo el resultado correcto.
- Si un cliente pierde la conexión, al reconectar **recupera los eventos perdidos** (`Last-Event-ID`) en lugar de quedarse con datos viejos.

## Calidad que se espera

- Una interfaz **impresionante**: diseño moderno y muy pulido, *mobile first* y totalmente responsive, con microinteracciones, estados de carga, vacío y error, y buena accesibilidad.
- Código limpio, mantenible y escalable, con buenos patrones de diseño y una separación de responsabilidades clara en cada servicio y en la SPA.
- Validación de entradas y errores HTTP coherentes.
- Tests del núcleo de cada servicio y **tests end-to-end con Playwright** que cubran votar y ver el resultado en vivo desde dos navegadores.
- Un `README.md` breve con la arquitectura, las decisiones clave y cómo arrancarlo.

Trabaja de forma autónoma hasta terminar: nadie va a responder preguntas. Antes de acabar, comprueba que `docker compose up --build` levanta todo y que los tests end-to-end pasan.
