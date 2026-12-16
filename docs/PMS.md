# PMS: gestión hotelera completa

El PMS es el sistema de gestión del hotel: calendario, reservas, canales, recepción, caja, facturación y limpieza. Vive en la misma base que el CRM, el vendedor y la pauta, así que cada reserva sabe de qué anuncio vino y cada anuncio sabe cuánto facturó.

## Principios

1. **Una sola fuente de verdad.** La disponibilidad sale de un solo lugar (este sistema). Vendedor, motor de reservas, panel y OTAs leen y escriben contra el mismo inventario.
2. **El candado está en la base, no en la pantalla.** Aunque dos personas, el bot y una OTA intenten vender la misma noche al mismo tiempo, la base de datos deja pasar una sola.
3. **Todo cambio de inventario se propaga en segundos** a los canales.
4. **Nada se borra.** Cancelaciones, cambios y ajustes quedan con motivo y autor en `audit_log`.
5. **Mobile first** para recepción, limpieza y mantenimiento.

## Entidades principales

| Tabla | Qué guarda |
| --- | --- |
| `unit_types` | Tipo de unidad (cabaña 4 personas, doble superior): capacidad, camas, fotos, amenities |
| `units` | Unidad física (Cabaña 3): tipo, estado de limpieza, activa o no |
| `rate_plans` | Plan de tarifa (flexible, no reembolsable, con desayuno): política de cancelación, porcentaje de seña |
| `rates` | Precio por tipo, plan y fecha |
| `restrictions` | Por tipo, plan, fecha y canal opcional: estadía mínima y máxima, cerrado, cerrado a la llegada (CTA), cerrado a la salida (CTD), anticipación mínima y máxima |
| `channel_adjustments` | Ajuste de precio por canal (ej. OTA +18% para cubrir comisión) |
| `reservations` | Reserva: titular, canal, estado, fechas, totales, comisión, origen y atribución |
| `reservation_units` | Unidad por noche asignada a la reserva. Acá vive el candado |
| `inventory_blocks` | Bloqueos (mantenimiento, uso propio, colchón por canal, fecha guardada mientras se paga en la web) |
| `folios`, `folio_items` | Cuenta del huésped: cargos, pagos, ajustes |
| `payments` | Pagos de cualquier origen (Mercado Pago, transferencia, efectivo, tarjeta en mostrador) |
| `cash_sessions`, `cash_movements` | Caja por turno |
| `invoices` | Comprobantes de ARCA: tipo, número, CAE, vencimiento del CAE, PDF |
| `guest_registrations` | Ficha de registro de pasajeros por estadía, con datos sensibles cifrados |
| `housekeeping_logs` | Cambios de estado de limpieza de cada unidad |
| `channel_connections`, `channel_mappings`, `ari_sync_log` | Channel manager |

## Estados de una reserva

`tentative` (cotizada con bloqueo temporal opcional) → `confirmed` (seña pagada o garantía) → `checked_in` → `checked_out`. Salidas laterales: `cancelled` (con política aplicada) y `no_show`. Solo `tentative`, `confirmed` y `checked_in` ocupan inventario.

## Cómo se evita el overbooking

Ningún sistema conectado a OTAs elimina el riesgo al 100%, porque una OTA puede vender en los segundos que tarda en enterarse de un cambio. Lo que sí se puede es achicar esa ventana a segundos y tener un plan cuando pasa. Son cuatro capas:

1. **Candado en la base.** Restricción de exclusión con `btree_gist` en `reservation_units` (`daterange(check_in, check_out, '[)')` por unidad). Para reservas por tipo sin unidad asignada, `reserve_inventory()` bloquea por alojamiento y fecha dentro de una transacción, cuenta lo libre y recién ahí inserta. Test obligatorio: 20 confirmaciones simultáneas para la última unidad, pasa una.
2. **Sincronización en segundos.** Cada cambio de inventario encola `push-ari` hacia Channex, que agrupa los cambios de pocos segundos. Además, sincronización completa de 500 días cada noche (lo que pide la certificación de Channex) para corregir cualquier diferencia.
3. **Segundo chequeo al cobrar.** Cuando Mercado Pago avisa que entró una seña, se vuelve a pasar por el candado antes de confirmar. Si no hay lugar, no se confirma sola: alerta urgente y mensaje cuidado al huésped.
4. **Plan de choque.** Si entra una reserva de OTA que choca, se registra, se alerta al encargado por WhatsApp y en el panel, y el sistema sugiere unidad alternativa (mismo tipo o superior libre) o reubicación.

Opcional por hotel: **colchón por canal** en fechas pico (retener la última unidad de un tipo solo para venta directa), configurable en `inventory_blocks`.

## Tarifas y restricciones

- Precio por tipo de unidad, plan y fecha (`rates`): precio base para dos adultos, adicional por adulto (desde el tercero) y adicional por chico.
- Restricciones por tipo, fecha y, si hace falta, plan y canal (`restrictions`): cerrado, cerrado a la llegada (CTA), cerrado a la salida (CTD), estadía mínima y máxima, anticipación mínima y máxima. Sin plan vale para todos los planes; sin canal vale para todos los canales. Si un mismo día tiene varias filas que aplican, gana la más restrictiva (cerrados se suman, la mínima toma la mayor y la máxima la menor).
- Ajustes por canal (`channel_adjustments`, % sobre la tarifa) y diferencia por medio de pago (`payment_price_rules`).
- **Editor por rango** (`applyRateRange` en `src/domain/pms/rates.ts`): tipos de unidad, plan, desde y hasta (incluidos), días de la semana (0 domingo a 6 sábado; vacío = todos). Escribe una fila por fecha con upsert por la clave única y **solo toca los campos que se mandan**; mandar `null` en mínima, máxima o anticipación las borra. Adicionales sin precio solo se aceptan si todas las fechas ya tienen precio. Rango máximo de dos años. Las tarifas no van por canal; las restricciones sí.
- **Copia de temporada** (`copySeason`): copia tarifas y restricciones de un rango corriendo todas las fechas la misma cantidad de días, con ajuste opcional en % para precio y adicionales (redondeado a pesos enteros, mitades para arriba). Para mantener los días de la semana el destino tiene que estar a un múltiplo de 7 días (`sameWeekdayNextYear` propone el mismo día de la semana un año después). Pisa lo que haya en el destino con la misma clave y no borra lo demás. El ajuste puede ser para arriba o para abajo: es el tarifario del propio hotel.
- Toda escritura encola la actualización de disponibilidad, tarifas y restricciones hacia los canales (`enqueueAriPush`).
- Pantalla en `/tarifas` con las acciones de `src/app/(panel)/tarifas/actions.ts` (solo dueño, encargado o administrador de Full House).
- Las sugerencias de tarifa del módulo de revenue solo proponen subir cuando la demanda lo permite. Para mover demanda floja se usan las cinco palancas (paquete, nombre o temática, escasez real, bonus, reductores de riesgo), nunca la baja de precio.

## Calendario

Vista tipo rack: unidades en filas, días en columnas, reservas como barras con color por estado y canal. Arrastrar para mover de unidad o de fechas (siempre validado por el candado), clic para ver la reserva, bloqueos por mantenimiento. Vista de celular simplificada por tipo de unidad.

## Cotizador

Una sola función para todos: `quoteStay` (pura, `src/domain/booking/quote.ts`). La usan el vendedor IA (`createQuote`, que además guarda en `quotes`), el panel y el motor de reservas (`previewQuote`, que no guarda). Las dos leen los datos con `loadStayData`.

Qué aplica, en este orden:

1. **Capacidad:** adultos hasta el máximo de adultos, chicos hasta el máximo de chicos y el total hasta la ocupación máxima. Los bebés (menores de 3 años) cuentan para la capacidad como cualquier chico.
2. **Restricciones** del plan y, si se cotiza para un canal, también las de ese canal: noche cerrada en cualquier noche de la estadía, CTA el día de llegada, CTD el día de salida, estadía mínima y máxima según el día de llegada (como `min_stay_arrival` de Channex), anticipación mínima y máxima contando desde hoy en la hora del alojamiento.
3. **Tarifa** cargada en todas las noches del plan. Si no se pide plan, se usa el primer plan activo (por fecha de creación) que se pueda vender.
4. **Lugar:** la menor cantidad libre entre las noches tiene que ser 1 o más. Si se cotiza para un canal, la disponibilidad considera los bloqueos de cupo de ese canal.
5. **Precio por noche:** base + adultos desde el tercero x adicional por adulto + chicos que pagan x adicional por chico. Pagan los chicos de 3 años o más; si no se saben todas las edades, pagan todos.
6. **Ajuste por canal**, solo si el canal es una OTA (booking, airbnb, expedia, despegar, google, agoda, hostelworld): % sobre cada noche, redondeado al centavo en cada noche.
7. **Seña** según el plan sobre el total: redondeada a pesos (o dólares) enteros, mitades para arriba, nunca mayor que el total.
8. **Medio de pago:** una opción por regla de `payment_price_rules` con su total (% sobre el total, redondeado al centavo) y su seña.
9. **Validez:** 48 h por defecto, nunca después de las 23:59:59 del día de llegada.

Devuelve el desglose por noche (base, adicionales, ajuste de canal y total de la noche), subtotal, total, seña, opciones por medio de pago, validez y si la disponibilidad está verificada. Plata siempre en centavos enteros; los porcentajes se pasan a centésimos enteros y la cuenta se hace con BigInt, sin float.

## Seña y confirmación

Un solo camino para toda seña: `settleDeposit` en `src/domain/pms/deposit.ts`. Lo usan el webhook de Mercado Pago, la página de pago de prueba (`/r/pago/<cotización>` con Mercado Pago simulado) y el botón "Confirmar transferencia" de la bandeja.

1. **Pago registrado primero.** Fila en `payments` con el id del pago del proveedor como clave única (Mercado Pago: `PAY...`; transferencia: `transfer-<cotización>`; prueba: `mock-<cotización>`). Si ya estaba y se procesó, no hace nada: un aviso repetido no duplica reserva, cuenta, eventos ni mensajes.
2. **Cotización paga** (`paid` y `paid_at`, aunque haya vencido mientras se pagaba), seguimientos cancelados y evento `deposit_paid` (VERIFICADO con pago real o transferencia confirmada; HIPÓTESIS en el pago de prueba).
3. **Segundo chequeo con el candado.** Si la cotización ya tenía una reserva tentativa, se confirma; si no, `createReservation` con estado `confirmed`, el tipo de unidad, fechas, personas y plan de la cotización, total, monto cobrado y canal según la conversación (WhatsApp → `direct_whatsapp`, Instagram → `direct_instagram`, chat web o sin conversación → `direct_web`). Encola `push-ari`.
4. **Con lugar:** pago y cuenta (folio) ligados a la reserva, línea de pago en la cuenta, oportunidad a `confirmed`, evento `reservation_confirmed`, conversión de compra a `outbox` (`meta_capi_messaging` si vino por WhatsApp o Instagram, `meta_capi_web` si no; nunca en pagos de prueba), mensaje al huésped por su conversación con el link de su estadía `/g/<guest_token>` y aviso al encargado.
5. **Sin lugar** (`sin_lugar` o `unidad_ocupada`): NO se confirma. El pago queda registrado en una cuenta suelta, se crea una tarea `overbooking` con prioridad urgente, una fila en `overbooking_alerts`, el evento `overbooking_alert`, alerta URGENTE al encargado y un mensaje cuidado al huésped ("recibimos tu seña, alguien del equipo te escribe enseguida"). Sin conversión hacia Meta.

Transferencias: el vendedor da alias y titular (`bank_transfer_info`) y pide el comprobante. Una persona con rol dueño, encargado o recepción ve el botón "Confirmar transferencia" en la bandeja (oportunidad con cotización enviada sin pagar), carga el monto (por defecto la seña), marca que vio la plata en la cuenta y confirma.

## Channel manager (Channex)

- **Por qué Channex:** es un channel manager con API abierta y marca blanca, pensado para que otro software lo use por detrás. Construir conexiones directas con cada OTA lleva años de certificaciones; Channex ya las tiene.
- **Mapeo:** alojamiento ↔ propiedad, tipo de unidad ↔ tipo de habitación, plan ↔ plan de tarifa.
- **Salida (ARI: disponibilidad, tarifas y restricciones):** por cambio y nocturna completa.
- **Entrada (reservas):** webhook de Channex → `webhook_events` (idempotente) → alta, modificación o cancelación con canal y comisión → confirmación de recepción → aviso al hotel. Lectura de respaldo cada pocos minutos por si se pierde un aviso.
- **Cómo funciona (día 8):**
  - Conexión desde Canales: crea en Channex la propiedad, un tipo de habitación por tipo de unidad y un plan por cada plan nuestro y tipo (`channel_mappings` con `unit_type_id`). Se puede repetir sin duplicar. El mapeo manual sirve para propiedades que ya existían en Channex.
  - Salida: cada cambio encola `channex_ari` en `outbox` diciendo qué cambió (disponibilidad o tarifas, tipos, planes y fechas); la tarea `push-ari` junta lo pendiente por alojamiento y manda solo esas celdas: un pedido a /restrictions si cambiaron tarifas y uno a /availability si cambió disponibilidad. Espera 10 segundos sin cambios para juntar los del editor. Tope propio de 8 pedidos por minuto por alojamiento y endpoint; si se llega, espera la vuelta siguiente. Si no se puede leer algún dato propio (cupos cerrados, tarifas, restricciones, mapeo) no se manda nada y cuenta como falla. Falla: reintento con espera de 30 s a 1 h y `last_error` visible. Sincronización completa a las 3.30 (500 días).
  - Disponibilidad enviada = la de `availability()` sin canal menos el colchón para venta directa. Sin precio cargado, la fecha va cerrada en las OTAs. Las restricciones por canal y la anticipación no viajan a Channex: se aplican solo en ventas propias.
  - Entrada: reserva nueva → `createReservation` (confirmada, canal según la OTA, comisión de la OTA o la configurada en `settings.ota_commission_pct`); varias habitaciones = una reserva por habitación en un grupo; modificada → `moveReservation` y montos; cancelada → `cancelReservation`. Recién después de guardar se confirma la recepción (ack) a Channex. Una revisión repetida no crea nada.
  - Choque con el candado (la OTA vendió algo que ya no hay): `register_ota_overbooking` guarda la reserva sin unidad y la alerta en la misma transacción, crea tarea urgente con opciones de reubicación (mismo tipo u otros con capacidad), evento `overbooking_alert` y aviso URGENTE al encargado. Nunca se pisa otra reserva.
  - Habitación o plan sin mapear: no se confirma a Channex (la vuelve a ofrecer) y queda una tarea urgente para mapear.
- **Canales:** Booking.com, Airbnb, Expedia, Google Hotel, Agoda, Hostelworld y otros; Despegar se conecta según la guía vigente de Channex.
- **Ambientes:** desarrollo contra staging de Channex con OTAs de prueba; producción solo después de la certificación de Channex.
- **Respaldo:** iCal cada 15 minutos para hoteles que todavía no migraron, y Pxsol en lectura para hoteles en transición. En ese modo el sistema avisa que el riesgo de doble venta es mayor (iCal tarda minutos, no segundos).
  - iCal: cada unidad puede importar hasta 10 calendarios (Airbnb, Booking, otro PMS) y tiene un link de exportación para pegar en cada plataforma. Lo importado se vuelve bloqueo (`inventory_blocks` con `source = ical`): no pasa por el candado porque es una venta ya hecha afuera, pero desde que existe el candado no deja vender esas noches. Si llega una noche que ya vendimos, no se borra nada: alerta de overbooking, tarea urgente y aviso al encargado. Detalle en `docs/INTEGRACIONES.md` (iCal).
  - Pxsol: lectura de reservas cada 15 minutos convertida en bloqueos del tipo mapeado. Hoy simulada: falta la referencia de la API y la clave de un hotel piloto (`docs/INTEGRACIONES.md`, Pxsol).
  - Aviso en pantalla: `channelRiskNotice(source_of_truth)` devuelve el texto para `ical_only` y `pxsol`.

## Recepción

- **Pantalla "Hoy":** llegadas, salidas, alojados, saldos pendientes, unidades listas.
- **Check-in online** (`/g/[token]/checkin`): datos de la ficha, acompañantes, hora estimada de llegada, patente, normas aceptadas y firma simple. El link se copia o se abre en WhatsApp desde la estadía; el envío automático llega con la secuencia de pre-llegada (día 14). Se completa una sola vez: después corrige recepción. El link deja de mostrar datos 7 días después de la salida.
- **Check-in en mostrador:** verificar datos, asignar unidad, cobrar saldo, entregar llave o código.
- **Check-out:** cuenta, cobro, factura, y dispara la encuesta post-estadía (hoy registra el evento `checked_out`; la encuesta llega el día 16).
- **Quién autoriza:** salir con saldo, restar de la cuenta y devolver plata los hace solo el dueño o encargado, con motivo. Si recepción pudiera descontar, podría dejar salir con deuda sin autorización.
- **La plata confirma:** cuando entra cualquier pago, la reserva pasa sola de "Sin seña" a "Confirmada" (trigger `reservations_confirm_on_payment`, vale para mostrador, seña online, alta a mano e importador). Una devolución no la vuelve atrás: puede haber otra garantía, y si se cae se cancela a mano. Las "Sin seña" que llegan hoy también aparecen en Recepción y tienen link de check-in online.
- **No-show:** lo marca el cierre diario (configurable). Libera las noches, la seña queda retenida y no se cobra nada más. Solo corre si en los últimos 7 días alguien hizo un check-in en el sistema; si no, avisa en el reporte.
- Código: `src/domain/pms/front-desk.ts`, `folio.ts`, `cash.ts`, `daily-close.ts`; funciones de base `check_in_reservation`, `folio_payment`, `close_cash_session` y otras, que solo ejecuta el servidor.

## Ficha de registro de pasajeros

Campos configurables por alojamiento porque cada provincia y municipio pide cosas distintas. Exportable a PDF y Excel por fecha. Documento y fotos cifrados, visibles solo para `owner`, `manager` y `reception`, con registro de quién los vio. Plazo de guarda configurable (12 meses por defecto; cada hotel confirma el plazo legal de su localidad) y borrado automático al vencer, con una tarea propia cada hora (`guest-retention`) que no depende del cierre diario. Qué campos se piden se elige en Recepción, Configuración.

## Cuenta del huésped y caja

- **Cuenta (folio):** cargos de alojamiento automáticos cada noche, extras del conserje, consumos manuales, pagos parciales con varios medios, división de cuenta, ajustes con motivo.
- **Caja por turno:** apertura con monto inicial, movimientos, cierre con arqueo por medio de pago y diferencia, reporte del turno.
- **Cierre diario** (03:00 hora del alojamiento): cargos de la noche, no-shows según política, reporte del día por email al dueño y al encargado.

## Facturación electrónica (ARCA)

- Con **Afip SDK** desde Node: factura A, B o C según la condición frente al IVA del hotel y del cliente, notas de crédito, PDF con QR.
- Cada hotel usa su propio CUIT, punto de venta y certificado. El contador del hotel genera el certificado con la guía del sistema.
- Primero en homologación (prueba). Producción solo con el visto bueno del contador. Guía para él: `docs/GUIA-CONTADOR-ARCA.md`.
- Sin `AFIPSDK_ACCESS_TOKEN` todo es simulado: numera, arma el PDF y lo marca "sin validez fiscal".
- Por ahora solo en pesos y con IVA del 21%. No se puede facturar más que el total de la estadía. Cada comprobante lo emite un solo pedido a la vez, y ante un corte se consulta a ARCA antes de reintentar.
- Comprobantes para turistas extranjeros: quedan preparados y desactivados hasta que el contador del hotel valide el tratamiento.

## Limpieza y mantenimiento

- **Tablero diario automático:** salidas (limpieza completa), estadías (repaso), llegadas con prioridad por hora estimada.
- **Estados de unidad:** sucia, limpia, inspeccionada, fuera de servicio. Aviso a recepción cuando queda lista.
- **Mantenimiento** (hoy sin foto ni tiempo objetivo): tareas con prioridad y bloqueo opcional de la unidad en el calendario.

## Motor de reservas web

`/r/[slug]`, embebible en la web del hotel, mobile first, en tres idiomas. Usa el mismo cotizador y candado. Extras antes de llegar, beneficio de reservar directo sin bajar precio, seña con Mercado Pago, consentimiento de marketing por canal sin marcar, rastreo completo. Si la persona deja datos y no paga, entra al motor de contacto como reserva abandonada.

Cómo quedó (día 10):

- **Páginas:** `/r/[slug]` (buscador y opciones), `/datos` (extras y datos) y `/reserva/[quoteId]` (seña y estado). Sin publicar (`properties.settings.booking_engine.enabled`) responden 404. Lógica en `src/domain/booking-engine/`.
- **La fecha queda guardada 15 minutos mientras paga** (decisión de Matías, 15/12/2026). Es un bloqueo con vencimiento (`inventory_blocks`, `source = web_hold`), no una reserva: no ensucia reservas, recepción ni métricas. Lógica en `src/domain/pms/hold.ts` y `hold_inventory()`, con el mismo bloqueo por tipo que el candado.
  - **Se libera sola:** vencida deja de contar en el acto, sin depender de ninguna tarea. La página muestra la cuenta regresiva y, al llegar a cero, ofrece guardarla de nuevo si sigue libre.
  - **Al pagar a tiempo,** `reserve_inventory()` cambia el bloqueo por la reserva en la misma transacción.
  - **Pago fuera de tiempo:** segundo chequeo al cobrar. Si hay lugar, se confirma. Si se ocupó, no se crea la reserva, el pago queda registrado, el huésped recibe un aviso claro y el hotel tiene una tarea urgente.
  - **Channex:** se cierra la fecha al guardarla y en el mismo momento queda programado el envío para cuando vence, con la disponibilidad real de esa hora. Por iCal no se manda: las plataformas lo leen cada varias horas y quedaría cerrada de más.
  - **Venta de OTA en esos segundos:** la OTA ya vendió, así que su reserva toma el lugar y la fecha guardada se suelta (queda en `audit_log`, `web_hold_yielded`). Si esa persona igual paga, aplica el segundo chequeo.
  - **Contra abusos:** una fecha por persona (si elige otra, se suelta la anterior), hasta 4 a la vez desde una misma conexión y hasta 5 veces por reserva.
- **Extras** (decisión de Matías, 15/12/2026): ofertas con ventana antes de llegar. Todos suman al total de la reserva. La seña es el porcentaje de la tarifa sobre el alojamiento más el 100% de los extras que "se cobran con la seña"; los que "se pagan en el hotel" quedan enteros en el resto. Se elige por extra en Reservas web, "Cómo se cobran los extras" (`offers.pay_at_property`). Sin elegir, manda la categoría: van con la seña los que hay que preparar (comida, spa, traslado, experiencias, chicos, regalos y decoración, otros) y se pagan en el hotel bebidas, entrada temprana, salida tardía y mejora de unidad. Lo elegido queda fijo en la cotización. Al confirmar se cargan en la cuenta. Si el huésped cancela, siguen la misma política que la seña (decisión de Matías, 15/12/2026): se le avisa antes de pagar, quien cancela ve cuánto de lo pagado son extras, y el pedido y la tarea de prepararlos se dan de baja. La devolución la carga una persona. Cálculo en `src/domain/booking-engine/extras.ts`.
- **Beneficio por reservar directo:** un regalo que escribe el hotel. Se ve al lado del precio y le llega a recepción en los pedidos especiales de la reserva. No toca el precio.
- **Solo se vende lo verificado:** si la disponibilidad no está confirmada, la web no la ofrece y deriva al WhatsApp del hotel. Los planes sin seña no aparecen.
- **En la web del hotel:** link, botón o marco (`/reservas.js`). Desde el marco, al elegir se sale a la página completa.
- **Dominio propio:** se carga en Reservas web y además hay que agregarlo al proyecto en Vercel y apuntar el DNS. El proxy manda la raíz de ese dominio a la web del hotel.
- **Fotos:** carpeta pública `property-photos`, se achican en el navegador antes de subir. Solo escribe el servidor.
- **Idiomas:** los textos fijos están en `texts.ts`. Los del hotel los traduce Claude (modelo rápido) a pedido y quedan guardados.

## Migración de un hotel

Asistente con lista de control: importar unidades y tarifas, importar reservas futuras (CSV o Excel), desconectar el channel manager anterior, conectar Channex, verificar disponibilidad canal por canal, recién ahí activar.

## Fase 2

Punto de venta para restaurante y bar con comandas, cerraduras electrónicas, app nativa para el personal, conciliación bancaria automática.
