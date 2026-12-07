---
name: dia-14
description: Día 14 de Full House OS. Motor de contacto (remarketing calculado por costo y valor, con topes y silencios) y viaje del huésped (automatizaciones, plantillas de WhatsApp, relleno de fechas flojas y reactivación).
disable-model-invocation: true
---

# Día 14: motor de contacto y viaje del huésped

**Objetivo:** que cada mensaje de marketing o de relación salga por el canal más barato que sirva, en el momento justo, y nunca de más. Y que cada reserva dispare sola su recorrido.

**Leé antes:** `docs/MOTOR-CONTACTO.md` completo, `docs/PRD.md` (M13 y M14), `docs/ARQUITECTURA.md` (flujos 6 y 9).

## Plan

1. **Motor de contacto** (`src/domain/contact/`): todo envío de marketing o relación llama a `requestContact()` con huésped, propósito, prioridad, canales posibles, contenido y ventana. Devuelve la decisión (canal y momento) o el rechazo con motivo, y lo registra en `contact_log`.
2. **Política por hotel** (`contact_policies`): topes por semana y por mes, horario, silencios automáticos, umbral de valor esperado y precios por canal (desde `src/integrations/whatsapp/pricing.ts` y la tabla de email). Valores iniciales de `docs/MOTOR-CONTACTO.md`.
3. **Escalera de canales:** ventana abierta, email, invitación a escribir, retargeting (públicos personalizados en Meta con la conexión del día 12, solo con huéspedes que lo permiten) y, al final, plantilla de WhatsApp paga solo si supera el umbral.
4. **Valor esperado:** probabilidad de reserva por segmento, canal y propósito (reglas al principio, después aprende con distribución Beta como el motor de ofertas) por margen esperado, menos el costo del canal.
5. **Presión de contacto:** puntaje por huésped con contactos de 7 y 30 días y respuestas, y los silencios de `docs/MOTOR-CONTACTO.md`.
6. **Motor de automatizaciones:** definiciones en `journeys`, disparadores por evento o tiempo, pasos, esperas duraderas de Trigger.dev, cancelaciones. Los pasos de marketing piden permiso al motor de contacto; los de servicio (confirmación, información de la estadía) salen directo pero eligen el canal más barato que alcance.
7. **Modo prueba acelerado:** días convertidos en minutos por alojamiento.
8. **Plantillas de WhatsApp:** crear, mandar a aprobación de Meta, ver estado y variables, con la categoría correcta (las utility también se cobran dentro de la ventana desde el 1/10/2026).
9. **Secuencias base:** confirmación, check-in online, pre-llegada, bienvenida, pulso (lo completa el día 16), pre-salida con late checkout, post-estadía (día 16), aniversario de estadía, cumpleaños, seguimiento de cotizaciones (del día 6) y reserva abandonada (del día 10).
10. **Relleno de fechas flojas:** tarea diaria que mira la ocupación de las próximas 2 a 8 semanas contra el objetivo del hotel; si hay hueco, arma una campaña para el segmento que suele venir en esa época y la deja para aprobar con un toque. Después se puede poner en automático.
11. **Reactivación en temporada baja:** constructor de campaña sobre ex-huéspedes con consentimiento.
12. **Panel de presión de contacto:** contactos por canal, rechazados por tope (y por qué), costo de WhatsApp del mes, reservas atribuidas por campaña, bajas.

## Subagentes en paralelo

- `analista-revenue`: pasos 4, 5 y 10.
- Vos e `integrador-apis`: pasos 1 a 3, 6 a 8.
- `ingeniero-ia`: textos base de plantillas y mensajes, cortos y sin frases de IA.
- `disenador-ui`: pasos 11 y 12 y las pantallas de secuencias.
- `qa-tester`: topes, horario, silencios, consentimiento, escalera (que nunca use plantilla paga si había un escalón gratis que servía), cancelaciones.

## Terminado cuando

- [ ] Tres campañas el mismo día al mismo huésped: llega una sola, las otras quedan rechazadas con motivo.
- [ ] Un huésped sin consentimiento de WhatsApp nunca recibe una plantilla de marketing.
- [ ] En modo acelerado, una reserva recorre toda la secuencia en orden.
- [ ] El relleno de fechas flojas detecta un hueco en la demo y propone una campaña.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Activá el modo acelerado, creá una reserva con tu número y recibí la secuencia.
2. Programá tres campañas para vos mismo el mismo día y mirá en el panel por qué salió una sola.
3. Abrí el relleno de fechas flojas de la demo y aprobá la campaña propuesta.
4. Revisá los textos de las plantillas antes de mandarlas a Meta.

## Cierre

Seguí el paso 7 de `/siguiente`.
