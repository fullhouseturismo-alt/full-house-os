---
name: dia-08
description: Día 8 de Full House OS. PMS 2. Channel manager con Channex para sincronizar disponibilidad, tarifas, restricciones y reservas con Booking, Airbnb, Expedia, Despegar y Google, con iCal y Pxsol de respaldo.
disable-model-invocation: true
---

# Día 8: PMS 2, channel manager

**Objetivo:** que cada venta, cambio o cancelación llegue a todas las OTAs en segundos y que las reservas de las OTAs entren solas, para que el overbooking sea casi imposible.

**Leé antes:** `docs/PMS.md` (channel manager), `docs/PRD.md` (M6), `docs/ARQUITECTURA.md` (flujo 10), `docs/INTEGRACIONES.md` (Channex) y la documentación vigente de Channex (docs.channex.io, con su guía de certificación).

## Plan

1. **Adaptador de Channex** (`src/integrations/channex/`) contra el entorno de prueba (`CHANNEX_BASE_URL`): propiedades, tipos de habitación, planes de tarifa, envío de disponibilidad, tarifas y restricciones, y reservas (aviso automático más lectura de respaldo). Modo simulado.
2. **Mapeo:** cada alojamiento con su propiedad en Channex, cada tipo de unidad con su tipo de habitación, cada plan con su plan de tarifa. Pantalla de mapeo en Integraciones.
3. **Envío de disponibilidad y tarifas:** cada cambio encola `push-ari`, que agrupa cambios de pocos segundos y respeta los límites de Channex. Sincronización completa de 365 días cada noche.
4. **Reservas entrantes:** aviso de Channex, `webhook_events`, alta o cambio o cancelación de la reserva con canal y comisión de la OTA, confirmación de recepción a Channex, evento y aviso al hotel. Si choca con el candado del día 7: alerta de overbooking con opciones de reubicación (mismo tipo o superior libre).
5. **OTAs de prueba:** conectá las cuentas de prueba de Booking.com y Airbnb que ofrece Channex para desarrollo. Dejá documentado cómo se conecta Despegar desde su extranet para hoteles reales.
6. **Respaldo:** iCal (importar y exportar cada 15 minutos) para hoteles que todavía no pasaron a Channex, y lectura de Pxsol en modo simulado para hoteles en transición.
7. **Salud del channel manager:** último envío por canal, errores, reservas recibidas hoy y diferencias entre la disponibilidad propia y la informada por Channex.
8. **Certificación:** seguí la lista de pruebas de certificación de Channex, convertilas en tests automáticos y prepará el pedido. Explicale a Matías qué mandar y a quién, y anotalo en "Aprobaciones externas".
9. **Asistente de migración de un hotel:** importar reservas futuras, desconectar el channel manager anterior, conectar Channex y verificar, con lista de control en pantalla.

## Subagentes en paralelo

- `integrador-apis`: pasos 1, 3, 4, 5, 6 y 8.
- `arquitecto-datos`: tablas `channel_connections`, `channel_mappings`, `ari_sync_log`.
- `disenador-ui`: pasos 2, 7 y 9.
- `qa-tester`: reserva repetida, cambio, cancelación, choque con el candado, caída de Channex con reintento.

## Terminado cuando

- [ ] Una reserva creada en una OTA de prueba aparece sola en el calendario en menos de un minuto.
- [ ] Un cambio de tarifa en el sistema se ve en Channex.
- [ ] Un choque genera alerta y nunca una doble venta.
- [ ] Los tests de certificación pasan.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Entrá a staging.channex.io y fijate que aparezca el alojamiento de prueba con sus tipos y tarifas.
2. Creá una reserva de prueba en el canal de prueba (Claude Code te dice cómo) y mirá cómo entra sola al calendario.
3. Cambiá una tarifa en el sistema y mirá que cambie en Channex.

## Cierre

Seguí el paso 7 de `/siguiente`.
