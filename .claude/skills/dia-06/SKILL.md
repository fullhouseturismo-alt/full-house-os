---
name: dia-06
description: Día 6 de Full House OS. Pruebas automáticas del vendedor (evals), extracción de datos de conversaciones, puntaje de lead, seguimientos 24 h, 72 h y 7 días e importación del historial de La Guarida.
disable-model-invocation: true
---

# Día 6: el vendedor, medido

**Objetivo:** que la calidad del vendedor se mida con pruebas antes de cada cambio, que cada conversación actualice sola la ficha y la oportunidad, y que ninguna cotización quede sin seguimiento.

**Leé antes:** `docs/AGENTE-VENDEDOR.md` (evals), `docs/METRICAS.md` (comercial).

## Plan

1. **Importación del historial de GoHighLevel:** pedile a Matías el archivo exportado de La Guarida. Script que:
   - carga las conversaciones en la organización de La Guarida (con su conformidad) para analítica, y
   - genera la suite `golden` con nombres, teléfonos y emails reemplazados, eligiendo 40 conversaciones variadas (vendidas, perdidas, sin respuesta, con menores, finde largo) y anotando el comportamiento esperado.
2. **Evals** en `tests/evals/`: suites `golden`, `personas`, `adversarial` y `audios`; simulador de huésped con Claude; juez con Claude más chequeos por código; reporte en Markdown en `tests/evals/reports/` y fila en `eval_runs`. Comando `npm run evals` con opción de correr una suite sola.
3. **Primera corrida** y ajustes de instrucciones hasta pasar los umbrales. Cada ajuste sube la versión.
4. **Tarea `extract-conversation`** (Haiku): fechas, personas, edades, ocasión, objeciones, intención, sentimiento, etapa sugerida y puntaje de lead de 0 a 100 (reglas más modelo). Actualiza oportunidad, ficha y eventos `lead_qualified`, `quote_sent`.
5. **Seguimientos:** cuando una cotización queda sin seña, se programan pasos a 24 h, 72 h y 7 días (plantillas a aprobar por Meta, con la categoría que corresponda). Se cancelan si el huésped responde, paga o pide no recibir más.
6. **Reporte "Plata en la mesa":** cotizaciones vencidas sin seña con monto total, motivo y recuperadas por seguimiento.
7. **Humanización fina:** revisá 20 respuestas reales o simuladas y ajustá largo, registro y frases repetidas.
8. **Aprendizaje controlado** (`docs/AGENTE-VENDEDOR.md`, "Cómo aprende las particularidades de cada hotel"): tabla `ai_corrections` (borrador del bot contra versión final de la persona), lista "Lo que el bot no supo" con botón para cargar la respuesta en la base de conocimiento, tarea semanal que propone mejoras para aprobar, y evals obligatorias antes de publicar cualquier cambio de instrucciones.
9. **Importador de conocimiento:** subir web, PDF o texto del hotel y que Claude arme un borrador de `knowledge_items` y `policies` para revisar y aprobar punto por punto.

## Subagentes en paralelo

- `ingeniero-ia`: pasos 2, 3, 4, 7, 8 y 9.
- `integrador-apis`: paso 1 y plantillas del paso 5.
- `analista-revenue`: paso 6 y puntaje de lead.
- `qa-tester`: tests de cancelación de seguimientos y del importador.

## Terminado cuando

- [ ] `npm run evals` pasa los umbrales con cero datos inventados.
- [ ] Una conversación de prueba actualiza sola fechas, personas y puntaje.
- [ ] Una cotización sin seña tiene sus seguimientos programados y se cancelan al pagar.
- [ ] Una pregunta que el bot no sabe aparece en "Lo que el bot no supo"; al cargar la respuesta, la próxima vez responde bien.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Abrí el último reporte en `tests/evals/reports/` (Claude Code te pasa el link) y leé 5 conversaciones simuladas. Marcá cualquier frase que no diría un vendedor tuyo.
2. Mirá el pipeline: las oportunidades tienen puntaje y datos completados solos.
3. Abrí "Plata en la mesa" en La Guarida con el historial importado.

## Cierre

Seguí el paso 7 de `/siguiente`.
