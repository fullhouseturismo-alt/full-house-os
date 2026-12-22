# Integraciones

Regla de oro: **antes de escribir código de una integración, leé la documentación vigente** (Context7 o la web oficial) y anotá acá la versión de API usada y la fecha. Lo de abajo está verificado al 16/11/2026 donde dice VERIFICADO; el resto es la mejor información disponible y hay que confirmarlo al implementar.

Cada integración vive en `src/integrations/<proveedor>/` con modo real y modo simulado (`<PROVEEDOR>_MODE=live|mock`).

## Mapa de eventos hacia plataformas

| Evento interno                        | Meta web (Pixel + CAPI) | Meta mensajería (CAPI) | Google Ads                  | TikTok Events API  | GA4              |
| ------------------------------------- | ----------------------- | ---------------------- | --------------------------- | ------------------ | ---------------- |
| `lead_qualified`                      | `Lead`                  | `LeadSubmitted`        | Acción "FH Lead calificado" | `SubmitForm`       | `generate_lead`  |
| `quote_sent`                          | `InitiateCheckout`      | `InitiateCheckout`     | (no se envía)               | `InitiateCheckout` | `begin_checkout` |
| `booking_started` (motor de reservas) | `InitiateCheckout`      | (no aplica)            | (no se envía)               | `InitiateCheckout` | `begin_checkout` |
| `deposit_paid`                        | `Purchase`              | `Purchase`             | Acción "FH Seña pagada"     | `Purchase`         | `purchase`       |

Decisiones:

- En `deposit_paid` el valor enviado es el **total de la reserva**, no solo la seña, para que los algoritmos aprendan a traer estadías de más valor.
- Los consumos de la estadía (upsell) quedan en el sistema y en GA4 como ítems; no se reenvían a Meta para no duplicar compras.
- Las reservas que entran por OTAs no se envían como conversión: no vienen de la pauta propia y ensuciarían el aprendizaje.
- Toda conversión sale por `outbox` con `dedup_key` = `<plataforma>:<evento>:<id de reserva u oportunidad>`.
- Teléfono y email siempre normalizados y cifrados con SHA-256 antes de salir. En `outbox` no hay datos personales: se leen y se cifran recién al enviar. Si la persona pidió la baja, no viajan su email ni su teléfono.
- El píxel del navegador y el servidor mandan el mismo `event_id` (`deposit:<cotización>`, `booking_started:<cotización>`) y las plataformas cuentan uno solo. En GA4 las conversiones salen solo del servidor: el navegador manda la visita y nada más.
- La demo y los pagos simulados también se encolan, marcados como prueba: no llegan a la cuenta de ningún hotel. Solo si están `META_PIXEL_ID`, `META_CAPI_TOKEN` y `META_CAPI_TEST_EVENT_CODE`, el evento web sale al píxel de prueba de Full House.
- Sin cuenta conectada o sin datos para reconocer a la persona, la conversión queda `skipped` con el motivo. Se puede reenviar desde la pantalla Conversiones.
- Modos: `META_CAPI_MODE`, `GOOGLE_ADS_MODE`, `TIKTOK_EVENTS_MODE` y `GA4_MODE` (`mock` si no dicen `live`). Las cuentas de cada hotel se cargan en Integraciones; las claves van a Vault.
- La web propia del hotel conserva su píxel: `/t.js` solo rastrea el origen y las conversiones ocurren en `/r/[slug]`.

## Meta

### App y permisos

Una sola app de Meta de Full House (tipo Business). Pedidos de revisión el día 0 (ver `docs/SETUP-CUENTAS.md`):

- Marketing API: `ads_read`, `ads_management`, `business_management` y la función **Marketing API Access Tier** (desde el 4/5/2026 así se llama la ex "Ads Management Standard Access"; niveles Limited y Full; Full pide 500 llamadas en 15 días con menos de 15% de error). VERIFICADO.
  - Lectura (`src/integrations/meta/ads.ts`, campos controlados el 16/12/2026 contra el SDK oficial v27.0): `me/adaccounts`, `campaigns`, `adsets`, `ads` e `insights` por día y por período. Las vistas de 3 segundos vienen en `actions` como `video_view`.
  - Se mira el uso en `x-fb-ads-insights-throttle` y `x-business-use-case-usage`: arriba de 75% se espera entre pedidos. Los errores de límite se reintentan a las 7.30.
  - **Falta confirmar con la primera cuenta real:** los nombres exactos de las acciones de conversación iniciada (`onsite_conversion.messaging_conversation_started_7d`) y de compra (`omni_purchase`), y que el gasto de ayer coincida con el Administrador de anuncios.
  - Públicos (`meta/audiences.ts`): se reemplazan enteros con `usersreplace`, hasta 10.000 filas por pedido, con email y teléfono en SHA-256. La cuenta tiene que aceptar una vez los términos de públicos personalizados.
  - Todo esto sale a internet solo con `META_ADS_MODE=live` y `META_SYSTEM_USER_TOKEN`.
- WhatsApp: alta como Tech Provider, `whatsapp_business_messaging`, `whatsapp_business_management` y el permiso de eventos para Conversions API de mensajería.
- Instagram: permiso de mensajes de Instagram (API de Instagram con login de Instagram).
- Verificación del negocio en el portafolio comercial de Full House. Full House no es una sociedad: se verifica como persona física con CUIT, con el nombre legal de Matías exactamente como figura en su constancia de ARCA. El portfolio puede seguir llamándose "Full House".

### Cómo accede el sistema a los activos de cada hotel

Hoy Matías trabaja sumándose con su Facebook personal como administrador del portfolio de cada cliente. El sistema **no** usa ese perfil:

- Cada hotel agrega al portfolio de Full House como **socio** de su cuenta publicitaria, su dataset (pixel) y su página. Si Matías es administrador del portfolio del hotel, lo hace él mismo.
- El sistema usa un **usuario del sistema** del portfolio de Full House con token propio (guardado en Vault). Así no depende del perfil personal de Matías, los tokens no vencen cada 60 días y el hotel puede quitar el acceso cuando quiera.
- Durante el desarrollo, mientras la app está en modo desarrollo y nivel Limited, alcanza con las cuentas donde Matías es administrador; antes del piloto se pasa al esquema de socio.

Versión de Graph API en `META_GRAPH_VERSION` (confirmar la vigente).

### WhatsApp Cloud API

- Webhook: `GET` de verificación (`hub.mode`, `hub.verify_token`, `hub.challenge`) y `POST` con firma `X-Hub-Signature-256` (HMAC SHA-256 del cuerpo crudo con el app secret). Suscribir campos `messages` y estado de plantillas.
- Enviar: `POST /{phone-number-id}/messages` (texto, plantilla, interactivo, imagen).
- Audios e imágenes recibidos: `GET /{media-id}` devuelve una URL temporal; se descarga con el token y se guarda en Supabase Storage.
- Indicador de escritura: se envía junto con la marca de leído del mensaje entrante (confirmar formato vigente).
- Anuncios de clic a WhatsApp: el primer mensaje trae `referral` con `source_id` (id del anuncio), `source_type`, `headline` y `ctwa_clid`.
- Plantillas: gestión por API sobre la WABA; categorías marketing y utility. Desde el día 14 se crean con `POST /{waba-id}/message_templates` (name, language, category UTILITY o MARKETING, componente BODY con `example.body_text`), Graph v25.0, revisado con Context7 el 20/12/2026. El estado lo trae `syncTemplateStatus` y el webhook `message_template_status_update` (pendiente de conectar con la app). Sin app, `src/integrations/whatsapp-templates.ts` deja el envío simulado. Nota: el reloj de la base va unos 3 segundos adelantado respecto de la compu de desarrollo; las tareas que comparan contra `now()` de la base usan el mayor de los dos.
- Multi-hotel: cada hotel conecta su número con **Embedded Signup** (botón en el panel). Se guarda `waba_id`, `phone_number_id` y el token en Vault; se suscribe la app a la WABA. Confirmar si el alta como Tech Provider permite **Coexistence** (número usado a la vez en la app de WhatsApp Business y en la API) para hoteles que no quieren dejar la app.
- Precios (VERIFICADO en la documentación de Meta): desde el 1/10/2026, 1.000 mensajes de servicio gratis por número por mes y después se cobran a la tarifa de servicio del país. Para Argentina, servicio USD 0,026, utility USD 0,0299 y marketing USD 0,07107 por mensaje (tabla de SleekFlow, PROXY). Desde el 1/10/2026 las plantillas utility se cobran también dentro de la ventana de 24 horas (VERIFICADO). Desde el 21/9/2026, quien llega desde un anuncio de clic a WhatsApp abre una ventana de 7 días con todos los mensajes gratis si el negocio responde dentro de las 24 horas (VERIFICADO). Guardar `pricing_category` y `cost_micros` por mensaje. Los precios viven en `src/integrations/whatsapp/pricing.ts` con fecha de vigencia: el motor de contacto los lee de ahí (`docs/MOTOR-CONTACTO.md`).
- Política (VERIFICADO): desde el 15/1/2026 Meta prohíbe asistentes de IA de propósito general en la API; los bots de atención, reservas y ventas de cada negocio están permitidos.
- Plan B mientras no sale Tech Provider: número de prueba de Meta y número propio de Full House.

### Instagram

Webhook de mensajes y envío por la API de Instagram. Misma bandeja y mismo vendedor. Plan B: responder desde la app de Instagram.

### Conversions API web

`POST /{pixel_id}/events` con `event_name`, `event_time`, `event_id` (igual al del pixel del navegador para deduplicar), `action_source: "website"`, `event_source_url`, `user_data` (`em`, `ph` cifrados, `fbc`, `fbp`, `client_ip_address`, `client_user_agent`, `external_id`) y `custom_data` (`value`, `currency`). Probar con `test_event_code`. Token de sistema del dataset; no requiere revisión de app.

Verificado el 16/12/2026 (Graph API v25.0, vigente hasta el 29/7/2028; la última es v27.0): deduplica por `event_name` + `event_id` dentro de 48 horas, acepta eventos de hasta 7 días y en `website` exige `event_source_url` y `client_user_agent`. Los eventos con código de prueba también entran al Administrador de eventos: no usar el píxel de un hotel para probar. Una conversación que no vino de un anuncio sale con `action_source: "chat"`.

### Conversions API para mensajería

`POST /{dataset_id}/events` con `action_source: "business_messaging"`, `messaging_channel: "whatsapp"` y `user_data` con `whatsapp_business_account_id` y `ctwa_clid`. El dataset se crea asociado a la WABA. Meta no deduplica estos eventos: la deduplicación es nuestra. Solo acepta una lista cerrada de nombres de evento (confirmar la lista vigente; incluye `Purchase`, `LeadSubmitted`, `InitiateCheckout`).

### Marketing API (lectura)

`GET /act_{id}/insights` con `level=ad`, `time_increment=1`, rango de fechas y campos: gasto, impresiones, alcance, frecuencia, CPM, clics salientes, acciones de video para hook rate y hold rate, y la acción de conversación iniciada por mensajes. Confirmar nombres exactos de campos y `action_type` en la documentación vigente. Respetar los encabezados de uso para no exceder límites.

### Marketing API (escritura)

Subir imagen o video, crear creativo y crear anuncio dentro de un conjunto existente, **siempre en `PAUSED`**. Activar solo con aprobación en el panel. Nomenclatura: `FH | <hotel> | <persona> | <ángulo> | <formato> | <AAAAMMDD>`. Reglas de pausa y escala: cambian estado o presupuesto del conjunto, en modo prueba por defecto.

Cómo quedó (día 18, 22/12/2026, simulado: falta la app de Meta):

- `src/integrations/meta/publish.ts` sube la foto (`/adimages`) o el video (`/advideos`), crea el creativo (`/adcreatives`) con botón de WhatsApp y mensaje ya escrito, y crea el anuncio (`/ads`) con `status: PAUSED`. **Sin probar contra una cuenta real.**
- Un video tarda en procesarse en Meta: queda en `processing` y la tarea `continue-ad-uploads` lo termina. Si algo falla, el motivo se ve en Creativos → Para aprobar.
- El mensaje de WhatsApp lleva `(ref:CÓDIGO)`. Con ese código, `adReferral` sabe de qué anuncio vino la consulta aunque Meta no mande su marca de clic; en la Bandeja no se muestra.
- Solo un administrador de Full House activa un anuncio (`approvePublication`). La base no acepta uno activo sin quién lo aprobó y cuándo.
- Un alojamiento de demostración, o `META_ADS_MODE` distinto de `live`, nunca llama a Meta: el anuncio queda guardado con el cartel "Simulado".

## Google

- **Google Ads API.** Desde el 10/9/2026 el developer token dejó de usarse: el nivel de acceso va atado al proyecto de Google Cloud que genera las credenciales OAuth. Explorer se pide desde la página de la Google Ads API en ese proyecto; Basic pide verificación de marca y se revisa en minutos (VERIFICADO). Autenticación OAuth con la cuenta administradora de Full House y encabezado `login-customer-id`. Usar la API REST si la librería pide token.
  - Lectura: `googleAds:searchStream` (v26) con GAQL a nivel campaña y grupo (`src/integrations/google-ads/reports.ts`, controlado el 16/12/2026; sin probar con una cuenta real). No informa alcance, así que no hay frecuencia. Sale solo con `GOOGLE_ADS_MODE=live`.
  - Conversiones: **Data Manager API**, `POST https://datamanager.googleapis.com/v1/events:ingest` (verificado el 16/12/2026). Desde el 15/6/2026 las integraciones nuevas no pueden usar `uploadClickConversions`. Lleva `gclid` (o `gbraid`/`wbraid`), email y teléfono cifrados, valor y moneda, y `transactionId` para no duplicar. Hay que habilitarla en el proyecto de Google Cloud junto con la Google Ads API.
  - Conexión: botón "Conectar con Google" en Integraciones (solo Full House), con los permisos `datamanager` y `adwords`. Dirección de vuelta para cargar en Google Cloud: `https://full-house-os.vercel.app/api/integrations/google/callback`. El permiso queda en Vault.
  - En cada cuenta hay que crear dos acciones de conversión de importación por clics, "FH Lead calificado" y "FH Seña pagada", y cargar sus ID en Integraciones.
- **GA4.** Envío por Measurement Protocol (`measurement_id` + `api_secret`, con `client_id` capturado de la cookie `_ga` por el script de rastreo). La API responde bien aunque el evento esté mal, por eso antes se valida contra `/debug/mp/collect`. Acepta eventos de hasta 72 horas (verificado el 16/12/2026). Lectura opcional por Data API con cuenta de servicio.

## TikTok

- **Events API:** `POST https://business-api.tiktok.com/open_api/v1.3/event/track/` con encabezado `Access-Token` (generado en el Administrador de eventos, sin revisión de app), código de pixel, evento, `event_id`, `ttclid` y datos cifrados. El evento de compra es `Purchase` y deduplica por `event` + `event_id` en 48 horas (verificado el 16/12/2026 en el centro de ayuda). **Falta confirmar el formato exacto del cuerpo con la primera cuenta real:** la documentación técnica de TikTok no se pudo leer.
- **Marketing API (reportes):** requiere app aprobada y autorización de cada cuenta publicitaria. Plan B: Windsor.ai o CSV. **Sin conector todavía:** no hay app aprobada y la documentación técnica de TikTok y de Windsor.ai no se pudo leer el 16/12/2026.

## Mercado Pago

- Checkout Pro con el SDK oficial `mercadopago`. La aplicación se creó con la **API de Orders** (la nueva de Mercado Pago, elegida el 6/12/2026). Leé la documentación vigente de "Checkout Pro con Orders" antes de programar. Orden con ítem "Seña <hotel> <fechas>", `external_reference` = id de cotización, URL de notificación, URLs de retorno y vencimiento igual a la validez de la cotización. Si algo que hace falta no existe en Orders, se puede usar la API de Preferences con las mismas credenciales; documentá la decisión.
- Las credenciales de prueba de Checkout Pro empiezan con `APP_USR`: pertenecen a una cuenta de prueba vendedora creada automáticamente con la aplicación (VERIFICADO). Las credenciales de producción de la cuenta dueña de la aplicación no se usan nunca.
- Webhook: validar el encabezado `x-signature` (HMAC SHA-256 con el secreto del webhook sobre el manifiesto con `data.id`, `x-request-id` y `ts`) y después consultar la orden con `GET /v1/orders/{id}` (con Orders el aviso es del tópico Order, no de payments). Nunca confiar en el cuerpo del webhook.
- Credenciales: cada hotel carga su access token (guardado en Vault). OAuth para cuentas vinculadas en la fase 2.
- Para Claude Code: servidor MCP oficial en `.mcp.json` (`https://mcp.mercadopago.com/mcp`, transporte HTTP, sin token en el archivo). Se autoriza con `/mcp` → mercadopago → Authenticate: abre Mercado Pago, se elige Argentina y se aceptan los permisos (OAuth). Plan B de la guía oficial: encabezado `Authorization: Bearer <access token de prueba>`, que no usamos para no dejar el token en un archivo.

### Cómo quedó (día 7, verificado el 12/12/2026)

- **API:** Orders de Checkout Pro, REST v1, sin SDK (fetch directo, inyectable para tests). Se usa Orders y no Preferences porque Orders tiene todo lo que hace falta: `external_reference`, vencimiento (`expiration_time`, duración ISO 8601), URLs de vuelta y link de pago (`checkout_url`).
- **Endpoints:**
  - `POST https://api.mercadopago.com/v1/orders` con `type: online`, `processing_mode: manual`, `total_amount` (texto con dos decimales), un ítem "Seña <hotel> <fechas>", `external_reference` = id de la cotización, `expiration_time` hasta la validez de la cotización (en la web de reservas, los 15 minutos que se guarda la fecha, al segundo), `config.online` con `success_url`, `failure_url`, `pending_url` (todas a `/r/pago/<cotización>?estado=...`) y `auto_return: approved`. Encabezado `X-Idempotency-Key` estable por cotización y monto: reintentar no crea otra orden.
  - `GET https://api.mercadopago.com/v1/orders/{id}` para saber si se pagó. Pagada = orden `processed` con un pago `processed`/`accredited`. El id de ese pago (`PAY...`) es la clave única en `payments.provider_payment_id`.
- **URL de notificación:** en Orders NO se manda por orden; se configura una sola vez en el panel: Tus integraciones → la aplicación → Webhooks → Configurar notificaciones → pestaña **Modo de prueba** → URL `https://full-house-os.vercel.app/api/webhooks/mercadopago` → evento **Order (Mercado Pago)** → Guardar. Ahí se ve la **firma secreta**, que va en `MP_WEBHOOK_SECRET` (Vercel y `.env.local`). Producción: lo mismo en la pestaña de producción con su propia firma.
- **Webhook:** `POST /api/webhooks/mercadopago`. Valida `x-signature` (HMAC SHA-256 en hex sobre `id:<data.id en minúsculas>;request-id:<x-request-id>;ts:<ts>;`, comparación en tiempo constante). Sin secreto: en mock y test acepta con advertencia en el log; en live rechaza con 401 y avisa a Sentry. Guarda en `webhook_events` (id = id de la notificación), responde 200 y encola `process-mercadopago-event` en Trigger.dev (sin Trigger.dev, procesa en el momento). `reprocess-webhooks` retoma los que quedaron sin procesar.
- **Vencimiento corto (verificado el 15/12/2026 con órdenes de prueba):** la API acepta `PT15M` y `PT14M58S`. Una orden de 1 minuto pasó a `canceled` / `expired` unos 3 minutos y medio después de vencer: puede entrar un pago apenas tarde y lo resuelve el segundo chequeo. Cada vez que se vuelve a guardar la fecha se crea otra orden; las anteriores quedan en `quotes.mp_past_order_ids` para reconocer un pago por un link viejo.
- **Nunca se confía en el cuerpo:** el `data.id` solo sirve para buscar la cotización por `quotes.mp_order_id`; la orden se consulta con el token de ESE alojamiento y su `external_reference` tiene que ser esa cotización. Si no coincide, se ignora.
- **Modos (`MP_MODE`):** `mock` (o vacío) link propio `/r/pago/<cotización>` con botón de pago de prueba que corre el mismo flujo; `test` órdenes reales de prueba con `MP_ACCESS_TOKEN_TEST` (o el token del alojamiento si lo cargó); `live` solo con el token del alojamiento en Vault (`integrations` con `provider = mercadopago` y `secret_id`). Una integración con `external_ids.mode = "mock"` fuerza simulado para ese alojamiento.
- **Moneda:** las órdenes de una cuenta argentina cobran en pesos. Una seña en dólares no genera link: el vendedor ofrece transferencia.
- **Límites y errores:** reintento con espera exponencial ante 429 y 5xx (respeta `Retry-After`), sin reintentar 4xx. Los errores no llevan el token.
- **Variables:** `MP_MODE`, `MP_ACCESS_TOKEN_TEST`, `MP_WEBHOOK_SECRET`, `APP_URL` (base de los links de vuelta y del link del huésped).
- **Prueba real hecha (12/12/2026):** se creó y consultó una orden de prueba con el token de prueba (`ORDTST...`, estado `created`, `checkout_url` de mercadopago.com.ar). No se pagó.

## Pxsol

Plan B para hoteles en transición que todavía usan Pxsol. **Hoy funciona solo en modo simulado** (`PXSOL_MODE=mock`): falta la API real.

- Qué se sabe (VERIFICADO en developers.pxsol.com, 14/12/2026): API pública v2 con contenido, reservas, disponibilidad, tarifas, comprobantes, reportes y conversaciones. Se habilita instalando en Pxsol el módulo de integraciones con API keys (USD 50 por mes por empresa). La clave se crea en "Mis API Keys", queda atada a un usuario de Pxsol y se muestra una sola vez. Autenticación: `Authorization: Bearer <clave>`. Hay webhooks de reserva creada, modificada y cancelada.
- Qué falta: la referencia de endpoints (ruta, parámetros y campos de la reserva) no se puede leer sin cuenta. Por eso `src/integrations/pxsol/client.ts` no inventa rutas: en `PXSOL_MODE=live` falla con un error claro. Para pasar a real hace falta un hotel piloto con el módulo instalado y su clave cargada en Vault (`integrations` con `provider = pxsol`).
- Interfaz propia (`src/integrations/pxsol/types.ts`, validada con zod): `listReservations({ from, to })` devuelve reservas con `id`, `roomTypeId`, `checkIn`, `checkOut`, `status`, `rooms` y `channel`. Cuando haya API real, el cliente traduce la respuesta a esta forma y nada más cambia.
- Lectura (`src/trigger/pxsol-pull.ts`, cada 15 minutos): solo alojamientos con `source_of_truth = pxsol` y conexión `channel_connections` de Pxsol. Lee 365 días, cada reserva activa (confirmada, pendiente o alojada) se vuelve un bloqueo `inventory_blocks` con `source = pxsol`, el tipo de unidad mapeado en `channel_mappings` (`local_kind = unit_type`, `external_id` = tipo de Pxsol) y `external_uid` = id de la reserva. Alta, cambio y baja igual que iCal; choque con una venta propia: alerta, nunca se borra nada. Actualiza `last_pull_at` (lo usa `availability()` para marcar la disponibilidad como verificada) y anota tipos sin mapear en `last_error`.
- Simulado: tres reservas por tipo (una cancelada), estables por hotel. Sin mapeo cargado usa los tipos propios como si fueran de Pxsol, para poder probar.

## iCal

Respaldo para hoteles que todavía no pasaron a Channex (`source_of_truth = ical_only`, aunque también corre con `internal`). Los alojamientos en Channex se saltean: ahí las OTAs entran por Channex y un iCal viejo daría choques falsos.

- Sin librería: `node-ical` trae rrule y manejo de zonas que no usamos, y `ical-generator` es más de lo que hace falta para eventos de día completo. El lector propio (`src/integrations/ical/parser.ts`) entiende CRLF, LF o CR, líneas plegadas, parámetros entre comillas, `TZID`, horas en UTC y flotantes, `DURATION`, eventos sin `DTEND` (un día) o sin `UID` (se arma uno estable). Descarta cancelados, repetitivos (`RRULE`, las OTAs no los usan), fechas inválidas, eventos terminados, más de 400 noches o a más de 2 años. Una zona desconocida (por ejemplo nombres de Windows) se toma como fecha escrita. Las horas se pasan a la fecha del alojamiento.
- **Importar** (`src/trigger/ical-import.ts`, cada 15 minutos, una corrida a la vez): por cada calendario de importación de una unidad (`ical_feeds` con `direction = import`). La descarga solo acepta http, https o webcal en puertos comunes, sin usuario ni clave, revisa que cada salto (también las redirecciones) no vaya a una dirección interna, corta a los 15 segundos y a los 5 MB. Cada evento se vuelve un bloqueo `source = ical` con `feed_id` y `external_uid`; el motivo dice solo "Calendario externo (sitio)", nunca el texto del evento (puede traer nombres). Alta, cambio de fechas y baja de lo que ya no está; avisa a los canales (`enqueueAriPush`). Si el calendario no baja o no es iCal, no se toca nada guardado: queda el error en `ical_feeds.last_error`, en `channel_connections` (proveedor `ical`) y en Sentry.
- **Choque:** si un evento ocupa noches ya vendidas acá (misma unidad, o el tipo queda con menos de cero lugares), el bloqueo se guarda igual (refleja una venta hecha afuera) y NO se borra ninguna reserva: tarea urgente, `overbooking_alerts`, evento `overbooking_alert` y aviso al encargado por WhatsApp. Una sola alerta por choque (la tarea lleva `source_ref`).
- **Exportar:** `GET /api/ical/<token>.ics` (también sin `.ics`), público, `text/calendar`, caché de 60 segundos, hasta 120 pedidos por minuto por IP. Por unidad: reservas activas y bloqueos, con "Reservado" o "No disponible" y nada más (sin nombres ni datos de contacto). Si el tipo tiene una sola unidad, también suma reservas sin unidad y bloqueos del tipo. Ventana: 30 días atrás y 2 años adelante. El token del link general de la unidad (fila `direction = export`) se crea y se rota desde el panel. Si se usa el token de un calendario de importación, se dejan afuera los bloqueos que vinieron de ese mismo calendario.
- Índices únicos (migración `20261216100000`): un evento por calendario y UID, y una reserva de Pxsol por alojamiento, para que dos corridas a la vez no dupliquen.
- Modo: `ICAL_MODE=live` (por omisión, son direcciones públicas sin credenciales) o `mock` (calendario simulado sin salir a internet).
- Riesgo: las OTAs leen nuestro calendario cada varias horas. La reserva se confirma con doble chequeo, el vendedor sabe si la disponibilidad está verificada (`availability()` mira que todos los calendarios se hayan leído en los últimos 30 minutos) y el panel muestra el aviso de `channelRiskNotice()` (`src/domain/channels/risk.ts`).

## Channex (channel manager)

- Qué es: channel manager con API abierta y programa de marca blanca. Conecta Booking.com, Airbnb, Expedia, Google Hotel, Agoda, Hostelworld y más; Despegar se conecta a través de su programa de marca blanca, con mapeo y certificación (VERIFICADO en channex.io).
- Precio de marca blanca: USD 130 por mes más USD 7 por propiedad por mes (VERIFICADO, precio de lista; confirmar al contratar).
- Ambientes: `https://staging.channex.io` para desarrollo, con cuentas de prueba de OTAs; producción solo después de pasar la certificación de Channex.
- Autenticación con clave de API (`CHANNEX_API_KEY`) en el encabezado `user-api-key`. Marca blanca usa una sola clave para toda la cuenta de Full House: cada hotel es una propiedad dentro de esa cuenta, así que no hay token por hotel en Vault.
- Salida: agrupar cambios de pocos segundos en un solo envío por alojamiento; respetar los límites de pedidos por minuto que indique la documentación; sincronización completa cada noche (500 días, lo que pide la prueba 1 de certificación; Channex permite una completa cada 24 horas como máximo).
- Entrada: webhook de reservas nuevas, modificadas y canceladas. Guardar en `webhook_events`, procesar por `reserve_inventory()` y confirmar la recepción a Channex (si no se confirma, Channex la vuelve a mandar). Lectura de respaldo cada pocos minutos.
- Comisiones de OTA: tomar la del canal (si viene) o la configurada por canal en el alojamiento (`properties.settings.ota_commission_pct.<canal>`, en %).
- Pagos de OTA: si la OTA cobra al huésped, el pago entra como `ota_collect`; si cobra el hotel, queda como saldo en la cuenta. Todavía no se carga el pago de la OTA: la reserva entra con `paid_cents = 0`.

### Channex: implementación (día 8, API v1 verificada el 14/12/2026)

Código: `src/integrations/channex/` (cliente, tipos con zod, firma, simulado, webhook, avisos), `src/domain/channels/channex-*.ts` (armado del ARI, envío, aprovisionamiento, reservas), `src/trigger/push-ari.ts`, `src/trigger/channex-bookings.ts`, `src/app/api/webhooks/channex/route.ts`, acciones en `src/app/(panel)/canales/actions.ts`. Prueba real: `npx dotenv -e .env.local -- tsx scripts/channex-staging.mts [--reserva]`.

Modos (`CHANNEX_MODE`): `mock` (servidor en memoria, no sale nada), `test` (solo staging) y `live` (producción, exige `CHANNEX_CERTIFIED=true`).

Endpoints que usamos (base `https://staging.channex.io/api/v1` o `https://app.channex.io/api/v1`):

| Para qué                | Endpoint                                                                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Propiedades             | `GET /properties`, `GET /properties/{id}`, `POST /properties` (`{property: {title, currency, timezone, property_type}}`)                                                      |
| Tipos de habitación     | `GET /room_types?filter[property_id]=`, `POST /room_types`, `PUT /room_types/{id}` (cantidad de unidades)                                                                     |
| Planes de tarifa        | `GET /rate_plans?filter[property_id]=`, `POST /rate_plans` (por persona, una opción por cantidad de adultos)                                                                  |
| Disponibilidad          | `POST /availability` (`values` con `room_type_id`, `date` o `date_from`/`date_to`, `availability`), `GET /availability` para leer                                             |
| Tarifas y restricciones | `POST /restrictions` (`rate` o `rates` por ocupación, `min_stay_arrival`, `max_stay`, `closed_to_arrival`, `closed_to_departure`, `stop_sell`), `GET /restrictions` para leer |
| Reservas                | `GET /booking_revisions/{id}`, `GET /booking_revisions/feed`, `POST /booking_revisions/{id}/ack`                                                                              |
| Webhook                 | `GET /webhooks`, `POST /webhooks` (evento `booking`, `send_data`, encabezado propio con el secreto)                                                                           |
| Solo staging            | `POST /applications/install` (`booking_crs`) y `POST /bookings` (reserva de prueba por Booking CRS)                                                                           |

Límites: `POST /availability` y `POST /restrictions` aceptan 10 pedidos por minuto por propiedad cada uno; si se pasa, 429 con `Retry-After` y no aplica nada. Además hay límites por clave y por cuenta que llegan en los encabezados `RateLimit` y `RateLimit-Policy` (por ejemplo 300 por minuto por clave). El despachador cuenta los pedidos del último minuto en `ari_sync_log` y no pasa de 8 por endpoint; el cliente reintenta 429 y 5xx con espera exponencial y respeta `Retry-After`. Los cambios se aplican en segundo plano (la respuesta trae el id de tarea) y un cambio rechazado vuelve como advertencia con 200: queda como `partial` en `ari_sync_log` y en `last_error`.

Solo cambios (certificación, prueba 13): cada pedido del outbox dice qué cambió (`scope`: `availability` para reservas, bloqueos, iCal y Pxsol; `rates` para el editor de tarifas y la copia de temporada; `all` para pedidos viejos), en qué tipos, planes (`rate_plan_ids`) y fechas (`dates` si hay días de la semana elegidos). El despachador junta los pedidos de un alojamiento sin mezclarlos y manda solo esas celdas: un cambio de tarifa es un único `POST /restrictions`, un bloqueo es un único `POST /availability`. Espera `CHANNEX_ARI_QUIET_SECONDS` (10) sin cambios para juntar varios cambios seguidos del editor, como mucho `CHANNEX_ARI_MAX_WAIT_SECONDS` (60). La sincronización completa sale una vez por noche. Las tarifas, restricciones y disponibilidad se leen por páginas de 1000 filas: Supabase no devuelve más de 1000 por pedido aunque se pida `.limit()` mayor, y sin paginar el envío completo mandaba "cerrado y sin precio" en la mitad de los días.

Certificación (14/12/2026): pruebas 1 a 11 hechas en staging, task IDs y respuestas en `docs/CHANNEX-CERTIFICACION.md`. Scripts: `scripts/channex-cert-setup.mts` (arma la propiedad de test con 500 días de tarifas y 50 reservas; volver a correrlo resetea tarifas y restricciones) y `scripts/channex-cert-reserva.mts crear | cambiar <id> | cancelar <id>` (hace de OTA con Booking CRS). Ojo con Trigger.dev en local: `trigger dev` toma las variables de los archivos `.env*` y esas pisan las de la terminal, y entre `.env.local` y `.env.development.local` gana `.env.local`. Para que las tareas usen staging hay que poner `CHANNEX_MODE=test` en `.env.local`; al arrancar, `push-ari` muestra `[channex] modo: ...` (solo el modo, nunca la clave).

Qué mandamos: disponibilidad = `availability()` sin canal menos el colchón para venta directa; tarifa por plan nuestro y tipo (en Channex cada plan cuelga de un tipo); precio para n adultos = base + adicional por adulto desde el tercero; sin precio cargado, la fecha va cerrada. Restricciones generales (sin canal); gana la más restrictiva. No tienen equivalente en Channex y no se mandan: restricciones por canal, anticipación mínima y máxima, precio por chico.

Webhook: `https://full-house-os.vercel.app/api/webhooks/channex`, evento `booking`. Autenticidad con `CHANNEX_WEBHOOK_SECRET` de dos formas: firma HMAC de Channex (`x-hmac-timestamp` y `x-hmac-signature-256` = hex de HMAC-SHA256 sobre `"<timestamp>.<cuerpo crudo>"`, hasta 5 minutos de diferencia) o el encabezado propio `x-fhos-webhook-secret` que se configura en el webhook. En live sin secreto se rechaza. El aviso trae solo ids: la revisión se pide a la API. Channex reintenta los avisos que responden 5xx hasta 11 veces en 24 horas; una revisión sin ack se sigue ofreciendo 30 minutos y después llega un mail de aviso.

Despegar: Channex lo conecta por su programa de marca blanca. Para un hotel real: (1) el hotel le pide a su ejecutivo de Despegar habilitar la conexión con un channel manager y elige Channex; (2) desde el panel de Channex de la propiedad se agrega el canal Despegar con el código de hotel que da Despegar; (3) se mapean tipos y planes de Despegar con los de Channex; (4) Despegar activa la conexión del lado de su extranet. Hasta que Despegar confirme, las cuotas siguen cargadas a mano en su extranet.

## Afip SDK (factura electrónica de ARCA)

- Librería para Node que maneja los servicios web de ARCA (autenticación y factura electrónica), con modo de homologación para pruebas. Precio y límites a confirmar en afipsdk.com antes de contratar (PROXY).
- Cada hotel usa su CUIT, punto de venta habilitado para factura electrónica y certificado digital. El contador del hotel genera el certificado con la guía del panel; se guarda en Vault.
- Comprobantes: factura A, B o C, notas de crédito asociadas, PDF con código QR según especificación de ARCA.
- Comprobantes para turistas extranjeros: preparados y apagados hasta que el contador del hotel valide el tratamiento.
- Variables: `AFIPSDK_ACCESS_TOKEN`, `ARCA_MODE=homologation|production`.

- **Implementado** (día 9): `@afipsdk/afip.js` 1.3.0 en `src/integrations/afipsdk/`. Métodos usados: `getLastVoucher`, `createVoucher`, `getVoucherInfo`. El PDF lo arma el sistema con `pdf-lib` y `qrcode`. Emitir de verdad necesita las tres cosas: `AFIPSDK_ACCESS_TOKEN`, `ARCA_MODE=production` y el alojamiento en "Facturar de verdad" con su certificado. No se probó todavía contra ARCA: falta la cuenta de Afip SDK.

## ElevenLabs

- Transcripción: `POST https://api.elevenlabs.io/v1/speech-to-text` con el archivo y el modelo de `ELEVENLABS_STT_MODEL`. Scribe v2 cuesta USD 0,22 por hora de audio (PROXY, tabla de precios citada por Stork.AI). Confirmar id del modelo.
- Fase 2, llamadas: ElevenLabs Agents a USD 0,08 por minuto, con Claude como modelo y número de Twilio o SIP; el modelo y la telefonía se pagan aparte (PROXY).

## Resend (email transaccional y de marketing)

- Precios (VERIFICADO el 16/12/2026, precio de lista). Por la API de envío, que es la que usamos: gratis 3.000 por mes con tope de 100 por día y 3 dominios; USD 20 por mes 50.000 y 10 dominios; USD 35 por 100.000; desde USD 90 el plan Scale. El producto de campañas de Resend (Broadcasts) cobra por contacto: gratis 1.000, USD 40 hasta 5.000, USD 80 hasta 10.000. No lo usamos.
- Dominio: cada hotel autentica su dominio (o un subdominio, ej. `mail.hotel.com.ar`) con SPF, DKIM y DMARC. El panel muestra los registros DNS exactos y verifica.
- Envíos automáticos (confirmaciones, check-in online, recordatorios) por la API de envío. Las campañas salen por la misma API, de a una persona: así cada envío pasa por el motor de contacto, y la lista de huéspedes no se copia a Resend. Resend lo permite para marketing con permiso previo, baja visible y encabezados de baja.
- Eventos por webhook firmado: entregado, abierto, clic, rebote, queja. Guardar en `email_events` y actualizar `suppressions`.
- Baja con un clic: encabezados `List-Unsubscribe` y `List-Unsubscribe-Post: List-Unsubscribe=One-Click` en todo email de marketing (lo exigen Gmail y Yahoo para remitentes masivos).
- Plantillas con React Email.
- **Implementado** (día 9): envío por la API REST en `src/integrations/resend/`, usado por el reporte del cierre diario. Necesita `RESEND_MODE=live`, `RESEND_API_KEY` y `RESEND_FROM` con dominio verificado; si falta algo, queda simulado y el reporte se ve igual en el panel.
- **Día 10:** confirmación, seña sin lugar y recordatorio de la reserva web (`src/integrations/web-booking-emails.ts`), en el idioma del huésped. Simulados hasta tener dominio: el texto del recordatorio se lee en Reservas web.
- **Día 13, campañas** (API REST vigente al 16/12/2026, React Email 6, paquete `react-email`):
  - Dominios (`resend/domains.ts`): `POST /domains`, `GET /domains/{id}` y `POST /domains/{id}/verify` (asincrónico). DMARC no lo maneja Resend: lo agregamos a la lista y lo controlamos por DNS, en el subdominio y en el dominio principal. El hotel no puede escribir en `email_domains`: todos comparten la cuenta de Resend y uno podría mandar con el dominio de otro.
  - Envío: hasta 10 pedidos por segundo por cuenta, con `Idempotency-Key` por envío. Una falla pasajera se reintenta hasta 3 veces, cada 10 minutos.
  - Ritmo: un dominio nuevo arranca con 50 por día y duplica cada día de envío. `EMAIL_DAILY_LIMIT` es el tope de la cuenta entre todos los hoteles (100 en el plan gratis): se sube al cambiar de plan.
  - Webhook en `/api/webhooks/resend`, firmado con Svix (`RESEND_WEBHOOK_SECRET`). Eventos: `email.delivered`, `email.opened`, `email.bounced`, `email.complained` y `email.suppressed`. Los clics los registra nuestro link, no Resend.
  - Salud: Resend pide menos de 4% de rebotes y 0,08% de quejas. La campaña se pausa sola antes de poner en riesgo el dominio.
  - Fotos: se sirven en JPG desde `/api/email/foto` (Outlook no muestra WebP), achicadas con `sharp`.
  - El alojamiento de demostración siempre simula, aunque Resend esté activado.

## Meta: públicos personalizados para retargeting

Marketing API, públicos personalizados por lista de clientes con email y teléfono cifrados (SHA-256). Requiere aceptar los términos de públicos personalizados en cada cuenta publicitaria. Solo se suben huéspedes con consentimiento `retargeting`. Sincronización diaria desde los segmentos que pide el motor de contacto, por `outbox` (`meta_custom_audience`).

## Sentry

SDK oficial. Sentry con `@sentry/nextjs` y en las tareas de Trigger.dev.

## Windsor.ai (opcional, sin construir)

Puente de lectura de Meta, Google y TikTok mientras salen aprobaciones. Planes de USD 19 a 99 por mes según cantidad de fuentes (PROXY). Adaptador `src/integrations/windsor/` que escribe en `ad_insights_daily` con el mismo formato que los conectores nativos.

## Registro de versiones

| Integración                                | Versión usada                                               | Verificada el | Notas                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meta Graph API                             | v25.0 (`META_GRAPH_VERSION`)                                | 11/12/2026    | WhatsApp Cloud API: mensajes, marca de leído con indicador de escritura, media, plantillas                                                                                   |
| Meta Marketing API | la misma `META_GRAPH_VERSION` | 16/12/2026 | Lectura y públicos. Campos controlados contra el SDK v27.0; sin probar con una cuenta real |
| Google Ads API | v26 (REST, `searchStream`) | 16/12/2026 | Lectura de campañas y grupos. Sin probar con una cuenta real |
| TikTok Business API                        |                                                             |               |                                                                                                                                                                              |
| Mercado Pago (API de Orders, Checkout Pro) | REST v1 (`/v1/orders`), sin SDK                             | 12/12/2026    | Webhook tópico Order con `x-signature`; consulta `GET /v1/orders/{id}`; MCP oficial `https://mcp.mercadopago.com/mcp`                                                        |
| Pxsol API                                  | v2 (solo autenticación confirmada: `Authorization: Bearer`) | 14/12/2026    | Referencia de endpoints no pública sin cuenta: adaptador en modo simulado con interfaz propia                                                                                |
| iCalendar (RFC 5545)                       | Lector y generador propios, sin librería                    | 14/12/2026    | Import cada 15 min; export `/api/ical/<token>.ics`                                                                                                                           |
| Channex API                                | v1 (`/api/v1`, encabezado `user-api-key`)                   | 14/12/2026    | Staging probado en real (propiedad, tipos, planes, ARI de 30 días leído de vuelta, reserva de prueba por Booking CRS con ack). Webhook con firma HMAC `x-hmac-signature-256` |
| Afip SDK                                   |                                                             |               |                                                                                                                                                                              |
| Resend                                     |                                                             |               |                                                                                                                                                                              |
| ElevenLabs STT                             | `scribe_v2` (`ELEVENLABS_STT_MODEL`)                        | 11/12/2026    | `POST /v1/speech-to-text`, multipart con `model_id`, `file` y `language_code`                                                                                                |

## Versiones usadas (día 1, 11/12/2026)

| Pieza                       | Versión      | Notas                                                                                                                                             |
| --------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js                     | 16.5.1       | El "middleware" se llama `proxy` (`src/proxy.ts`). Sin `cacheComponents`: el panel depende de la sesión                                           |
| @supabase/ssr / supabase-js | 0.12 / 2.120 | El link mágico se pide con flujo implicit (`createOtpClient`) para que ande desde otro navegador                                                  |
| Supabase CLI                | 3.6          | Entra con `SUPABASE_ACCESS_TOKEN`; `db:types` usa `--remote=<ref>`                                                                                |
| @sentry/nextjs              | 11.27        | `withSentryConfig` se importa de `@sentry/nextjs/config`; `dataCollection` reemplaza a `sendDefaultPii`                                           |
| Trigger.dev (SDK y CLI)     | 4.9.7        | El binario se llama `trigger`; `trigger dev` pregunta por el MCP la primera vez                                                                   |
| Zod                         | 4            | `z.email()` y `z.url()`                                                                                                                           |
| libphonenumber-js           | 1.13         | Día 3. Se importa de `libphonenumber-js/max`. No saca el "15" en algunas características de 4 cifras: hay una regla de respaldo en `normalize.ts` |

## Script de rastreo /t.js (día 3)

- Se pega en la web del hotel: `<script src="https://APP/t.js" data-property="slug" async></script>`. Pesa unos 6 KB y no tiene dependencias.
- Cookies propias del dominio del hotel por 90 días: `fhos_aid` (visitante anónimo), `fhos_attr` (UTM e IDs de clic, último toque) y `fhos_rc` (código ref). Si llega un `fbclid` arma `fbc` como `fb.1.<milisegundos>.<fbclid>`; el client id de GA sale de `_ga`.
- Suma `ref:XXXX` al texto de todo link a wa.me o api.whatsapp.com y manda `whatsapp_click`. Expone `window.FHOS.track()` e `identify()`.
- `/api/track` acepta solo los eventos web permitidos, hasta 16 KB, con límite de 120 pedidos por minuto por IP. El límite vive en memoria de cada instancia de Vercel: frena abusos simples, no es global.

### Web de reservas (día 10)

- `/r/[slug]` carga `t.js` y manda `booking_engine_view`. Desde la web del hotel, `t.js` y `reservas.js` pasan el visitante (`fhos_aid`), los UTM y los IDs de clic, así la reserva conserva el anuncio.
- `booking_started` y la seña usan el mismo `event_id` en el píxel y en el servidor: `booking_started:<cotización>` (`InitiateCheckout`) y `deposit:<cotización>` (`Purchase`). El envío a Meta queda en `outbox` (`meta_capi_web`) y lo despacha el circuito del día 11. La demo no encola nada.
- El píxel se carga solo si el hotel puso su ID.

## Bandeja: WhatsApp, Instagram, chat web y audios (día 4)

- **Webhook de WhatsApp:** `https://full-house-os.vercel.app/api/webhooks/whatsapp`. Token de verificación: `WHATSAPP_VERIFY_TOKEN`. Firma con `META_APP_SECRET`. Campo a suscribir: `messages`. Responde en menos de 1 segundo: guarda el evento crudo en `webhook_events` (único por proveedor e id) y procesa después de responder con `after()` de Next. La tarea `reprocess-webhooks` (cada 5 minutos) reintenta los eventos sin procesar.
- **Instagram:** `/api/webhooks/instagram`, mismo esquema. En modo simulado hasta que salga el permiso de mensajes.
- **Modo simulado por integración:** `external_ids.mode = "mock"` en la fila de `integrations` (o `WHATSAPP_MODE=mock`). No llama a Meta: los envíos devuelven ids `wamid.simulado...`. La demo Complejo Sierras queda así, con el botón **Simular mensaje** en la bandeja.
- **Token de cada número:** de Supabase Vault. El número de prueba de Meta usa `WHATSAPP_TEST_ACCESS_TOKEN` cuando su `phone_number_id` coincide con `WHATSAPP_TEST_PHONE_NUMBER_ID`.
- **Respuestas desde el panel:** se envían en el momento (no por `outbox`) porque la persona espera ver el resultado. Si el canal falla, el mensaje queda guardado con estado "falló" y el motivo. Con la ventana de 24 horas cerrada solo se ofrecen plantillas aprobadas; si Meta igual responde 131047 (ventana cerrada), se avisa sin guardar el mensaje.
- **Costo por mensaje:** `pricing_category` y `cost_micros` (millonésimas de dólar) en cada mensaje saliente, con la tabla de `src/integrations/whatsapp/pricing.ts`: entrada gratis por anuncio (7 días), 1.000 de servicio gratis por mes y número, después servicio, utility o marketing.
- **Audios:** se bajan a Storage (`media/{org}/whatsapp/...`, privado, lectura con link firmado de 1 hora) y la tarea `transcribe-audio` los pasa por ElevenLabs. En Vercel con la clave de desarrollo de Trigger.dev, o con `TRANSCRIBE_INLINE=1`, se transcribe en el momento.
- **Chat web:** el script `/t.js` con `data-chat="1"` carga `/chat.js` (globito con estilos aislados). `POST /api/webchat` manda el mensaje y `GET /api/webchat` trae las respuestas cada 4 segundos mientras está abierto. El hilo es el visitante anónimo. Mismos dominios permitidos que `/api/track`; 20 mensajes por minuto por IP.
