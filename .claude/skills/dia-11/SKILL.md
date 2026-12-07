---
name: dia-11
description: Día 11 de Full House OS. Circuito cerrado de conversiones hacia Meta (web y mensajería con ctwa_clid), Google Ads, TikTok y GA4, con deduplicación y panel de salud.
disable-model-invocation: true
---

# Día 11: el circuito cerrado

**Objetivo:** que cada lead calificado, cotización y seña vuelva a las plataformas como conversión con valor, una sola vez, y que se vea si las señales están sanas.

**Leé antes:** `docs/PRD.md` (M10), `docs/INTEGRACIONES.md` (mapa de eventos, Meta, Google, TikTok, GA4), `docs/ARQUITECTURA.md` (flujo 4).

## Plan

1. **Despachador `dispatch-outbox`** (cada minuto): lotes, reintentos exponenciales hasta 8 intentos, estado `dead` con alerta, respuesta guardada.
2. **Adaptadores de salida:**
   - Meta Conversions API web con `event_id` compartido con el pixel del navegador.
   - Meta Conversions API para mensajería: creación del dataset asociado a la WABA, envío con `ctwa_clid` y `whatsapp_business_account_id`, deduplicación propia, lista de nombres de evento permitidos verificada en la documentación.
   - Google Ads: conversiones de clic (`gclid`, `gbraid`, `wbraid`) y conversiones mejoradas con datos cifrados. Crear las acciones "FH Lead calificado" y "FH Seña pagada" (guiá a Matías si hace falta crearlas desde la interfaz de Google Ads).
   - TikTok Events API.
   - GA4 Measurement Protocol con el client id capturado.
3. **Mapeo** de eventos internos a cada plataforma en `src/domain/conversions/mapping.ts`, idéntico a la tabla de `docs/INTEGRACIONES.md`. Valor de `deposit_paid` = total de la reserva.
4. **Cifrado y normalización** de email y teléfono en un solo módulo con tests.
5. **Pixel del navegador:** el script del día 3 dispara, si el alojamiento tiene pixel configurado, los mismos eventos en Meta, TikTok y GA4 con el mismo `event_id`.
6. **OAuth de Google:** pantalla en Integraciones para que Matías conecte la cuenta administradora de Google Ads de Full House y quede guardado el refresh token en Vault.
7. **Panel de salud de señales:** por plataforma, enviados, aceptados, rechazados, cobertura de IDs de clic por canal, últimos errores, botón de reenvío.
8. **Prueba con `test_event_code`** de Meta.

## Subagentes en paralelo

- `integrador-apis`: pasos 1, 2, 5 y 6.
- `analista-revenue`: paso 3 y revisión de valores.
- `disenador-ui`: paso 7.
- `qa-tester`: deduplicación, reintentos, cifrado (casos conocidos de SHA-256), mapeo.

## Terminado cuando

- [ ] Una seña de prueba aparece en "Probar eventos" del Administrador de eventos de Meta con valor y sin duplicado.
- [ ] Google, TikTok y GA4 aceptan el envío (o quedan en simulado con el motivo anotado en `PROGRESS.md`).
- [ ] El panel de salud muestra el estado real.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Abrí el Administrador de eventos de Meta, pestaña "Probar eventos".
2. Hacé una reserva de prueba completa (consulta, cotización, seña).
3. Fijate que aparezcan el Lead, el InitiateCheckout y el Purchase con el valor de la reserva.
4. Mirá el panel de salud de señales en el sistema.

## Cierre

Seguí el paso 7 de `/siguiente`.
