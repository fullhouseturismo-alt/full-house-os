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
| `inventory_blocks` | Bloqueos (mantenimiento, uso propio, colchón por canal) |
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
2. **Sincronización en segundos.** Cada cambio de inventario encola `push-ari` hacia Channex, que agrupa los cambios de pocos segundos. Además, sincronización completa de 365 días cada noche para corregir cualquier diferencia.
3. **Segundo chequeo al cobrar.** Cuando Mercado Pago avisa que entró una seña, se vuelve a pasar por el candado antes de confirmar. Si no hay lugar, no se confirma sola: alerta urgente y mensaje cuidado al huésped.
4. **Plan de choque.** Si entra una reserva de OTA que choca, se registra, se alerta al encargado por WhatsApp y en el panel, y el sistema sugiere unidad alternativa (mismo tipo o superior libre) o reubicación.

Opcional por hotel: **colchón por canal** en fechas pico (retener la última unidad de un tipo solo para venta directa), configurable en `inventory_blocks`.

## Tarifas y restricciones

- Editor por rango de fechas y días de la semana, con copia de temporada a temporada.
- Precio base por tipo y plan; ajustes por canal; ocupación extra (persona adicional, menores por edad).
- Las sugerencias de tarifa del módulo de revenue solo proponen subir cuando la demanda lo permite. Para mover demanda floja se usan las cinco palancas (paquete, nombre o temática, escasez real, bonus, reductores de riesgo), nunca la baja de precio.

## Calendario

Vista tipo rack: unidades en filas, días en columnas, reservas como barras con color por estado y canal. Arrastrar para mover de unidad o de fechas (siempre validado por el candado), clic para ver la reserva, bloqueos por mantenimiento. Vista de celular simplificada por tipo de unidad.

## Cotizador

Una sola función para todos (vendedor IA, panel, motor de reservas): suma noches con su tarifa, aplica restricciones, capacidad, menores, extras, diferencia por medio de pago si el hotel la usa, seña según plan y validez. Devuelve el desglose y si la disponibilidad está verificada.

## Channel manager (Channex)

- **Por qué Channex:** es un channel manager con API abierta y marca blanca, pensado para que otro software lo use por detrás. Construir conexiones directas con cada OTA lleva años de certificaciones; Channex ya las tiene.
- **Mapeo:** alojamiento ↔ propiedad, tipo de unidad ↔ tipo de habitación, plan ↔ plan de tarifa.
- **Salida (ARI: disponibilidad, tarifas y restricciones):** por cambio y nocturna completa.
- **Entrada (reservas):** webhook de Channex → `webhook_events` (idempotente) → alta, modificación o cancelación con canal y comisión → confirmación de recepción → aviso al hotel. Lectura de respaldo cada pocos minutos por si se pierde un aviso.
- **Canales:** Booking.com, Airbnb, Expedia, Google Hotel, Agoda, Hostelworld y otros; Despegar se conecta según la guía vigente de Channex.
- **Ambientes:** desarrollo contra staging de Channex con OTAs de prueba; producción solo después de la certificación de Channex.
- **Respaldo:** iCal cada 15 minutos para hoteles que todavía no migraron, y Pxsol en lectura para hoteles en transición. En ese modo el sistema avisa que el riesgo de doble venta es mayor (iCal tarda minutos, no segundos).

## Recepción

- **Pantalla "Hoy":** llegadas, salidas, alojados, saldos pendientes, unidades listas.
- **Check-in online** (`/g/[token]/checkin`): datos de la ficha, acompañantes, hora estimada de llegada, patente, normas aceptadas y firma simple. Llega en la secuencia de pre-llegada.
- **Check-in en mostrador:** verificar datos, asignar unidad, cobrar saldo, entregar llave o código.
- **Check-out:** cuenta, cobro, factura, y dispara la encuesta post-estadía.

## Ficha de registro de pasajeros

Campos configurables por alojamiento porque cada provincia y municipio pide cosas distintas. Exportable a PDF y Excel por fecha. Documento y fotos cifrados, visibles solo para `owner`, `manager` y `reception`, con registro de quién los vio. Plazo de guarda configurable y borrado automático al vencer.

## Cuenta del huésped y caja

- **Cuenta (folio):** cargos de alojamiento automáticos cada noche, extras del conserje, consumos manuales, pagos parciales con varios medios, división de cuenta, ajustes con motivo.
- **Caja por turno:** apertura con monto inicial, movimientos, cierre con arqueo por medio de pago y diferencia, reporte del turno.
- **Cierre diario** (03:00 hora del alojamiento): cargos de la noche, no-shows según política, reporte del día por email al dueño y al encargado.

## Facturación electrónica (ARCA)

- Con **Afip SDK** desde Node: factura A, B o C según la condición frente al IVA del hotel y del cliente, notas de crédito, PDF con QR.
- Cada hotel usa su propio CUIT, punto de venta y certificado. El contador del hotel genera el certificado con la guía del sistema.
- Primero en homologación (prueba). Producción solo con el visto bueno del contador.
- Comprobantes para turistas extranjeros: quedan preparados y desactivados hasta que el contador del hotel valide el tratamiento.

## Limpieza y mantenimiento

- **Tablero diario automático:** salidas (limpieza completa), estadías (repaso), llegadas con prioridad por hora estimada.
- **Estados de unidad:** sucia, limpia, inspeccionada, fuera de servicio. Aviso a recepción cuando queda lista.
- **Mantenimiento:** tareas con prioridad, tiempo objetivo, foto, y bloqueo opcional de la unidad en el calendario.

## Motor de reservas web

`/r/[slug]`, embebible en la web del hotel, mobile first, en tres idiomas. Usa el mismo cotizador y candado. Extras antes de llegar, beneficio de reservar directo sin bajar precio, seña con Mercado Pago, consentimiento de marketing por canal sin marcar, rastreo completo. Si la persona deja datos y no paga, entra al motor de contacto como reserva abandonada.

## Migración de un hotel

Asistente con lista de control: importar unidades y tarifas, importar reservas futuras (CSV o Excel), desconectar el channel manager anterior, conectar Channex, verificar disponibilidad canal por canal, recién ahí activar.

## Fase 2

Punto de venta para restaurante y bar con comandas, cerraduras electrónicas, app nativa para el personal, conciliación bancaria automática.
