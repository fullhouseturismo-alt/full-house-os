---
name: dia-07
description: Día 7 de Full House OS. PMS 1. Calendario por unidad, tarifas y restricciones, reservas, cotizador completo, señas con Mercado Pago, importación de reservas y candado contra la doble venta.
disable-model-invocation: true
---

# Día 7: PMS 1, el corazón de las reservas

**Objetivo:** que el hotel pueda manejar todas sus reservas en el sistema, que una seña pagada confirme sola, y que sea imposible vender dos veces la misma noche de la misma unidad desde adentro del sistema.

**Antes de empezar:** preguntale a Matías si ya creó la cuenta de prueba **compradora** de Mercado Pago (Tus integraciones → Full House OS → Cuentas de prueba → Crear cuenta de prueba, Argentina, Comprador). Si no, guialo paso a paso; la necesita para pagar la seña de prueba de hoy.

**Leé antes:** `docs/PMS.md`, `docs/PRD.md` (M5 y M9), `docs/INTEGRACIONES.md` (Mercado Pago), `docs/ARQUITECTURA.md` (flujo 3).

## Plan

1. **Candado contra la doble venta** (lo primero, con tests de concurrencia):
   - Restricción de exclusión con `btree_gist` en `reservation_units`: una unidad no puede tener dos reservas activas que se pisen en fechas (`daterange(check_in, check_out, '[)')`).
   - Para reservas por tipo sin unidad asignada: función `reserve_inventory()` que, dentro de una transacción con bloqueo por alojamiento y fecha, cuenta lo disponible y recién ahí inserta.
   - Test: 20 confirmaciones simultáneas para la última unidad libre; tiene que pasar una sola.
2. **Tarifas y restricciones:** por tipo de unidad, plan y fecha: precio, estadía mínima y máxima, cerrado, cerrado a llegada, cerrado a salida, ajuste por canal. Editor por rango de fechas y días de la semana.
3. **Calendario (rack):** unidades por días, reservas como barras con color por estado y canal, arrastrar para cambiar unidad o fechas (con validación del candado), bloqueos por mantenimiento.
4. **Reservas:** alta manual (teléfono, mostrador, OTA cargada a mano con su comisión), cambio, cancelación con la política, no-show, grupos (varias unidades en una reserva), notas e historial en `audit_log`.
5. **Cotizador completo:** tarifas por noche, restricciones, capacidad con chicos, diferencias por medio de pago si el hotel las usa, seña por plan, validez. Tests con bordes de mes y feriados.
6. **Mercado Pago:** agregá el servidor MCP oficial siguiendo la guía vigente y pedile a Matías que lo autorice. Adaptador de Checkout Pro con la API de Orders (`external_reference`, URL de notificación, vencimiento; ver `docs/INTEGRACIONES.md`), webhook con validación de `x-signature`, consulta del pago a la API, token por alojamiento en Vault.
7. **Flujo de seña:** pago aprobado, segundo chequeo con el candado, reserva confirmada, `deposit_paid` VERIFICADO, conversiones a `outbox`, avisos, secuencia de confirmación. Si no hay lugar: alerta urgente y tarea, sin confirmar.
8. **Transferencias:** `bank_transfer_info` para el vendedor y botón "Confirmar transferencia" para que una persona la valide.
9. **Importador de reservas** (CSV o Excel) con asistente de columnas, para cargar lo que el hotel ya tiene vendido.
10. **Token del huésped** (`guest_token`) al confirmar, para check-in online y conserje.

## Subagentes en paralelo

- `arquitecto-datos`: pasos 1 y 2 (datos).
- `analista-revenue`: paso 5.
- `integrador-apis`: pasos 6 y 7.
- `disenador-ui`: pasos 2 (pantalla), 3, 4 y 9.
- `qa-tester`: concurrencia, pagos repetidos, pago sin lugar, firma inválida, arrastre inválido en el calendario.

## Terminado cuando

- [ ] El test de concurrencia deja pasar una sola reserva.
- [ ] Un pago de prueba confirma la reserva y avisa al huésped.
- [ ] Mover una reserva a una unidad ocupada en el calendario es rechazado con un mensaje claro.
- [ ] `npm run check` y `npm run e2e` pasan.

## Pruebas para Matías

1. Cargá el tarifario real de La Guarida (o pasale el archivo a Claude Code para que lo cargue).
2. Creá una reserva a mano y movela de unidad en el calendario.
3. Intentá poner dos reservas en la misma unidad y la misma noche: tiene que impedirlo.
4. Pedile precio al bot por WhatsApp y pagá la seña con el comprador de prueba.

## Cierre

Seguí el paso 7 de `/siguiente`.
