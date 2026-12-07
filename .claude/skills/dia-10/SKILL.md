---
name: dia-10
description: Día 10 de Full House OS. Motor de reservas web del hotel con disponibilidad en vivo, extras antes de llegar, seña por Mercado Pago, rastreo completo y recordatorio de reserva abandonada.
disable-model-invocation: true
---

# Día 10: motor de reservas web

**Objetivo:** que el hotel venda directo desde su web, sin comisión de OTA, con la misma disponibilidad y el mismo candado que el resto del sistema.

**Leé antes:** `docs/PMS.md` (motor de reservas), `docs/PRD.md` (M8), `docs/INTEGRACIONES.md` (Mercado Pago, mapa de eventos).

## Plan

1. **Página de reservas** por alojamiento (`/r/[slug]`), embebible en la web del hotel con un botón o un recuadro, y usable en un subdominio propio. Mobile first, con la marca del hotel, en castellano, inglés y portugués.
2. **Recorrido:** fechas y personas, tipos disponibles con fotos y precio total sin sorpresas, políticas claras, extras opcionales (ofertas con ventana de pre-llegada), datos del huésped, casilla de consentimiento de marketing **sin marcar**, pago de seña con Mercado Pago y confirmación.
3. **Misma lógica** de disponibilidad, cotizador y candado del día 7. Nada duplicado.
4. **Beneficio de reservar directo** sin bajar precio: el hotel elige un bonus (late checkout, desayuno, bebida de bienvenida) que se muestra junto al precio.
5. **Rastreo:** `booking_engine_view`, inicio de pago y compra con el mismo `event_id` hacia el pixel y la Conversions API; UTMs e IDs de clic del script del día 3.
6. **Reserva abandonada:** si dejó email o teléfono y no pagó, entra al motor de contacto (día 14) como "reserva abandonada": un solo recordatorio por email a las 2 horas, y por WhatsApp solo si marcó el consentimiento.
7. **Velocidad:** carga en menos de 2 segundos con 4G (mediciones con Playwright), imágenes livianas y datos básicos para buscadores.

## Subagentes en paralelo

- `disenador-ui`: pasos 1, 2, 4 y 7.
- `integrador-apis`: pasos 5 y 6.
- `qa-tester`: reserva completa, pago fallido, fecha que se ocupa durante el pago, abandono, idioma.

## Terminado cuando

- [ ] Una reserva desde el celular con seña de prueba queda confirmada en el calendario y llega a las OTAs por Channex.
- [ ] Si la fecha se ocupa mientras la persona paga, no hay doble venta y la persona recibe un mensaje claro.
- [ ] El abandono genera un solo recordatorio.
- [ ] `npm run check` y `npm run e2e` pasan.

## Pruebas para Matías

1. Abrí la página de reservas del hotel de prueba en el celular y reservá con el comprador de prueba de Mercado Pago.
2. Empezá otra reserva, dejá tu mail y no pagues: fijate que llegue un solo recordatorio.
3. Probá la página en inglés.

## Cierre

Seguí el paso 7 de `/siguiente`.
