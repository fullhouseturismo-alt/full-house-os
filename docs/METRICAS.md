# Métricas

Una sola definición por métrica. Las vistas del esquema `analytics` implementan exactamente esto; el subagente `analista-revenue` revisa que coincidan. Si una métrica cambia, se cambia acá primero.

## Etiquetas de confianza

| Etiqueta (interfaz) | Valor en base | Cuándo |
| --- | --- | --- |
| VERIFICADO | `verified` | Hay un registro que lo prueba: pago acreditado por Mercado Pago, ctwa_clid o ID de clic unido a una seña, reserva confirmada en el sistema, recibida de Channex o leída de Pxsol, factura con CAE |
| PROXY | `proxy` | Inferido con buena evidencia: UTM sin ID de clic, respuesta "¿cómo nos conociste?", coincidencia de teléfono, tarifas de terceros |
| HIPÓTESIS | `hypothesis` | Estimado o modelado: pronósticos, metas, comisiones de referencia sin contrato cargado, costos sin medir |

Regla de combinación: una métrica calculada con varias entradas toma la etiqueta más baja de sus entradas. Los reportes de atribución muestran la facturación separada por etiqueta.

## Alojamiento

| Métrica | Fórmula | Notas |
| --- | --- | --- |
| Noches disponibles | unidades activas × días del período − noches fuera de servicio | Por tipo de unidad y total |
| Noches vendidas | suma de noches de reservas confirmadas, con check-in o check-out en el período | Excluye canceladas y no-show |
| Ocupación | noches vendidas / noches disponibles | |
| ADR | ingreso de alojamiento / noches vendidas | Sin extras |
| RevPAR | ingreso de alojamiento / noches disponibles | Igual a ADR × ocupación |
| TRevPAR | (ingreso de alojamiento + extras) / noches disponibles | El número que sube con el upsell |
| Estadía promedio | noches vendidas / reservas | |
| Pace | noches en cartera para una fecha a N días de esa fecha, contra el mismo N del año anterior | Requiere historia; sin historia, HIPÓTESIS |
| Pickup 7 días | reservas nuevas de los últimos 7 días para fechas futuras | |

## Canales y economía

| Métrica | Fórmula | Notas |
| --- | --- | --- |
| Reservas directas | reservas con canal `direct_*` | |
| Ratio directo | reservas directas / reservas totales | Meta de Full House: que suba mes a mes |
| Comisión pagada | total de reservas de OTA × comisión cargada por OTA | VERIFICADO si el hotel cargó su contrato, si no HIPÓTESIS |
| Comisión evitada | total de reservas directas × comisión de referencia | Por defecto 15% (PROXY) hasta que el hotel cargue la suya |
| Ingreso neto por reserva | total − comisión de OTA − comisión del medio de pago − pauta asignada | Pauta asignada solo si la reserva tiene atribución |
| Caja proyectada 30/60/90 | señas cobradas no aplicadas + saldos por cobrar con check-in en el período | |
| Ingreso por canal neto | total por canal − comisión − costo del medio de pago | Lo que de verdad deja cada canal |
| Diferencia de caja | contado − esperado en el cierre de cada turno | Por medio de pago y por persona |
| Ocupación de equilibrio | costos fijos del mes / (margen de contribución por noche × noches disponibles) | HIPÓTESIS si los costos no están completos |

Definiciones del día 17 (una sola en la base: vistas `analytics.v_reservation_economics`, `v_months`, `v_channel_economics`, `v_cash_projection`):

- *Fechas:* lo que dejó cada canal y las comisiones se cuentan por fecha de llegada. Ocupación, ADR y facturación, por noche. Las señas del asistente, por fecha de pago.
- *Comisión de un portal:* la del contrato cargado en Costos y comisiones, vigente el día en que se hizo la reserva. Sin contrato se usa la que informó el portal y la etiqueta es HIPÓTESIS.
- *Costos:* un costo que se repite sigue con el último importe cargado. Todo es fijo menos la categoría "Variable". Las comisiones no se cargan como costo: se descuentan solas.
- *Margen por noche:* (alojamiento + extras − comisión − costo del medio de pago − costos variables) / noches vendidas.
- *Ocupación de equilibrio:* HIPÓTESIS si el mes no terminó, si falta un costo fijo o variable de ese mes (o es el repetido del anterior), o si falta la comisión de contrato de un portal que vendió.
- *Caja proyectada:* PROXY, porque una cancelación la baja.
- *Pauta por reserva:* todavía no se descuenta del neto por canal; la economía de la pauta está en la pantalla Pauta.
- *Sugerencias de tarifa:* PROXY. Miran pocas unidades con tiempo por delante, ventas por encima del año anterior, y feriados o eventos que ya se están vendiendo. Solo suben, hasta 25%, y nunca a menos de 7 días (`src/domain/revenue/rate-rules.ts`).
- *Avisos:* los umbrales están en `src/domain/alerts/rules.ts`. Cada aviso lleva la etiqueta de su dato.

## Comercial

| Métrica | Fórmula |
| --- | --- |
| Consultas | conversaciones nuevas en el período |
| Leads calificados | oportunidades que llegaron a `qualified` (tienen fechas y cantidad de personas) |
| Tasa de cotización | oportunidades cotizadas / calificadas |
| Tasa de seña | oportunidades con seña pagada / cotizadas |
| Primera respuesta | mediana del tiempo entre el primer mensaje entrante y la primera respuesta (bot o persona), por franja horaria |
| Seguimiento | cotizaciones sin seña con al menos un seguimiento / cotizaciones sin seña |
| Recuperado por seguimiento | señas pagadas en el período después de al menos un seguimiento enviado de esa misma cotización (cantidad y monto total cotizado) |
| Plata en la mesa | suma de cotizaciones vencidas sin seña en el período, una por oportunidad |
| Derivaciones | conversaciones con `handoff_requested` / conversaciones |

**Plata en la mesa** (pantalla del mismo nombre, `src/domain/metrics/money-on-table.ts`):

- *Vencida sin seña:* cotización no pagada cuya validez pasó: `status = expired`, o `status = sent` con `valid_until` vencido aunque la tarea todavía no la haya marcado. Se ubica en el período por `expired_at` (o `valid_until` si falta).
- *Una por oportunidad:* si una oportunidad tuvo varias cotizaciones vencidas, cuenta la última. Si alguna cotización de esa oportunidad se pagó, la oportunidad no deja plata en la mesa.
- *Monto:* `total_cents` de la cotización, sumado por moneda (ARS y USD nunca se mezclan). Es lo que se cotizó y no se cobró, no una pérdida segura.
- *Motivo:* `lost_reason` de la oportunidad; si no hay, la última objeción anotada (`opportunities.objections`); si no, "Sin respuesta" cuando el huésped no escribió después de la cotización, o "Sin motivo registrado".
- *Etiquetas:* monto y cantidad VERIFICADO (cotización guardada y ausencia de pago registrada). Motivo PROXY (lo anota el bot o una persona leyendo la charla). Cobertura de seguimiento (vencidas con al menos un seguimiento enviado) VERIFICADO.

**Recuperado por seguimiento:** cotización con `paid_at` dentro del período y al menos un `quote_followups` enviado (`sent_at` anterior a `paid_at`). Monto: `total_cents` de esa cotización. PROXY: muestra que el pago vino después del seguimiento, no prueba que vino por el seguimiento (el link de seña es el mismo de la cotización). Mientras Mercado Pago esté simulado, el pago es de prueba y la métrica baja a HIPÓTESIS.

## Pauta

**Con qué se decide (Matías, 16/12/2026):**

1. **Principal: costo por seña pagada y ROAS real.** Definen si la campaña sirve. El ROAS usa el valor total de la reserva, no la seña.
2. **Indicador temprano: costo por consulta calificada (CPQL).** Para decidir creativos y conjuntos cuando todavía hay pocas señas. En la pantalla, "pocas" es menos de 5 en el período (en la lectura de 4 partes, menos de 5 por anuncio en promedio).
3. **Control de calidad: tasa de consulta calificada a seña.** Si el CPQL baja y esta tasa cae, la pauta está trayendo consultas peores y la pantalla avisa.

| Métrica | Fórmula | Notas |
| --- | --- | --- |
| CPM | gasto / impresiones × 1.000 | |
| Frecuencia | impresiones / alcance | VERIFICADO con el alcance del período entero que informa la plataforma. Si falta, se muestra el promedio por día, PROXY: da más bajo, porque la misma persona cuenta una vez por día |
| CTR saliente | clics salientes / impresiones | |
| Hook rate | reproducciones de 3 segundos / impresiones | Solo video |
| Hold rate | ThruPlays / reproducciones de 3 segundos | Solo video |
| CPL | gasto / conversaciones o leads iniciados | Lo que informa la plataforma |
| Costo por seña pagada | gasto / señas atribuidas | Principal. Seña: pago acreditado de una reserva directa confirmada, alojada o terminada. Las canceladas y los no-show no cuentan |
| ROAS real | valor total de las reservas atribuidas con seña / gasto | Principal. Se muestra total y solo VERIFICADO. Solo reservas en la moneda de la cuenta |
| CPQL | gasto / consultas calificadas atribuidas | Indicador temprano. Una consulta que señó cuenta como calificada |
| De calificada a seña | señas atribuidas / consultas calificadas atribuidas | La etiqueta es la más baja de las dos |

**Período:** hasta ayer, en la hora de la cuenta publicitaria. La consulta cuenta el día en que llegó, aunque la seña se pague después: así el gasto y lo que trajo son de los mismos días. Por eso los últimos días siempre pueden mejorar.

**Aviso de consultas peores:** compara con el período anterior solo las consultas que ya tuvieron 7 días para señar, y solo las señas de esos 7 días. Necesita al menos 10 consultas calificadas en cada período y que la tasa caiga 15% o más (de 35 a 33 de cada 100 es azar).

**Atribución.** Una sola por consulta, con esta prioridad:

| Prueba | Etiqueta |
| --- | --- |
| Clic a WhatsApp desde el anuncio (`ctwa_clid`) | VERIFICADO |
| Último clic pago en la web de los 90 días anteriores: `gclid`, `gbraid`, `wbraid` o `ttclid` | VERIFICADO |
| `fbclid` junto con un UTM que nombra el anuncio. Solo no alcanza: Meta lo agrega a cualquier link, también sin pauta | VERIFICADO |
| UTM de pauta sin ID de clic, o mensaje desde un anuncio sin su marca de clic | PROXY |
| Lo que contó el huésped | PROXY, y no se asigna a ninguna campaña |

Un pago simulado baja la seña y el ROAS a HIPÓTESIS.

**Lectura de 4 partes (Caro Dubi):** dentro de cada conjunto de anuncios, para cada anuncio: porcentaje del gasto del conjunto, frecuencia, CPM y CPA (costo por seña o, con pocas señas, CPQL), y su posición frente a los otros anuncios del mismo conjunto. Nunca se suman conjuntos ni se comparan anuncios de conjuntos distintos.

**Objetivos de costo:** lo máximo que el hotel quiere pagar por una seña y por una consulta calificada. Se cargan en Pauta → Reglas y las reglas comparan contra eso. Sin objetivo cargado, la regla no se cumple nunca.

**Comparación anónima (Consola):** mediana de ocupación, ADR, parte directa y conversión de cotización a seña de otros alojamientos del mismo tipo y provincia (el ADR, además, de la misma moneda). Hacen falta al menos 3 parecidos: con menos se podría adivinar de quién es cada número. Los de demostración se comparan solo entre ellos.

**Fatiga creativa:** frecuencia subiendo 3 días seguidos y, en los últimos 7 días, CTR saliente y hook rate al menos 5% por debajo de los 7 anteriores. En una foto o un carrusel alcanza con el CTR. Se comparan semanas porque un día suelto tiene pocos clics: mirando día contra día, en la demo marcaba 4 anuncios de 8 cuando el cansado es uno.

## Experiencia

| Métrica | Fórmula |
| --- | --- |
| Tasa de extras | estadías con al menos un pedido o extra / estadías |
| Extra por estadía | ingreso de extras / estadías |
| Aceptación de ofertas | ofertas aceptadas / ofertas mostradas, por oferta, segmento y ventana |
| Pulso | promedio de la respuesta del segundo día (1 a 5) |
| NPS | % de promotores (9 y 10) − % de detractores (0 a 6). VERIFICADO; con menos de 10 respuestas se avisa que es una pista |
| Satisfacción por aspecto | promedio de sentimiento (−2 a 2) por aspecto, con cantidad de menciones. PROXY: lo lee la IA, siempre con cita textual |
| Tiempo de resolución | mediana entre creación y cierre de tareas, por tipo |
| Recuperaciones | pulsos de 3 o menos con tarea de recuperación cerrada antes del check-out |

## PMS y operación

| Métrica | Fórmula | Notas |
| --- | --- | --- |
| Overbookings | alertas de `overbooking_alerts` en el período | Meta: cero. Cada una con su resolución |
| Salud de canales | envíos a Channex correctos / envíos totales, y minutos desde el último envío correcto | Alerta si pasan 10 minutos sin envío correcto con cambios pendientes |
| Check-in online | estadías con check-in online completo / estadías | |
| Tiempo de limpieza | mediana entre salida y unidad lista, por tipo de unidad | |
| Facturación emitida | comprobantes con CAE / check-outs | Detecta check-outs sin factura |

## Remarketing y motor de contacto

| Métrica | Fórmula | Notas |
| --- | --- | --- |
| Contactos por huésped | contactos de marketing enviados / huéspedes contactables, por mes | Tiene que quedar por debajo del tope |
| Rechazos por tope | pedidos rechazados por tope o silencio / pedidos totales | Si sube mucho, hay demasiadas campañas compitiendo |
| Costo de contacto | gasto en plantillas de WhatsApp + costo de email del mes | Por canal |
| Costo por reserva de remarketing | costo de contacto / reservas atribuidas a remarketing | |
| Ingreso de remarketing | facturación de reservas atribuidas a campañas, secuencias y relleno de fechas flojas | VERIFICADO si la reserva entra por el link o el código de la campaña; PROXY si se une por identidad dentro de los 14 días |
| Emails enviados | envíos que salieron por Resend | VERIFICADO. Los simulados (demo) se cuentan aparte y van como HIPOTESIS |
| Entregados | avisos de entrega de Resend / enviados | VERIFICADO |
| Aperturas | personas que abrieron / enviados | PROXY: Gmail y Apple abren solos muchos emails |
| Clics | personas que tocaron un botón / enviados | VERIFICADO: lo registra nuestro propio link |
| Reservas de una campaña | reservas directas con seña pagada hasta 30 días después del último clic en esa campaña (`analytics.v_email_bookings`) | VERIFICADO si entró por el link con el id del envío y el pago es real; PROXY si se une por ser la misma persona; HIPOTESIS si el pago es simulado |
| Tasa de baja | bajas / entregados, por campaña | Alerta arriba de 0,5% |
| Tasa de queja | quejas de spam / entregados | Alerta arriba de 0,1% |
| Relleno de fechas flojas | noches vendidas en fechas detectadas como flojas desde que salió la campaña | Comparado contra el mismo período del año anterior cuando hay historia |
