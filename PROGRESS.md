# Bitácora de Full House OS

## Estado actual

- **Vendedor IA, igualar a Booking con límite (25/12/2026):** hecho y publicado (instrucciones 2026-12-25.8). Pide captura, compara fechas, unidad, personas y precio, e iguala hasta el límite que da la cuenta de comisiones; si no, pasa a una persona. Con IA: 6 de 11 en la primera corrida y 4 de las 5 al repetir (USD 0,93 en total). La que queda, B-05, iguala y cuenta seña y cancelación completa; el corrector pedía además nombrar que la de Booking es no reembolsable. Las pantallas se recorrieron publicadas en celular y compu; falta recorrer con IA la charla con captura (`tests/e2e/recorrido-booking.spec.ts`, unos USD 0,25). Saldo de Claude: unos USD 15,2.
- **Vendedor IA, chats reales (25/12/2026):** hecho y publicado (instrucciones 2026-12-25.6). Siempre de vos y sin la opción de usted, reglas R-01 a R-14, "Datos del hotel para vender" y "Precio según el medio de pago" en Asistente, confirmación de la seña más completa y 40 casos nuevos. Con IA: 34 de 42 en la primera corrida; corregidas y repetidas las 8 que faltaban, pasan todas. Tabla y cinco charlas en `docs/VENDEDOR-RESULTADOS.md`. Saldo de Claude: unos USD 16,1.
- **Vendedor IA, corrección de las 65 fallas (25/12/2026):** hecho y publicado. Tabla y cinco charlas en `docs/VENDEDOR-RESULTADOS.md`. Última corrida completa 54 de 57; las 3 que faltaban, corregidas y 10 de 10 en la siguiente. Después se encontró y corrigió que decía "no hay lugar" cuando faltaba la tarifa (la demo tiene precios hasta el 12/3/2027). Suites viejas corridas el 25/12 (USD 2,80): golden 38 de 40 y pasa los umbrales; personas 14 de 18, adversarial 8 de 9 y audios 6 de 8, casi todo por tono (mezcla de vos y usted). Corregido en la versión 2026-12-25.4 de las instrucciones, **guardado sin publicar**: repetidos los 9 casos (USD 0,49), pasaron 7. Quedan g24 y p-corporativo-sin-lugar, solo por tono; el trato de usted falló dos veces con instrucciones. Matías elige: detectar el trato por código y repetir esos 2 (unos USD 0,10), o publicar así. Los seguimientos automáticos salen con `npm run trigger:dev` abierto.
- **Día en curso:** 19, bloque A (blindaje) terminado. Falta el **bloque B, salida a producción**, que depende de Matías: planes pagos de Supabase y Vercel, dominio, datos de La Guarida y OK de la dueña, credenciales reales de Mercado Pago y decisión sobre su WhatsApp. Después, `/desplegar` (solo lo pide Matías). Hecho en el A: permisos por alojamiento en la base y más rápidos, sin hallazgos críticos ni altos abiertos en nuestro código; copia y borrado de datos del huésped; Puesta en marcha con lista de pasos, carga de unidades y Equipo; botón "Pasar a sombra ahora"; `docs/RUNBOOK.md` y `docs/REVISION-NICO.md`. **Para correr las pruebas de pantalla con poca memoria:** `npm run build` y después las pruebas, las dos cosas con `E2E_BUILT=1` (menos `lecturas*.spec.ts`).
- **Del día 18:** terminado, con la publicación en Meta **simulada** hasta que exista la app. Creativos tiene la biblioteca con lo que rindió cada pieza, briefs y textos con Claude, y anuncios que suben en pausa y se activan solo con la aprobación de Full House. Pauta suma reglas (nacen en modo prueba: anotan y no tocan nada). Consola muestra una tarjeta por alojamiento, primero los que más te necesitan. La revisión de reglas cada hora corre con `npm run trigger:dev` abierto; si no, está el botón **Revisar ahora**. Falta, y depende de la app de Meta: publicar un anuncio de verdad y grabar el video de `docs/APP-REVIEW.md`. Del día 17: Inicio es el panel del dueño (cinco números en pesos, sin siglas) y Revenue y finanzas tiene los números de gerencia, costos y comisiones por portal, y sugerencias de tarifa que solo suben y se aprueban a mano. Copiloto que contesta preguntas sobre el alojamiento elegido y solo lee; informe semanal en dos versiones (envío por email y WhatsApp **simulado**); tipos de huésped; avisos; y comparación de alojamientos en Consola. Lo automático (números a las 6, avisos cada hora, informe del lunes 8.30, tipos de huésped el día 1) corre con `npm run trigger:dev` abierto; si no, hay botones. Del día 16: Pulso del segundo día por WhatsApp (simulado) y en el conserje, con aviso y tarea si es de 3 o menos; encuesta de salida; lectura por tema con Claude Haiku de encuestas, mensajes, reseñas y notas; pedido de reseña en Google solo a quien puso 9 o 10 (se puede cambiar por hotel); mapa de satisfacción y lo más valorado. La encuesta y los mensajes se leen al llegar; la vuelta automática cada 15 minutos corre con `npm run trigger:dev` abierto, y si no, está el botón **Leer lo nuevo ahora**. Del día 15: terminado. Conserje del huésped por QR (pide el apellido la primera vez), pedidos que son tareas con aviso si vencen, chat con recepción que entra a la Bandeja, catálogo de ofertas, motor que elige una por vez y aprende, y pedidos a la cuenta o con Mercado Pago (simulado). El aviso de tarea vencida corre con `npm run trigger:dev` abierto. Del día 14: terminado, con WhatsApp y email **simulados**. El motor de contacto decide cada mensaje de venta: canal más barato que sirve, valor esperado, topes, horario, silencios y presión de contacto. Cada reserva confirmada recorre su viaje (confirmación, check-in online, oferta antes de llegar, cómo llegar, bienvenida, antes de irse) y se ve en la ficha del huésped; hay modo acelerado para probarlo en minutos. Plantillas de WhatsApp listas para mandar a Meta (simulado). Fechas flojas: propone la campaña para aprobar con un toque. Las tareas de fondo (viajes cada minuto, fechas flojas a las 7) corren solo con `npm run trigger:dev` abierto; con la pantalla Viajes abierta y el modo acelerado prendido, avanzan igual. Del día 13: con el envío de emails **simulado** hasta tener un dominio. Email tiene campañas, segmentos, plantillas, borrador con Claude, resultados con etiqueta, baja con un clic, preferencias del huésped y formulario de alta para la web. Los huéspedes de la demo nunca reciben un email real, aunque se active el envío. Falta, y depende del dominio de Full House: verificarlo en Resend y ver que la prueba llegue a la bandeja principal de Gmail. Del día 12: terminado, con la lectura de Meta, Google y TikTok **simulada** (la demo trae 4 meses de Meta). Pauta muestra costo por seña, ROAS real, costo por consulta calificada, tasa de calificada a seña y la lectura de 4 partes. Falta comparar el gasto con un Administrador de anuncios real, que pide la app de Meta, y TikTok no tiene conector. Los públicos de retargeting están listos por dentro y van a quedar vacíos hasta que el día 14 sume la casilla de permiso. Del día 11: cada consulta calificada, cotización, reserva empezada y seña se encola una sola vez para Meta, Google Ads, TikTok y Google Analytics, y se ve en Conversiones. Falta probarlo contra una cuenta real: para Meta, el píxel de prueba con su token y código (ver "Día 11" en "Decisiones pendientes"). El pago es **simulado** (para el real de prueba falta el paso 9 de "Día 7") y los emails también (falta un dominio verificado en Resend). Siguen pendientes: cuenta de Afip SDK, formulario de Channex (`docs/CHANNEX-CERTIFICACION.md`). Las tareas en segundo plano, incluidos el recordatorio de las 2 horas y el aviso a Channex, corren solo con `npm run trigger:dev` abierto en la compu.
- **App publicada:** https://full-house-os.vercel.app (cada push a `main` publica solo)
- **Próximo comando:** `/siguiente` (día 19, bloque B: salida a producción del piloto)
- **Modo:** una sola sesión (plan de 19 días). Lo eligió Matías el 15/12/2026.
- **Bloqueos:** la app de Meta no está creada (frena WhatsApp real: la bandeja anda con el número simulado; el día 5 el vendedor se prueba igual con el simulador)
- **Última actualización:** 25/12/2026

## Plan de 19 días

- [x] Día 0: cuentas, aprobaciones, proyecto iniciado, conexiones MCP (Vercel pasa al día 1)
- [x] Día 1: fundaciones (app, login, multi-cliente, RLS, diseño, deploy, Sentry)
- [x] Día 2: modelo de datos completo (incluido PMS, email y motor de contacto) y datos de demostración
- [x] Día 3: núcleo de datos (eventos, identidad, ficha 360, script de rastreo)
- [x] Día 4: bandeja unificada, pipeline, WhatsApp Cloud API, chat web (falta conectar el número real cuando exista la app de Meta)
- [x] Día 5: vendedor IA v1 (instrucciones, herramientas, audios, modos, pase a persona)
- [x] Día 6: pruebas del vendedor, humanización, seguimientos, puntaje de lead, historial La Guarida
- [x] Día 7: PMS 1 (candado contra la doble venta, tarifas y restricciones, calendario, reservas, cotizador, Mercado Pago, importador)
- [x] Día 8: PMS 2 (channel manager con Channex, iCal y Pxsol de respaldo, certificación)
- [x] Día 9: PMS 3 (recepción, check-in online, ficha de pasajeros, cuenta, caja, cierre diario, ARCA, limpieza, mantenimiento)
- [x] Día 10: motor de reservas web
- [x] Día 11: circuito cerrado de conversiones (Meta web y WhatsApp, Google, TikTok, GA4), simulado hasta tener las cuentas
- [x] Día 12: centro de pauta (ingesta, atribución, costo por seña, ROAS real, CPQL, lectura de 4 partes, públicos de retargeting), simulado hasta tener las cuentas
- [x] Día 13: email marketing (dominio, plantillas, segmentos, campañas, baja con un clic), simulado hasta tener el dominio
- [x] Día 14: motor de contacto y viaje del huésped (escalera de canales, topes, silencios, secuencias, relleno de fechas flojas), con WhatsApp y email simulados
- [x] Día 15: conserje QR, catálogo de ofertas, motor de próxima oferta, tareas
- [x] Día 16: satisfacción y reputación (pulso, encuestas, aspectos, mapa, reseñas)
- [x] Día 17: revenue y finanzas, copiloto, informe semanal, personas, avisos
- [x] Día 18: biblioteca de creativos, briefs con Claude, publicación en Meta con aprobación, reglas de pauta, consola multi-hotel, con Meta simulado
- [ ] Día 19: blindaje, alta guiada de hoteles, salida a producción del piloto

## Dos frentes en paralelo (no se usa: Matías eligió una sola sesión)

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
| Google Ads API (Explorer o Basic) y Data Manager API | Sin pedir | Pendiente | Modo simulado |
| TikTok Marketing API | Sin pedir | Pendiente | Windsor.ai o CSV |
| Mercado Pago credenciales de producción | Sin pedir | Pendiente | Credenciales de prueba (cargadas el 7/12/2026) |
| Channex: cuenta de staging | Antes del 7/12/2026 | Lista (API key cargada) | |
| Channex: marca blanca (White Label) | Antes del 7/12/2026 | Pendiente | iCal |
| Channex: certificación para producción | Pruebas 1 a 11 hechas el 14/12/2026; formulario https://forms.gle/xA8F3eSYBPBd8apYA sin enviar (lo manda Matías, después revisión en vivo con Channex) | Pendiente | iCal o Pxsol en el piloto |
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

- Opcional antes del día 9: cuenta de Afip SDK. Sin ella, la facturación de ARCA se construye en modo simulado y se conecta cuando un hotel la pida (el certificado lo genera el contador de ese hotel).

## Claves faltantes en .env.local (revisado el 7/12/2026 con `node scripts/check-env.mjs`)

Completas: Supabase dev, Claude, ElevenLabs, Trigger.dev, Mercado Pago de prueba (access token), Channex staging, Resend y Sentry.

Vacías (el sistema usa modo simulado mientras tanto):

- **Para el día 1:** `AGENCY_ADMIN_EMAILS`.
- **Meta (antes del día 4 y 5):** `META_APP_ID`, `META_APP_SECRET`, `META_SYSTEM_USER_TOKEN`, `META_BUSINESS_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TEST_PHONE_NUMBER_ID`, `WHATSAPP_TEST_WABA_ID`, `WHATSAPP_TEST_ACCESS_TOKEN`, `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_CAPI_TEST_EVENT_CODE`. `META_WA_CONFIG_ID` recién cuando salga Tech Provider.
- **Google (antes del día 11):** `GOOGLE_CLOUD_PROJECT_ID`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GA4_MEASUREMENT_ID`, `GA4_API_SECRET`.
- **TikTok (antes del día 11):** `TIKTOK_PIXEL_CODE`, `TIKTOK_EVENTS_ACCESS_TOKEN`, `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`.
- **Webhooks (se generan en su día):** `MP_WEBHOOK_SECRET` (día 7), `CHANNEX_WEBHOOK_SECRET` (día 8), `RESEND_WEBHOOK_SECRET` (día 13).
- **Opcionales o más adelante:** `AFIPSDK_ACCESS_TOKEN` (antes del día 9, opcional), `SUPABASE_PROD_DB_URL` (día 19), `WINDSOR_API_KEY`.

## Para probar (Matías)

(Claude Code deja acá los pasos de prueba de cada día.)

### Vendedor IA: igualar a Booking con límite (25/12)

En la compu, con las dos capturas de ejemplo de `docs/capturas-prueba/`. Los pasos 1 a 3 y adjuntar la imagen se recorrieron en la app publicada, en celular y en compu, en un alojamiento descartable. Las respuestas del vendedor en pantalla no: gastan crédito. Se probaron aparte (casos B-01 y B-03).

1. Arriba, en "Alojamiento", elegí **Complejo Sierras Demo** y entrá al menú **Asistente**.
2. En "Cómo trabaja", abrí **Datos del hotel para vender**. "Frente a Booking" tiene que decir **Igualar con límite**.
3. En "Comisión que te cobra Booking (%)" poné 20 y en "Lo que te cobra Mercado Pago (%)" poné 4. No hace falta guardar.
4. En **Probar como huésped**, a la derecha, escribí "Hola! Precio para 2 del 9 al 12 de marzo?" → **Mandar** (la flecha). Tiene que cotizar $ 258.000.
5. Tocá **Adjuntar imagen** (el ícono de la foto), elegí `booking-235000.png`, escribí "En Booking me sale menos" → **Mandar**. Tiene que igualar en $ 235.000.
6. Tocá **Empezar de nuevo** (la flecha circular) y repetí con `booking-210000.png`: no iguala y aparece "Acá frena y avisa al equipo".

Esta prueba no deja registro. "Precios igualados a Booking" aparece en Asistente cuando pasa en una charla real.

### Vendedor IA: conocerlo y probarlo (24/12)

Recorrido el 24/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-vendedor.spec.ts`), con un alojamiento descartable. En la demo no se mandó ningún mensaje: solo se comprobó qué fechas tienen lugar. Hay crédito de Claude; el recorrido entero gasta unos 6 centavos de dólar. En el celular, el menú se abre con el botón ☰.

1. **Elegir la demo:** arriba, en "Alojamiento", **Complejo Sierras Demo**.
2. **Cómo trabaja:** menú **Asistente** → tarjeta "Cómo trabaja". "Modo", "Nombre con el que se presenta", "Frases de la casa" y "Puede usar emojis" → **Guardar**. La demo arranca en Sombra. La demora está en "Demora en mensajes cortos (segundos)" y "Demora en mensajes largos (segundos)": viene en 4 y 20, y acepta de 2 a 30. Se nota en Piloto automático (en Copiloto, solo en lo que manda solo).
3. **Políticas:** misma pantalla, tarjeta "Políticas" → **Guardar**. La edad mínima va en "Chicos"; los horarios, en "Ingreso" y "Salida".
4. **Información:** tarjeta "Información del alojamiento" → "Agregar información" → **Agregar**. O tarjeta "Importar información" → **Pegar texto** → **Armar borrador**, y en "Para revisar" → **Aprobar**, **Editar** o **Descartar**.
5. **Simular:** menú **Bandeja** → **Simular mensaje** → cambiá "Mensaje" por "Hola! Tienen lugar para 2 adultos del 9 al 12 de marzo?" → **Mandar a la bandeja** → cerrá el panel → abrí **Martina Ríos**. En menos de un minuto aparece el borrador → **Aprobar**. (El mensaje que viene escrito, 9 al 12 de enero, no cotiza: enero pide 4 noches mínimo.)
6. **Lo que el bot no supo:** simulá con otro nombre y otro teléfono "Hola, tienen sauna en el complejo?". Menú **Asistente** → "Lo que el bot no supo" → "Respuesta" → **Guardar respuesta**. Preguntá lo mismo desde un tercer teléfono: ya lo sabe.
7. **Piloto automático:** **Asistente** → "Modo" → **Piloto automático** → **Guardar**, y simulá otro mensaje: contesta solo. Al terminar, **Pasar a sombra ahora**.
8. **Probar como huésped (25/12):** menú **Asistente**. En la compu el chat está a la derecha; en el celular, tocá **Probar como huésped** abajo. Escribí "Hola! Tienen lugar para 2 del 9 al 12 de marzo?" → **Mandar** (la flecha): cotiza y pregunta, sin link. Escribí "dale, cómo la reservo?": recién ahí manda la seña con un link de prueba. **Empezar de nuevo** (la flecha circular) borra la charla. Usa lo que ves en pantalla aunque no lo guardes, y gasta centavos de crédito.

### Vendedor IA: datos del hotel y trato de vos (25/12)

Lo que se guarda en la pantalla se recorrió en celular y en compu (`tests/e2e/asistente-opciones.spec.ts`). En el celular, el menú se abre con el botón ☰.

1. Arriba, en "Alojamiento", elegí **Complejo Sierras Demo** y entrá al menú **Asistente**.
2. En "Cómo trabaja", abrí **Datos del hotel para vender**. En "Ríos y balnearios" escribí "Balneario a 5 km, tranquilo para chicos". No hace falta guardar.
3. En **Probar como huésped** (en el celular, el botón de abajo) escribí "Hay algún río cerca para ir con las nenas?" → **Mandar**. Tiene que contestar con ese dato. (Este paso no lo recorrí en la pantalla: gasta crédito. La respuesta sí se probó, caso M-10.)
4. **Empezar de nuevo** (la flecha circular) y escribí "Buenas tardes. Quisiera saber si tiene disponibilidad del 9 al 12 de marzo para dos personas. Le agradezco." → **Mandar**. Tiene que contestar de vos.

### Día 19 (bloque A)

Recorrido el 23/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-19.spec.ts`), con un alojamiento de práctica. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Tomate el tiempo del paso 1 al 5: la meta es menos de 30 minutos.

1. **Dar de alta un alojamiento:** menú **Alojamientos** → **Nuevo alojamiento**. Completá "Nombre del alojamiento", "Tipo", "Ciudad" y "Provincia". Tildá **Es para practicar** → **Crear alojamiento**. Se abre "Puesta en marcha" con la lista de pasos.
2. **Unidades:** botón **Cargar unidades**. Completá "Nombre del tipo", "Adultos, hasta", "Chicos, hasta", "En total, hasta" y "Cuántas hay de este tipo" → **Agregar**. Para cambiar la seña, tocá "Tarifa estándar", editá "Seña para confirmar (%)" → **Guardar plan**.
3. **Tarifas:** menú **Puesta en marcha** → **Cargar tarifas**. En "Hasta (incluido)" poné una fecha a más de 90 días y en "Precio por noche", 90000 → **Aplicar al rango**.
4. **Asistente:** menú **Puesta en marcha** → **Escribir políticas**. Completá "WhatsApp del encargado", "Alias para transferencia" y "Titular de la cuenta"; en "Modo" elegí **Copiloto (manda lo simple)** → **Guardar**. Más abajo completá "Ingreso", "Salida" y "Cancelación" → **Guardar**.
5. **Mirá el avance:** menú **Puesta en marcha**. Los pasos hechos aparecen con tilde verde.
6. **El freno de mano:** menú **Asistente** → **Pasar a sombra ahora** (si no lo ves, recargá la página). Arriba tiene que decir "Modo: Sombra".
7. **Equipo:** menú **Equipo**. En "Email" poné uno tuyo distinto al que usás para entrar y en "Rol", Recepción → **Sumar al equipo**. Aparece un mensaje para copiarle. Después **Sacar del equipo** → **Sí, confirmar**. No sale ningún email.
8. **Datos de un huésped:** arriba, en "Alojamiento", elegí **Complejo Sierras Demo** → menú **Huéspedes** → tocá cualquiera → **Bajar sus datos en Excel**. No hace falta que pruebes el borrado: no se puede deshacer. (Este paso se recorrió con un huésped de práctica, no con uno de la demo.)
9. **El manual:** leé `docs/RUNBOOK.md` y decime qué parte no se entiende.

### Día 18

Recorrido el 22/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-18.spec.ts`), en un alojamiento de prueba. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**.

1. **La biblioteca:** menú **Creativos**. Hay 8 piezas con lo que trajo cada una.
2. **Pedir un brief:** pestaña **Pedir un brief**. En "Para quién" elegí **Parejas de verano e invierno** y en "Formato", **Reel, segundo a segundo** → **Armar el brief**. Tarda cerca de medio minuto. Leé las escenas y los 5 textos y decime si los firmarías.
3. **Subir tu video:** en esa misma pantalla, "Foto o video" → elegí uno tuyo (MP4 o MOV, hasta 50 MB) → **Subir archivo**.
4. **Armar el anuncio:** en "Armar el anuncio", elegí un conjunto en "Conjunto de anuncios" y un texto en "Texto de base" → **Subir en pausa**. Probá escribir "20% de descuento" en el "Título": no te deja.
5. **Aprobarlo:** pestaña **Para aprobar** → **Aprobar y activar** → **Sí, confirmar**. Abajo queda tu email como quien lo aprobó. Dice "Simulado": en el Administrador de anuncios todavía no aparece, porque falta la app de Meta.
6. **Una regla en modo prueba:** menú **Pauta** → pestaña **Reglas**. En "Gastó 2 veces el objetivo sin ninguna seña" tocá **Usar esta** → **Guardar en modo prueba** → **Revisar ahora** (arriba). En "Qué pasó" lee qué habría pausado y por qué. No toca nada.
7. **Tus alojamientos de un vistazo:** menú **Consola**. Una tarjeta por alojamiento, primero los que más te necesitan. "Contra otros complejos de cabañas de Córdoba" dice que faltan parecidos: compara recién con 3.

El video para la revisión de Meta no se puede grabar todavía: el guion quedó listo en `docs/APP-REVIEW.md`.

### Día 17

Recorrido el 22/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-17.spec.ts`), en un alojamiento de prueba. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**.

1. **El panel del dueño:** menú **Inicio**. Leé los cinco números y "Para mirar hoy". Decime si lo entendería alguien que tiene cabañas y no sabe de hotelería.
2. **Preguntale al copiloto:** menú **Copiloto**. En "Tu pregunta" escribí: ¿Cuánto dejó cada canal en octubre, neto de comisiones? → **Preguntar**. Tarda unos segundos. Trae el número, un gráfico, el período y la etiqueta. Booking, Airbnb y Despegar salen como estimación, porque la demo no tiene cargada la comisión de su contrato.
3. **Otra pregunta:** tocá **¿Qué tipo de huésped gasta más en extras?** Después hacele una tuya, difícil.
4. **Los números de gerencia:** menú **Revenue y finanzas**. Con la flecha de la izquierda, al lado del mes, andá hasta **Octubre de 2026**. En "Lo que dejó cada canal", Booking dice HIPÓTESIS.
5. **Cargar una comisión:** pestaña **Costos y comisiones**. En "Booking (%)" poné 17 → **Guardar comisiones**. Volvé a la pestaña **Números**, a octubre: el neto de Booking cambió y ahora dice VERIFICADO.
6. **Una sugerencia de tarifa:** pestaña **Sugerencias de tarifa**. Leé el motivo de la primera → **Subir tarifa** → **Sí, confirmar**. La siguiente, **Descartar**. Es la demo: no cambia ningún precio real.
7. **El informe semanal:** menú **Informes**. Leé la versión **Para el dueño** y después **Técnica**. Decime si lo mandarías así. La pestaña **Tipos de huésped** muestra quiénes vienen y qué ofrecerles.
8. **Los avisos:** menú **Avisos**. En uno, **Silenciar una semana**: pasa a "Silenciados". **Volver a mostrar** lo trae de nuevo.
9. **Comparar alojamientos:** menú **Consola**. La demo es la única con números de verdad para mirar: va a servir cuando haya más hoteles.

### Día 16

Recorrido el 21/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-16.spec.ts`), en un alojamiento de prueba. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**. No le llega nada a nadie: WhatsApp es simulado.

1. **Prender el modo acelerado:** menú **Contacto y viaje** → pestaña **Viajes**. En "Un día dura" dejá **1 minuto** → **Prender modo acelerado**.
2. **Una estadía que empieza hoy:** menú **Reservas** → **Nueva reserva**. En "Nombre, teléfono o email" escribí Prueba Pulso → **Cargar como nuevo**. "Teléfono": 351 555 0199. "Llegada": hoy. "Salida": dentro de 3 días. "Tipo de unidad": Cabaña Arroyo. "Unidad": **Cabaña 1**. "Total": 150.000. "Estado": **Confirmada (seña o garantía)** → **Crear reserva** → **Cuenta y check-in** → **Hacer el check-in**.
3. **El huésped escribe:** menú **Bandeja** → **Simular mensaje**. "Nombre": Prueba Pulso. "Teléfono": 351 555 0199. "Mensaje": Hola, ya llegamos → **Mandar a la bandeja** → cerrá con la X.
4. **Le llega el pulso:** menú **Contacto y viaje** → pestaña **Viajes**. Dejá la pantalla abierta unos 2 minutos, hasta que en Prueba Pulso figure "¿Cómo va todo? (pulso)" como Enviado.
5. **Contesta 2:** menú **Bandeja** → **Simular mensaje**, con el mismo nombre y teléfono, y en "Mensaje" solo el número 2 → **Mandar a la bandeja** → cerrá con la X → tocá **Prueba Pulso**. Al final de la charla el sistema le pregunta qué pasó, y arriba dice "Pidió una persona".
6. **La tarea:** menú **Limpieza y mantenimiento**. En "Pedidos de huéspedes" está "Huésped disconforme: puso 2 de 5", con la cabaña. Tocá **Hecho**. El aviso al WhatsApp del encargado queda registrado, pero no sale hasta tener el número real.
7. **El link de la reseña:** menú **Satisfacción** → pestaña **Reseñas y comentarios**. En "Link para dejar la reseña" pegá https://g.page/r/prueba/review (es de mentira, para la demo). "Solo a quien puso 9 o 10" ya está marcado → **Guardar**.
8. **La encuesta de salida:** menú **Recepción** → Prueba Pulso. En el cobro, "Medio de pago": Transferencia → **Registrar cobro**. Después **Hacer el check-out** → **Sí, confirmar** → **Abrir la encuesta**. Poné 4. En "¿Qué fue lo mejor?": La vista desde el deck. En "¿Qué mejorarías?": El desayuno, muy pobre y el café frío → **Enviar**. Te agradece y no te pide la reseña.
9. **El mapa:** menú **Satisfacción**. En menos de un minuto (actualizá la página), la frase del desayuno está en "Lo que molestó". Recorré "Para resolver primero", "Temas por unidad" y "Lo más valorado" y decime qué decisión tomarías con eso.
10. **Apagarlo:** menú **Contacto y viaje** → pestaña **Viajes** → en "Un día dura" elegí **Apagar el modo acelerado** → **Cambiar**.

### Día 15

Recorrido el 20/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-15.spec.ts`), en un alojamiento de prueba. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**. No le llega nada a nadie y no se cobra nada.

1. **Una reserva para hoy:** menú **Reservas** → **Nueva reserva**. En "Nombre, teléfono o email" escribí Paula Giménez → **Cargar como nuevo**. "Llegada": hoy. "Salida": dentro de 3 días. "Tipo de unidad": Cabaña Arroyo. "Unidad": **Cabaña 3**. "Total": 240.000. "Estado": **Confirmada (seña o garantía)** → **Crear reserva** → **Cuenta y check-in** → **Hacer el check-in**. Hace falta porque las estadías de la demo ya vencieron.
2. **El wifi:** menú **Conserje y ofertas**. Completá "Nombre del wifi", "Clave del wifi" y "Recomendado 1" → **Guardar**.
3. **Una oferta:** pestaña **Ofertas** → **Crear una oferta**. "Nombre": Picada serrana. "Precio": 28.000. "Costo": 13.000. Marcá **El día que llega**, **La primera tarde** y **Durante la estadía** → **Crear**.
4. **Los QR:** pestaña **Códigos QR** → **PDF para imprimir**. Con el celular escaneá el de la Cabaña 3 (o tocá **Abrir como huésped** en su tarjeta). En "Apellido de la reserva" poné gimenez → **Entrar a mi estadía**. Aparece "Hola, Paula" con el wifi. El escaneo con la cámara no lo pude probar yo: probé el link que lleva adentro.
5. **Pedir toallas:** en esa pantalla, **Toallas limpias** → **Pedir**. En el panel, menú **Limpieza y mantenimiento**: está arriba, en "Pedidos de huéspedes", con la cabaña y la hora límite. Tocá **Hecho**.
6. **Sumar una oferta:** volvé a la pantalla de Paula. En Picada serrana, **Lo quiero** → **Confirmar por $ 28.000**. Aparece en "Tus pedidos". La que se destaca la elige el sistema: la picada puede estar destacada o en la lista de abajo.
7. **Ver el gasto:** menú **Conserje y ofertas** → pestaña **Pedidos** → **Paula Giménez** → pestaña **Consumos**. Después menú **Recepción** → Paula Giménez: el saldo pasó de $ 240.000 a $ 268.000.
8. **Para La Guarida:** pensá 5 ofertas que tenga sentido vender ahí (nombre, precio, costo, para quién y cuándo). No las cargué: en su cuenta no se toca nada sin el OK de la dueña. En **Ofertas**, **Arrancar con una plantilla** te da ideas.

### Día 14

Recorrido el 20/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-14.spec.ts`), en un alojamiento de prueba igual a la demo. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**. Ningún huésped recibe nada: WhatsApp y email son simulados.

1. **Prender el modo acelerado:** menú **Contacto y viaje** → pestaña **Viajes**. En "Un día dura" dejá **1 minuto** → **Prender modo acelerado**. Aparece "Prendido: un día = 1 minuto".
2. **Hacer una reserva:** menú **Reservas** → **Nueva reserva**. En "Nombre, teléfono o email" escribí tu nombre → **Cargar como nuevo**. En "Email" poné cualquier email tuyo (no llega nada). "Llegada": dentro de 3 días. "Salida": dentro de 5 días. "Tipo de unidad" y "Unidad": cualquiera de la lista. "Total": 150.000. "Estado": **Confirmada (seña o garantía)** → **Crear reserva**.
3. **Ver la secuencia:** menú **Contacto y viaje** → pestaña **Viajes**. Abajo, en "Últimas reservas en viaje", aparece tu reserva. Dejá la pantalla abierta unos 6 minutos: van apareciendo, en este orden, Confirmación de la reserva, Check-in online, Oferta antes de llegar, Cómo llegar y horarios, Bienvenida, ¿Cómo va todo? (pulso), Antes de irse, Encuesta al irse y Pedido de reseña en Google (desde el día 16 son nueve pasos y tarda unos 9 minutos), hasta que dice "Terminado". La oferta sale "Salteado, Sin consentimiento para ese canal" porque una reserva cargada a mano no tiene permiso de marketing: está bien que no le vendamos.
4. **Apagarlo:** en "Un día dura" elegí **Apagar el modo acelerado** → **Cambiar**.
5. **En la ficha:** menú **Huéspedes** → tu nombre. En "Línea de tiempo" figuran los "Mensaje del viaje enviado".
6. **Plantillas:** menú **Contacto y viaje** → pestaña **Plantillas**. Leé los textos (están con los ejemplos en lugar de las variables) y decime si cambiarías alguno. Después **Mandar … plantillas a Meta**: quedan "En revisión de Meta (simulado)" hasta que exista la app.
7. **Objetivos:** pestaña **Reglas**. "Ocupación objetivo, días de semana (%)" y "Ocupación objetivo, fin de semana (%)" están en 70, y "Fechas flojas: mirar los próximos (días)" en 30. Poné el de fin de semana en 85 → **Guardar reglas**.
8. **Fechas flojas:** pestaña **Fechas flojas** → **Buscar fechas flojas ahora**. Aparecen las dos semanas más flojas entre dentro de 7 días y dentro de 30, cada una con "Días de semana" y "Fin de semana" contra su objetivo (en rojo la parte floja), la palanca, a quién le llega y el asunto. **Ver o cambiar el email** abre el borrador. En una, **Aprobar y mandar**: pasa a "Ya decididas" como Aprobada.
9. **Tres campañas el mismo día:** menú **Email** → **Reservá tu verano** → **Hacer una copia** → **Enviar campaña** → **Sí, confirmar**. Hacelo dos veces. La primera puede salirle a alguien que no estaba en la de fechas flojas; la segunda ya no le sale a nadie. En "No se le mandó" dice "Ya recibió un mensaje de marketing esta semana": a cada huésped le llegó uno solo. El mismo motivo se ve en **Contacto y viaje**, pestaña **Resumen**.

### Día 13

Recorrido el 16/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-13.spec.ts`), en un alojamiento de prueba igual a la demo. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**. Ningún huésped recibe nada: el envío es simulado.

1. **El segmento:** menú **Email** → pestaña **Segmentos**. Abajo, "Parejas que vinieron en verano" dice "Son 9. Se les puede escribir a 4." y por qué no al resto.
2. **La campaña:** pestaña **Campañas** → en "Nombre" escribí Escapada de marzo → **Crear campaña**.
3. **El borrador:** en "A quién le llega" elegí **Parejas que vinieron en verano**. En "Qué querés lograr" escribí "Que las parejas que ya vinieron vuelvan un fin de semana de marzo" → **Escribir borrador**. Tarda unos 10 segundos. En "Vista previa" mirá cómo queda en **Celular** y en **Computadora** (en el teléfono, la vista previa está abajo de todo).
4. **Enviarla:** en "Envío", **Enviar campaña** → **Sí, confirmar**. Se abren los resultados: "Enviados" 3, con etiqueta HIPÓTESIS porque es simulado. Gonzalo García figura en "No se le mandó" porque está alojado en este momento.
5. **La baja:** en "Destinatarios", al lado de Andrés López, **Ver email** → abajo de todo del email, **Darme de baja** → **Darme de baja**.
6. **La comprobación:** volvé a la pestaña de la campaña → **Hacer una copia**. Ahora dice que le podemos escribir a 3. **Enviar campaña** → **Sí, confirmar**: Andrés López ya no está en la lista, y a los otros no se les manda porque recibieron uno esta semana o están alojados.
7. **El alta desde la web:** **Volver a Email** → pestaña **Ajustes** → **Ver el formulario** → completá "Nombre" y "Email", marcá la casilla → **Quiero recibirlas** → **Demostración: abrir el link que iría en el email** → **Confirmar mi email**.

No se pudo probar: que un email llegue a Gmail, porque falta el dominio. Hasta entonces, **Mandarme una prueba** avisa que es simulada.

### Día 12

Recorrido el 16/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-12.spec.ts`). En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**.

1. **El resumen:** menú **Pauta**. A 30 días: "Costo por seña pagada" $ 23.918 y "ROAS real" 24,7x. Abajo, en "Indicador temprano", "Costo por consulta calificada" $ 10.524 y "De calificada a seña" 44%. Cada número lleva su etiqueta y dice cuánto daba antes.
2. **Cambiar el período:** arriba, **7 días** y **90 días**. A 90 avisa que al período anterior le faltan datos. Volvé a **30 días**.
3. **Meta contra el sistema:** en "Lo que dice Meta y lo que registró el sistema", Meta cuenta 139 consultas y el sistema 50 calificadas.
4. **El anuncio cansado:** en el aviso amarillo tocá **Carrusel: pileta y parrilla**. Se abre su campaña, con los anuncios separados por conjunto y "Las 4 partes" de cada uno. El carrusel dice "Cansado": frecuencia 4,06 contra 1,96 del otro anuncio de su conjunto.
5. **Entrar como si vinieras de ese anuncio:** abrí https://full-house-os.vercel.app/r/complejo-sierras-demo?utm_source=facebook&utm_medium=paid&utm_content=23850000000002&fbclid=prueba → "Llegada" 8/3/2027, "Salida" 11/3/2027 → **Ver disponibilidad** → en Cabaña Arroyo, **Elegir** → completá tus datos → **Continuar al pago de la seña** → **Simular el pago de $ ...**. No se cobra nada.
6. **Ver de dónde vino:** en el panel, menú **Pauta** → abajo de todo, **Actualizar ahora** → menú **Reservas** → tocá tu nombre. La tarjeta "Cómo nos conoció" dice "Vino de la pauta de Meta" y el nombre del anuncio.

En la demo, esa reserva no cambia los números de Pauta: sus gastos llegan hasta el 10/12 y tu consulta es de hoy. En el alojamiento de prueba sí se vio sumar, con etiqueta HIPÓTESIS porque el pago es simulado. El aviso de "consultas peores" tampoco aparece, porque en la demo no pasa: se probó con números armados.

No se pudo probar: la bajada contra cuentas reales de Meta y Google.

### Día 11

Recorrido el 16/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-11.spec.ts`), en un alojamiento de prueba igual a la demo. En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**.

1. **Ver las cuentas:** menú **Integraciones**. Meta, Google Ads, TikTok y Google Analytics dicen "Simulada".
2. **Hacer una reserva:** menú **Reservas web** → **Abrir mi web de reservas** (se abre en otra pestaña) → "Llegada" 8/3/2027, "Salida" 11/3/2027 → **Ver disponibilidad** → en Cabaña Arroyo, **Elegir** → completá "Nombre", "Apellido", "Email" y "Teléfono" → **Continuar al pago de la seña** → **Simular el pago de $ ...**. No se cobra nada.
3. **Ver las conversiones:** volvé a la pestaña del panel → menú **Conversiones** → **Enviar ahora**. Abajo, en "Últimas conversiones", aparece "Seña pagada" hacia las cuatro plataformas con el **total** de la reserva, $ 258.000 sin extras (no la seña de $ 77.400), y "Reserva empezada" hacia Meta, TikTok y Google Analytics. Todas dicen "Simulada". Si tenés abierto `npm run trigger:dev`, pueden haber salido solas antes: el botón dice "No había nada para enviar" y en la lista están igual.

En la demo no vas a ver una rechazada, porque nada falla. El aviso en Inicio y el botón **Reenviar** se probaron en el alojamiento de prueba.

No se pudo probar: la llegada a las plataformas reales, porque faltan las cuentas. El botón "Conectar con Google" aparece recién con las credenciales de Google Cloud.

### Aviso cuando no se puede calcular el precio (16/12)

Recorrido el 16/12 en la app publicada, en celular y en compu (`tests/e2e/lecturas-precios.spec.ts`). En el celular, el menú se abre con ☰. Arriba tiene que estar elegido **Complejo Sierras Demo**.

1. Menú **Reservas** → **Nueva reserva**. Bajá hasta "Precio y pago" y esperá a que aparezca "Precio de tarifa".
2. Cortá internet (apagá el wifi; en el celular, también los datos).
3. Cambiá la fecha de **Salida** por un día más. Dice "No se pudo calcular el precio, reintentá" y el **Total** queda vacío.
4. Volvé a conectar y tocá **Reintentar**. Vuelve el precio, ya con las noches nuevas. No hace falta guardar la reserva.

No se puede provocar en la app publicada (tendría que fallar la base): el aviso de la web de reservas y la respuesta del vendedor. Se probaron haciendo fallar las lecturas en desarrollo; el vendedor, con una IA simulada.

### Aviso cuando no cargan los datos (15/12)

Recorrido el 15/12 en la app publicada, en celular y en compu (`tests/e2e/lecturas.spec.ts`). En el celular, el menú se abre con ☰. Arriba tiene que estar elegido **Complejo Sierras Demo**.

1. Menú **Reservas** → **Nueva reserva**. Esperá a que cargue.
2. Cortá internet (apagá el wifi; en el celular, también los datos).
3. En el buscador de "Huésped" escribí González. Dice "No se pudieron cargar los datos, reintentá".
4. Volvé a conectar y tocá **Reintentar**. Aparecen los huéspedes.

El aviso de pantalla completa no se puede provocar en la app publicada (tendría que fallar la base): se probó provocando la falla en desarrollo, pantalla por pantalla.

### Día 10

Recorrido el 15/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-10.spec.ts`). En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**.

1. **Abrir la página:** menú **Reservas web** → tarjeta "Tu página" → **Abrir mi web de reservas**. Se abre en otra pestaña.
2. **Reservar:** "Llegada" 8/3/2027, "Salida" 11/3/2027 → **Ver disponibilidad** → en Cabaña Arroyo, **Elegir** → si querés, sumá un extra → completá "Nombre", "Apellido", "Email" y "Teléfono" → **Continuar al pago de la seña** → **Simular el pago de $ ...**. Dice "Tu reserva está confirmada". No se cobra nada.
3. **Verla en el hotel:** volvé a la pestaña del panel y recargá. En "Reservas que empezaron en la web" aparece "Confirmada" → **Ver la reserva**.
4. **Dejar una sin pagar:** en la pestaña de la web, tocá el nombre del complejo (arriba a la izquierda) y repetí el paso 2 con otras fechas, por ejemplo del 1/3/2027 al 4/3/2027, pero pará cuando aparezca "Falta un paso: la seña". Ahí dice "Te guardamos la fecha por" con la cuenta regresiva de 15 minutos.
   - **En el panel:** menú **Reservas web**, recargá: dice "Está pagando: la fecha queda guardada hasta el ...".
   - **Si no pagás:** dejá esa pestaña abierta. A los 15 minutos cambia sola a "Tus fechas siguen libres" → **Guardar la fecha 15 minutos** y vuelve la cuenta.
5. **El recordatorio:** panel → menú **Reservas web** → en la que dice "Sin pagar", **Generar el recordatorio ahora** → **Ver el mensaje**. El botón desaparece: es uno solo. Solo se genera entre las 10 y las 20.30 (domingos desde las 11); fuera de ese horario queda programado. El email no llega a ninguna casilla todavía, se lee ahí.
6. **En inglés:** en la pestaña de la web, tocá **EN** arriba a la derecha.
7. **Extras con la seña:** en la web, "Llegada" 8/3/2027, "Salida" 11/3/2027 → **Ver disponibilidad** → en Cabaña Arroyo, **Elegir** → en "Desayuno serrano" poné 1. El "Total" y la "Seña para reservar" suben en el momento. La seña sube lo mismo que cuesta el extra. Dice "Se paga completo con la seña".
8. **Extras en el hotel:** panel → menú **Reservas web** → tarjeta "Cómo se cobran los extras" → en "Desayuno serrano" elegí **Se paga en el hotel** → **Guardar extras**. Repetí el paso 7: el total sube igual, pero la seña no. Después volvelo a **Se cobra con la seña** → **Guardar extras**.
9. **Cancelar una con extras:** hacé una reserva con "Desayuno serrano" y tocá **Simular el pago de $ ...** → panel → menú **Reservas web** → **Ver la reserva** → tarjeta "Cancelar": dice cuánto pagó y cuánto de eso son extras → completá "Motivo" → **Cancelar reserva**.

### Arreglos del día 9 (15/12, encontrados por Matías)

En el celular y en la compu, en Complejo Sierras Demo:

1. **Tu reserva de $ 81.000:** Recepción → tocá tu nombre. Tiene que decir "Confirmada", mostrar la tarjeta Check-in y, en Pasajeros, **Copiar link de check-in online**.
2. **Huésped que no existe:** Reservas → Nueva reserva → en "Buscar existente" escribí un nombre inventado → **Cargar como nuevo**. Pasa a la otra pestaña con el nombre puesto.
3. **Reserva sin seña:** creala con llegada hoy y sin cargar nada en "Pagado hasta hoy". En Recepción aparece con la marca "Sin seña" y el link ya se puede copiar. Registrá un cobro: pasa sola a "Confirmada".

### Día 9

Recorrido el 15/12 en la app publicada, en celular y en compu (`tests/e2e/recorrido-dia-9.spec.ts`). En el celular, el menú se abre con el botón ☰ de arriba a la izquierda. Arriba, en "Alojamiento", tiene que estar elegido **Complejo Sierras Demo**.

1. **Reserva para hoy:** menú **Reservas** → **Nueva reserva** → en "Buscar existente" escribí un nombre inventado → **Cargar como nuevo** → "Llegada" hoy, "Salida" mañana → "Tipo de unidad" → en "Unidad" elegí una libre → si "Total ($)" está vacío, poné un monto → **Crear reserva** → **Cuenta y check-in**.
2. **Check-in online:** en esa misma pantalla, tarjeta "Pasajeros" → **Copiar link de check-in online** (pasa a decir "Link copiado"). Abrilo en el celular, completá los datos inventados, firmá donde dice "Firmá con el dedo" → **Terminar el check-in**. Dice "Listo, ya tenemos tus datos.". Recargá la estadía: aparecen los nombres. Los números de documento no los ves vos: los ve solo el personal del hotel.
3. **Cobrar la seña:** en la tarjeta "Cuenta", recuadro **Cobrar** → "Monto" → "Medio de pago": Mercado Pago → **Registrar cobro**. Arriba pasa de "Sin seña" a "Confirmada".
4. **Check-in en el mostrador:** en la tarjeta "Check-in" → "Llave o código" → **Hacer el check-in**. (También se llega desde menú **Recepción**, lista "Llegadas", tocando el nombre.)
5. **Consumo del bar:** en "Cuenta", tocá **Cargar consumo o extra** → "Qué": Cerveza, "Cantidad": 2, "Precio por unidad": 5.000 → **Cargar en la cuenta**.
6. **Cobrar el resto:** en **Cobrar** ya aparece lo que falta → "Medio de pago": Efectivo → **Registrar cobro**. La caja de la demo ya está abierta, no hay que abrirla.
7. **Factura:** en la misma pantalla, tarjeta "Factura" → tocá **Emitir factura (faltan $ ...)** para desplegarla → botón **Emitir factura** → **Ver PDF**. Los datos fiscales de la demo ya están cargados.
8. **Check-out:** tarjeta "Check-out" → **Hacer el check-out** → **Sí, confirmar**. Arriba dice "Se fue".
9. **Cerrar la caja:** menú **Caja y facturación** → tarjeta "Cerrar la caja" → completá cada medio con lo que dice la columna "Registrado", pero 500 menos en "Efectivo" → **Cerrar caja** → **Sí, confirmar**. Pide el motivo: completá "Nota (obligatoria si no coincide)" → **Cerrar caja** → **Sí, confirmar**. En "Turnos anteriores" tocá el primero: abre "Reporte del turno". Para abrir una nueva: "Efectivo con el que arranca el turno" → **Abrir caja**.
10. **Limpieza:** en la compu corré `node --env-file=.env.local scripts/usuario-demo.mjs tuemail+limpieza@gmail.com limpieza` con un email tuyo que no uses en el panel. En el celular: ☰ → **Salir** → poné ese email → **Mandame el link** → abrí el email y tocá el link. Entra directo a "Limpieza y mantenimiento", sin nombres de huéspedes → **Marcar lista** en la cabaña del check-out. En la compu, con tu usuario: menú **Recepción** → arriba dice "Recién listas".
11. **Cierre diario:** menú **Caja y facturación** → pestaña **Cierres diarios** → **Hacer el cierre de ayer** → **Sí, confirmar**. Aparece "Cierre del ...". En la demo trae avisos de reservas viejas: es normal.
12. **Ficha para el municipio:** menú **Recepción** → pestaña **Ficha de pasajeros** → **Excel** y **PDF**. Con tu usuario salen sin el número de documento.

### Consultas de más de 1000 filas (14/12)

No cambia nada a la vista: las pantallas muestran lo mismo, pero ahora leen todo aunque haya muchos datos.

1. Entrá a Calendario, Tarifas y Plata en la mesa: tienen que cargar como siempre, sin el cartel "No se pudieron leer todos los datos".
2. En el chat de prueba del vendedor, pedí una cotización y la fecha más cercana: tienen que responder igual que antes.

### Certificación de Channex (14/12)

1. **Respuestas del formulario:** abrí `docs/CHANNEX-CERTIFICACION.md` y revisá las respuestas en inglés de las preguntas 12 a 14. Si algo no te cierra, avisame antes de mandar.
2. **Lo que quedó en Channex:** entrá a staging.channex.io → "Test Property - Full House OS" → Inventory → noviembre de 2027. Twin Room del 10 al 16 tiene 3 libres y el 21 tiene 7; Double Room del 17 al 24 tiene 4 y el 25 tiene 0. Best Available Rate de Twin muestra 432.
3. **Reserva de prueba:** en Bookings está FHOS-CERT-11B cancelada; en el panel, Reservas → filtrá Booking: aparece la misma, del 6 al 9/12/2027, cancelada.
4. **Volver al modo simulado:** cuando Channex conteste, te paso el comando para dejar `CHANNEX_MODE=mock` en `.env.local` y borrar `.env.development.local`.

### Día 8

1. **Channex staging:** entrá a staging.channex.io → "Complejo Sierras Demo (Full House OS)". En Inventory tienen que verse 30 días de precios y disponibilidad; en Bookings, la reserva de prueba de Booking.com.
2. **Canales en el panel:** menú Hotel → Canales. Arriba, Channex con punto verde "Bien". En Salud: último envío, reservas de OTA de hoy (1 de Booking), alertas y la grilla de 14 días. Tocá "Sincronizar ahora": abajo del botón dice "Listo".
3. **Mapeo:** pestaña Mapeo → "6 de 6 mapeados".
4. **Reserva que entra sola:** en staging.channex.io → Applications → Booking CRS → creá una reserva para enero. Volvé al panel → Canales → "Sincronizar ahora" (o esperá 2 minutos si está corriendo `npm run trigger:dev`). Tiene que aparecer en Calendario y en Reservas como Booking, confirmada.
5. **Cambio de tarifa que viaja:** Tarifas → cambiá el precio de un día de enero → Canales → Sincronizar ahora → en Channex (Inventory) ese día muestra el precio nuevo.
6. **iCal:** pestaña iCal → en una unidad tocá Copiar en el link de exportación y pegalo en el navegador: baja un archivo .ics sin nombres de huéspedes. Si tenés un link de calendario de Airbnb de prueba, pegalo en "Agregar" y fijate que bloquee esas noches en el calendario.
7. **Migración:** "Abrir asistente de migración" → revisá los 7 pasos. "Activar Channex" queda apagado hasta completar los anteriores.

### Día 7

Todo en el alojamiento de demostración (Complejo Sierras Demo). El tarifario de La Guarida se carga cuando la dueña dé el OK.

1. **Calendario:** menú Calendario. Revisá en la compu y en el celular que se lean los nombres y que las barras no se pisen.
2. **Reserva a mano:** Reservas → Nueva reserva → Cargar nuevo → nombre y teléfono → fechas → tipo y "Cabaña 1" → fijate que aparezca el precio de la tarifa → Crear reserva. Tiene que abrir el detalle con "Reserva creada".
3. **Moverla:** Ver en el calendario → arrastrá la barra a otra cabaña del mismo tipo. En el celular: tocá la barra → elegí la unidad → Mover reserva. Arriba tiene que decir "Listo, la reserva quedó movida."
4. **Doble venta imposible:** cargá otra reserva en la cabaña original en las mismas fechas y arrastrá la primera encima. Tiene que volver a su lugar y decir "Esa unidad ya tiene una reserva o un bloqueo en esas fechas."
5. **Bloqueo:** Calendario → Bloquear unidad → una cabaña libre, 2 días, motivo. Aparece rayada; tocala → Sacar bloqueo.
6. **Cancelar:** detalle de una reserva → Cancelar: muestra la política del plan y pide motivo. Después mirá el Historial.
7. **Tarifas:** menú Tarifas → poné precio y mínima de 2 noches solo viernes y sábado de un mes → Aplicar al rango → revisá la grilla.
8. **Importador:** Reservas → Importar → subí un Excel o CSV con huésped, llegada, salida, cabaña, canal, total y seña. Revisá que reconozca las columnas y que los errores se entiendan.
9. **Seña real de prueba con Mercado Pago** (una sola vez, 10 minutos):
   - En Claude Code escribí `/mcp`, elegí `mercadopago` → Authenticate → Argentina → Autorizar.
   - mercadopago.com.ar/developers → Tus integraciones → Full House OS → Webhooks → Configurar notificaciones → pestaña **Modo de prueba** → URL `https://full-house-os.vercel.app/api/webhooks/mercadopago` → marcá el evento **Order (Mercado Pago)** → Guardar. En esa pantalla revelá la **firma secreta** y pegala en `MP_WEBHOOK_SECRET` de `.env.local` y de Vercel.
   - En Vercel (Settings → Environment Variables) cargá `MP_MODE=test` y `MP_ACCESS_TOKEN_TEST` (el mismo de `.env.local`) y volvé a publicar.
   - Tus integraciones → Full House OS → Cuentas de prueba → Crear cuenta de prueba → Argentina → Comprador.
   - Pedile precio al bot en el chat web publicado, abrí el link de seña en una ventana de incógnito y pagá con la cuenta compradora. Al rato tiene que llegar al chat "quedó confirmada" con un link y la reserva tiene que aparecer en el calendario como Confirmada.
10. **Transferencia:** en Bandeja, en una conversación con cotización enviada sin pagar → Confirmar transferencia → monto → confirmar. La reserva queda confirmada.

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

- **Vendedor, comisiones para igualar a Booking (25/12):** cargá en Asistente, "Datos del hotel para vender", la comisión de Booking y lo que cobra Mercado Pago de cada hotel. Hasta entonces no iguala: lo pasa a una persona.
- **Vendedor, descuento por estadía larga (25/12):** el documento de chats reales lo propone y no se hizo, porque choca con "el precio no se toca".
- **Vendedor, datos de cada hotel (25/12):** en Asistente, "Datos del hotel para vender" está vacío. Lo que falte lo contesta una persona.
- **Vendedor, no se puede todavía (25/12):** link por el total o en cuotas, dos unidades o dos tramos pagados con un solo link (los cierra una persona) y el aviso automático de llamada perdida de WhatsApp (hoy reacciona si llega como texto). Cotizar en dólares y cobrar en pesos no se construye, como dice el documento.
- **Vendedor, salida tardía de la demo (25/12):** en Reservas web figura gratis por reservar directo y en los extras cuesta $ 25.000. ¿Cuál vale?
- **Día 19, bloque B, lo que hace falta de Matías:** (1) contratar Supabase Pro y Vercel Pro el día de la salida (esquema de USD 45 aprobado, abajo); (2) dominio decidido el 24/12/2026: `app.fullhousemkt.com`. Está registrado en GoDaddy y sus direcciones se manejan en Vercel (visto en registros públicos); `app` está libre. Falta confirmar si está en la misma cuenta de Vercel que esta app; (3) datos de La Guarida y OK de la dueña; (4) credenciales reales de Mercado Pago; (5) su WhatsApp. Recomendación: arrancar sin WhatsApp y sumar un número nuevo cuando exista la app de Meta.
- **Día 19, precios de los planes (VERIFICADO el 23/12/2026 en las páginas oficiales, en dólares y sin impuestos):** Vercel Pro USD 20 por mes con una persona que publica y USD 20 de consumo incluido; sus términos limitan el plan gratis a uso personal o no comercial. Supabase Pro USD 25 por mes por organización, con un proyecto Micro y copias diarias de 7 días. Una organización no puede mezclar plan gratis y pago. **Decidido por Matías el 23/12/2026:** `fhos-prod` solo en una organización nueva paga y `fhos-dev` donde está, gratis (USD 45 por mes en total). Con las dos bases en la paga serían USD 55. Se contrata el día de la salida, no antes.
- **Día 19, aviso a Nico:** pasarle `docs/REVISION-NICO.md` antes de salir a producción.
- **Día 19, dependencias:** quedan avisos altos en `html-to-text` y `domutils`, que usa `react-email`. Solo procesan emails que armamos nosotros y no hay arreglo compatible todavía.
- **Día 19, velocidad:** en reposo la base responde bien, pero con horas de pruebas seguidas el plan gratis todavía corta alguna lectura. Supabase Pro lo mejora.
- **Día 19, práctica:** los alojamientos de práctica aparecen en Consola. Cuando termines, pedime que borre el tuyo.

- **Día 18, cuánto pagar por una seña:** cada hotel necesita su costo máximo por seña y por consulta calificada (Pauta → Reglas → "Objetivos de costo"). La demo trae $ 15.000 y $ 8.000 de ejemplo. Para La Guarida el número lo ponés vos.
- **Día 18, quién activa (decidido 22/12):** solo Full House activa anuncios y saca una regla del modo prueba. El hotel puede armarlos y crearlas.
- **Día 18, reglas que actúan:** conviene dejarlas dos semanas en modo prueba con datos reales antes de tocar "Que actúe".
- **Para el día 19, velocidad de la base:** tras dos horas de pruebas seguidas, la base de desarrollo (plan gratis) cortó dos lecturas por pasar los 8 segundos. En reposo la misma lectura tarda menos de 0,05. Consola ahora lee de a 3 alojamientos y, si uno falla, muestra los demás. Falta revisar los permisos por fila, que se calculan fila por fila, y decidir el plan de la base de producción.

- **Día 17, comisiones reales:** hace falta el porcentaje del contrato de cada hotel con Booking, Airbnb y los demás. Mientras no se cargue, el neto de esos portales sale como estimación (15% de referencia, 18% Despegar).
- **Día 17, a quién le llega el informe:** los emails se cargan en Informes → "A quién le llega". No sale ninguno de verdad hasta tener el dominio.
- **Día 17, año anterior:** la demo empieza en junio de 2026, así que el ritmo de reservas todavía no se compara con el año pasado. En un hotel real se resuelve importando su historial.
- **Día 17, contraseña del copiloto (ya no hace falta):** se resolvió dentro de la base, sin conexión aparte.

- **Día 16, reseñas solo a contentos (decidido 21/12):** Matías eligió pedirla solo a quien puso 9 o 10. Las reglas de Google piden no elegir a quién se le pide: si lo detecta, puede borrar reseñas de la ficha. Se cambia por hotel en Satisfacción → Reseñas y comentarios → "A todos los que contestan la encuesta".
- **Día 16, link de Google de La Guarida:** hace falta el de su Perfil de Empresa (Pedir opiniones). Sin link no se pide nada.
- **Día 16, cambio de criterio:** quien pone 6 o menos en la encuesta de salida ahora queda 60 días sin mensajes de venta. Antes esa nota no se estaba mirando.

- **Día 15, usuario de limpieza (resuelto 21/12):** creado en la demo con el Gmail de Matías y "+limpieza". Entra pidiendo el link con ese email.
- **Día 15, ofertas durante la estadía:** salen solo en el conserje. Las reglas del motor de contacto no dejan mandarle ventas a quien está alojado. Por WhatsApp o email va una sola, antes de llegar.
- **Día 15, 5 ofertas de La Guarida:** las pensás vos y las cargamos con el OK de la dueña.

- **Día 14, ocupación objetivo (resuelto 20/12):** 70% para el piloto, editable por hotel, con un objetivo para días de semana y otro para fin de semana (noches de viernes y sábado). Las fechas flojas miran los próximos 30 días (editable de 14 a 56).
- **Día 14, quién aprueba las fechas flojas:** dueño, encargado y Full House, desde el panel. El aviso por WhatsApp al encargado espera la app de Meta.
- **Día 14, tareas de fondo en la nube:** los viajes y las fechas flojas solo corren con la compu prendida (`npm run trigger:dev`). Para el piloto hay que publicarlas en Trigger.dev (plan gratis alcanza para empezar). Te paso los pasos cuando digas.

- **Día 13, activar el email real:** ¿qué dominio de Full House usamos y dónde se administra (NIC, DonWeb, GoDaddy, Cloudflare)? Conviene un subdominio, como `mail.tudominio.com`. Los pasos están en `docs/SETUP-CUENTAS.md`, "Activar el email real". Con eso se prueba la llegada a Gmail, que quedó pendiente.
- **Día 13, plan de Resend:** el gratis permite 100 emails por día y 3 dominios entre todos los hoteles. El de USD 20 por mes, 50.000 por mes y 10 dominios. Alcanza el gratis para el piloto; hay que pasar al pago antes de sumar el segundo o tercer hotel.

- **Día 12, ver pauta real:** hace falta la app de Meta (sección C de `docs/SETUP-CUENTAS.md`) y el token del usuario del sistema en `META_SYSTEM_USER_TOKEN`, con `META_ADS_MODE=live`. Con eso se elige la cuenta desde Integraciones y se compara el gasto de ayer con el Administrador de anuncios. También destraba el video para la revisión: el guion está en `docs/APP-REVIEW.md`.
- **Día 12, regla del anuncio cansado:** mirando día contra día marcaba 4 de los 8 anuncios de la demo. Ahora pide frecuencia subiendo 3 días seguidos y, en la última semana, al menos 5% menos de clics salientes (y de hook rate en video) que en la anterior. El 5% es una hipótesis: se ajusta con cuentas reales.
- **Día 12, TikTok:** sin conector hasta tener la app aprobada o contratar Windsor.ai (USD 19 a 99 por mes).

- **Día 11, probar con Meta de verdad:** hace falta un píxel de prueba de Full House (no el de un hotel: las pruebas también entran a sus números). En el Administrador de eventos de Meta se crea el conjunto de datos, se genera el token de la API de conversiones y se copia el código de "Probar eventos". Van en `.env.local` y en Vercel como `META_PIXEL_ID`, `META_CAPI_TOKEN` y `META_CAPI_TEST_EVENT_CODE`. No necesita la app de Meta.
- **Día 11, Google Ads:** Google cambió la forma de recibir conversiones y ahora pide habilitar también la "Data Manager API". Hacen falta el proyecto de Google Cloud, las credenciales (`GOOGLE_ADS_CLIENT_ID` y `GOOGLE_ADS_CLIENT_SECRET`) y el número de la cuenta administradora. Pasos en `docs/SETUP-CUENTAS.md` y `docs/INTEGRACIONES.md`.
- **Día 11, TikTok:** su documentación técnica no se pudo leer. El formato hay que confirmarlo con la primera cuenta real antes de prenderlo.
- **Envío automático:** sale cada minuto solo con `npm run trigger:dev` abierto, igual que las demás tareas. Mientras tanto está el botón **Enviar ahora**.

- **Resuelta: fecha mientras se paga.** Matías eligió el 15/12 guardarla 15 minutos, cerrarla en Channex mientras dura, que se libere sola y que el link de Mercado Pago venza a la misma hora. Ya está hecho.
- **Resuelta: extras en la seña.** Matías eligió el 15/12 que entren al total y que los que van con la seña se cobren al 100% por adelantado, además del porcentaje del alojamiento. Cada extra se puede pasar a "Se paga en el hotel". Ya está hecho. Si el huésped cancela, siguen la misma política que la seña. Para confirmar: comida incluye desayuno y kit de asado, que por defecto van con la seña.
- **Fotos y beneficio reales:** la demo usa ilustraciones hechas por nosotros, no fotos, y "salida tardía" como ejemplo. Para el piloto hacen falta sus fotos y que elija su regalo por reservar directo.

- **Descuentos y devoluciones en recepción:** hoy los hace solo el dueño o encargado. ¿Lo dejamos así o recepción puede hasta cierto monto?
- **Plazo de guarda de las fichas:** quedó en 12 meses y cada hotel lo cambia. Hay que confirmar el plazo legal de cada localidad.
- **Cuenta de Afip SDK:** hace falta para probar contra ARCA de verdad (homologación). Sin ella la factura sigue simulada. La guía para el contador está en `docs/GUIA-CONTADOR-ARCA.md`.
- **Qué no entró en el día 9:** foto en las tareas de mantenimiento, facturas en dólares y comprobantes para turistas extranjeros (apagados hasta que los valide el contador). Tampoco hay pantalla para sumar gente del equipo: hoy se hace con un script, y va con el alta guiada del día 19.

- **Mandar el formulario de certificación de Channex:** las pruebas están hechas y las respuestas en `docs/CHANNEX-CERTIFICACION.md`. Lo mandás vos con tu nombre, email y empresa (yo no cargo tus datos en sitios de afuera). Después Channex pide una videollamada compartiendo pantalla: ¿quién la atiende?
- **Estadía mínima "de paso":** a Channex le mandamos la mínima por día de llegada; la que se mide en cualquier noche de la estadía (`min_stay_through`) no la soportamos todavía. Va de la mano con la decisión del día 7 sobre fines de semana largos.
- **Tareas en segundo plano en la nube:** los envíos a Channex, la lectura de reservas y los iCal corren con Trigger.dev, que hoy anda solo cuando está abierto `npm run trigger:dev` en la compu. Para que corra solo hay que publicar las tareas en Trigger.dev (`trigger deploy`); te lo propongo para el día 19 o antes si querés probar sin la compu prendida.
- **Pxsol:** queda simulado hasta tener un hotel piloto con el módulo de API de Pxsol (USD 50 por mes del lado del hotel).

- **Estadía mínima en fines de semana largos:** hoy la mínima se mira solo en el día de llegada. Así, alguien que llega el jueves por 2 noches puede quedarse con el viernes de un finde largo aunque ese viernes pida 3 noches. La otra opción es exigir la mínima de cualquier noche de la estadía, como hace Channex. Te sugiero la segunda para fines de semana largos.
- **Bebés en la capacidad:** hoy un menor de 3 años no paga pero ocupa lugar de chico. Si algún hotel no los cuenta (por ejemplo, con cuna), lo agregamos como opción por tipo de cabaña.
- **Recargo de las OTA:** se aplica a toda la noche, incluidos los adicionales por persona. Booking, Airbnb y demás llevan recargo; agencias y "otro" no.
- **Importador:** hoy rechaza estadías que ya terminaron, porque está pensado para cargar lo que el hotel ya vendió a futuro. ¿Querés cargar también el historial pasado?
- **Planes de tarifa:** los dueños y encargados no pueden crear planes nuevos desde el panel (la pantalla dice "Pedíselo a Full House"). ¿Lo dejamos así?
- **Secreto del webhook de Mercado Pago:** hoy es uno solo para toda la aplicación de Full House. Si cada hotel usa su propia aplicación de Mercado Pago, hay que guardar uno por hotel.

- **Seguimientos de 72 h y 7 días:** hoy una cotización vale 48 h, y al vencer se cancelan los seguimientos pendientes, así que solo sale el de 24 h. Dos caminos: (a) cotizaciones válidas 7 días; (b) que los de 72 h y 7 días sigan después del vencimiento, sin link y ofreciendo cotizar de nuevo. Mi sugerencia: (b), porque no compromete precio por una semana.
- **Textos de las plantillas de seguimiento** (van a Meta como marketing cuando exista la app). 24 h: "Hola {{1}}, ¿pudiste ver la cotización de {{2}} del {{3}} al {{4}}? Te dejo el link de la seña por si querés asegurarla: {{5}}. Cualquier duda, respondé este mensaje." 72 h: "Hola {{1}}, te escribo por la estadía del {{2}} al {{3}} en {{4}}. Si te sirve, la seña se paga acá: {{5}}. Y si preferís otra fecha, respondé y te busco la más cercana." 7 días: "Hola {{1}}, último mensaje sobre tu consulta del {{2}} al {{3}} en {{4}}. Si más adelante querés retomarlo, respondé este mensaje y lo armamos de nuevo." ¿Los aprobás tal cual?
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

- 25/12/2026: vendedor IA iguala a Booking con límite, registro con la captura, aviso si se repite e imágenes en "Probar como huésped". Commits c0af436 a este.
- 25/12/2026: vendedor IA con lo aprendido de chats reales: siempre de vos, reglas R-01 a R-14, datos del hotel, precio por medio de pago y 40 casos nuevos. Commit 9ab47ea y siguientes.
- 25/12/2026: vendedor IA corregido con las 65 fallas, opciones nuevas en Asistente, "Probar como huésped" y fechas sin tarifa. Recorrido en la app publicada en celular y compu. Commits fbb8b86 a este.
- 24/12/2026: demora del vendedor configurable en Asistente, de 2 a 30 segundos (de fábrica 4 a 20). Los webhooks de WhatsApp e Instagram pasan a tener 5 minutos de límite, para que dos mensajes de 30 segundos no se corten. Recorrido del vendedor como prueba automática. Commit 08dfe7d.
- 23/12/2026: día 19, bloque A cerrado. Revisión de seguridad con cuatro hallazgos altos corregidos, permisos por alojamiento en la base, datos del huésped (copia y borrado), puesta en marcha, unidades y equipo, botón de freno del asistente, prueba completa de la consulta al informe, manual de emergencias y paquete para Nico. De paso se corrigió que entrar y tocar Inicio enseguida dejaba la pantalla en blanco. 1409 tests de unidad y aislamiento, 6 del candado, 99 de pantalla en cada tamaño y recorrido en la app publicada. Commit `8f71b33`.
- 22/12/2026: día 18 cerrado. Biblioteca de creativos, briefs y textos con Claude, publicación en Meta en dos pasos (simulada), reglas de pauta en modo prueba y consola con una tarjeta por alojamiento. Recorrido en la app publicada en celular y compu. Commit `5b1f03e`.
- 22/12/2026: día 17 cerrado. Panel del dueño en Inicio, números de gerencia, costos y comisiones de contrato, sugerencias de tarifa que solo suben, copiloto (10 de 10 en preguntas de respuesta conocida, y no entrega datos de otro hotel), informe semanal del dueño y técnico, tipos de huésped, avisos y comparación en Consola. Números probados contra cuentas hechas a mano. 1275 tests, 180 de pantalla en celular y compu, y recorrido en la app publicada. De paso, dos pruebas viejas que chocaban si corrían dos tandas a la vez. Commit `fc749a8`.
- 21/12/2026: día 16 cerrado. Pulso por WhatsApp y conserje, encuesta de salida, lectura por tema (30 textos revisados a mano: encontró 30 de 31 temas, 1 de más), pedido de reseña, mapa y lo más valorado. Se corrigió el silencio de ventas a quien se fue disconforme y los links cortados en la Bandeja del celular. Commit `338b989`.
- 20/12/2026: día 15 cerrado. Conserje por QR con apellido (wifi solo en la estadía, sin nadie alojado solo información general), pedidos que son tareas con hora límite y aviso si vencen, pedidos detectados por la IA en las conversaciones, chat con recepción a la Bandeja y "¿Cómo va todo?". Catálogo de ofertas con plantillas (cabañas, hotel y spa solo adultos), motor que destaca una por vez y aprende, pedido a la cuenta o con Mercado Pago (simulado) sin cobrar dos veces ni vender de más, y pantalla Pedidos. Las pruebas encontraron que si se cortaba un pedido antes de crear su tarea el reintento no la creaba, que el panel mostraba ganancia completa en ofertas sin costo cargado y que la pantalla Viajes no se actualizaba cuando el paso lo daba otro proceso: corregidos. 1174 tests, prueba de doble venta 6 de 6, 81 de 84 punta a punta en celular y en compu (las 3 fallas, corregidas y repetidas en verde) y recorrido en la app publicada en los dos tamaños. Commits `4fa5241`, `405f41c` y `926c6f1`.
- 20/12/2026: fechas flojas con objetivo de fin de semana y de días de semana por hotel (70% los dos para el piloto) y horizonte de 30 días editable. Corregido de paso: al correrse los tramos un día por día se habrían propuesto campañas repetidas para las mismas fechas. 1116 tests, pantallas de Contacto y viaje en celular y compu y recorrido en la app publicada. Commit `09ed6ab`.
- 20/12/2026: día 14 cerrado con WhatsApp y email simulados. Motor de contacto completo (escalera de canales con valor esperado, topes, horario, silencios por reserva futura, queja, WhatsApp ignorado y emails sin abrir, presión de contacto), viaje del huésped con modo acelerado, plantillas de WhatsApp listas para Meta, fechas flojas con aprobación de un toque, reactivación, pantalla Contacto y viaje y casilla de anuncios en la web. Las pruebas encontraron: el costo de WhatsApp del panel siempre daba cero, el silencio nuevo frenaba el recordatorio de una segunda reserva sin pagar, la lectura de resultados de campañas se pasaba de tiempo (de 208 a 7 ms) y dos pruebas de caja fallaban de madrugada: todo corregido. 1113 tests, 79 de 79 punta a punta en celular y 79 en compu (3 fallas corregidas y repetidas en verde) y recorrido en la app publicada en los dos tamaños. Sin pruebas con la IA real ni de concurrencia: no cambiaron el vendedor ni las reservas. Commits `8f50f30`, `41c6922`, `4bea3db` y `3b1f850`.
- 16/12/2026: día 13 cerrado con el envío simulado. Email: dominio propio con registros y control de DNS, editor por bloques con vista previa, borrador con Claude, segmentos con cuántos se puede escribir, campañas que pasan por el motor de contacto, baja y preferencias, rebotes y quejas, reservas por campaña y formulario de alta con confirmación. Las pruebas encontraron que "Ahora" podía dejar la campaña en "Programada" por milisegundos de diferencia entre relojes, y que Claude daba por hecho en qué cabaña se había alojado la persona: corregidos. 1062 tests, 74 de 74 punta a punta en celular y en compu (en compu se cayó el servidor local al final y 5 se repitieron aparte), y 6 pruebas de tono (cerca de USD 0,07). Recorrido en la app publicada en los dos tamaños. Commit `08abe7d`.
- 16/12/2026: día 12 cerrado con las plataformas simuladas. Pauta con costo por seña, ROAS real, costo por consulta calificada y tasa de calificada a seña; lectura de 4 partes por conjunto, aviso de anuncio cansado y de consultas peores; origen de cada reserva; bajada diaria de Meta y Google (sin probar con cuentas reales); públicos de retargeting por dentro. En la batería completa de compu fallaron una vez dos pruebas ajenas a la pauta (borrador del vendedor y pago de la seña); repetidas 3 veces pasaron todas, y también en la app publicada. La causa no se confirmó. Commit `d749926` y el siguiente.
- 16/12/2026: día 11 cerrado con las plataformas simuladas. Conversiones hacia Meta (web, WhatsApp y charla), Google Ads (Data Manager API), TikTok y GA4: una sola vez cada una, email y teléfono cifrados, 8 reintentos con aviso. Píxeles de Meta y TikTok con el mismo id que el servidor (antes la web mandaba a Meta la seña en vez del total: corregido). Pantallas Conversiones e Integraciones, claves en Vault y conexión con Google lista. 959 tests, 6 de concurrencia, punta a punta en celular y compu (las 5 fallas de la primera tanda se corrigieron o eran cruces entre corridas, y se repitieron en verde) y recorrido en la app publicada. Sin pruebas con la IA real: no cambiaron las instrucciones ni las respuestas del vendedor. Commit `24a819c`.
- 16/12/2026: si falla la lectura de un precio, un ajuste o la disponibilidad, no se cotiza: el panel y la web avisan con Reintentar, el vendedor dice que confirma el precio en unos minutos y pasa a una persona, y a los canales no se les manda nada hasta poder leer bien. Sentry encendido en las tareas en segundo plano (antes esas fallas no llegaban). 928 tests, 6 de concurrencia, 128 de 128 punta a punta en celular y compu, y recorrido en la app publicada. Sin pruebas con la IA real: no cambiaron sus instrucciones. Commit `f848b65`.
- 15/12/2026: si falla una lectura del panel, la pantalla avisa "No se pudieron cargar los datos, reintentá" con el botón Reintentar, nunca una lista vacía, y la falla queda en Sentry. Los formularios avisan ahí mismo sin perder lo cargado. 895 tests y 118 de 118 punta a punta en celular y compu. Commit `772ade5`.
- 15/12/2026: los extras que van con la seña se cobran al 100% por adelantado y, si se cancela, siguen la misma política que la seña (decisión de Matías). 886 tests, 6 de concurrencia y 24 recorridos contra la app publicada. Punta a punta completo en celular y compu: 106 de 108 en la corrida final; las otras 2 (Bandeja y foto de Reservas web, en compu) pasaron 5 de 5 al repetirlas. Commit `b7c8581`.

- 15/12/2026: extras en la seña (decisión de Matías). Entran al total, la seña se calcula sobre ese total y cada extra se puede pasar a "Se paga en el hotel". 885 tests, 6 de concurrencia, 106 punta a punta en celular y compu, y 22 contra la app publicada. Commit `fe027cf`.

- 15/12/2026: fecha guardada 15 minutos mientras se paga en la web (decisión de Matías). Cierra y reabre en Channex, se libera sola, el link de Mercado Pago vence a la misma hora y un pago tardío pasa por el segundo chequeo. 881 tests y 6 de concurrencia en verde. Punta a punta en celular y compu: 103 de 104 en la corrida completa; la que falló era una prueba del día 9 que no esperaba a que se guardara la limpieza, ya corregida y repetida. Recorrido en la app publicada. Commit `e6f7e7e`.

- 15/12/2026: día 10 cerrado. Motor de reservas web en tres idiomas con el mismo cotizador y candado, seña, extras, beneficio por reservar directo, origen de la visita, botón y marco para la web del hotel, dominio propio, un solo recordatorio y pantalla Reservas web. Encontrado y arreglado en las pruebas: en un celular lento se perdían los datos elegidos antes de que cargara la página. 871 tests, 4 de concurrencia, 102 punta a punta, y 18 contra la app publicada (abre en 0,5 s con 4G). Commit `42387eb`.

- 15/12/2026: pasos de prueba del día 9 recorridos en la app publicada y reescritos con los nombres exactos. Regla nueva: no se pasan pasos sin haberlos recorrido.

- 15/12/2026: arreglos del día 9 que encontró Matías (cobro que no confirmaba, link de check-in escondido, "Cargar como nuevo") y regla de probar todo en celular y en compu, con control automático. Commit `a59454c`.

- 15/12/2026: día 9 cerrado. Recepción, check-in online, ficha de pasajeros con documento cifrado, cuenta, caja por turno, cierre diario, factura (simulada hasta tener Afip SDK), limpieza y mantenimiento. Auditoría de seguridad con sus arreglos y tests. `npm run check`, candado y 76 pruebas de punta a punta en verde. Commits `8884c86` y `cc80d86`.

- 14/12/2026: certificación de Channex, pruebas 1 a 11 en staging con task IDs reales y lectura de vuelta. Arreglos: el envío completo leía solo 1000 filas de tarifas (ahora por páginas), reservas e iCal mandaban un día de más, webhook salteado sin URL pública, espera máxima configurable. 801 tests, 4 de concurrencia. Commit `931e08e`.
- 14/12/2026: consultas que se cortaban en 1000 filas. El gasto de IA del mes ahora se suma en la base (función ai_spend_micros); cotizador, resumen de precios del vendedor, calendario, tarifas, Plata en la mesa, exportación iCal y revisión semanal leen por páginas. 806 tests, 4 de concurrencia. Commit `27033b5`.
- 14/12/2026: día 8. Channex (API v1) en staging con propiedad, tipos, planes, ARI y reserva de Booking CRS de punta a punta; register_ota_overbooking; iCal importar y exportar; Pxsol simulado; pantallas de canales y migración. 784 tests, 4 de concurrencia, 16 punta a punta (canales y PMS). Commit `e9ac701`.
- 12/12/2026: día 7. Candado (reserve_inventory, move_reservation, block_unit), cotizador completo, tarifas por rango, calendario, reservas, importador, seña con Mercado Pago (Orders) y transferencias. 688 tests, 4 de concurrencia y 10 punta a punta del PMS. Commit `ea80a17`.
- 12/12/2026: día 6 cerrado. Tono aprobado por Matías (umbral 3,0); instrucciones 2026-12-12.7 piden la seña en cada cierre, derivan pedidos de datos de otros huéspedes y preguntan la edad de los chicos. 9 de 10 casos fallidos corregidos (USD 0,47). Commit `01e9e19`.
- 12/12/2026: pruebas del vendedor más baratas (juez en Haiku, estimación antes de correr, tope de USD 3, suite completa solo al cierre). Corrida completa: USD 2,33, cero datos inventados. Commit `4ba532b`.
- 12/12/2026: día 6 casi cerrado. Historial de La Guarida analizado y anonimizado (docs/LA-GUARIDA-HISTORIAL.md, 40 casos golden privados), pruebas del vendedor en 4 suites con juez y reporte, extracción automática con puntaje de lead, seguimientos 24 h, 72 h y 7 días con motor de contacto provisorio, Plata en la mesa, correcciones, Lo que el bot no supo, revisión semanal e importador. Golden 36 de 40, audios pasa; falta tono y se acabó el crédito de Claude. 596 tests de unidad y RLS y 4 punta a punta nuevos en verde. Commit `2dc4e18`.
- 11/12/2026: día 5 cerrado (con WhatsApp simulado). Vendedor IA con Claude: 12 herramientas, cotizador con disponibilidad real, link de seña simulado, instrucciones con caché, filtro de salida, modos Sombra, Copiloto y Piloto automático, pase a persona con aviso al encargado, aprobación con "1", borradores en la bandeja y pantalla Asistente. Costo medido: unos 2 centavos de dólar por respuesta. 6 de 6 evals con Claude real, 477 tests de unidad y RLS y 38 punta a punta en verde. Commit `9bbd3d6`.

- 11/12/2026: día 4 cerrado (WhatsApp real pendiente de la app de Meta). Adaptador de WhatsApp (real y simulado), webhook con firma y sin duplicados, estados, costo por mensaje, Instagram simulado, transcripción de audios con ElevenLabs, bandeja en vivo con filtros, compositor con plantillas, tomar control y simulador, pipeline con arrastre y motivo de pérdida obligatorio, tiempos de respuesta por franja y chat web. 451 tests de unidad y RLS y 34 punta a punta en verde; las pruebas del día contra Vercel, 16 de 16. Las funciones de Vercel pasaron a San Pablo, al lado de la base: un mensaje entrante bajó de 4,5 a menos de 1 segundo. Commit `d99e776`.

- 11/12/2026: día 3 cerrado. Identidad (teléfonos argentinos a +549, unión por teléfono, email, IDs de clic y código ref), eventos con etiqueta de confianza, /api/track, script t.js (4,7 KB), web de prueba /demo-web, ficha 360 con línea de tiempo, filtros y unión de fichas. 425 tests de unidad y RLS y 24 punta a punta en verde. Commit `cc84741`.

- 11/12/2026: día 2 cerrado. 70 tablas con RLS por área, disponibilidad, secretos en Vault, 13 vistas de métricas, demo Complejo Sierras (9 meses, idempotente) y pantallas de huéspedes, reservas y bandeja. 393 tests de unidad y RLS y 20 punta a punta en verde. Commit `19955c7`.

- 11/12/2026: día 1 cerrado. App en Vercel, login por link, multi-cliente con RLS, panel, alojamientos, consola, Sentry y Trigger.dev probados; 32 tests de unidad y RLS y 18 punta a punta en verde (también contra Vercel). Commit `36588eb`.

- 7/12/2026: día 0 cerrado. Supabase y Sentry conectados y probados; Vercel falla al iniciar sesión y pasa al día 1. Agenda confirmada.
- 7/12/2026: día 0 (primera parte). Programas revisados, `scripts/check-env.mjs`, Project ID en `.mcp.json`, Context7 y Playwright probados, repositorio subido a GitHub, aprobaciones y material de La Guarida anotados. Commit `9a96f85`.
