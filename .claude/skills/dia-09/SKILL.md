---
name: dia-09
description: Día 9 de Full House OS. PMS 3. Recepción, check-in online, ficha de registro de pasajeros, cuenta del huésped, caja por turno, cierre diario, factura electrónica de ARCA, limpieza y mantenimiento.
disable-model-invocation: true
---

# Día 9: PMS 3, recepción y administración

**Objetivo:** que el hotel haga todo su día a día en el sistema: recibir, cobrar, facturar, cerrar la caja y organizar la limpieza, sin planillas aparte.

**Leé antes:** `docs/PMS.md` (recepción, cuenta, caja, facturación, limpieza), `docs/PRD.md` (M7 y M16), `docs/ARQUITECTURA.md` (flujo 11), `docs/MODELO-DATOS.md` (bloque PMS), `docs/INTEGRACIONES.md` (Afip SDK).

## Plan

1. **Pantalla "Hoy" de recepción:** llegadas, salidas, alojados, saldos pendientes y unidades listas. Check-in (asignar unidad si no tenía, verificar datos, cobrar saldo, registrar llave o código) y check-out (cuenta, cobro, factura, dispara la encuesta post-estadía).
2. **Check-in online** (`/g/[token]/checkin`), enviado en la pre-llegada: datos de la ficha, acompañantes, hora estimada de llegada, patente, aceptación de normas y firma simple. Foto de documento opcional, guardada cifrada con acceso restringido.
3. **Ficha de registro de pasajeros:** campos configurables por alojamiento (cada provincia pide cosas distintas), listado exportable a PDF y Excel por fecha. Número de documento cifrado y visible solo para `owner`, `manager` y recepción. Plazo de guarda configurable.
4. **Cuenta del huésped:** cargos de alojamiento automáticos, extras, consumos manuales (bar, restaurante), pagos (seña, saldo, parciales, varios medios), saldo, división de cuenta y ajustes con motivo.
5. **Caja por turno:** apertura con monto inicial, movimientos (cobros, pagos, retiros), cierre con arqueo por medio de pago y diferencia, reporte del turno.
6. **Cierre diario automático** (03:00, hora del alojamiento): cargos de la noche, no-shows según política, reporte del día (ocupación, ADR, ingresos, llegadas y salidas de mañana) por email al dueño y al encargado.
7. **Factura electrónica de ARCA** con Afip SDK (leé su documentación para Node y confirmá precio y modo de prueba): configuración fiscal por alojamiento (CUIT, punto de venta, condición frente al IVA), factura A, B o C según corresponda desde la cuenta del huésped, PDF con QR, notas de crédito, modo homologación. Dejá preparados los comprobantes de turismo para extranjeros y marcá que el contador del hotel los valida antes de activarlos. Guía para que el contador genere el certificado.
8. **Limpieza:** tablero diario automático (salidas: limpieza completa; estadías: repaso; llegadas: prioridad por hora), estados de unidad (sucia, limpia, inspeccionada, fuera de servicio), vista de celular para el personal y aviso a recepción cuando una unidad queda lista.
9. **Mantenimiento:** tareas con prioridad y opción de bloquear la unidad en el calendario mientras dure.

## Subagentes en paralelo

- `arquitecto-datos`: tablas `folios`, `folio_items`, `cash_sessions`, `cash_movements`, `invoices`, `guest_registrations`, `housekeeping_logs`, con RLS. Las de plata usan `has_finance_access(org_id)` para respetar el nivel "solo comercial" de Full House (`docs/MODELO-DATOS.md`), con su test.
- `integrador-apis`: paso 7.
- `disenador-ui`: pasos 1, 2, 5, 8 y 9 (recepción y limpieza pensadas para celular).
- `auditor-seguridad`: datos de documento y fotos (cifrado, quién puede verlos, registros de acceso).
- `qa-tester`: check-in y check-out completos, cuenta con pagos parciales, cierre de caja con diferencia, factura en homologación.

## Terminado cuando

- [ ] Un check-in online, check-in en recepción, consumo, check-out con cobro y factura de homologación funcionan de punta a punta.
- [ ] Una caja se abre, registra movimientos y cierra con arqueo.
- [ ] El tablero de limpieza de mañana se arma solo con las salidas y llegadas.
- [ ] `npm run check` y `npm run e2e` pasan.

## Pruebas para Matías

1. Con una reserva de prueba, completá el check-in online desde el celular.
2. Hacé el check-in en recepción, cargá un consumo de bar y hacé el check-out con factura de prueba.
3. Abrí y cerrá una caja con un cobro en efectivo y otro por Mercado Pago.
4. Entrá con un usuario de limpieza y marcá una unidad como lista.

## Cierre

Seguí el paso 7 de `/siguiente`. Si Matías va a usar dos frentes en paralelo, preparalos ahora (ver `/siguiente`).
