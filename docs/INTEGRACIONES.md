# Integraciones

Regla de oro: **antes de escribir código de una integración, leé la documentación vigente** (Context7 o la web oficial) y anotá acá la versión de API usada y la fecha. Lo de abajo está verificado al 16/11/2026 donde dice VERIFICADO; el resto es la mejor información disponible y hay que confirmarlo al implementar.

Cada integración vive en `src/integrations/<proveedor>/` con modo real y modo simulado (`<PROVEEDOR>_MODE=live|mock`).

## Mapa de eventos hacia plataformas

| Evento interno | Meta web (Pixel + CAPI) | Meta mensajería (CAPI) | Google Ads | TikTok Events API | GA4 |
| --- | --- | --- | --- | --- | --- |
| `lead_qualified` | `Lead` | `LeadSubmitted` | Acción "FH Lead calificado" | `SubmitForm` | `generate_lead` |
| `quote_sent` | `InitiateCheckout` | `InitiateCheckout` | (no se envía) | `InitiateCheckout` | `begin_checkout` |
| `booking_started` (motor de reservas) | `InitiateCheckout` | (no aplica) | (no se envía) | `InitiateCheckout` | `begin_checkout` |
| `deposit_paid` | `Purchase` | `Purchase` | Acción "FH Seña pagada" | `CompletePayment` | `purchase` |

Decisiones:
- En `deposit_paid` el valor enviado es el **total de la reserva**, no solo la seña, para que los algoritmos aprendan a traer estadías de más valor.
- Los consumos de la estadía (upsell) quedan en el sistema y en GA4 como ítems; no se reenvían a Meta para no duplicar compras.
- Las reservas que entran por OTAs no se envían como conversión: no vienen de la pauta propia y ensuciarían el aprendizaje.
- Toda conversión sale por `outbox` con `dedup_key` = `<plataforma>:<evento>:<id de reserva u oportunidad>`.
- Teléfono y email siempre normalizados y cifrados con SHA-256 antes de salir.

## Meta

### App y permisos

Una sola app de Meta de Full House (tipo Business). Pedidos de revisión el día 0 (ver `docs/SETUP-CUENTAS.md`):

- Marketing API: `ads_read`, `ads_management`, `business_management` y la función **Marketing API Access Tier** (desde el 4/5/2026 así se llama la ex "Ads Management Standard Access"; niveles Limited y Full; Full pide 500 llamadas en 15 días con menos de 15% de error). VERIFICADO.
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
- Plantillas: gestión por API sobre la WABA; categorías marketing y utility.
- Multi-hotel: cada hotel conecta su número con **Embedded Signup** (botón en el panel). Se guarda `waba_id`, `phone_number_id` y el token en Vault; se suscribe la app a la WABA. Confirmar si el alta como Tech Provider permite **Coexistence** (número usado a la vez en la app de WhatsApp Business y en la API) para hoteles que no quieren dejar la app.
- Precios (VERIFICADO en la documentación de Meta): desde el 1/10/2026, 1.000 mensajes de servicio gratis por número por mes y después se cobran a la tarifa de servicio del país. Para Argentina, servicio USD 0,026, utility USD 0,0299 y marketing USD 0,07107 por mensaje (tabla de SleekFlow, PROXY). Desde el 1/10/2026 las plantillas utility se cobran también dentro de la ventana de 24 horas (VERIFICADO). Desde el 21/9/2026, quien llega desde un anuncio de clic a WhatsApp abre una ventana de 7 días con todos los mensajes gratis si el negocio responde dentro de las 24 horas (VERIFICADO). Guardar `pricing_category` y `cost_micros` por mensaje. Los precios viven en `src/integrations/whatsapp/pricing.ts` con fecha de vigencia: el motor de contacto los lee de ahí (`docs/MOTOR-CONTACTO.md`).
- Política (VERIFICADO): desde el 15/1/2026 Meta prohíbe asistentes de IA de propósito general en la API; los bots de atención, reservas y ventas de cada negocio están permitidos.
- Plan B mientras no sale Tech Provider: número de prueba de Meta y número propio de Full House.

### Instagram

Webhook de mensajes y envío por la API de Instagram. Misma bandeja y mismo vendedor. Plan B: responder desde la app de Instagram.

### Conversions API web

`POST /{pixel_id}/events` con `event_name`, `event_time`, `event_id` (igual al del pixel del navegador para deduplicar), `action_source: "website"`, `event_source_url`, `user_data` (`em`, `ph` cifrados, `fbc`, `fbp`, `client_ip_address`, `client_user_agent`, `external_id`) y `custom_data` (`value`, `currency`). Probar con `test_event_code`. Token de sistema del dataset; no requiere revisión de app.

### Conversions API para mensajería

`POST /{dataset_id}/events` con `action_source: "business_messaging"`, `messaging_channel: "whatsapp"` y `user_data` con `whatsapp_business_account_id` y `ctwa_clid`. El dataset se crea asociado a la WABA. Meta no deduplica estos eventos: la deduplicación es nuestra. Solo acepta una lista cerrada de nombres de evento (confirmar la lista vigente; incluye `Purchase`, `LeadSubmitted`, `InitiateCheckout`).

### Marketing API (lectura)

`GET /act_{id}/insights` con `level=ad`, `time_increment=1`, rango de fechas y campos: gasto, impresiones, alcance, frecuencia, CPM, clics salientes, acciones de video para hook rate y hold rate, y la acción de conversación iniciada por mensajes. Confirmar nombres exactos de campos y `action_type` en la documentación vigente. Respetar los encabezados de uso para no exceder límites.

### Marketing API (escritura)

Subir imagen o video, crear creativo y crear anuncio dentro de un conjunto existente, **siempre en `PAUSED`**. Activar solo con aprobación en el panel. Nomenclatura: `FH | <hotel> | <persona> | <ángulo> | <formato> | <AAAAMMDD>`. Reglas de pausa y escala: cambian estado o presupuesto del conjunto, en modo prueba por defecto.

## Google

- **Google Ads API.** Desde el 10/9/2026 el developer token dejó de usarse: el nivel de acceso va atado al proyecto de Google Cloud que genera las credenciales OAuth. Explorer se pide desde la página de la Google Ads API en ese proyecto; Basic pide verificación de marca y se revisa en minutos (VERIFICADO). Autenticación OAuth con la cuenta administradora de Full House y encabezado `login-customer-id`. Usar la API REST si la librería pide token.
  - Lectura: `googleAds:searchStream` con GAQL a nivel campaña y grupo.
  - Conversiones: `uploadClickConversions` con `gclid` (o `gbraid`/`wbraid`), acción, fecha y hora con zona, valor y moneda. Sin gclid: conversiones mejoradas con email y teléfono cifrados.
- **GA4.** Envío por Measurement Protocol (`measurement_id` + `api_secret`, con `client_id` capturado de la cookie `_ga` por el script de rastreo). Lectura opcional por Data API con cuenta de servicio.

## TikTok

- **Events API:** `POST https://business-api.tiktok.com/open_api/v1.3/event/track/` con encabezado `Access-Token` (generado en el Administrador de eventos, sin revisión de app), código de pixel, evento, `event_id`, `ttclid` y datos cifrados. Confirmar versión.
- **Marketing API (reportes):** requiere app aprobada y autorización de cada cuenta publicitaria. Plan B: Windsor.ai o CSV.

## Mercado Pago

- Checkout Pro con el SDK oficial `mercadopago`. La aplicación se creó con la **API de Orders** (la nueva de Mercado Pago, elegida el 6/12/2026). Leé la documentación vigente de "Checkout Pro con Orders" antes de programar. Orden con ítem "Seña <hotel> <fechas>", `external_reference` = id de cotización, URL de notificación, URLs de retorno y vencimiento igual a la validez de la cotización. Si algo que hace falta no existe en Orders, se puede usar la API de Preferences con las mismas credenciales; documentá la decisión.
- Las credenciales de prueba de Checkout Pro empiezan con `APP_USR`: pertenecen a una cuenta de prueba vendedora creada automáticamente con la aplicación (VERIFICADO). Las credenciales de producción de la cuenta dueña de la aplicación no se usan nunca.
- Webhook: validar el encabezado `x-signature` (HMAC SHA-256 con el secreto del webhook sobre el manifiesto con `data.id`, `x-request-id` y `ts`) y después consultar la orden con `GET /v1/orders/{id}` (con Orders el aviso es del tópico Order, no de payments). Nunca confiar en el cuerpo del webhook.
- Credenciales: cada hotel carga su access token (guardado en Vault). OAuth para cuentas vinculadas en la fase 2.
- Para Claude Code: servidor MCP oficial en `.mcp.json` (`https://mcp.mercadopago.com/mcp`, transporte HTTP, sin token en el archivo). Se autoriza con `/mcp` → mercadopago → Authenticate: abre Mercado Pago, se elige Argentina y se aceptan los permisos (OAuth). Plan B de la guía oficial: encabezado `Authorization: Bearer <access token de prueba>`, que no usamos para no dejar el token en un archivo.

### Cómo quedó (día 7, verificado el 12/12/2026)

- **API:** Orders de Checkout Pro, REST v1, sin SDK (fetch directo, inyectable para tests). Se usa Orders y no Preferences porque Orders tiene todo lo que hace falta: `external_reference`, vencimiento (`expiration_time`, duración ISO 8601), URLs de vuelta y link de pago (`checkout_url`).
- **Endpoints:**
  - `POST https://api.mercadopago.com/v1/orders` con `type: online`, `processing_mode: manual`, `total_amount` (texto con dos decimales), un ítem "Seña <hotel> <fechas>", `external_reference` = id de la cotización, `expiration_time` hasta la validez de la cotización, `config.online` con `success_url`, `failure_url`, `pending_url` (todas a `/r/pago/<cotización>?estado=...`) y `auto_return: approved`. Encabezado `X-Idempotency-Key` estable por cotización y monto: reintentar no crea otra orden.
  - `GET https://api.mercadopago.com/v1/orders/{id}` para saber si se pagó. Pagada = orden `processed` con un pago `processed`/`accredited`. El id de ese pago (`PAY...`) es la clave única en `payments.provider_payment_id`.
- **URL de notificación:** en Orders NO se manda por orden; se configura una sola vez en el panel: Tus integraciones → la aplicación → Webhooks → Configurar notificaciones → pestaña **Modo de prueba** → URL `https://full-house-os.vercel.app/api/webhooks/mercadopago` → evento **Order (Mercado Pago)** → Guardar. Ahí se ve la **firma secreta**, que va en `MP_WEBHOOK_SECRET` (Vercel y `.env.local`). Producción: lo mismo en la pestaña de producción con su propia firma.
- **Webhook:** `POST /api/webhooks/mercadopago`. Valida `x-signature` (HMAC SHA-256 en hex sobre `id:<data.id en minúsculas>;request-id:<x-request-id>;ts:<ts>;`, comparación en tiempo constante). Sin secreto: en mock y test acepta con advertencia en el log; en live rechaza con 401 y avisa a Sentry. Guarda en `webhook_events` (id = id de la notificación), responde 200 y encola `process-mercadopago-event` en Trigger.dev (sin Trigger.dev, procesa en el momento). `reprocess-webhooks` retoma los que quedaron sin procesar.
- **Nunca se confía en el cuerpo:** el `data.id` solo sirve para buscar la cotización por `quotes.mp_order_id`; la orden se consulta con el token de ESE alojamiento y su `external_reference` tiene que ser esa cotización. Si no coincide, se ignora.
- **Modos (`MP_MODE`):** `mock` (o vacío) link propio `/r/pago/<cotización>` con botón de pago de prueba que corre el mismo flujo; `test` órdenes reales de prueba con `MP_ACCESS_TOKEN_TEST` (o el token del alojamiento si lo cargó); `live` solo con el token del alojamiento en Vault (`integrations` con `provider = mercadopago` y `secret_id`). Una integración con `external_ids.mode = "mock"` fuerza simulado para ese alojamiento.
- **Moneda:** las órdenes de una cuenta argentina cobran en pesos. Una seña en dólares no genera link: el vendedor ofrece transferencia.
- **Límites y errores:** reintento con espera exponencial ante 429 y 5xx (respeta `Retry-After`), sin reintentar 4xx. Los errores no llevan el token.
- **Variables:** `MP_MODE`, `MP_ACCESS_TOKEN_TEST`, `MP_WEBHOOK_SECRET`, `APP_URL` (base de los links de vuelta y del link del huésped).
- **Prueba real hecha (12/12/2026):** se creó y consultó una orden de prueba con el token de prueba (`ORDTST...`, estado `created`, `checkout_url` de mercadopago.com.ar). No se pagó.

## Pxsol

API pública v2. Se habilita instalando el módulo "Integraciones Generales (API Keys)" dentro de Pxsol: USD 50 por mes por empresa (VERIFICADO). Documentación en developers.pxsol.com. MVP: lectura de reservas y disponibilidad cada 15 minutos.

## iCal

Respaldo para hoteles que todavía no pasaron a Channex.

- Importar: `node-ical`, cada 15 minutos, por unidad o tipo de unidad. Cada evento se vuelve un `inventory_blocks` con su UID.
- Exportar: `/api/ical/<token>.ics` por unidad con `ical-generator`, para que Booking y Airbnb bloqueen lo vendido directo.
- Riesgo: las OTAs refrescan su lado cada varias horas. Por eso la reserva se confirma con doble chequeo, el vendedor sabe si la disponibilidad está verificada y el panel muestra el aviso "sincronización lenta" mientras el hotel esté en este modo.

## Channex (channel manager)

- Qué es: channel manager con API abierta y programa de marca blanca. Conecta Booking.com, Airbnb, Expedia, Google Hotel, Agoda, Hostelworld y más; Despegar se conecta a través de su programa de marca blanca, con mapeo y certificación (VERIFICADO en channex.io).
- Precio de marca blanca: USD 130 por mes más USD 7 por propiedad por mes (VERIFICADO, precio de lista; confirmar al contratar).
- Ambientes: `https://staging.channex.io` para desarrollo, con cuentas de prueba de OTAs; producción solo después de pasar la certificación de Channex.
- Autenticación con clave de API (`CHANNEX_API_KEY`) en encabezado. Leé docs.channex.io antes de escribir código: nombres de recursos, límites y formato del envío de disponibilidad, tarifas y restricciones (ARI).
- Salida: agrupar cambios de pocos segundos en un solo envío por alojamiento; respetar los límites de pedidos por minuto que indique la documentación; sincronización completa de 365 días cada noche.
- Entrada: webhook de reservas nuevas, modificadas y canceladas. Guardar en `webhook_events`, procesar por `reserve_inventory()` y confirmar la recepción a Channex (si no se confirma, Channex la vuelve a mandar). Lectura de respaldo cada pocos minutos.
- Comisiones de OTA: tomar la del canal (si viene) o la configurada por canal en el alojamiento.
- Pagos de OTA: si la OTA cobra al huésped, el pago entra como `ota_collect`; si cobra el hotel, queda como saldo en la cuenta.

## Afip SDK (factura electrónica de ARCA)

- Librería para Node que maneja los servicios web de ARCA (autenticación y factura electrónica), con modo de homologación para pruebas. Precio y límites a confirmar en afipsdk.com antes de contratar (PROXY).
- Cada hotel usa su CUIT, punto de venta habilitado para factura electrónica y certificado digital. El contador del hotel genera el certificado con la guía del panel; se guarda en Vault.
- Comprobantes: factura A, B o C, notas de crédito asociadas, PDF con código QR según especificación de ARCA.
- Comprobantes para turistas extranjeros: preparados y apagados hasta que el contador del hotel valide el tratamiento.
- Variables: `AFIPSDK_ACCESS_TOKEN`, `ARCA_MODE=homologation|production`.

## ElevenLabs

- Transcripción: `POST https://api.elevenlabs.io/v1/speech-to-text` con el archivo y el modelo de `ELEVENLABS_STT_MODEL`. Scribe v2 cuesta USD 0,22 por hora de audio (PROXY, tabla de precios citada por Stork.AI). Confirmar id del modelo.
- Fase 2, llamadas: ElevenLabs Agents a USD 0,08 por minuto, con Claude como modelo y número de Twilio o SIP; el modelo y la telefonía se pagan aparte (PROXY).

## Resend (email transaccional y de marketing)

- Precios (VERIFICADO, precio de lista): transaccional gratis hasta 3.000 emails por mes; marketing gratis hasta 1.000 contactos, USD 40 por mes hasta 5.000 y USD 80 hasta 10.000, con envíos ilimitados.
- Dominio: cada hotel autentica su dominio (o un subdominio, ej. `mail.hotel.com.ar`) con SPF, DKIM y DMARC. El panel muestra los registros DNS exactos y verifica.
- Envíos automáticos (confirmaciones, check-in online, recordatorios) por la API de envío. Campañas por la API de marketing de Resend (contactos, segmentos y envíos masivos; confirmar nombres vigentes en la documentación).
- Eventos por webhook firmado: entregado, abierto, clic, rebote, queja. Guardar en `email_events` y actualizar `suppressions`.
- Baja con un clic: encabezados `List-Unsubscribe` y `List-Unsubscribe-Post: List-Unsubscribe=One-Click` en todo email de marketing (lo exigen Gmail y Yahoo para remitentes masivos).
- Plantillas con React Email.

## Meta: públicos personalizados para retargeting

Marketing API, públicos personalizados por lista de clientes con email y teléfono cifrados (SHA-256). Requiere aceptar los términos de públicos personalizados en cada cuenta publicitaria. Solo se suben huéspedes con consentimiento `retargeting`. Sincronización diaria desde los segmentos que pide el motor de contacto, por `outbox` (`meta_custom_audience`).

## Sentry

SDK oficial. Sentry con `@sentry/nextjs` y en las tareas de Trigger.dev.

## Windsor.ai (opcional)

Puente de lectura de Meta, Google y TikTok mientras salen aprobaciones. Planes de USD 19 a 99 por mes según cantidad de fuentes (PROXY). Adaptador `src/integrations/windsor/` que escribe en `ad_insights_daily` con el mismo formato que los conectores nativos.

## Registro de versiones

| Integración | Versión usada | Verificada el | Notas |
| --- | --- | --- | --- |
| Meta Graph API | v25.0 (`META_GRAPH_VERSION`) | 11/12/2026 | WhatsApp Cloud API: mensajes, marca de leído con indicador de escritura, media, plantillas |
| Google Ads API | | | |
| TikTok Business API | | | |
| Mercado Pago (API de Orders, Checkout Pro) | REST v1 (`/v1/orders`), sin SDK | 12/12/2026 | Webhook tópico Order con `x-signature`; consulta `GET /v1/orders/{id}`; MCP oficial `https://mcp.mercadopago.com/mcp` |
| Pxsol API | | | |
| Channex API | | | |
| Afip SDK | | | |
| Resend | | | |
| ElevenLabs STT | `scribe_v2` (`ELEVENLABS_STT_MODEL`) | 11/12/2026 | `POST /v1/speech-to-text`, multipart con `model_id`, `file` y `language_code` |


## Versiones usadas (día 1, 11/12/2026)

| Pieza | Versión | Notas |
| --- | --- | --- |
| Next.js | 16.5.1 | El "middleware" se llama `proxy` (`src/proxy.ts`). Sin `cacheComponents`: el panel depende de la sesión |
| @supabase/ssr / supabase-js | 0.12 / 2.120 | El link mágico se pide con flujo implicit (`createOtpClient`) para que ande desde otro navegador |
| Supabase CLI | 3.6 | Entra con `SUPABASE_ACCESS_TOKEN`; `db:types` usa `--remote=<ref>` |
| @sentry/nextjs | 11.27 | `withSentryConfig` se importa de `@sentry/nextjs/config`; `dataCollection` reemplaza a `sendDefaultPii` |
| Trigger.dev (SDK y CLI) | 4.9.7 | El binario se llama `trigger`; `trigger dev` pregunta por el MCP la primera vez |
| Zod | 4 | `z.email()` y `z.url()` |
| libphonenumber-js | 1.13 | Día 3. Se importa de `libphonenumber-js/max`. No saca el "15" en algunas características de 4 cifras: hay una regla de respaldo en `normalize.ts` |

## Script de rastreo /t.js (día 3)

- Se pega en la web del hotel: `<script src="https://APP/t.js" data-property="slug" async></script>`. Pesa menos de 5 KB y no tiene dependencias.
- Cookies propias del dominio del hotel por 90 días: `fhos_aid` (visitante anónimo), `fhos_attr` (UTM e IDs de clic, último toque) y `fhos_rc` (código ref). Si llega un `fbclid` arma `fbc` como `fb.1.<milisegundos>.<fbclid>`; el client id de GA sale de `_ga`.
- Suma `ref:XXXX` al texto de todo link a wa.me o api.whatsapp.com y manda `whatsapp_click`. Expone `window.FHOS.track()` e `identify()`.
- `/api/track` acepta solo los eventos web permitidos, hasta 16 KB, con límite de 120 pedidos por minuto por IP. El límite vive en memoria de cada instancia de Vercel: frena abusos simples, no es global.

## Bandeja: WhatsApp, Instagram, chat web y audios (día 4)

- **Webhook de WhatsApp:** `https://full-house-os.vercel.app/api/webhooks/whatsapp`. Token de verificación: `WHATSAPP_VERIFY_TOKEN`. Firma con `META_APP_SECRET`. Campo a suscribir: `messages`. Responde en menos de 1 segundo: guarda el evento crudo en `webhook_events` (único por proveedor e id) y procesa después de responder con `after()` de Next. La tarea `reprocess-webhooks` (cada 5 minutos) reintenta los eventos sin procesar.
- **Instagram:** `/api/webhooks/instagram`, mismo esquema. En modo simulado hasta que salga el permiso de mensajes.
- **Modo simulado por integración:** `external_ids.mode = "mock"` en la fila de `integrations` (o `WHATSAPP_MODE=mock`). No llama a Meta: los envíos devuelven ids `wamid.simulado...`. La demo Complejo Sierras queda así, con el botón **Simular mensaje** en la bandeja.
- **Token de cada número:** de Supabase Vault. El número de prueba de Meta usa `WHATSAPP_TEST_ACCESS_TOKEN` cuando su `phone_number_id` coincide con `WHATSAPP_TEST_PHONE_NUMBER_ID`.
- **Respuestas desde el panel:** se envían en el momento (no por `outbox`) porque la persona espera ver el resultado. Si el canal falla, el mensaje queda guardado con estado "falló" y el motivo. Con la ventana de 24 horas cerrada solo se ofrecen plantillas aprobadas; si Meta igual responde 131047 (ventana cerrada), se avisa sin guardar el mensaje.
- **Costo por mensaje:** `pricing_category` y `cost_micros` (millonésimas de dólar) en cada mensaje saliente, con la tabla de `src/integrations/whatsapp/pricing.ts`: entrada gratis por anuncio (7 días), 1.000 de servicio gratis por mes y número, después servicio, utility o marketing.
- **Audios:** se bajan a Storage (`media/{org}/whatsapp/...`, privado, lectura con link firmado de 1 hora) y la tarea `transcribe-audio` los pasa por ElevenLabs. En Vercel con la clave de desarrollo de Trigger.dev, o con `TRANSCRIBE_INLINE=1`, se transcribe en el momento.
- **Chat web:** el script `/t.js` con `data-chat="1"` carga `/chat.js` (globito con estilos aislados). `POST /api/webchat` manda el mensaje y `GET /api/webchat` trae las respuestas cada 4 segundos mientras está abierto. El hilo es el visitante anónimo. Mismos dominios permitidos que `/api/track`; 20 mensajes por minuto por IP.
