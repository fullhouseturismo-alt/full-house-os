---
name: desplegar
description: Publica Full House OS en producción con chequeos previos y confirmación explícita de Matías. Usalo solo cuando Matías escribe /desplegar.
disable-model-invocation: true
---

# /desplegar

## 1. Chequeos previos (todos tienen que pasar)

- `npm run check` y `npm run e2e`.
- Si cambió algo de IA: `npm run evals` sin datos inventados y sin baja de puntaje.
- `/revisar` sin hallazgos críticos ni altos abiertos.
- Migraciones nuevas revisadas: ninguna borra columnas o datos sin plan de migración, y ninguna toca el candado `no_double_booking`.
- `npm run test:concurrency`.

## 2. Resumen y confirmación

Mostrale a Matías:
- qué cambios salen (lista corta en criollo),
- si hay migraciones de base y qué tocan,
- riesgo (bajo, medio, alto) y cómo se vuelve atrás.

Pedile que responda exactamente **"desplegar"** para seguir. Cualquier otra respuesta cancela.

## 3. Despliegue

1. Migraciones a producción: `npx supabase db push --db-url "$SUPABASE_PROD_DB_URL"` (la variable la tiene Matías en su entorno; si no está, pedile que la cargue y frená).
2. Commit y push a `main`: Vercel despliega solo. Seguilo con el MCP de Vercel hasta que termine.
3. Tareas: `npx trigger.dev@latest deploy`.
4. Prueba de humo en producción con Playwright MCP: login, panel, calendario, motor de reservas del piloto, conserje de una estadía de prueba, webhook de WhatsApp responde a la verificación, último envío a Channex correcto.
5. Revisá Sentry durante 10 minutos.

## 4. Si algo sale mal

Volvé al deploy anterior desde Vercel (promover el deploy previo), avisá a Matías y abrí `/arreglar` con lo que pasó. Las migraciones no se revierten solas: si hace falta, se escribe una migración nueva que corrija.

## 5. Primera vez (día 19)

Antes del primer despliegue, guiá a Matías para:
- crear en Supabase una organización nueva en plan Pro (USD 25 por mes, tope de gasto activado) y adentro el proyecto `fhos-prod`; `fhos-dev` queda gratis en la organización actual (decisión de Matías, 23/12/2026),
- pasar Vercel a Pro, conectar el repositorio y cargar las variables de producción,
- cargar variables de producción en Trigger.dev,
- agregar el dominio `app.fullhousemkt.com` al proyecto en Vercel (el DNS ya está en Vercel; registrado en GoDaddy). No tocar los registros existentes: `www` es la web de Full House y los MX de ImprovMX son su correo,
- apuntar los webhooks de WhatsApp, Mercado Pago, Channex y Resend a las URLs de producción,
- Channex de producción: solo con la certificación aprobada; cambiar `CHANNEX_BASE_URL` a producción, recrear el mapeo del hotel piloto y correr una sincronización completa antes de desconectar su channel manager anterior,
- ARCA de producción: solo con el visto bueno del contador del hotel y su certificado cargado; emitir una factura real de prueba por un monto chico y anularla con nota de crédito,
- dominio de email del hotel piloto verificado en Resend antes de la primera campaña.

## 6. Cierre

Línea en "Historial" de `PROGRESS.md` con fecha, versión y qué salió.
