---
name: dia-17
description: Día 17 de Full House OS. Revenue y finanzas, copiloto para preguntarle a los datos en castellano, informe semanal automático, personas y centro de alertas.
disable-model-invocation: true
---

# Día 17: revenue, finanzas e inteligencia

**Objetivo:** que el dueño vea en pesos qué le deja cada canal y cada decisión, que cualquiera pueda preguntarle a los datos en castellano, y que el informe semanal llegue solo.

**Leé antes:** `docs/PRD.md` (M18 y M19), `docs/METRICAS.md` completo, `docs/ARQUITECTURA.md` (flujo 8).

## Plan

1. **Vistas del esquema `analytics`** para todas las métricas de `docs/METRICAS.md`, con etiqueta de confianza. Tarea `refresh-kpis` (06:00) que llena `kpi_daily`.
2. **Costos y comisiones:** pantalla para cargar costos fijos y variables por mes y la comisión real de cada OTA.
3. **Economía por canal, caja proyectada y ocupación de equilibrio** según las fórmulas.
4. **Sugerencias de tarifa:** reglas explicadas (pace contra el año anterior, unidades restantes, días a la fecha, fines de semana largos y eventos cargados). Solo sugiere subir; para demanda floja propone una de las cinco palancas. Se aprueba a mano.
5. **Paneles:**
   - Dueño: ocupación, facturación, caja proyectada, comisiones evitadas, señas cerradas por el asistente, en pesos y sin jerga.
   - Gerencia: ADR, RevPAR, TRevPAR, pace, embudo comercial, tiempos de respuesta, extras.
   - Full House: lo mismo por alojamiento con comparación.
6. **Copiloto:** migración del rol `copilot_ro` (solo `select` en `analytics`); pedile a Matías la contraseña para armar `COPILOT_DB_URL`. Herramienta `query_analytics` con validación (un solo `select` o `with`, esquema `analytics`, `statement_timeout` de 5 segundos, máximo 500 filas, `app.org_id` fijado). Chat en el panel que responde con número, período, etiqueta y gráfico cuando sirve.
7. **Informe semanal** (`weekly-report`, lunes 08:30 hora de Argentina): versión dueño y versión técnica, con etiquetas; se guarda en el panel y sale por email y por WhatsApp (plantilla utility con link).
8. **Personas** (`generate-personas`, mensual y a pedido): segmentos por valor, frecuencia, composición del grupo y ocasión con SQL; Claude escribe la ficha de cada persona (nombre, quién es, qué valora según el mapa de satisfacción, qué compra, mejores ofertas, canal por el que llega).
9. **Centro de alertas:** CPA disparado, tiempos de respuesta, pulsos bajos, links de pago sin pagar a 24 h, fatiga creativa, presupuesto de IA o WhatsApp al 80%.

## Subagentes en paralelo

- `analista-revenue`: pasos 1, 3, 4 y 8 (SQL).
- `ingeniero-ia`: pasos 6, 7 y 8 (textos), con evals propias del copiloto (10 preguntas con respuesta conocida sobre la demo).
- `disenador-ui`: pasos 2, 5 y 9.
- `auditor-seguridad`: revisión del copiloto (que no pueda leer fuera de `analytics` ni de otro hotel).

## Terminado cuando

- [ ] Las vistas dan los mismos números que los tests calculados a mano.
- [ ] El copiloto responde bien 9 de las 10 preguntas de prueba y nunca devuelve datos de otro hotel.
- [ ] El informe semanal de la demo se genera y llega por email.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Preguntale al copiloto: "¿Cuánto dejó cada canal en octubre, neto de comisiones?".
2. Preguntale: "¿Qué tipo de huésped gasta más en extras?".
3. Abrí el panel del dueño y decime si un dueño de cabañas lo entendería sin explicarle.
4. Leé el informe semanal de la demo.

## Cierre

Seguí el paso 7 de `/siguiente`.
