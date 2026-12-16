# Día 0: cuentas, programas y aprobaciones

Esta guía es para vos, Matías. No hace falta saber programar: son instalaciones y formularios. Calculá entre 4 y 6 horas. Si te trabás en una pantalla, abrí Claude Code y escribí `/arreglar` contando dónde estás: te guía paso a paso.

**Regla de oro de seguridad:** las claves (API keys, tokens, contraseñas) se pegan solo en el archivo `.env.local` o en los paneles web de cada servicio. Nunca en el chat de Claude Code ni en ningún otro archivo.

## A. Programas en tu computadora (30 minutos)

- [ ] **Node.js** versión LTS desde nodejs.org. Instalá con las opciones que vienen marcadas.
- [ ] **Git para Windows** desde git-scm.com. Opciones por defecto. Claude Code lo necesita en Windows.
- [ ] **Claude Code.** Opción simple: la app de escritorio de Claude (claude.com/download), pestaña Code. Opción terminal: abrí PowerShell y pegá `irm https://claude.ai/install.ps1 | iex`. Para estos 19 días conviene un plan Max; revisá el precio vigente en claude.com/pricing.

## B. Cuentas de servicios (1 a 2 horas)

Creá cada cuenta con el mail de Full House. Al lado de cada una, qué dato guardar para el `.env.local` (paso E).

- [ ] **GitHub** (github.com): cuenta y un repositorio **privado** vacío llamado `full-house-os`.
- [ ] **Supabase** (supabase.com): organización "Full House" y un proyecto `fhos-dev` en la región São Paulo (la más cercana). Plan gratis por ahora; el proyecto de producción se crea el día 19. Guardá: Project URL, publishable key (o anon), secret key (o service_role), el Project ID (también llamado project ref) y la contraseña de la base.
- [ ] **Vercel** (vercel.com): entrá con tu cuenta de GitHub. Al salir a producción pasás a Pro (USD 20 por mes; el plan gratis no permite uso comercial).
- [ ] **Trigger.dev** (trigger.dev): proyecto `full-house-os`. Guardá la secret key de desarrollo y el project ref.
- [ ] **Anthropic** (platform.claude.com): creá una API key, cargá USD 20 a 50 de crédito y poné un límite de gasto mensual.
- [ ] **ElevenLabs** (elevenlabs.io): API key.
- [ ] **Sentry** (sentry.io): proyecto Next.js. Guardá el DSN.
- [ ] **Resend** (resend.com): API key. Para mandar mails desde tu dominio hay que agregar registros DNS; Claude Code te guía el día 13.
- [ ] **Channex** (channex.io): pedí acceso al programa de marca blanca (White Label) y una cuenta en el entorno de prueba (staging.channex.io). Guardá la API key de staging. Contales que sos un software para hoteles de Argentina que necesita Booking, Airbnb, Expedia y Despegar. La certificación para producción se pide después del día 8.
- [ ] **Afip SDK** (afipsdk.com): creá la cuenta y guardá el access token. Para pruebas alcanza con el modo homologación; el certificado de cada hotel lo genera su contador más adelante.
- [ ] **Mercado Pago Developers** (mercadopago.com.ar/developers): creá una aplicación "Full House OS" con Checkout Pro. Guardá el access token de prueba y creá dos usuarios de prueba (vendedor y comprador).
- [ ] **Google Cloud** (console.cloud.google.com): proyecto `full-house-os`. Habilitá "Google Ads API" y "Data Manager API", configurá la pantalla de consentimiento OAuth y pedí acceso Explorer desde la página de la Google Ads API del proyecto. Si querés Basic, completá la verificación de marca del proyecto: desde septiembre de 2026 se revisa en minutos.
- [ ] **Google Analytics 4**: en la propiedad de prueba, creá un "secreto de API de Measurement Protocol". Guardá el measurement ID y el secreto.
- [ ] **TikTok for Business**: en el Administrador de eventos creá un pixel de prueba y generá el Access Token de la Events API. En TikTok API for Business, registrate como desarrollador y mandá la solicitud de la app para Marketing API (reportes).
- [ ] **Windsor.ai** (opcional): prueba gratis, por si las aprobaciones de Meta o TikTok se demoran.

## C. Meta: lo más importante del día

Todo se hace desde el portafolio comercial (Business Manager) de Full House y desde developers.facebook.com.

- [ ] **Verificación del negocio.** En la configuración del portafolio, "Centro de seguridad", iniciá la verificación con los datos fiscales con los que facturás y tu dominio. Puede tardar días: por eso va primero.
- [ ] **Crear la app.** En developers.facebook.com, "Crear app", tipo Business, vinculada al portafolio de Full House. Nombre: "Full House OS".
- [ ] **Agregar productos a la app:** WhatsApp, Marketing API, Webhooks e Instagram (API con login de Instagram).
- [ ] **WhatsApp de prueba.** En el producto WhatsApp, Meta te da un número de prueba. Agregá tu celular como destinatario de prueba. Guardá el Phone number ID y el WhatsApp Business Account ID.
- [ ] **Usuario del sistema.** En el portafolio: Usuarios, Usuarios del sistema, crear uno "fhos-server" con rol administrador, asignale la app, tu cuenta publicitaria de prueba y la WABA, y generá un token con los permisos `whatsapp_business_messaging`, `whatsapp_business_management`, `ads_read`, `ads_management` y `business_management`. Guardá el token.
- [ ] **Dataset y token de Conversions API.** En el Administrador de eventos, en tu pixel de prueba, "Configuración", generá el token de acceso de la Conversions API. Guardá el Pixel ID, el token y un código de prueba de eventos.
- [ ] **Alta como proveedor de tecnología (Tech Provider).** En el panel de la app, buscá la sección de WhatsApp para proveedores de tecnología y arrancá el alta. Es lo que después te permite conectar el WhatsApp de cada hotel con un botón.

**Sobre la revisión de permisos (App Review):** Meta pide un video que muestre la app usando cada permiso. Por eso no se manda hoy: Claude Code te avisa y te prepara el guion del video el día 5 (WhatsApp e Instagram) y los días 12 y 18 (Marketing API). Mientras tanto, en modo desarrollo la app ya funciona con tus propios activos: tu número de prueba, tu cuenta publicitaria y las cuentas donde sos administrador.

## D. Material del hotel piloto (La Guarida)

Pedíselo a Milagros o a Verónica. Sin esto el vendedor no puede cotizar.

- [ ] Conformidad de la dueña para usar el sistema con sus datos y su WhatsApp.
- [ ] Unidades, tipos, capacidad y fotos.
- [ ] Tarifario de los próximos 6 meses, estadía mínima, diferencias por medio de pago si las hay.
- [ ] Políticas: edad mínima (una sola), mascotas, cancelación, horarios de check-in y check-out, seña.
- [ ] Preguntas frecuentes y cómo llegar.
- [ ] Alias y titular para transferencias.
- [ ] Acceso a su cuenta de Mercado Pago (o que te pase un access token desde Mercado Pago Developers).
- [ ] Acceso a su cuenta publicitaria de Meta como administrador.
- [ ] Qué sistema usa hoy para el calendario y las OTAs (Pxsol, otro channel manager, iCal o nada) y en qué OTAs está publicado.
- [ ] Reservas futuras ya vendidas (un Excel o una exportación de su sistema actual) para migrarlas.
- [ ] Datos fiscales: CUIT, condición frente al IVA, punto de venta de factura electrónica y el contacto de su contador.
- [ ] Qué datos pide su municipio o provincia en la ficha de registro de pasajeros.
- [ ] Dominio de su web (para el email marketing y el motor de reservas) y quién lo administra.
- [ ] El export de conversaciones de GoHighLevel que ya tenés.

## E. El archivo de claves

1. En la carpeta del proyecto, copiá `.env.example` y renombrá la copia como `.env.local`.
2. Abrilo con el Bloc de notas y pegá cada valor después del `=`, sin espacios ni comillas.
3. Lo que no tengas todavía, dejalo vacío: el sistema usa el modo simulado.
4. Guardá. Ese archivo nunca se sube a GitHub y Claude Code tiene prohibido leerlo.

| Variable | De dónde sale |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DEV_PROJECT_REF` | Supabase, proyecto fhos-dev, "Project Settings" y "API Keys" |
| `SUPABASE_DB_PASSWORD` | La contraseña que elegiste al crear fhos-dev |
| `SUPABASE_ACCESS_TOKEN` | Supabase, tu cuenta (arriba a la derecha), "Access Tokens", generar uno |
| `AGENCY_ADMIN_EMAILS` | Tu mail (y el de Lourdes si querés), separados por coma |
| `ANTHROPIC_API_KEY` | platform.claude.com |
| `ELEVENLABS_API_KEY` | ElevenLabs, perfil, API keys |
| `TRIGGER_SECRET_KEY`, `TRIGGER_PROJECT_REF` | Trigger.dev, proyecto, API keys |
| `META_APP_ID`, `META_APP_SECRET` | developers.facebook.com, tu app, configuración básica |
| `META_SYSTEM_USER_TOKEN`, `META_BUSINESS_ID` | Portafolio comercial, usuario del sistema |
| `WHATSAPP_TEST_PHONE_NUMBER_ID`, `WHATSAPP_TEST_WABA_ID`, `WHATSAPP_TEST_ACCESS_TOKEN` | App, producto WhatsApp, configuración de la API |
| `WHATSAPP_VERIFY_TOKEN` | Inventalo vos: una palabra larga cualquiera |
| `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_CAPI_TEST_EVENT_CODE` | Administrador de eventos |
| `GOOGLE_*` | Google Cloud, credenciales OAuth (Claude Code te ayuda a generar el refresh token el día 11) |
| `GA4_MEASUREMENT_ID`, `GA4_API_SECRET` | GA4, flujo de datos web |
| `TIKTOK_PIXEL_CODE`, `TIKTOK_EVENTS_ACCESS_TOKEN` | TikTok, Administrador de eventos |
| `MP_ACCESS_TOKEN_TEST`, `MP_WEBHOOK_SECRET` | Mercado Pago Developers, tu aplicación |
| `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_WEBHOOK_SECRET` | Resend (ver abajo, "Activar el email real") |
| `CHANNEX_API_KEY` | Channex staging, configuración de la cuenta, API keys (`CHANNEX_BASE_URL` ya viene con la dirección de staging) |
| `AFIPSDK_ACCESS_TOKEN` | Afip SDK, panel de tu cuenta |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN` | Sentry, proyecto, Client Keys y Auth Tokens |

### Activar el email real (día 13)

1. Elegí un subdominio solo para esto, por ejemplo `mail.tudominio.com`. Si algo sale mal, tu correo de todos los días no se afecta.
2. En resend.com, **Domains** → **Add Domain**, escribí el subdominio. Te muestra los registros DNS.
3. En donde compraste el dominio (NIC, DonWeb, GoDaddy, Cloudflare), sección DNS, agregá cada registro copiando nombre y valor tal cual. Si el panel suma solo tu dominio al final del nombre, no lo repitas.
4. Agregá también uno de tipo TXT con nombre `_dmarc` y valor `v=DMARC1; p=none;`, si tu dominio todavía no tiene.
5. Volvé a Resend y tocá **Verify**. Tarda de minutos a horas.
6. En Resend, **Webhooks** → **Add Webhook**: dirección `https://full-house-os.vercel.app/api/webhooks/resend`, con los eventos delivered, opened, bounced, complained y suppressed. Copiá el "Signing secret".
7. Cargá en `.env.local` y en Vercel: `RESEND_FROM` (por ejemplo `Full House <avisos@mail.tudominio.com>`), `RESEND_WEBHOOK_SECRET` y `RESEND_MODE=live`.

Después, el dominio de cada hotel se carga en el panel: **Email** → **Ajustes**. El plan gratis de Resend permite 3 dominios y 100 emails por día entre todos. Al pasar a un plan pago se sube `EMAIL_DAILY_LIMIT`.

## F. Arrancar

1. Descomprimí el kit en `C:\Proyectos\full-house-os` (o donde prefieras).
2. Abrí Claude Code en esa carpeta.
3. La primera vez te va a pedir aprobar los servidores MCP del proyecto: aprobalos.
4. Escribí `/dia-00`. Claude Code revisa todo y te dice qué falta.
