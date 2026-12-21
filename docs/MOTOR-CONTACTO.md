# Motor de contacto

El motor de contacto decide, para cada mensaje de marketing o de relación, **si** se manda, **por qué canal** y **cuándo**. Existe por dos razones: que el hotel casi nunca pague una plantilla de WhatsApp de marketing, y que el huésped nunca sienta que lo persiguen.

Regla dura: **ningún módulo manda marketing directo.** Campañas de email, secuencias del viaje del huésped, reactivación, relleno de fechas flojas y seguimiento de cotizaciones pasan todos por `requestContact()`.

## Qué cuesta cada canal

Los precios viven en `src/integrations/whatsapp/pricing.ts` y en la tabla de email, con fecha de vigencia y etiqueta. Valores al 16/11/2026:

| Canal | Costo | Etiqueta |
| --- | --- | --- |
| Email de marketing (Resend, API de envío) | Gratis 3.000 por mes (100 por día); USD 20 por mes 50.000 | VERIFICADO el 16/12/2026 (precio de lista) |
| WhatsApp de servicio (el huésped escribió primero, ventana de 24 h) | 1.000 respuestas gratis por número por mes; después USD 0,026 cada una | PROXY |
| WhatsApp desde anuncio de clic a WhatsApp | Todos los mensajes gratis durante 7 días si se responde dentro de las 24 h | VERIFICADO |
| Plantilla utility (confirmaciones, recordatorios) | Se cobra siempre, también dentro de la ventana; USD 0,0299 | VERIFICADO (regla) / PROXY (precio) |
| Plantilla de marketing de WhatsApp | USD 0,071 cada una | PROXY |
| Retargeting en Meta | Se paga por impresión, no por contacto | |

Cuando Meta cambie precios, se actualiza `pricing.ts` y el motor recalcula solo.

## La escalera de canales

Para cada pedido de contacto, el motor prueba en orden y se queda con el primer escalón que sirve:

1. **Conversación abierta.** Si el huésped escribió hace poco y la ventana de 24 h (o la de 7 días de un anuncio) sigue abierta, se responde ahí.
2. **Email.** Canal de remarketing por defecto. Requiere email válido, sin baja ni supresión.
3. **Invitación a escribir.** El email, Instagram o el conserje llevan un botón de WhatsApp con texto precargado (`https://wa.me/<numero>?text=...` con código de referencia). El huésped abre la conversación: no hace falta plantilla de marketing y la respuesta entra en las 1.000 gratis del mes.
4. **Retargeting con clic a WhatsApp.** El huésped entra en un público personalizado de Meta (solo si permitió este uso). Se paga la impresión; quien escribe tiene 7 días de mensajes gratis.
5. **Plantilla de marketing paga.** Solo si se cumplen las tres: consentimiento explícito de WhatsApp de marketing, ya respondió alguna vez por WhatsApp, y el valor esperado supera el umbral (inicial: 20 veces el costo de la plantilla, HIPÓTESIS).

Los mensajes de servicio (confirmación, datos de la estadía, check-in online) no pasan por los topes, pero sí por la elección del canal más barato que alcance: si la ventana está abierta, mensaje de sesión; si no, email; plantilla utility solo cuando el email no alcanza (ej. no hay email o el aviso es urgente).

## Valor esperado

`valor_esperado = probabilidad_de_reserva × margen_esperado − costo_del_canal`

- **Probabilidad de reserva:** por segmento, canal y propósito. Arranca con reglas (tabla en `contact_policies`) y aprende con distribución Beta (aciertos y fallos), igual que el motor de ofertas.
- **Margen esperado:** tarifa media del segmento para las fechas objetivo por noches típicas, menos comisión cero (venta directa).
- Si dos pedidos compiten por el mismo huésped el mismo día, gana el de mayor valor esperado; el otro se reprograma dentro de su ventana o se descarta con motivo.

## Reglas para no ser intenso

Valores iniciales (HIPÓTESIS), editables por hotel en `contact_policies`:

- Máximo **1 mensaje de marketing por semana** por huésped, sumando todos los canales, y **3 por mes**.
- **WhatsApp de marketing: máximo 1 por mes** y solo con consentimiento explícito.
- **Horario:** de 10:00 a 20:30 en la zona horaria del huésped (si no se conoce, la del hotel). Nada domingos antes de las 11.
- **Silencios automáticos:**
  - Alojado: solo mensajes de servicio.
  - Con reserva futura: solo información de su estadía y ofertas de pre-llegada (máximo 1).
  - Queja, pulso de 3 o menos o encuesta de salida de 6 o menos en los últimos 60 días: solo recuperación, nada de venta.
  - Ignoró dos WhatsApp seguidos: WhatsApp en pausa 90 días, sigue el email.
  - No abrió 6 emails seguidos: pasa a frecuencia mensual; a los 12, se deja de enviar.
  - Pidió la baja de un canal: nunca más por ese canal.
- **Consentimiento por canal** (`consents`): email, WhatsApp de marketing, retargeting. Siempre opcional, nunca premarcado, con fecha, fuente y texto aceptado.

## Presión de contacto

Puntaje por huésped que suma contactos de marketing de los últimos 7 y 30 días ponderados por canal (WhatsApp pesa más que email), y resta respuestas e interacciones positivas. Si supera el umbral, el motor espera aunque los topes lo permitan. Se ve en la ficha y en el panel.

## Cómo entiende a cada huésped

Antes de decidir, el motor lee la ficha: etapa, estadías anteriores, ocasión, qué compró, qué valoró, tono de la última charla, qué abrió y qué no, último contacto y fechas libres del hotel. El contenido lo arma Claude (Haiku para variantes, Sonnet para campañas) con las reglas de tono de `docs/AGENTE-VENDEDOR.md`: rioplatense, corto, sin frases de IA, sin bajar precio.

## Relleno de fechas flojas

Tarea diaria (07:00 hora del hotel):

1. Mira la ocupación de las próximas 2 a 8 semanas contra el objetivo del hotel (por fecha, con feriados y fines de semana largos marcados).
2. Si hay hueco, elige el segmento que históricamente vino en esa época y con mejor valor.
3. Arma la campaña con una de las cinco palancas (paquete, nombre o temática, escasez real, bonus, reductores de riesgo). Nunca baja de precio.
4. La deja para aprobar con un toque (WhatsApp al encargado y panel). Con el tiempo, el hotel puede ponerla en automático.
5. Ejecuta por la escalera: email primero, después invitación a escribir y retargeting.

**Cómo quedó (día 14):** `src/integrations/gap-fill.ts` y la tarea `gap-fill` (cada hora; actúa a las 7 de cada alojamiento). Mira desde dentro de 7 días (antes no da el tiempo para que una campaña llene) hasta el horizonte del hotel, 30 días por defecto (`gap_horizon_days`, 14 a 56), en tramos de 7 días; el último puede ser más corto. Cada tramo se mide dos veces: las noches de viernes y sábado contra el objetivo de fin de semana (`weekend_occupancy_target`) y el resto contra el de días de semana (`occupancy_target`), los dos en 70% por defecto y editables por hotel en Reglas. Se proponen como mucho las dos que más lejos están de su objetivo. Como los tramos se cuentan desde hoy, si ya hay una propuesta que toca esas fechas (abierta, aprobada o descartada) no se arma otra. El segmento son quienes vinieron en esa estación y no tienen reserva (reglas del día 13). La palanca: escasez solo si la semana supera el 50% y quedan pocas noches; bonus si el hotel cargó uno en Reservas web; escapada con nombre si lo flojo es el fin de semana; paquete de semana si son los días de semana. Deja la campaña de email como borrador (`source = gap_fill`) y la propuesta en Contacto y viaje, Fechas flojas. "Aprobar y mandar" (dueño, encargado o Full House) la lanza con los mismos controles que una campaña normal; cada envío pasa por `requestContact()` con la fuente `gap_fill`. Falta: aviso por WhatsApp al encargado (pide la app de Meta), feriados marcados y el modo automático. Reactivación: borrador de email para quienes no vienen hace 6 a 24 meses (`source = reactivation`).

**Excepción al silencio por reserva futura:** lo que el huésped mismo empezó (otra reserva web sin pagar, una cotización que pidió) se sigue igual, con sus topes y horario. Lo encontró la prueba del día 10 al sumar el silencio.

## Viaje del huésped (día 14)

`src/domain/journeys/` (calendario y textos) y `src/integrations/journeys.ts` (motor), tarea `guest-journeys` cada minuto. Cada reserva confirmada nueva entra en el recorrido de estadía; los cumpleaños y aniversarios entran el día que corresponde. Pasos de la estadía: confirmación (al reservar), check-in online (3 días antes, 11 h), oferta antes de llegar (2 días antes, venta, una sola), cómo llegar (el día antes), bienvenida (el día que llega, 15 h) y antes de irse con salida tardía (el día antes de irse, 18 h). El calendario se calcula con las fechas de la reserva de ese momento: si cambian, se corre solo; si se cancela, el viaje se corta y lo programado se cancela. Lo que no salió a tiempo se saltea. Servicio: charla abierta, email o plantilla utility. Venta: pide permiso al motor. Todo queda en el viaje y en la línea de tiempo del huésped.

**Modo acelerado:** en Contacto y viaje, Viajes, cada día dura 1, 2 o 5 minutos para un alojamiento, solo para las reservas que entran mientras está prendido, sin respetar el horario. Con la pantalla abierta los viajes avanzan cada 20 segundos aunque la tarea de fondo no esté corriendo.

**Plantillas de WhatsApp:** las cinco de servicio se crean como borrador por alojamiento y se revisan antes de mandar (nombre, variables en orden, un ejemplo por variable, ninguna al principio o al final, palabras de venta en una utility). Sin la app de Meta el envío queda simulado ("En revisión de Meta (simulado)") y, mientras WhatsApp esté simulado, los pasos que usan plantilla quedan en la charla como envío de prueba.

## Interfaz

```ts
requestContact({
  orgId, guestId,
  purpose: 'marketing' | 'relationship' | 'service' | 'recovery',
  source: 'campaign' | 'journey' | 'gap_fill' | 'quote_followup' | 'abandoned_booking' | 'reactivation',
  priority: number,           // 1 a 100
  allowedChannels: Channel[], // los que el pedido acepta
  content: ContentByChannel,  // variantes por canal
  window: { notBefore, notAfter },
  dedupKey: string
}): Promise<
  | { decision: 'scheduled', channel, sendAt, expectedValue, cost }
  | { decision: 'rejected', reason: RejectReason }
>
```

Cada llamada queda en `contact_log` con decisión, canal, costo estimado, valor esperado, motivo y resultado posterior (entregado, abierto, respondido, reserva).

**Versión provisoria (día 6, `src/domain/contact/`):** misma firma, más `propertyId` y `conversationId` opcional. Ya cumple bajas, consentimiento por canal, horario (reprograma), topes de 1 por semana, 3 por mes y 1 WhatsApp de marketing por mes contados en `contact_log`, silencio de alojado y la escalera conversación abierta, email, plantilla de marketing. Desde el día 14 calcula valor esperado, presión de contacto, invitación a escribir y retargeting (ver arriba). Criterio: un mensaje dentro de la ventana de 24 h de una conversación que abrió el huésped es una respuesta en esa conversación (escalón 1): no cuesta plantilla y no suma a los topes de marketing, pero respeta bajas, horario y silencios.

**Preferencias del huésped (día 13):** desde el pie de cada email la persona elige temas y "como mucho uno por mes" (`email_preferences`). El motor rechaza con `topic_muted` o `chosen_frequency`. Las campañas de email llaman a `requestContact()` una vez por persona, en el momento de salir. Quedan para el día 14 los silencios por reserva futura y por emails sin abrir (6 y 12).

## Reserva web abandonada (día 10)

Un solo recordatorio, 2 horas después de dejar los datos sin pagar (`quote_followups.step = 'web_2h'`, tarea `quote-followups`). Pasa por `requestContact()` como `relationship`: es sobre algo que la persona dejó a medias y el formulario se lo avisa, así que no gasta el tope de marketing, pero respeta horario y bajas. Va por email; por WhatsApp solo con consentimiento y una charla abierta. No sale si ya pagó, si reservó después por otro lado, si la fecha se ocupó, si empezó otra reserva (vale la última) o si recibió uno en los últimos 7 días.

## Tablas

- `contact_policies`: topes, horario, silencios, umbral, precios por canal, modo (aprobación o automático) por fuente.
- `contact_log`: una fila por pedido con decisión y resultado.
- `consents`: por huésped y canal.
- `suppressions`: bajas, rebotes, quejas por canal.
- `contact_learning`: parámetros Beta por hotel, segmento, canal y propósito.

## Panel de presión de contacto

Contactos por canal y semana, rechazados por tope (y por qué), costo de WhatsApp del mes contra presupuesto, reservas atribuidas por campaña y por canal, bajas y quejas. Alerta si las bajas pasan el 0,5% de una campaña o las quejas el 0,1%.

## Tests obligatorios

- Tres campañas el mismo día al mismo huésped: sale una.
- Sin consentimiento de WhatsApp: nunca plantilla de marketing.
- Con email válido y sin presión: nunca plantilla paga para el mismo propósito.
- Fuera de horario: se reprograma, no se manda.
- Huésped alojado: ninguna venta.
- Baja: ningún envío posterior por ese canal.
