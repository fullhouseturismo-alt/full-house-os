---
name: estado
description: Resume en criollo el estado del proyecto Full House OS, la salud del sistema y lo que necesita Matías. Usalo cuando escribe /estado o pregunta cómo vamos.
disable-model-invocation: true
---

# /estado

Armá un resumen corto para Matías, sin jerga, en este orden:

1. **Dónde estamos:** día en curso (o el de cada frente si hay dos), días completos de los 19, y una frase de qué ya funciona.
2. **Salud del sistema** (revisalo de verdad, no de memoria):
   - `npm run check` (pasa o no).
   - Último deploy en Vercel y si tuvo errores (MCP de Vercel).
   - Errores en Sentry de las últimas 24 horas (MCP de Sentry).
   - Tareas fallidas en Trigger.dev y filas `dead` en `outbox` (MCP de Supabase sobre fhos-dev).
   - Gasto del mes en IA (`ai_runs`) y en WhatsApp (`messages.cost_micros`) contra el presupuesto.
   - Desde el día 7: test de concurrencia del candado (`npm run test:concurrency`).
   - Desde el día 8: último envío correcto a Channex y alertas de overbooking abiertas.
   - Desde el día 13: rebotes, quejas y dominio de email verificado.
   - Desde el día 14: contactos rechazados por tope y costo de WhatsApp del mes.
   Mostralo como una lista con verde, amarillo o rojo en palabras ("bien", "ojo", "problema").
3. **Aprobaciones externas:** tabla de `PROGRESS.md` actualizada; si alguna lleva más de 5 días, sugerí qué hacer.
4. **Lo que necesito de vos:** máximo 5 puntos, concretos.
5. **Próximo paso:** el comando que conviene correr.

Si es el día 0 y todavía no hay proyecto, revisá qué variables de `.env.example` faltan (sin leer `.env.local`: chequeá con un script que diga solo si cada variable está vacía o no) y qué servidores MCP responden.
