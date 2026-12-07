---
name: dia-19
description: Día 19 de Full House OS. Blindaje. Auditoría de seguridad, pruebas de punta a punta, respaldos, derechos de datos, alta guiada de hoteles, primer despliegue a producción y arranque del piloto.
disable-model-invocation: true
---

# Día 19: blindaje y salida a producción

**Objetivo:** el sistema en producción, seguro, con el piloto dado de alta y en modo sombra, y un paquete de revisión para Nico.

**Leé antes:** `CLAUDE.md`, `.claude/skills/revisar/SKILL.md`, `.claude/skills/desplegar/SKILL.md`, `.claude/skills/nuevo-hotel/SKILL.md`.

## Plan

1. **`/revisar` completo** y arreglo de todo lo crítico y alto.
2. **Punta a punta del recorrido completo** con Playwright: consulta por WhatsApp (simulada), cotización, seña, confirmación, conversiones, secuencia acelerada, conserje, pedido, pulso, encuesta, informe.
3. **Rendimiento:** revisá consultas lentas (índices), tiempos de carga de bandeja y paneles, imágenes livianas.
4. **Derechos de datos (Ley 25.326):** exportar y borrar los datos de un huésped desde su ficha, con registro en `audit_log`.
5. **Alta guiada dentro de la app:** asistente de "Nuevo alojamiento" que sigue los pasos de `/nuevo-hotel`, con checklist de progreso.
6. **Documentación:** `docs/RUNBOOK.md` con qué hacer ante: WhatsApp caído, webhook de pago que no llega, bot respondiendo mal (pasar a sombra con un botón), presupuesto agotado, error de despliegue. Actualizá `docs/` con lo que cambió en estos 19 días. Sumá al runbook: Channex caído o con errores, alerta de overbooking, ARCA sin responder al facturar, dominio de email en spam o con quejas altas.
7. **Primer despliegue:** `/desplegar` en su modalidad "primera vez" (proyecto `fhos-prod` en Supabase Pro con respaldos diarios, Vercel Pro, variables de producción, dominio, webhooks apuntando a producción).
8. **Piloto:** `/nuevo-hotel La Guarida`. Antes, decidí con Matías cómo entra el WhatsApp, con estas opciones:
   - A: migrar el número de La Guarida desde GoHighLevel a Full House OS (requiere la aprobación de Tech Provider o crear la WABA dentro del portafolio de Full House con conformidad de la dueña);
   - B: empezar con un número nuevo para los anuncios de clic a WhatsApp de La Guarida, sin tocar el número actual;
   - C: esperar la aprobación y arrancar con todo lo demás (reservas, conserje, satisfacción, pauta).
   Explicale pros y contras de cada una en criollo y anotá la decisión.
9. **Paquete para Nico:** `docs/REVISION-NICO.md` con arquitectura, decisiones, reporte de seguridad, puntos donde su mirada técnica suma, y cómo correr el proyecto.

## Subagentes en paralelo

- `auditor-seguridad` y `qa-tester`: pasos 1 y 2.
- `arquitecto-datos`: pasos 3 y 4.
- `disenador-ui`: paso 5.
- Vos: pasos 6 a 9.

## Terminado cuando

- [ ] Producción en línea con dominio propio y webhooks apuntando ahí.
- [ ] Sin hallazgos críticos ni altos abiertos.
- [ ] La Guarida dada de alta, con el asistente en sombra y la decisión de WhatsApp tomada.
- [ ] Runbook y paquete para Nico escritos.

## Pruebas para Matías

1. Dá de alta un alojamiento de prueba con el asistente en menos de 30 minutos.
2. Entrá a producción desde el celular con tu usuario.
3. Leé el runbook y decime si entendés qué hacer en cada caso.
4. Mandale el paquete a Nico.

## Cierre

Seguí el paso 7 de `/siguiente`. Después de este día, `/siguiente` propone el plan de la fase 2 (voz, observatorio de destino, BigQuery, lectura de reseñas, motor de reservas web, app de staff) en el mismo formato de un comando por bloque, y espera la aprobación de Matías antes de crearlo.
