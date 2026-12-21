# PRD: Full House OS

## Propósito

Convertir capacidad ociosa (habitaciones, cabañas) en facturación predecible. El sistema maneja toda la gestión del hotel (calendario, reservas, canales, recepción, caja, facturación, limpieza), sigue a cada huésped desde el anuncio hasta la reseña, vende en cada etapa, hace remarketing sin pagar de más ni saturar, y devuelve a la pauta lo que realmente pagó y gastó cada huésped.

**Criterio de éxito del MVP (día 19):** un hotel piloto opera su día a día en el sistema sin overbooking, con las OTAs sincronizadas; recibe consultas reales que el vendedor IA convierte en señas pagas; el motor de contacto hace remarketing respetando topes; y el panel muestra en pesos cuánto dejó cada anuncio, con su etiqueta de confianza.

## Usuarios y roles

| Rol | Quién es | Qué ve y hace |
| --- | --- | --- |
| `owner` | Dueño del alojamiento | Todo su alojamiento. Lee en pesos: ocupación, caja, retorno |
| `manager` | Gerente o encargado | Todo menos facturación de Full House. Aprueba borradores del bot y campañas, recibe alertas |
| `reception` | Recepción | Calendario, reservas, check-in y check-out, cuenta, caja de su turno, bandeja |
| `sales` | Ventas | Bandeja, pipeline, cotizaciones, reservas, huéspedes |
| `housekeeping` | Limpieza | Solo tablero de limpieza y estado de unidades |
| `maintenance` | Mantenimiento | Solo tareas de mantenimiento |
| `agency_admin` | Matías y equipo Full House | Todos los hoteles cliente, consola, pauta, configuración. En hoteles con nivel "solo comercial" no ve caja, cuentas, facturación ni finanzas totales |
| `agency_analyst` | Analista de Full House | Lectura de todos los hoteles cliente, sin configurar |
| `destination_viewer` | Municipio (fase 2) | Solo datos agregados y anónimos del destino |

El huésped no tiene usuario: accede al check-in online y al conserje por un link con token.

## Módulos

### M1. Núcleo de datos (Guest 360)

**Objetivo:** una ficha por huésped con todo su historial y un grafo de identidad que une teléfono, email e IDs de clic.

Requisitos:
- Tabla de eventos con nombres estándar (`docs/MODELO-DATOS.md`, sección Eventos). Todo módulo escribe ahí.
- Resolución de identidad: al llegar un dato nuevo (teléfono, email, fbclid, gclid, ttclid, ctwa_clid, fbp, fbc, ga_client_id) se busca un huésped existente; si hay coincidencia exacta se une, si no se crea. Teléfonos normalizados a E.164.
- Ficha 360: datos, segmento, persona, valor de vida, estadías, línea de tiempo, conversaciones, reservas, consumos, opiniones, consentimientos por canal y presión de contacto.
- Fusión manual de duplicados con historial.

Aceptación: un clic con UTM en la web de prueba, seguido de un WhatsApp con el mismo teléfono, termina en una sola ficha con ambos eventos.

### M2. Rastreo propio

Requisitos:
- Script liviano (`/t.js`) para la web del hotel: genera `anonymous_id`, guarda UTMs e IDs de clic en cookie propia de 90 días, manda `page_view` y eventos del motor de reservas a `/api/track`.
- Botón de WhatsApp de la web con código corto de referencia (`ref:XXXX`) que el webhook reconoce y une con la sesión web.
- Envía los eventos web también a Meta Pixel y GA4 con el mismo `event_id` para deduplicar con el servidor.

Aceptación: entrar con `?utm_source=meta&fbclid=TEST` y escribir por el botón de WhatsApp deja en la ficha el fbclid y la fuente, con etiqueta VERIFICADO.

### M3. Bandeja unificada y pipeline

Requisitos:
- Bandeja en tiempo real con WhatsApp, Instagram, chat web y email. Filtros: sin responder, asignadas a mí, el bot necesita ayuda, por etapa.
- Vista de conversación: mensajes, audios con transcripción, datos extraídos, cotizaciones, "tomar control" y "devolver al bot".
- Indicador de ventana de 24 horas abierta o cerrada por conversación (define qué cuesta responder).
- Pipeline por oportunidad: `new`, `qualified`, `quoted`, `deposit_pending`, `confirmed`, `lost`. Motivo de pérdida obligatorio.
- Tiempos de primera respuesta y de respuesta medio por canal, franja horaria y responsable.

Aceptación: un mensaje entrante aparece en menos de 3 segundos; responder desde el panel llega al WhatsApp del huésped.

### M4. Vendedor IA

Especificación completa en `docs/AGENTE-VENDEDOR.md`.

Aceptación:
- Responde texto y audio, cotiza con tarifa y disponibilidad reales del PMS, manda link de seña y deriva cuando corresponde.
- Pasa la batería de evals con puntaje mínimo definido y cero datos inventados.
- Modos sombra, copiloto y piloto por alojamiento y por intención.

### M5. PMS: calendario, tarifas y reservas

Especificación completa en `docs/PMS.md`.

Requisitos:
- Unidades y tipos, planes de tarifa por fecha, restricciones (estadía mínima y máxima, cerrado a la llegada y a la salida, anticipación), ajustes por canal, políticas.
- Candado contra la doble venta en la base de datos (restricción de exclusión sobre noches por unidad) y función única `reserve_inventory()`.
- Calendario tipo rack por unidad con arrastrar para mover o cambiar de unidad, bloqueos, reservas de grupo.
- Reservas con canal, comisión, estado, huéspedes, pagos y vínculo con la oportunidad y la atribución.
- Cotizador único que usan el vendedor, el panel y el motor de reservas.
- Importador de reservas y huéspedes desde CSV o Excel para migrar desde otro sistema.

Aceptación: 20 confirmaciones simultáneas sobre la misma unidad y fecha dejan pasar exactamente una.

### M6. Channel manager

Requisitos:
- Conexión con Channex (marca blanca) para Booking, Airbnb, Expedia, Despegar, Google y más: envío de disponibilidad, tarifas y restricciones en segundos ante cada cambio, sincronización nocturna completa de 365 días.
- Reservas, modificaciones y cancelaciones de OTAs entran solas por webhook, con confirmación de recepción.
- Si una reserva de OTA choca con otra: alerta urgente, unidad alternativa sugerida y registro.
- Respaldo por iCal (cada 15 minutos) y conector Pxsol en lectura para hoteles que no migran todavía.
- Panel de salud: última sincronización por canal, errores, reservas recibidas.

Aceptación: una reserva de una OTA de prueba aparece en el calendario sin intervención y descuenta disponibilidad en los otros canales.

### M7. Recepción y administración

Requisitos: pantalla "Hoy", check-in online, ficha de registro de pasajeros configurable, cuenta del huésped, caja por turno con arqueo, cierre diario automático, factura electrónica de ARCA (con Afip SDK) y notas de crédito. Detalle en `docs/PMS.md`.

Aceptación: check-in, consumo, check-out con cobro y factura de homologación funcionan de punta a punta.

### M8. Motor de reservas web

Requisitos:
- Página de reservas por alojamiento (`/r/[slug]`), embebible, mobile first, en castellano, inglés y portugués.
- Misma disponibilidad, cotizador y candado que M5. Extras opcionales antes de llegar. Beneficio de reservar directo sin bajar precio.
- Consentimiento de marketing por canal, siempre sin marcar.
- Rastreo completo y reserva abandonada derivada al motor de contacto.

Aceptación: una reserva con seña de prueba queda confirmada en el calendario y llega a las OTAs por M6.

### M9. Cobro de señas

Requisitos:
- Link de Mercado Pago Checkout Pro por cotización con `external_reference` = id de cotización y vencimiento igual a la validez. En la web de reservas el link vence a los 15 minutos, lo mismo que se guarda la fecha.
- Webhook firmado: al aprobarse el pago, se registra, se vuelve a chequear disponibilidad con el candado, se confirma la reserva, se avisa al huésped y al hotel, y se encola la conversión.
- Si al pagar ya no hay lugar: alerta urgente al encargado y mensaje cuidado al huésped. Nunca se confirma sola en ese caso.

Aceptación: un pago de prueba aprobado confirma la reserva y deja un evento `deposit_paid` VERIFICADO.

### M10. Circuito cerrado de conversiones

Requisitos:
- Mapeo de eventos internos a eventos de cada plataforma (`docs/INTEGRACIONES.md`).
- Meta Conversions API web (con `event_id` compartido con el pixel) y para mensajería (con `ctwa_clid`).
- Google Ads: conversiones de clic offline (gclid) y conversiones mejoradas.
- TikTok Events API y GA4 Measurement Protocol.
- Bandeja de salida con reintentos, deduplicación por `dedup_key` y registro de respuesta.
- Panel de salud: enviados, aceptados, rechazados, cobertura de IDs de clic por canal.

Aceptación: una seña de prueba genera un evento visible en la herramienta de prueba de eventos de Meta.

### M11. Centro de pauta

Requisitos:
- Conexión de cuentas publicitarias por alojamiento.
- Ingesta diaria e intradía liviana de Meta a nivel anuncio: gasto, impresiones, alcance, frecuencia, CPM, clics salientes, CTR saliente, hook rate, hold rate, conversaciones iniciadas, conversiones informadas. Google y TikTok a nivel campaña y grupo.
- Atribución propia: une anuncios con conversaciones (`source_id` del referral de WhatsApp, UTMs, IDs de clic) y con reservas.
- Métricas por anuncio: CPQL, costo por seña, ROAS real, con etiqueta de confianza.
- Lectura de 4 partes dentro de cada conjunto: porcentaje del gasto, frecuencia, CPM y CPA de cada anuncio, posición relativa. Nunca entre conjuntos.
- Públicos personalizados para retargeting desde segmentos de la ficha (solo huéspedes que lo permiten), usados por el motor de contacto.
- Alerta de fatiga creativa.

Aceptación: el gasto diario del panel coincide con el Administrador de anuncios para el mismo día y cuenta.

### M12. Email marketing

Requisitos: dominio autenticado (SPF, DKIM, DMARC) por hotel, plantillas por bloques con la marca del hotel, redacción con Claude, segmentos dinámicos, campañas que pasan por el motor de contacto, baja con un clic y preferencias, supresiones, métricas con reservas atribuidas, limpieza de rebotes y quejas.

Aceptación: darse de baja impide cualquier envío posterior de marketing por email; un clic que termina en reserva queda atribuido.

### M13. Motor de contacto

Especificación completa en `docs/MOTOR-CONTACTO.md`.

Requisitos: todo mensaje de marketing o relación pide permiso a `requestContact()`; escalera de canales del más barato al más caro; valor esperado contra costo; topes, horario y silencios automáticos; presión de contacto por huésped; registro de cada decisión con motivo; panel de presión de contacto.

Aceptación: tres campañas el mismo día al mismo huésped dejan pasar una sola; un huésped sin consentimiento de WhatsApp nunca recibe una plantilla de marketing.

### M14. Viaje del huésped

Requisitos:
- Motor de automatizaciones: disparador (evento o tiempo relativo a check-in o check-out), condiciones, pasos (mensaje, email, tarea interna, espera, rama). Los pasos de marketing pasan por M13.
- Secuencias base: confirmación, check-in online, pre-llegada, bienvenida, pulso, pre-salida (late checkout), post-estadía (NPS y reseña), aniversario, cumpleaños, seguimiento de cotizaciones, reserva abandonada, reactivación.
- Relleno de fechas flojas: detecta huecos de ocupación y propone campañas para aprobar con un toque.
- Plantillas de WhatsApp gestionadas desde el panel con la categoría correcta.
- Modo prueba acelerado.

Aceptación: una reserva de prueba con check-in en 3 días dispara la secuencia en el orden correcto, visible en la línea de tiempo.

### M15. Conserje digital y upsell

Requisitos:
- Mini web por estadía `/g/[token]` sin login: bienvenida, info útil, pedidos, ofertas personalizadas, actividades para chicos, recomendaciones, chat con recepción y pulso.
- QR por unidad `/u/[codigo]` que lleva a la estadía en curso.
- Catálogo de ofertas con precio, costo, segmentos, ventanas (incluida pre-llegada), capacidad diaria e imagen.
- Motor de próxima oferta con muestreo de Thompson ponderado por margen; registro de cada oferta mostrada y su resultado.
- Pago: cargo a la cuenta de la estadía (M7) o link de Mercado Pago.

Aceptación: un huésped "familia con chicos" en su primera tarde ve ofertas de esa ventana; aceptar una suma a su cuenta.

Cómo quedó (día 15):

- El QR pide el apellido de la reserva la primera vez; ese celular queda habilitado hasta la salida. Sin nadie alojado muestra solo información general, sin wifi.
- Una oferta destacada por vez, elegida por lo que deja (margen por probabilidad de aceptarla) y por tipo de huésped. Aprende de cada vez que se muestra y arranca con lo que aceptan los demás alojamientos. Se ve como máximo 2 días. Después de una queja o un puntaje bajo no se destaca nada.
- Durante la estadía se ofrece solo en el conserje: el motor de contacto no deja mandar ventas a quien está alojado. Por mensaje sale una sola, antes de llegar.
- El pedido se suma a la cuenta en un solo paso de la base (cupo, cargo y pedido). Con Mercado Pago también queda en la cuenta hasta que se acredite.
- La mejora de unidad la ofrece recepción. La salida tardía y la entrada temprana aparecen solo si la unidad está libre.

### M16. Operaciones

Requisitos: tablero de limpieza armado solo con llegadas, salidas y estadías; estados de unidad; tareas de mantenimiento con prioridad, tiempo objetivo y bloqueo opcional de la unidad; vista de celular para el personal; alerta si una tarea vence.

### M17. Satisfacción y reputación

Requisitos:
- Pulso el segundo día, por WhatsApp (botones 1 a 5) y en el conserje. Con 3 o menos: alerta inmediata, tarea de recuperación y una pregunta abierta.
- Encuesta post-estadía: NPS, lo mejor, qué mejorarías.
- Extracción por aspecto con Claude Haiku sobre encuestas, mensajes desde el check-in, reseñas importadas (CSV) y notas del equipo.
- Mapa de satisfacción por mes, unidad, segmento y etapa (digital y física).
- Pedido de reseña con link directo a Google: por defecto solo a promotores (decisión de Matías, 21/12/2026), con la opción de pedírsela a todos. Las reglas de Google piden no elegir a quién se le pide.

### M18. Revenue y finanzas

Requisitos: KPIs de `docs/METRICAS.md` calculados desde el PMS, ritmo de reservas contra año anterior, economía por canal, comisiones evitadas, ocupación de equilibrio, caja proyectada a 30, 60 y 90 días, sugerencias de tarifa con explicación (subir cuando la demanda lo permite; para mover demanda se usan las cinco palancas, nunca baja de precio).

### M19. Inteligencia y consola Full House

Requisitos:
- Copiloto en castellano sobre vistas de solo lectura, con número, etiqueta de confianza y gráfico.
- Informe semanal automático (lunes 8:30, hora de Argentina): versión dueño y versión técnica.
- Personas por valor, frecuencia y motivo de viaje, con actualización mensual.
- Briefs creativos segundo a segundo y variantes de copy.
- Alertas: CPA disparado, tiempos de respuesta, pulsos bajos, links sin pagar, fatiga creativa, sincronización de canales caída, presupuesto de IA o WhatsApp al 80%.
- Consola Full House multi-hotel con comparativas anónimas.
- Biblioteca de creativos y publicación en Meta en pausa con aprobación.
- Reglas de pausa y escala con modo prueba por defecto.

## Fuera del MVP (fase 2)

Llamadas con voz (ElevenLabs Agents + Twilio), observatorio de destino para municipios, BigQuery y BigQuery ML, lectura de reseñas por API, punto de venta para restaurante y bar con comandas, app móvil nativa para el personal, cerraduras electrónicas. El modelo de datos los soporta desde el día 1.
