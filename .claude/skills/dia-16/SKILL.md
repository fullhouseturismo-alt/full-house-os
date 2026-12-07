---
name: dia-16
description: Día 16 de Full House OS. Satisfacción y reputación. Pulso con alerta, encuesta post-estadía con NPS, análisis por aspecto, mapa de satisfacción y pedido de reseña.
disable-model-invocation: true
---

# Día 16: satisfacción y reputación

**Objetivo:** rescatar al huésped disconforme antes de que se vaya, pedir reseña solo a los contentos y saber qué se valora y qué se critica por aspecto, unidad, tipo de huésped y etapa del viaje.

**Leé antes:** `docs/PRD.md` (M17), `docs/MODELO-DATOS.md` (satisfacción), `docs/METRICAS.md` (experiencia).

## Plan

1. **Pulso del segundo día** por WhatsApp con botones del 1 al 5 (mensaje interactivo) y en el conserje. Con 3 o menos: alerta inmediata al encargado, tarea de recuperación urgente, una pregunta abierta al huésped para entender qué pasó y silencio de venta de 60 días en el motor de contacto (solo mensajes de recuperación).
2. **Encuesta post-estadía:** NPS, "qué fue lo mejor", "qué mejorarías", en el conserje y por link de WhatsApp.
3. **Extracción por aspecto** (Haiku, salida JSON validada) sobre respuestas de encuestas, mensajes desde el check-in, notas del staff y reseñas importadas por CSV: aspecto, sentimiento de −2 a 2, severidad, cita textual, unidad, etapa del viaje y segmento.
4. **Pedido de reseña** solo a promotores (NPS 9 o 10) con link directo a Google (el hotel carga su enlace de reseña).
5. **Mapa de satisfacción:**
   - mapa de calor de aspectos por mes,
   - aspectos por unidad,
   - aspectos por segmento,
   - recorrido del huésped (anuncio, primera respuesta, cotización, pago, pre-llegada, llegada, estadía, salida, post-estadía) con lo que suma y lo que resta en cada etapa,
   - citas destacadas, buenas y malas,
   - tendencia de NPS y pulso.
6. **"Lo más valorado"** por segmento: lista que alimenta personas y briefs creativos (días 17 y 18).

## Subagentes en paralelo

- `ingeniero-ia`: paso 3 y prueba con 30 textos reales o simulados revisados a mano.
- `disenador-ui`: paso 5.
- Vos: pasos 1, 2, 4 y 6.
- `qa-tester`: alerta con pulso bajo, pedido de reseña solo a promotores, extracción con JSON inválido.

## Terminado cuando

- [ ] Responder el pulso con un 2 genera alerta y tarea en menos de un minuto.
- [ ] Una encuesta con texto libre se convierte en aspectos visibles en el mapa.
- [ ] Un detractor no recibe pedido de reseña.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Con una estadía de prueba en modo acelerado, respondé el pulso con un 2.
2. Fijate que te llegue la alerta y que aparezca la tarea de recuperación.
3. Completá la encuesta post-estadía con una crítica al desayuno y mirala en el mapa.
4. Recorré el mapa de satisfacción de la demo y decime qué decisión tomarías con eso.

## Cierre

Seguí el paso 7 de `/siguiente`.
