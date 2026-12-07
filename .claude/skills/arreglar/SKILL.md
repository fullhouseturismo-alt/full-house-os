---
name: arreglar
description: Investiga y corrige un problema que reporta Matías en Full House OS (algo que no anda, un error, una pantalla rota, un paso del día 0 trabado). Usalo cuando escribe /arreglar o describe una falla.
disable-model-invocation: true
argument-hint: "[qué pasó]"
---

# /arreglar

Problema reportado: $ARGUMENTS

1. **Entender.** Si falta información, hacé como máximo dos preguntas concretas (qué pantalla, qué hizo, qué vio). Si mandó captura, leela.
2. **Si es un paso de configuración del día 0** (una cuenta, un formulario, una pantalla de Meta o Google): guialo paso a paso, de a un paso por mensaje, confirmando antes de seguir. Buscá en la documentación oficial vigente si la pantalla cambió.
3. **Si es un error de la app, investigá en este orden:**
   - Sentry (MCP): errores recientes con ese síntoma.
   - Vercel (MCP): logs del deploy y de funciones.
   - Trigger.dev: ejecuciones fallidas de la tarea relacionada (logs en el panel o con la CLI).
   - Supabase (MCP, fhos-dev): datos involucrados, `webhook_events` con `error`, `outbox` en `failed` o `dead`.
   - Reproducí el problema (test o Playwright MCP).
4. **Causa raíz.** Explicala en dos líneas en criollo antes de arreglar.
5. **Arreglo.** Cambio mínimo que resuelve la causa, más un test que hubiera detectado el problema.
6. **Verificación.** `npm run check` y la reproducción ya no falla.
7. **Cierre.** Commit, línea en "Historial" de `PROGRESS.md`, y a Matías: qué era, qué se cambió y cómo comprobarlo.

Si después de dos intentos no aparece la causa, pará y proponé dos caminos con pros y contras.
