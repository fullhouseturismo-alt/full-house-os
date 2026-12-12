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

| Métrica | Fórmula | Notas |
| --- | --- | --- |
| CPM | gasto / impresiones × 1.000 | |
| Frecuencia | impresiones / alcance | |
| CTR saliente | clics salientes / impresiones | |
| Hook rate | reproducciones de 3 segundos / impresiones | Solo video |
| Hold rate | ThruPlays / reproducciones de 3 segundos | Solo video |
| CPL | gasto / conversaciones o leads iniciados | Lo que informa la plataforma |
| CPQL | gasto / leads calificados atribuidos | La métrica que usa Full House para decidir |
| Costo por seña | gasto / señas atribuidas | |
| ROAS real | facturación de reservas atribuidas / gasto | Se muestra total y solo VERIFICADO |

**Lectura de 4 partes (Caro Dubi):** dentro de cada conjunto de anuncios, para cada anuncio: porcentaje del gasto del conjunto, frecuencia, CPM y CPA, y su posición frente a los otros anuncios del mismo conjunto. Nunca se suman conjuntos ni se comparan anuncios de conjuntos distintos.

**Fatiga creativa:** frecuencia subiendo 3 días seguidos con CTR saliente y hook rate bajando en el mismo período.

## Experiencia

| Métrica | Fórmula |
| --- | --- |
| Tasa de extras | estadías con al menos un pedido o extra / estadías |
| Extra por estadía | ingreso de extras / estadías |
| Aceptación de ofertas | ofertas aceptadas / ofertas mostradas, por oferta, segmento y ventana |
| Pulso | promedio de la respuesta del segundo día (1 a 5) |
| NPS | % de promotores (9 y 10) − % de detractores (0 a 6) |
| Satisfacción por aspecto | promedio de sentimiento (−2 a 2) por aspecto, con cantidad de menciones |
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
| Tasa de baja | bajas / entregados, por campaña | Alerta arriba de 0,5% |
| Tasa de queja | quejas de spam / entregados | Alerta arriba de 0,1% |
| Relleno de fechas flojas | noches vendidas en fechas detectadas como flojas desde que salió la campaña | Comparado contra el mismo período del año anterior cuando hay historia |
