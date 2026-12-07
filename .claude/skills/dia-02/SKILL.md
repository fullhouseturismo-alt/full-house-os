---
name: dia-02
description: Día 2 de Full House OS. Modelo de datos completo con RLS y 6 meses de datos de demostración de un hotel ficticio.
disable-model-invocation: true
---

# Día 2: modelo de datos y datos de demostración

**Objetivo:** todas las tablas del sistema creadas con su seguridad, y un hotel ficticio con 6 meses de actividad para construir y mostrar el producto desde hoy.

**Leé antes:** `docs/MODELO-DATOS.md` completo, `docs/METRICAS.md`.

## Plan

1. **Migraciones por bloque** (una por bloque, en este orden): inventario, tarifas y restricciones; huéspedes e identidad; eventos; atribución; conversaciones; ventas; reservas, cuenta, caja y facturación; channel manager; upsell y operaciones; automatizaciones; email marketing; motor de contacto; satisfacción; pauta; integración y sistema; finanzas e inteligencia. El candado contra la doble venta y `reserve_inventory()` se hacen el día 7, con sus tests de concurrencia.
2. **Funciones:** `availability(property_id, check_in, check_out)` con la marca `verified`; helpers para guardar y leer secretos de Vault que solo puede usar el rol de servicio; trigger que actualiza `lifetime_value_cents` y `stays_count` del huésped al confirmar o cerrar reservas.
3. **Índices** para las consultas frecuentes (bandeja, línea de tiempo, insights por fecha, eventos por nombre).
4. **Realtime** habilitado en `messages` y `conversations`.
5. **Tests de RLS** para cada tabla con un patrón reutilizable (dos organizaciones, lectura y escritura cruzada deben fallar).
6. **Datos de demostración** (`supabase/seed/` en TypeScript, `npm run db:seed`): "Complejo Sierras Demo", 14 cabañas en 3 tipos, 6 meses hacia atrás y 3 hacia adelante. Patrones creíbles: más demanda en enero, febrero, vacaciones de invierno y fines de semana largos de Argentina; mezcla de canales (WhatsApp directo, Booking, Airbnb, Despegar, web); tarifas por temporada con restricciones de fines de semana largos; cuentas con consumos, cajas cerradas y facturas de homologación simuladas; 3 campañas de email con aperturas, clics y bajas; registro del motor de contacto con envíos y rechazos por tope; conversaciones en rioplatense armadas con plantillas (sin gastar IA); cotizaciones, señas y pérdidas con motivo; 2 campañas de Meta con 8 anuncios e insights diarios; encuestas, aspectos, pedidos y ofertas. Todo con `is_demo = true`. Semilla fija para que siempre salga igual.
7. **Pantallas de lectura** para recorrer la demo: huéspedes, reservas y conversaciones (solo lectura por ahora), con `DemoBanner`.
8. `npm run db:types`.

## Subagentes en paralelo

- `arquitecto-datos`: pasos 1 a 4.
- `qa-tester`: paso 5 a medida que salen las migraciones.
- `analista-revenue`: paso 6 (que ocupación, ADR y RevPAR de la demo den valores coherentes).
- `disenador-ui`: paso 7.

## Terminado cuando

- [ ] Todas las tablas de `docs/MODELO-DATOS.md` existen con RLS y test.
- [ ] `npm run db:seed` carga la demo sin errores y se puede correr dos veces sin duplicar.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Entrá al panel y elegí "Complejo Sierras Demo".
2. Recorré huéspedes, reservas y conversaciones. Fijate que se lea natural y que aparezca el aviso de datos de demostración.
3. Contame si algún dato de la demo te parece irreal para un complejo de cabañas en Córdoba: lo ajustamos.

## Cierre

Seguí el paso 7 de `/siguiente`.
