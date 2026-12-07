---
name: dia-12
description: Día 12 de Full House OS. Centro de pauta. Ingesta diaria de Meta, Google y TikTok, atribución propia, CPQL, costo por seña, ROAS real, lectura de 4 partes y fatiga creativa.
disable-model-invocation: true
---

# Día 12: centro de pauta

**Objetivo:** ver por anuncio cuánto costó cada lead calificado y cada seña, y cuánta plata real trajo, con la lectura de 4 partes dentro de cada conjunto.

**Leé antes:** `docs/PRD.md` (M11), `docs/METRICAS.md` (pauta), `docs/INTEGRACIONES.md` (Marketing API, Google Ads, TikTok, Windsor.ai).

## Plan

1. **Conexión de cuentas publicitarias** por alojamiento (Meta primero): selección de la cuenta entre las que tiene acceso el usuario del sistema.
2. **Sincronización de estructura** de Meta: campañas, conjuntos, anuncios, estados, presupuestos y vista previa del creativo.
3. **Ingesta `ingest-ads`** (05:30): insights por anuncio y por día del día anterior más los últimos 7 días, con todos los campos de `ad_insights_daily`. Verificá nombres de campos y `action_type` en la documentación vigente. Respetá los encabezados de uso.
4. **Google Ads** (campañas y grupos, con GAQL) y **TikTok** (con Windsor.ai o simulado) al mismo formato.
5. **Atribución `compute-attribution`:** prioridad ctwa_clid, ID de clic unido por identidad, UTM, respuesta del huésped; guarda en `attributions` con confianza.
6. **Vistas** `v_ad_performance` y `v_funnel` exactamente como `docs/METRICAS.md`: CPM, frecuencia, CTR saliente, hook rate, hold rate, CPL de plataforma, CPQL, costo por seña, ROAS real total y solo VERIFICADO.
7. **Pantallas:**
   - Resumen por cuenta y campaña con período, comparación y etiquetas.
   - **Lectura de 4 partes** por conjunto: cada anuncio con su porcentaje del gasto del conjunto, frecuencia, CPM y CPA, y su posición frente a los otros del mismo conjunto. Sin comparaciones entre conjuntos.
   - Comparación entre lo que informa la plataforma y lo que registró el sistema.
   - Alertas de fatiga creativa.
8. **Públicos de retargeting:** adaptador de públicos personalizados por lista de clientes (email y teléfono cifrados) y tarea `sync-custom-audiences` (04:00) que sube los segmentos que pida el motor de contacto, solo con huéspedes que dieron consentimiento de retargeting. Lo usa el día 14.
9. **Guion para la revisión de la Marketing API:** agregá a `docs/APP-REVIEW.md` el video de lectura de métricas y de creación de anuncios (este último se graba el día 18). Avisale a Matías.

## Subagentes en paralelo

- `integrador-apis`: pasos 1 a 4 y 8.
- `analista-revenue`: pasos 5 y 6, con tests calculados a mano.
- `disenador-ui`: paso 7.

## Terminado cuando

- [ ] El gasto de ayer de una cuenta real coincide con el Administrador de anuncios (diferencia explicada si la zona horaria de la cuenta no es la de Argentina).
- [ ] La lectura de 4 partes muestra los anuncios agrupados por conjunto.
- [ ] Una reserva atribuida aparece en el ROAS real de su anuncio con la etiqueta correcta.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Conectá tu cuenta publicitaria (o la de La Guarida).
2. Compará el gasto de ayer con el Administrador de anuncios.
3. Abrí la lectura de 4 partes de un conjunto y decime si se lee como la hacés vos.
4. Grabá el video de lectura de métricas de `docs/APP-REVIEW.md`.

## Cierre

Seguí el paso 7 de `/siguiente`.
