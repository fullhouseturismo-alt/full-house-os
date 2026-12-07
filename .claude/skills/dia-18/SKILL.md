---
name: dia-18
description: Día 18 de Full House OS. Biblioteca de creativos, briefs y copys generados con datos de huéspedes, publicación de anuncios en Meta con aprobación, reglas de pausa y escala, y consola multi-hotel de Full House.
disable-model-invocation: true
---

# Día 18: pauta automatizada y consola

**Objetivo:** que los datos de huéspedes reales se conviertan en briefs y anuncios, que subir un anuncio sea aprobar un borrador, y que Full House vea toda la cartera en una pantalla.

**Leé antes:** `docs/PRD.md` (M19), `docs/INTEGRACIONES.md` (Marketing API escritura), `docs/MARCA-UI.md`.

## Plan

1. **Biblioteca de creativos:** subir imágenes y videos a Storage, etiquetas (persona, ángulo, formato, estado), rendimiento histórico por creativo.
2. **Generador de briefs y copys** (Claude): desde la persona, lo más valorado del mapa de satisfacción y los mejores anuncios del alojamiento, arma:
   - brief de reel segundo a segundo: gancho, agitación, desarrollo, remate, con indicaciones de toma;
   - brief de estático con composición;
   - 5 variantes de copy que nombran al cliente ideal en la primera línea, sin vocabulario prohibido, sin precio rebajado (palancas: paquete, nombre, escasez real, bonus, reductores de riesgo);
   - prellenado de WhatsApp con código de anuncio y pregunta por fecha y personas.
3. **Publicación en Meta:** elegir conjunto existente, subir el archivo, crear creativo y anuncio con la nomenclatura estándar, **en pausa**. Pantalla de aprobación; al aprobar, se activa. Registro de quién aprobó.
4. **Reglas de pausa y escala:** constructor simple (métrica, operador, umbral, ventana de días, alcance), acciones (pausar anuncio, cambiar presupuesto del conjunto en un porcentaje, solo alertar), enfriamiento, **modo prueba por defecto**, tarea `evaluate-ad-rules` cada hora, registro de cada evaluación. Plantillas de reglas listas: "gastó 2 veces el CPA objetivo sin seña", "CPQL 30% por debajo del objetivo 3 días seguidos".
5. **Consola Full House:** tarjeta por alojamiento (ocupación, señas del mes, CPQL, ROAS real VERIFICADO, salud del asistente, presupuesto de IA y WhatsApp, alertas abiertas), orden por urgencia, comparación anónima entre alojamientos del mismo tipo y región.
6. **Video para la revisión de la Marketing API:** grabar la creación de un anuncio en pausa y su aprobación (guion en `docs/APP-REVIEW.md`). Avisale a Matías que mande la revisión con los dos videos.

## Subagentes en paralelo

- `ingeniero-ia`: paso 2, con evals de vocabulario y de reglas creativas.
- `integrador-apis`: pasos 3 y 4 (lado API).
- `disenador-ui`: pasos 1, 4 (constructor) y 5.
- `qa-tester`: reglas en modo prueba, enfriamiento, nombre estándar, que nada se active sin aprobación.

## Terminado cuando

- [ ] Un anuncio generado y aprobado aparece en el Administrador de anuncios en el conjunto elegido.
- [ ] Una regla en modo prueba registra lo que habría hecho sin tocar la cuenta.
- [ ] La consola muestra todos los alojamientos de prueba con sus alertas.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Generá un brief para la persona "parejas de escapada" de la demo y leelo como director creativo.
2. Subí un video tuyo, armá el anuncio y aprobalo; fijate que quede en pausa en tu cuenta.
3. Creá la regla "gastó 2 veces el CPA sin seña" en modo prueba y mirá qué habría hecho.
4. Grabá el video de `docs/APP-REVIEW.md` y mandá la revisión de la Marketing API.

## Cierre

Seguí el paso 7 de `/siguiente`.
