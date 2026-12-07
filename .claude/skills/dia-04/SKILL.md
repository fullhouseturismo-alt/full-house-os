---
name: dia-04
description: Día 4 de Full House OS. Bandeja unificada en tiempo real, WhatsApp Cloud API, pipeline de ventas, chat web y base de transcripción de audios.
disable-model-invocation: true
---

# Día 4: bandeja y WhatsApp

**Objetivo:** que un WhatsApp al número de prueba aparezca al instante en el panel, se pueda responder desde ahí, y cada consulta tenga su oportunidad en el pipeline.

**Leé antes:** `docs/PRD.md` (M3), `docs/INTEGRACIONES.md` (WhatsApp), `docs/ARQUITECTURA.md` (flujo 1).

## Plan

1. **Adaptador de WhatsApp** (`src/integrations/whatsapp/`): enviar texto, plantilla, interactivo e imagen; marcar leído con indicador de escritura; descargar media a Supabase Storage; gestionar plantillas. Modo simulado.
2. **Webhook `/api/webhooks/whatsapp`:** verificación GET, firma en POST, `webhook_events`, identificación del alojamiento por `phone_number_id`, resolución del huésped (wa_id y teléfono), conversación con `referral` del anuncio (id de anuncio y ctwa_clid), cálculo de ventanas (servicio de 24 h y entrada gratuita), unión por código `ref:XXXX` del día 3, mensaje guardado, eventos `conversation_started` y `message_received`. Responder en menos de 1 segundo y encolar el resto.
3. **Estados de mensajes** (enviado, entregado, leído, fallido) desde el webhook.
4. **Costo por mensaje:** contador mensual de mensajes de servicio por número (1.000 gratis), categoría y `cost_micros` según la tabla de tarifas en `src/integrations/whatsapp/pricing.ts` (valores de `docs/INTEGRACIONES.md`, editables).
5. **Transcripción:** adaptador de ElevenLabs y tarea `transcribe-audio` que guarda el texto en el mensaje y emite `audio_transcribed`.
6. **Bandeja:** lista con filtros (sin responder, mías, el bot necesita ayuda, por etapa, por canal), vista de conversación con audios y transcripción, compositor que obliga a usar plantilla si la ventana de 24 h está cerrada, botones "Tomar control" y "Devolver al bot", datos del huésped al costado. Tiempo real con Supabase Realtime.
7. **Pipeline:** tablero por etapa con arrastrar y soltar, oportunidad creada sola con el primer mensaje, motivo de pérdida obligatorio, tiempos de respuesta por franja horaria.
8. **Chat web:** widget que se carga con el mismo script del día 3 y entra a la bandeja como canal `webchat`.
9. **Instagram:** adaptador y webhook en modo simulado hasta la aprobación.
10. **Conexión real:** guiá a Matías para poner en la app de Meta la URL del webhook (la de Vercel) y el token de verificación, y suscribir el campo `messages`.

## Subagentes en paralelo

- `integrador-apis`: pasos 1 a 5, 9 y 10.
- `disenador-ui`: pasos 6 a 8.
- `qa-tester`: webhook con payloads grabados (texto, audio, referral de anuncio, estados, duplicado), ventana de 24 h, costo por mensaje.

## Terminado cuando

- [ ] Un mensaje al número de prueba aparece en la bandeja en menos de 3 segundos.
- [ ] Una respuesta desde el panel llega al celular.
- [ ] Un audio aparece transcripto.
- [ ] Un webhook repetido no duplica el mensaje.
- [ ] `npm run check` y `npm run e2e` pasan.

## Pruebas para Matías

1. Desde tu celular, escribile al número de prueba de Meta.
2. Mirá cómo aparece en la bandeja y respondé desde el panel.
3. Mandá un audio de 20 segundos diciendo fechas y cantidad de personas: fijate que aparezca el texto.
4. Mové la oportunidad en el pipeline y probá marcarla como perdida.

## Cierre

Seguí el paso 7 de `/siguiente`.
