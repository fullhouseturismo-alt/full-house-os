# Arquitectura

## Principios

1. **Una sola base de datos** para operar y analizar (Supabase Postgres). Menos piezas, menos errores.
2. **La app recibe, el motor de tareas ejecuta.** Los webhooks responden rápido y encolan; el trabajo pesado (IA, envíos, ingesta) corre en Trigger.dev con reintentos.
3. **Cada proveedor detrás de un adaptador** en `src/integrations/<proveedor>/` con la misma forma: `client.ts` (llamadas), `types.ts` (zod), `mock.ts` (modo simulado), `index.ts` (elige real o simulado según `<PROVEEDOR>_MODE`).
4. **Nada se pierde ni se duplica:** `webhook_events` con id externo único a la entrada y `outbox` con `dedup_key` a la salida.
5. **Todo número sabe de dónde viene:** cada evento y métrica lleva su etiqueta de confianza.
6. **Un solo camino para el inventario:** toda reserva se crea o se mueve por `reserve_inventory()`. Nadie escribe directo en `reservations` ni en `reservation_units`.
7. **Un solo camino para el marketing:** todo contacto de marketing o relación pasa por `requestContact()` (`docs/MOTOR-CONTACTO.md`).

## Piezas y por qué

| Pieza | Rol | Por qué |
| --- | --- | --- |
| Next.js en Vercel | Paneles, conserje, API y webhooks | TypeScript de punta a punta, previews por cambio, servidor MCP |
| Supabase | Postgres, Auth (link mágico por email), Storage (audios, fotos, creativos), Realtime (bandeja), Vault (tokens) | Una pieza en vez de cinco, RLS nativa, MCP oficial |
| Trigger.dev | Tareas en segundo plano, esperas largas, programación por horario | Sin límite de tiempo, reintentos, panel de ejecuciones, esperas duraderas para secuencias |
| Claude API | Vendedor, extracción, análisis, copiloto, informes | Calidad en castellano y uso de herramientas; Haiku para volumen barato |
| ElevenLabs Scribe | Transcripción de audios | Buena precisión, USD 0,22 por hora, mismo proveedor que la voz de fase 2 |
| WhatsApp Cloud API | Canal principal | Directo con Meta, ctwa_clid en el webhook, sin costo de intermediario |
| Mercado Pago Checkout Pro | Señas | Link apto para chat y webhook de confirmación |
| Channex (marca blanca) | Channel manager | Conexiones certificadas con las OTAs sin años de trámites propios; API abierta |
| Afip SDK | Factura electrónica de ARCA | Maneja la autenticación y los servicios de ARCA desde Node, con homologación |
| Resend + React Email | Email transaccional y de marketing | Simple en TypeScript, barato por volumen, plantillas como componentes |
| Sentry | Errores | Aviso inmediato y lectura por MCP |

## Flujos principales

### 1. Mensaje entrante de WhatsApp

1. `POST /api/webhooks/whatsapp` valida la firma `X-Hub-Signature-256` con el app secret.
2. Guarda el payload en `webhook_events` (si el id ya existe, responde 200 y termina).
3. Identifica el alojamiento por `phone_number_id` (tabla `integrations`).
4. Resuelve el huésped por `wa_id` y teléfono; crea o actualiza `guest_identities`.
5. Crea o actualiza la conversación. Si el mensaje trae `referral` (anuncio de clic a WhatsApp), guarda `source_id` (id del anuncio), `ctwa_clid` y titular, y registra la identidad `ctwa_clid`. Calcula vencimientos de la ventana de servicio (24 h) y de la ventana de entrada gratuita.
6. Guarda el mensaje. Si es audio, encola `transcribe-audio`.
7. Encola `seller-reply` con espera corta para juntar mensajes seguidos del huésped (8 a 20 segundos).
8. Responde 200 en menos de 1 segundo.

### 2. Respuesta del vendedor (`seller-reply`)

1. Si `bot_state` no es `active` o el modo es `off`, termina.
2. Chequea presupuesto mensual de IA y WhatsApp del alojamiento.
3. Arma el contexto: instrucciones del vendedor, base de conocimiento y políticas del alojamiento (con caché de instrucciones), perfil del huésped, oportunidad abierta, últimos 30 mensajes y resumen de lo anterior.
4. Llama a Claude con herramientas en bucle (máximo 6 vueltas). Ver `docs/AGENTE-VENDEDOR.md`.
5. Según el modo: `shadow` guarda borrador y avisa al encargado; `copilot` envía solo si la intención está habilitada y la confianza es alta, si no, borrador; `autopilot` envía.
6. Envío: indicador de escritura, demora corta variable, uno o dos mensajes como máximo.
7. Encola `extract-conversation` (Haiku) para actualizar oportunidad, perfil, puntaje y eventos.

### 3. Seña pagada

1. `POST /api/webhooks/mercadopago` valida la firma `x-signature` con el secreto del webhook.
2. Guarda en `webhook_events`; consulta el pago a la API de Mercado Pago (nunca confía en el cuerpo del webhook).
3. Si está aprobado: registra `payments`, vuelve a pasar por `reserve_inventory()`, confirma la reserva, encola `push-ari` hacia Channex, evento `deposit_paid` (verified), encola conversiones en `outbox`, avisa al huésped y al hotel, dispara la secuencia de confirmación.
4. Si ya no hay disponibilidad: no confirma, alerta urgente al encargado y crea tarea.

### 3b. Reserva desde la web del hotel

1. `/r/[slug]` busca con el mismo cotizador que el panel y el vendedor (`loadStayData` y `quoteStay`).
2. Al dejar los datos, `startWebBooking` valida todo de nuevo en el servidor y crea una cotización (`created_by_type = 'web'`) con consentimientos, extras y origen. Programa el recordatorio.
3. La seña sigue el flujo 3 (`settleDeposit`). Al confirmar se cargan los extras en la cuenta y sale la confirmación por email.

### 4. Conversiones salientes

Tarea programada cada minuto `dispatch-outbox`: toma pendientes por lote, llama al adaptador, guarda respuesta, reintenta con espera exponencial hasta 8 intentos, después `dead` con alerta en Sentry y aviso en Inicio. Las conversiones se encolan con `enqueueConversions()` (`src/domain/conversions/`) y las toma `claim_conversions()`, que impide que dos procesos manden la misma. La pantalla Conversiones muestra el estado real y deja enviar en el momento.

### 5. Ingesta de pauta

Tarea programada 05:30 (hora de Argentina) `ingest-ads` por cuenta: baja insights del día anterior y re-baja los últimos 7 días (las plataformas ajustan números). Después calcula la atribución (`computeAttribution()`, `src/domain/attribution/`). A las 07:30 reintenta las cuentas que fallaron. El botón **Actualizar ahora** de Pauta hace lo mismo para un alojamiento, sin esperar (`refreshAds()`, `src/integrations/ads-refresh.ts`). La primera bajada trae 180 días, en tramos de 30.

Las cuentas las conecta solo Full House desde Integraciones, porque su acceso ve las de todos los hoteles; una cuenta no puede estar en dos alojamientos. Los alojamientos de demostración nunca salen a internet.

**Públicos de retargeting:** el motor de contacto (día 14) crea un `retargeting_audiences` y suma huéspedes con vencimiento a `retargeting_members`. `sync-custom-audiences` sube a Meta solo a quienes tienen permiso vigente y ninguna baja (lo decide `audience_guests()` en la base). Si no queda nadie, borra el público de Meta.

**Publicar un anuncio:** `publishPaused()` (`src/integrations/ad-publish.ts`) lo sube en pausa y `approvePublication()` lo activa. Son dos pasos separados a propósito: nada gasta plata sin el OK de una persona de Full House, que queda anotada en `ad_publications`.

**Reglas de pauta:** `evaluateAdRules()` (`src/integrations/ad-rules.ts`) mira cada regla prendida con los números de la última ingesta y anota en `rule_runs` lo que encontró. Nace en modo prueba. Actúa solo si un administrador de Full House la pasó a `live`, el alojamiento no es de demostración, `META_ADS_MODE=live` y los números están al día. Cada anuncio o conjunto espera las horas de enfriamiento antes de repetirse. Subir presupuesto pide un techo por día y cambia como mucho 30% por vez. Las cuentas están en `src/domain/ad-rules/rules.ts`.

### 6. Viaje del huésped

Los eventos disparan `journey_runs`. La tarea `run-journey` avanza paso a paso con esperas duraderas de Trigger.dev; antes de cada paso revisa condiciones (por ejemplo, si el huésped ya respondió o ya reservó, el seguimiento se cancela). Los pasos de marketing y relación piden permiso a `requestContact()`; si el motor rechaza, el paso queda registrado con el motivo y la secuencia sigue.

### 7. Trabajos programados

| Tarea | Cuándo | Qué hace |
| --- | --- | --- |
| `push-ari` | ante cada cambio (agrupado) | Disponibilidad, tarifas y restricciones a Channex |
| `full-ari-sync` | 02:30 | Envío completo de 365 días a Channex |
| `pull-channex-bookings` | cada 5 min | Lectura de respaldo de reservas de OTAs |
| `daily-close` | 03:00 (hora del alojamiento) | Cierre diario y reporte |
| `gap-fill` | 07:00 (hora del alojamiento) | Detecta fechas flojas y propone campañas |
| `sync-custom-audiences` | 04:00 | Públicos de retargeting a Meta |
| `contact-learning` | 04:30 | Actualiza el aprendizaje del motor de contacto |
| `registration-retention` | 05:00 | Borra fichas de pasajeros vencidas |
| `sync-ical` | cada 15 min | Importa calendarios de OTAs (hoteles sin Channex) |
| `sync-pxsol` | cada 15 min | Lee reservas y disponibilidad de Pxsol |
| `dispatch-outbox` | cada minuto | Envía conversiones y mensajes pendientes |
| `ingest-ads` | 05:30 | Pauta del día anterior y últimos 7 días |
| `refresh-kpis` | 06:00 | Llena `kpi_daily` y recalcula las sugerencias de tarifa |
| `evaluate-ad-rules` | cada hora, minuto 15 | Reglas de pausa y escala |
| `continue-ad-uploads` | cada 5 min | Termina de publicar los videos que Meta estaba procesando |
| `check-alerts` | cada hora | Avisos: lo urgente va una vez al WhatsApp del encargado |
| `weekly-report` | lunes 08:30 | Informe semanal por alojamiento (dueño y técnico) |
| `generate-personas` | día 1 de cada mes | Personas y briefs |
| `budget-guard` | cada hora | Alertas al 80% y corte al 100% |

### 8. Copiloto

Acción de servidor que llama a Claude con la herramienta `query_analytics(sql)`. Primero la revisa `src/ai/copilot/sql-guard.ts` (un solo `select` o `with`, solo sobre las vistas `analytics.ask_*`) y después corre en la base con la función `copilot_query(property, sql)`, que solo puede llamar el servidor. Esa función es del rol `copilot_ro`: no entra a ninguna tabla, solo lee esas vistas, que ya vienen filtradas por el alojamiento elegido; tiene tiempo máximo y tope de filas. No hace falta ninguna conexión ni contraseña aparte. Cada pregunta queda en `copilot_questions` y la ve solo quien la hizo.

### 9. Motor de contacto

1. Un módulo llama a `requestContact()` con huésped, propósito, canales posibles, contenido, ventana y `dedup_key`.
2. El motor lee ficha, consentimientos, supresiones, `contact_log` reciente y política del hotel.
3. Aplica silencios y topes. Si no pasa, registra `rejected` con motivo.
4. Recorre la escalera de canales y calcula el valor esperado de cada escalón.
5. Elige canal y horario (dentro de la ventana y del horario permitido), registra `scheduled` y encola el envío en `outbox`.
6. Los resultados (entregado, abierto, respondido, reserva) actualizan `contact_log` y los parámetros de aprendizaje.

### 10. Channel manager

- **Salida:** cualquier cambio de reserva, bloqueo, tarifa o restricción encola `push-ari` con el rango afectado. La tarea espera unos segundos para agrupar cambios del mismo alojamiento y manda un solo envío a Channex. Resultado en `ari_sync_log`.
- **Entrada:** `POST /api/webhooks/channex` guarda en `webhook_events`, responde rápido y encola `process-ota-booking`, que pasa por `reserve_inventory()`. Si choca: `overbooking_alerts`, alerta urgente y sugerencia de reubicación. Al terminar, confirma la recepción a Channex.

### 11. Cierre diario

`daily-close` a la hora configurada por alojamiento (03:00 por defecto): carga las noches en las cuentas, marca no-shows según política, recalcula `kpi_daily` del día y manda el reporte por email al dueño y al encargado.

### 12. Campañas de email

1. El editor guarda bloques. La vista previa, la prueba y el envío usan el mismo `renderCampaign`.
2. Al llegar la hora, `email-campaigns` (cada 5 minutos) arma un renglón en `email_sends` por cada persona del segmento a la que se le puede escribir.
3. Por tandas: la base vuelve a controlar bajas y permiso, `requestContact()` decide y recién ahí sale por Resend, dentro del tope del día.
4. Los botones pasan por `/api/email/clic`, que registra el clic y suma `utm_content` con el id del envío. La reserva web lo guarda y así se sabe qué campaña la trajo.
5. La baja está en `/e/[sendId]` y en el botón de Gmail (`/api/email/baja`). Escribe en `suppressions` y cancela lo que estaba en cola.

### 13. Puesta en marcha

`/alojamientos/puesta-en-marcha` muestra qué falta cargar en un hotel. La lista sale de los datos (`src/domain/setup/steps.ts`), no de marcas a mano: un paso está hecho cuando lo cargado alcanza. Tipos, unidades y planes se cargan en `/alojamientos/unidades`, y las personas en `/equipo`. Un alojamiento marcado "Es para practicar" lleva `is_demo = true`: ahí funciona el pago simulado y nada sale a proveedores reales. Qué hacer ante una falla: `docs/RUNBOOK.md`.

## Patrones de código

- **Adaptadores con modo simulado:** permiten construir y probar todo aunque una aprobación no haya salido.
- **Cliente de IA único** (`src/ai/client.ts`): elige modelo por propósito, aplica caché de instrucciones, registra en `ai_runs`, corta si el presupuesto se agotó.
- **Validación en los bordes:** todo lo que entra (formularios, webhooks, respuestas de APIs) pasa por zod.
- **Acciones de servidor con la sesión del usuario** para que RLS proteja; clave secreta solo en webhooks y tareas, siempre con `org_id` explícito.
- **Tokens de terceros en Vault:** la tabla guarda solo el id del secreto.

## Entornos y despliegue

- GitHub privado. Vercel conectado: cada rama genera un preview; `main` es producción.
- Variables de entorno de producción cargadas en Vercel y en Trigger.dev (no en archivos).
- Las funciones de Vercel corren en San Pablo (`gru1`, en `vercel.json`), la misma región que Supabase (`sa-east-1`). En Washington (la región por defecto) cada consulta a la base cruza el continente y un mensaje entrante tardaba 4 a 5 segundos en guardarse. `fhos-prod` también tiene que estar en `sa-east-1`.
- **Una lectura que falla nunca se muestra como lista vacía.** Las pantallas del panel leen con `createClient()` o, si ya revisaron el permiso y necesitan la clave secreta, con `createServiceReader()` (`src/lib/supabase/server.ts`). Los dos cortan si la base responde con error: la falla va a Sentry con la etiqueta `tipo: lectura` más la tabla y el código, y la pantalla muestra "No se pudieron cargar los datos, reintentá" con el botón Reintentar (`src/components/load-error.tsx`). Los formularios llaman a sus acciones con `attempt()` (`src/lib/load-error.ts`): avisan ahí mismo y no se pierde lo cargado. Una función nueva de la base que solo lee se suma a `READ_FUNCTIONS` (`src/lib/supabase/strict-reads.ts`). Para probar el aviso en desarrollo se usa la cookie `probar-falla` (ver `tests/e2e/lecturas.spec.ts`); esas fallas no van a Sentry y en la app publicada la cookie no hace nada.
- **Sin todas las lecturas no hay precio ni disponibilidad.** Lo que cotiza, cobra o informa lugar usa `strictReads()` adentro de la propia función, venga el cliente de donde venga: cotizador, web de reservas, fecha guardada, link de pago, envío a Channex, calendarios iCal y Pxsol. Si falla una lectura no se cotiza, no se manda nada al canal y el cambio queda para reintentar. En el panel el formulario muestra "No se pudo calcular el precio, reintentá" (`src/components/quote-error.tsx`); en la web, `src/app/r/error.tsx` avisa en el idioma del huésped. Lo que se necesita para avisar a los canales se lee antes de escribir, no después. Pruebas: `tests/rls/lecturas-precios.test.ts` y `tests/e2e/lecturas-precios.spec.ts`.
- **Sentry en las tareas de fondo** se enciende en `src/trigger/init.ts` (Trigger.dev lo carga solo antes de cada tarea).
- Supabase devuelve como máximo 1000 filas por pedido, aunque se pida un `.limit()` mayor. Una consulta que puede pasar de 1000 filas se lee con `fetchAllPages` (`src/lib/supabase/pages.ts`), con un orden fijo; si solo hace falta un total, se suma en la base con una función SQL (como `ai_spend_micros`).
- Migraciones: a desarrollo con `npm run db:push`; a producción solo con `/desplegar` (usa `SUPABASE_PROD_DB_URL`).
- Tareas de Trigger.dev: `npx trigger.dev@latest deploy` desde `/desplegar`.

## Pruebas

| Tipo | Dónde | Qué cubre |
| --- | --- | --- |
| Unidad | `tests/unit/` | Lógica de `domain/`: cotizador, disponibilidad, motor de ofertas, motor de contacto, atribución, métricas |
| Concurrencia | `tests/concurrency/` | Candado contra la doble venta (20 confirmaciones simultáneas, pasa una) |
| RLS | `tests/rls/` | Aislamiento entre hoteles por tabla |
| Punta a punta | `tests/e2e/` | Login, bandeja, cotización, pago simulado, calendario, check-in y check-out, motor de reservas, baja de email, conserje |
| Evals | `tests/evals/` | Calidad del vendedor y del copiloto |

## Escala

Índices por `org_id` y fecha en tablas grandes. `events` se particiona por mes cuando pase los 10 millones de filas. En la fase 2, exportación nocturna a BigQuery para modelos (BigQuery ML) y Looker Studio.
