# Bitácora de Full House OS

## Estado actual

- **Día en curso:** 6 casi terminado. Falta que las pruebas del vendedor pasen el umbral de tono y de cero datos inventados (golden 36 de 40; personas y adversarial quedaron a medias porque se acabó el crédito de Claude). Ver Decisiones pendientes.
- **App publicada:** https://full-house-os.vercel.app (cada push a `main` publica solo)
- **Próximo comando:** recargar crédito de Claude y `/siguiente` (cierra el ajuste de tono del día 6 y sigue con el día 7)
- **Modo:** una sesión (19 días) o dos frentes desde el día 10 (15 días). Matías elige al terminar el día 9.
- **Bloqueos:** **sin crédito en la cuenta de Claude (Anthropic)**: el vendedor no contesta, ni en la compu ni en la app publicada, hasta recargar. La app de Meta no está creada (frena WhatsApp real: la bandeja anda con el número simulado; el día 5 el vendedor se prueba igual con el simulador)
- **Última actualización:** 12/12/2026

## Plan de 19 días

- [x] Día 0: cuentas, aprobaciones, proyecto iniciado, conexiones MCP (Vercel pasa al día 1)
- [x] Día 1: fundaciones (app, login, multi-cliente, RLS, diseño, deploy, Sentry)
- [x] Día 2: modelo de datos completo (incluido PMS, email y motor de contacto) y datos de demostración
- [x] Día 3: núcleo de datos (eventos, identidad, ficha 360, script de rastreo)
- [x] Día 4: bandeja unificada, pipeline, WhatsApp Cloud API, chat web (falta conectar el número real cuando exista la app de Meta)
- [x] Día 5: vendedor IA v1 (instrucciones, herramientas, audios, modos, pase a persona)
- [ ] Día 6: pruebas del vendedor, humanización, seguimientos, puntaje de lead, historial La Guarida
- [ ] Día 7: PMS 1 (candado contra la doble venta, tarifas y restricciones, calendario, reservas, cotizador, Mercado Pago, importador)
- [ ] Día 8: PMS 2 (channel manager con Channex, iCal y Pxsol de respaldo, certificación)
- [ ] Día 9: PMS 3 (recepción, check-in online, ficha de pasajeros, cuenta, caja, cierre diario, ARCA, limpieza, mantenimiento)
- [ ] Día 10: motor de reservas web
- [ ] Día 11: circuito cerrado de conversiones (Meta web y WhatsApp, Google, TikTok, GA4)
- [ ] Día 12: centro de pauta (ingesta, atribución, CPQL, ROAS real, lectura de 4 partes, públicos de retargeting)
- [ ] Día 13: email marketing (dominio, plantillas, segmentos, campañas, baja con un clic)
- [ ] Día 14: motor de contacto y viaje del huésped (escalera de canales, topes, silencios, secuencias, relleno de fechas flojas)
- [ ] Día 15: conserje QR, catálogo de ofertas, motor de próxima oferta, tareas
- [ ] Día 16: satisfacción y reputación (pulso, encuestas, aspectos, mapa, reseñas)
- [ ] Día 17: revenue y finanzas, copiloto, informe semanal, personas
- [ ] Día 18: biblioteca de creativos, publicación en Meta, reglas, consola multi-hotel
- [ ] Día 19: blindaje, alta guiada de hoteles, salida a producción del piloto

## Dos frentes en paralelo (opcional, desde el día 10)

Se preparan al terminar el día 9 con `/siguiente` (ver "Preparar los dos frentes" en `.claude/skills/siguiente/SKILL.md`).

| Frente | Carpeta | Rama | Días, en este orden |
| --- | --- | --- | --- |
| A | `full-house-os` | `frente-a` | 10, 13, 14, 16 |
| B | `full-house-os-b` | `frente-b` | 11, 12, 15, 17, 18 |
| Juntos | `full-house-os` | `main` | 19 |

Reglas: cada frente trae `main` al empezar y pasa su trabajo a `main` al terminar cada día con `npm run check` en verde. `trigger:dev` corre solo en el frente A. El frente B usa el puerto 3001.

### Migraciones entre frentes

(Si un frente aplica una migración, la anota acá con fecha y nombre.)

## Aprobaciones externas

| Pedido | Pedido el | Estado | Plan B activo |
| --- | --- | --- | --- |
| Verificación del negocio en Meta | Antes del 7/12/2026 (fecha exacta sin anotar) | En revisión | |
| App de Meta: Marketing API (ads_read, ads_management) | Sin pedir (la app no está creada) | Pendiente | Windsor.ai o cuentas propias |
| Meta Tech Provider + permisos de WhatsApp | Sin pedir (la app no está creada) | Pendiente | Número de prueba de Meta (cuando exista la app) |
| Permiso de mensajes de Instagram | Sin pedir (la app no está creada) | Pendiente | Responder desde la app |
| Google Ads API (Explorer o Basic) | Sin pedir | Pendiente | Modo simulado |
| TikTok Marketing API | Sin pedir | Pendiente | Windsor.ai o CSV |
| Mercado Pago credenciales de producción | Sin pedir | Pendiente | Credenciales de prueba (cargadas el 7/12/2026) |
| Channex: cuenta de staging | Antes del 7/12/2026 | Lista (API key cargada) | |
| Channex: marca blanca (White Label) | Antes del 7/12/2026 | Pendiente | iCal |
| Channex: certificación para producción | | Pendiente (después del día 8) | iCal o Pxsol en el piloto |
| ARCA: certificado del hotel piloto (lo genera su contador) | Afip SDK salteado por ahora | Pendiente | Homologación en modo simulado |
| Dominio de email del hotel piloto verificado en Resend | | Pendiente | Dominio de Full House |

## Agenda (confirmada por Matías el 7/12/2026)

Arranque del día 1: miércoles 9/12/2026, un día de trabajo por día hábil. Días en que Matías está presente de 10 a 12:

| Día | Fecha | Para qué |
| --- | --- | --- |
| 5 | martes 15/12 | Vendedor IA y prueba por WhatsApp |
| 7 | jueves 17/12 | Reservas y pago de prueba con Mercado Pago |
| 8 | viernes 18/12 | Channex |
| 9 | lunes 21/12 | Recepción, caja y ARCA |
| 14 | miércoles 30/12 | Reglas del motor de contacto |
| 19 | viernes 8/1/2027 | Salida a producción |

## Pendientes de Matías antes de ciertos días

- Antes del día 7: crear la cuenta de prueba compradora de Mercado Pago.
- Antes del día 8: tener la cuenta de staging de Channex.
- Opcional antes del día 9: cuenta de Afip SDK. Sin ella, la facturación de ARCA se construye en modo simulado y se conecta cuando un hotel la pida (el certificado lo genera el contador de ese hotel).

## Claves faltantes en .env.local (revisado el 7/12/2026 con `node scripts/check-env.mjs`)

Completas: Supabase dev, Claude, ElevenLabs, Trigger.dev, Mercado Pago de prueba (access token), Channex staging, Resend y Sentry.

Vacías (el sistema usa modo simulado mientras tanto):

- **Para el día 1:** `AGENCY_ADMIN_EMAILS`.
- **Meta (antes del día 4 y 5):** `META_APP_ID`, `META_APP_SECRET`, `META_SYSTEM_USER_TOKEN`, `META_BUSINESS_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TEST_PHONE_NUMBER_ID`, `WHATSAPP_TEST_WABA_ID`, `WHATSAPP_TEST_ACCESS_TOKEN`, `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_CAPI_TEST_EVENT_CODE`. `META_WA_CONFIG_ID` recién cuando salga Tech Provider.
- **Google (antes del día 11):** `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` (se genera el día 11), `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GA4_MEASUREMENT_ID`, `GA4_API_SECRET`.
- **TikTok (antes del día 11):** `TIKTOK_PIXEL_CODE`, `TIKTOK_EVENTS_ACCESS_TOKEN`, `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`.
- **Webhooks (se generan en su día):** `MP_WEBHOOK_SECRET` (día 7), `CHANNEX_WEBHOOK_SECRET` (día 8), `RESEND_WEBHOOK_SECRET` (día 13).
- **Opcionales o más adelante:** `AFIPSDK_ACCESS_TOKEN` (antes del día 9, opcional), `COPILOT_DB_URL` (día 17), `SUPABASE_PROD_DB_URL` (día 19), `WINDSOR_API_KEY`.

## Para probar (Matías)

(Claude Code deja acá los pasos de prueba de cada día.)

### Día 6

Todo en el alojamiento de demostración (elegilo arriba en "Alojamiento").

1. **Leer 5 conversaciones simuladas.** Abrí `tests/evals/reports/2026-12-12-1336-golden.md` y buscá los casos g06, g11 y g12. Después abrí `tests/evals/reports/2026-12-12-0311-audios.md` y buscá au-carnaval y au-aniversario-semana. Marcá cualquier frase que no diría un vendedor tuyo. Tu ojo vale más que la nota del juez automático.
2. **Plata en la mesa.** Menú Ventas > Plata en la mesa. Tienen que verse 4 tarjetas con su etiqueta, los motivos y la lista. Tocá "90 días": los números suben. Tocá "Ver conversación" en una fila: abre la bandeja en esa charla. Probalo también en el celular.
3. **Ficha y puntaje automáticos** (necesita crédito de Claude). Bandeja > simulador de chat web. Escribí "Hola, queremos ir del 20 al 23 de marzo, somos 2 adultos y un nene de 5, es por el cumple". Esperá un minuto. En Pipeline, la oportunidad tiene que tener fechas, personas, puntaje y etapa Calificada. En la ficha del huésped, que viaja con un chico de 5.
4. **Seguimientos que se cancelan al pagar.** En el mismo chat pedí la cotización hasta que el bot mande el link de seña (con el vendedor en Copiloto o Piloto automático). Abrí el link y tocá "Simular pago de la seña": tiene que decir "Seña registrada (pago de prueba)". En la ficha del huésped aparecen "Pagó la seña" y "Se canceló un seguimiento de la cotización".
5. **Baja.** Pedí otra cotización desde otro chat y después escribí "no me escriban más". En la ficha tienen que aparecer la baja y los seguimientos cancelados.
6. **Lo que el bot no supo.** Como huésped preguntá "¿tienen cochera techada?". En Asistente > "Lo que el bot no supo" aparece la pregunta. Escribí la respuesta y tocá "Guardar respuesta". Preguntá lo mismo desde otro chat: ahora responde bien.
7. **Importador.** Asistente > Importar información > Pegar texto. Pegá horarios y servicios del hotel y tocá "Armar borrador". En "Para revisar" aprobá uno, editá otro y descartá un tercero. Lo aprobado aparece en Políticas o en Información del alojamiento. Repetí con la dirección de una web y con un PDF de menos de 3,5 MB.

### Día 5

El vendedor arranca en **modo Sombra**: escribe cada respuesta como borrador y no manda nada sin que alguien la apruebe.

**Antes de probar (una sola vez):** Vercel no tiene la clave de Claude, así que en la app publicada el vendedor todavía no contesta. En vercel.com, proyecto full-house-os, Settings, Environment Variables: agregá `ANTHROPIC_API_KEY` con la misma clave que tenés en `.env.local`, marcando Production y Preview, y tocá Save. Después, en Deployments, en el último tocá los tres puntos y **Redeploy**.

1. Entrá a https://full-house-os.vercel.app, elegí **Complejo Sierras Demo** arriba y tocá **Asistente** en el menú.
2. Revisá **Políticas** e **Información del alojamiento**: es lo único que el vendedor puede contar. Cambiá algo, tocá **Guardar** y fijate que diga "Guardado".
3. En **Cómo trabaja**, cargá tu WhatsApp como encargado y, en **Bonus**, algo como "Tabla de fiambres de bienvenida". Guardá.
4. Andá a **Bandeja**, tocá **Simular mensaje**, poné un nombre y un teléfono cualquiera y subí un audio diciendo: "precio finde del 12 al 14 de febrero, dos adultos y un nene de 6". Tocá **Mandar a la bandeja**.
5. Esperá unos 30 segundos: primero aparece la transcripción y después el borrador con línea punteada, con la cotización y el link de seña. En febrero la estadía mínima es de 4 noches, así que tiene que ofrecerte la fecha más cercana que cumple, ya cotizada.
6. Tocá el link de seña: abre la página de pago de prueba con el resumen. Volvé y tocá **Aprobar**: el borrador pasa a mensaje enviado.
7. Simulá otro mensaje en la misma conversación (mismo nombre y teléfono): "¿sos un bot?". Aprobá la respuesta: tiene que decir que es el asistente virtual y ofrecerte pasar con una persona.
8. Simulá "pasame con alguien": la conversación queda como **Pidió una persona** y el bot deja de responder ahí. **Devolver al bot** lo reactiva.
9. Probá **Editar** en un borrador: cambiá el texto y tocá **Mandar editado**.
10. Debajo de la conversación, en "Vendedor IA en esta conversación", elegí **Piloto automático** y guardá. El próximo mensaje simulado se contesta solo, sin borrador, a los pocos segundos.
11. Pendiente: el video para la revisión de Meta (guion en `docs/APP-REVIEW.md`), cuando exista la app de Meta.

### Día 4

Hasta que exista la app de Meta, WhatsApp e Instagram de la demo andan en modo simulado: el botón **Simular mensaje** hace lo mismo que un WhatsApp real (pasa por el mismo webhook).

1. Entrá a https://full-house-os.vercel.app, elegí **Complejo Sierras Demo** y tocá **Bandeja**. Arriba a la derecha tiene que decir **En vivo** con un punto verde.
2. Tocá **Simular mensaje**. Dejá WhatsApp, poné tu nombre y un teléfono, escribí "Hola! Tienen lugar para 2 adultos del 9 al 12 de enero?", tildá **Vino de un anuncio de Meta** y tocá **Mandar a la bandeja**. Cerrá el panel: la conversación tiene que estar primera, con las marcas **Sin responder** y **Anuncio**, sin recargar.
3. Abrila. Arriba tiene que decir **Entrada gratis por anuncio**. Escribí una respuesta y tocá **Enviar** (o Ctrl+Enter): aparece a la derecha con una tilde y el estado pasa a **Atiende una persona**.
4. Tocá **Devolver al bot** y después **Tomar control**: el estado cambia cada vez.
5. Audio: en **Simular mensaje** grabá con el celular un audio de unos 20 segundos diciendo fechas y cantidad de personas, y subilo en **Audio**. A los pocos segundos tiene que aparecer el reproductor con el texto abajo.
6. Ventana cerrada: abrí una conversación vieja de la demo (de hace varios días). Tiene que decir **Ventana de 24 h cerrada** y el compositor solo deja elegir plantillas, con la vista previa.
7. Probá los filtros: **Sin responder**, **Mías**, **El bot necesita ayuda**, por canal y por etapa.
8. Tocá **Pipeline**. Buscá tu consulta en **Nueva**, arrastrala a **Cotizada** (en el celular usá el selector de la tarjeta) y después pasala a **Perdida**: te tiene que pedir el motivo sí o sí. Abajo mirá los tiempos de respuesta por franja.
9. Chat web: abrí https://full-house-os.vercel.app/demo-web en el celular, tocá **Escribinos** abajo a la derecha y mandá un mensaje. En la bandeja aparece como **Chat web**; respondelo desde ahí y mirá que llegue al celular en unos segundos.


### Día 3

1. En el celular, abrí https://full-house-os.vercel.app/demo-web?utm_source=meta&fbclid=PRUEBA1 (simula que llegaste desde un anuncio de Meta).
2. Completá el formulario con tu nombre y tu número, por ejemplo `0351 15 ...`, y tocá **Pedir cotización**. Tiene que decir "¡Gracias!".
3. En la computadora entrá al panel, elegí **Complejo Sierras Demo** y andá a **Huéspedes**. Buscá tu nombre y tocalo.
4. En la ficha fijate el recuadro **De dónde vino**: tiene que decir Meta con la etiqueta VERIFICADO. En **Datos de contacto** tiene que aparecer el clic en anuncio de Meta `PRUEBA1`. En la línea de tiempo, "Visitó la web" y "Completó un formulario".
5. Volvé a la web de prueba desde otro navegador (o en modo incógnito) y mandá el formulario con tu mismo número escrito distinto, por ejemplo `+54 9 351 ...`. En Huéspedes tiene que seguir habiendo una sola ficha tuya, con dos formularios en la línea de tiempo.
6. Probá los filtros de la lista (Con estadías, Sin reservas, Aceptan email, Vinieron por la web) y abrí la ficha de algún huésped de la demo: pestañas Reservas, Conversaciones y Opiniones.
7. Si querés probar la unión: en tu ficha, abajo, buscá otra ficha y tocá **Unir con esta**. Ojo: desde la pantalla no se deshace.

### Día 2

1. Entrá a https://full-house-os.vercel.app y arriba, en **Alojamiento**, elegí **Complejo Sierras Demo**. Tiene que aparecer la franja amarilla "Estás viendo datos de demostración".
2. Tocá **Huéspedes**: 800 huéspedes ordenados por valor de vida. Buscá un apellido (por ejemplo "González") y fijate que filtre.
3. Tocá **Reservas**: mirá las pestañas Próximas, Alojados, Pasadas y Canceladas. Fijate si los precios, las noches y la mezcla de canales te parecen creíbles.
4. Tocá **Bandeja** y abrí varias conversaciones: ganadas, perdidas por precio, sin lugar, sin respuesta. Fijate que se lean naturales, como escribe la gente de verdad.
5. Hacé lo mismo desde el celular: en la bandeja, al tocar una conversación se abre sola y "Volver" te lleva a la lista.
6. Contame qué te parece irreal para un complejo de cabañas en Córdoba (precios, ocupación, canales, cómo hablan) y lo ajustamos.

### Día 1

1. Desde la compu, entrá a https://full-house-os.vercel.app. Tiene que aparecer la pantalla negra "Entrá con tu email".
2. Poné tu email y tocá **Mandame el link**. Abrí el email (puede llegar en inglés y desde Supabase, y puede caer en spam) y tocá el link. Tenés que entrar al panel y ver "Administrador Full House" abajo a la izquierda.
3. Repetí el paso 2 desde el celular, o pedí el link en la compu y abrilo en el celular: también tiene que entrar.
4. En la barra lateral, tocá **Alojamientos** y después **Nuevo alojamiento**. Creá uno de prueba (por ejemplo "Prueba Matías", Cabañas, Villa Gesell). Tiene que aparecer en la lista con la marca "Elegido" y arriba en el selector.
5. Entrá a **Consola** (abajo de todo): tiene que aparecer como cliente.
6. Tocá **Modo oscuro** abajo a la izquierda (en el celular, dentro del menu ☰). Recargá la página: tiene que seguir oscuro.
7. Tocá **Salir**: te tiene que devolver al login.

### Día 0

1. Escribí `/estado`: tiene que mostrar Supabase, Sentry, Context7 y Playwright conectados (Vercel todavía no).
2. Entrá a github.com/fullhouseturismo-alt/full-house-os y fijate que estén `docs`, `scripts`, `.claude`, `CLAUDE.md` y `PROGRESS.md`, y que **no** esté `.env.local`.

### Conexiones MCP (probadas el 7/12/2026)

| Servidor | Estado | Prueba |
| --- | --- | --- |
| Supabase (fhos-dev) | Conectado | Listar tablas: responde, base vacía (normal, las tablas se crean el día 1 y 2) |
| Sentry | Conectado | Identidad: responde con la cuenta de Full House |
| Context7 | Conectado | Documentación de Next.js |
| Playwright | Conectado | Página en blanco |
| Vercel | **Falla** | El inicio de sesión con `/mcp` da "No se pudo iniciar sesión" después de autorizar (tres intentos). Se resuelve el día 1 conectando Vercel al repositorio de GitHub desde vercel.com |

## Decisiones pendientes

- **Recargar crédito de Claude (urgente):** console.anthropic.com > Plans & Billing > comprar crédito. Sugerencia: 50 dólares y activar la recarga automática para que nunca se corte el vendedor. Gasto real hasta el 12/12: unos USD 20,1. Pruebas automáticas USD 19,8 (vendedor dentro de las pruebas USD 13,5, juez USD 6,2, huésped simulado USD 0,05); vendedor fuera de las pruebas (tus pruebas y las mías en la app) USD 0,30; huéspedes reales USD 0. Desde ahora: juez en Haiku, estimación antes de cada corrida, tope de USD 3 y suite completa solo al cierre del día (una corrida completa sale unos USD 2,50).
- **Seguimientos de 72 h y 7 días:** hoy una cotización vale 48 h, y al vencer se cancelan los seguimientos pendientes, así que solo sale el de 24 h. Dos caminos: (a) cotizaciones válidas 7 días; (b) que los de 72 h y 7 días sigan después del vencimiento, sin link y ofreciendo cotizar de nuevo. Mi sugerencia: (b), porque no compromete precio por una semana.
- **Textos de las plantillas de seguimiento** (van a Meta como marketing cuando exista la app). 24 h: "Hola {{1}}, ¿pudiste ver la cotización de {{2}} del {{3}} al {{4}}? Te dejo el link de la seña por si querés asegurarla: {{5}}. Cualquier duda, respondé este mensaje." 72 h: "Hola {{1}}, te escribo por la estadía del {{2}} al {{3}} en {{4}}. Si te sirve, la seña se paga acá: {{5}}. Y si preferís otra fecha, respondé y te busco la más cercana." 7 días: "Hola {{1}}, último mensaje sobre tu consulta del {{2}} al {{3}} en {{4}}. Si más adelante querés retomarlo, respondé este mensaje y lo armamos de nuevo." ¿Los aprobás tal cual?
- **Umbral de tono de las pruebas:** el juez automático le pone 3,5 de 5 al tono y el umbral es 4,2. Datos, seña, alternativa, política, largo y descuentos ya pasan. Antes de seguir gastando en ajustes, leé las 5 conversaciones de "Para probar · Día 6" y decime si el tono te parece bien o qué cambiarías: con eso calibro al juez o las instrucciones.
- **PDF del importador:** acepta hasta 3,5 MB (límite de Vercel). Para PDFs más grandes hay que subirlos primero al almacenamiento; avisame si los tarifarios pesan más.
- **Pesos del puntaje de lead:** son una hipótesis (fechas concretas, personas, cotización, link, rapidez, objeción de precio). Se ajustan cuando haya señas pagas reales para comparar.

- **Teléfonos:** todo número argentino se guarda como celular de WhatsApp (+549...), porque es por donde escribe el huésped. Un fijo cargado a mano también queda así; no afecta la ficha, pero avisame si algún hotel trabaja mucho por teléfono fijo.
- **Script en la web de cada hotel:** para usarlo en una web real hay que cargar su dominio en el alojamiento (por ahora lo hago yo; en el día 19 queda en el alta guiada). Necesito saber qué hoteles tienen web propia y quién la administra.
- **Unir fichas:** hoy pueden unir dueño, gerente, recepción y ventas. Si preferís que solo el dueño y Full House, se cambia.

- **Contraseña de la base de fhos-dev:** la de `.env.local` no funciona y en la sesión del 11/12 se vio un pedazo. Ya no frena nada (desde el día 2 las migraciones van por la API con el token), pero conviene resetearla por seguridad: Supabase, fhos-dev, Project Settings, Database, Reset database password, y pegar la nueva en `.env.local`.
- **Números de la demo:** el plan decía unas 180 reservas y 400 huéspedes, pero con 14 cabañas eso daba una ocupación del 15%, irreal. Quedaron 429 reservas en 9 meses (ocupación de 25 a 38% en temporada baja, 55% de enero ya vendido) y 800 huéspedes. Tarifas por noche desde $ 72.000 (Arroyo, 2 personas), $ 98.000 (Familiar, 4) y $ 135.000 (Grande, 6) en junio, con 2% de aumento por mes y recargos por temporada. Vacaciones de invierno de Córdoba puestas del 6 al 19 de julio. Si algo no te cierra, se cambia y se recarga en un minuto.
- **Email del link de entrada:** hoy sale en inglés desde Supabase (el plan gratis no deja cambiarlo sin SMTP propio). Para mandarlo en castellano y con la marca: verificar un dominio en Resend (¿el de Full House?) y conectarlo como SMTP de Supabase; después `node --env-file=.env.local scripts/supabase-auth-config.mjs --plantillas`.

- **Conector de Vercel en Claude Code:** sigue sin sesión (el deploy anda igual). Volver a probar `/mcp` cuando haya tiempo; sirve para leer logs de Vercel.

- **Meta (lo más urgente):** crear la app "Full House OS" (sección C de `docs/SETUP-CUENTAS.md`), con el número de prueba de WhatsApp y el usuario del sistema. Con eso te guío para pegar en Meta la dirección del webhook (`https://full-house-os.vercel.app/api/webhooks/whatsapp`) y el token de verificación, suscribir `messages`, y probamos tu WhatsApp de verdad. Ideal antes del martes 15/12 (día 5).
- **Respuestas desde el panel:** quien responde a mano toma el control. El bot vuelve solo después de 12 horas sin mensajes del equipo (lo que dice la especificación), o antes con **Devolver al bot**. Si preferís que no vuelva nunca solo, se cambia.
- **Modo del vendedor en hoteles reales:** arranca en Sombra. Mi sugerencia: una semana en Sombra con La Guarida, revisando borradores, y después Copiloto. ¿Te cierra?
- **Tope de gasto de IA:** la demo tiene ARS 60.000 por mes. Cada respuesta cuesta unos 2 centavos de dólar (unos ARS 30). Para cada hotel hay que definir el tope; ¿lo cobrás aparte o va incluido?
- **Plantilla de aviso al encargado:** cuando exista la app de Meta hay que pedir la aprobación de la plantilla utility "aviso_encargado" (un texto con una variable). La armo yo; vos solo confirmás el texto.
- **Motivos de pérdida:** dejé los seis de la demo (no respondió, caro, sin lugar, otro alojamiento, cambió de planes, otra zona) más "Otro motivo" libre. Si querés otra lista, decime.
- **Chat web en webs reales:** el globito sale con el color de Full House. Se puede poner el color de cada hotel; hace falta saberlo cuando cargue sus webs.
- **Google y TikTok:** pedir el acceso a Google Ads API y a TikTok Marketing API. No urge: se usan desde el día 11.
- **Material de La Guarida** (ya tenés: el export de GoHighLevel y acceso de administrador a su cuenta publicitaria de Meta). Falta pedir a Milagros o Verónica:
  - Conformidad de la dueña para usar el sistema con sus datos y su WhatsApp.
  - Unidades, tipos, capacidad y fotos.
  - Tarifario de los próximos 6 meses, estadía mínima y diferencias por medio de pago.
  - Políticas: edad mínima, mascotas, cancelación, horarios de check-in y check-out, seña.
  - Preguntas frecuentes y cómo llegar.
  - Alias y titular para transferencias.
  - Acceso a su Mercado Pago (o un access token).
  - Qué usa hoy para calendario y OTAs, y en qué OTAs publica.
  - Reservas futuras ya vendidas (Excel o exportación).
  - Datos fiscales: CUIT, condición de IVA, punto de venta y contacto del contador.
  - Qué datos pide el municipio o la provincia en la ficha de pasajeros.
  - Dominio de su web y quién lo administra.
  - Lo más urgente es lo que necesita el vendedor para cotizar (unidades, tarifario y políticas): hace falta para el día 5.

## Historial

(Una línea por sesión: fecha, frente si aplica, qué se hizo, commit.)

- 12/12/2026: día 6 casi cerrado. Historial de La Guarida analizado y anonimizado (docs/LA-GUARIDA-HISTORIAL.md, 40 casos golden privados), pruebas del vendedor en 4 suites con juez y reporte, extracción automática con puntaje de lead, seguimientos 24 h, 72 h y 7 días con motor de contacto provisorio, Plata en la mesa, correcciones, Lo que el bot no supo, revisión semanal e importador. Golden 36 de 40, audios pasa; falta tono y se acabó el crédito de Claude. 596 tests de unidad y RLS y 4 punta a punta nuevos en verde. Commit `2dc4e18`.
- 11/12/2026: día 5 cerrado (con WhatsApp simulado). Vendedor IA con Claude: 12 herramientas, cotizador con disponibilidad real, link de seña simulado, instrucciones con caché, filtro de salida, modos Sombra, Copiloto y Piloto automático, pase a persona con aviso al encargado, aprobación con "1", borradores en la bandeja y pantalla Asistente. Costo medido: unos 2 centavos de dólar por respuesta. 6 de 6 evals con Claude real, 477 tests de unidad y RLS y 38 punta a punta en verde. Commit `9bbd3d6`.

- 11/12/2026: día 4 cerrado (WhatsApp real pendiente de la app de Meta). Adaptador de WhatsApp (real y simulado), webhook con firma y sin duplicados, estados, costo por mensaje, Instagram simulado, transcripción de audios con ElevenLabs, bandeja en vivo con filtros, compositor con plantillas, tomar control y simulador, pipeline con arrastre y motivo de pérdida obligatorio, tiempos de respuesta por franja y chat web. 451 tests de unidad y RLS y 34 punta a punta en verde; las pruebas del día contra Vercel, 16 de 16. Las funciones de Vercel pasaron a San Pablo, al lado de la base: un mensaje entrante bajó de 4,5 a menos de 1 segundo. Commit `d99e776`.

- 11/12/2026: día 3 cerrado. Identidad (teléfonos argentinos a +549, unión por teléfono, email, IDs de clic y código ref), eventos con etiqueta de confianza, /api/track, script t.js (4,7 KB), web de prueba /demo-web, ficha 360 con línea de tiempo, filtros y unión de fichas. 425 tests de unidad y RLS y 24 punta a punta en verde. Commit `cc84741`.

- 11/12/2026: día 2 cerrado. 70 tablas con RLS por área, disponibilidad, secretos en Vault, 13 vistas de métricas, demo Complejo Sierras (9 meses, idempotente) y pantallas de huéspedes, reservas y bandeja. 393 tests de unidad y RLS y 20 punta a punta en verde. Commit `19955c7`.

- 11/12/2026: día 1 cerrado. App en Vercel, login por link, multi-cliente con RLS, panel, alojamientos, consola, Sentry y Trigger.dev probados; 32 tests de unidad y RLS y 18 punta a punta en verde (también contra Vercel). Commit `36588eb`.

- 7/12/2026: día 0 cerrado. Supabase y Sentry conectados y probados; Vercel falla al iniciar sesión y pasa al día 1. Agenda confirmada.
- 7/12/2026: día 0 (primera parte). Programas revisados, `scripts/check-env.mjs`, Project ID en `.mcp.json`, Context7 y Playwright probados, repositorio subido a GitHub, aprobaciones y material de La Guarida anotados. Commit `9a96f85`.
