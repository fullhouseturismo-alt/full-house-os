# Guion del video para la revisión de Meta

Meta pide un video por cada permiso que se solicita. Se graba cuando exista la app de Meta y el número de prueba esté conectado. Pantalla completa, sin cortes, con el puntero visible. Duración: de 2 a 4 minutos por permiso.

## Antes de grabar

1. Número de prueba de Meta conectado al alojamiento de demostración (Integraciones).
2. Un celular con WhatsApp distinto del número del hotel, para hacer de huésped.
3. Vendedor IA en modo Sombra (pantalla Asistente) para mostrar la revisión humana.
4. Navegador en inglés o con subtítulos en inglés: los revisores los piden.

## whatsapp_business_messaging

1. Mostrar el panel con la URL visible y entrar con el usuario de prueba.
2. Desde el celular, mandar al número del hotel: "Hola, precio del 8 al 12 de enero para dos adultos y un nene de 6".
3. En el panel, abrir Bandeja: aparece la conversación sola, sin recargar.
4. Mostrar el borrador del vendedor con la cotización y el link de seña. Explicar en pantalla: "La respuesta queda en borrador; una persona la aprueba".
5. Tocar Aprobar. Mostrar en el celular que llega el mensaje.
6. Desde el celular escribir "pasame con alguien". Mostrar que la conversación queda como "Pidió una persona" y responder a mano desde el panel.
7. Mostrar que el mensaje manual llega al celular.

## whatsapp_business_management

1. Ir a Integraciones y mostrar el número conectado (registro con inicio de sesión integrado).
2. Mostrar las plantillas del hotel y su estado de aprobación.
3. Mandar una plantilla aprobada a una conversación con la ventana de 24 horas cerrada.

## ads_read (lectura de métricas)

Se graba con una cuenta publicitaria real que tenga gasto en los últimos 7 días: Meta compara lo que se ve en pantalla con la cuenta. No sirve la demo.

1. Mostrar el panel con la URL visible y entrar con el usuario de prueba.
2. Menú **Integraciones** → tarjeta "Cuentas publicitarias". Elegir la cuenta en "Cuenta de Meta" y tocar **Conectar cuenta de Meta**. Subtítulo: "The agency connects the hotel's ad account. Access is read only".
3. Menú **Pauta** → **Actualizar ahora**. Esperar a que diga "Números al día".
4. Mostrar el gasto y las consultas iniciadas en "Lo que dice Meta y lo que registró el sistema". Abrir al lado el Administrador de anuncios con las mismas fechas y mostrar que el gasto coincide.
5. Entrar a una campaña. Mostrar, en un anuncio, gasto, frecuencia, CPM y costo por resultado. Subtítulo: "Spend, frequency, CPM and cost per result for each ad, compared inside its own ad set".
6. Cambiar el período a 7 días y mostrar que los números cambian.

## ads_management y business_management

- `business_management`: alcanza con el paso 2 del video anterior, que muestra la lista de cuentas del negocio.
- `ads_management`: se pide por la publicación de anuncios, las reglas de pauta y los públicos personalizados. Tiene su propio video.

## ads_management (publicar anuncios y reglas)

La pantalla ya está (día 18). Falta la app de Meta: hoy todo sale con el cartel "Simulado" y así no sirve para la revisión. Se graba con una cuenta publicitaria real, un conjunto de anuncios de mensajes de WhatsApp que ya exista y un video propio de menos de 50 MB.

1. Mostrar el panel con la URL visible y entrar con el usuario de prueba. Elegir el alojamiento arriba, en "Alojamiento".
2. Menú **Creativos** → pestaña **Pedir un brief** → elegir "Para quién" y "Formato" → **Armar el brief**. Mostrar los 5 textos. Subtítulo: "The tool drafts the ad. A person chooses the text and uploads the video".
3. En "Subir la pieza terminada", elegir el video → **Subir archivo**.
4. En "Armar el anuncio": elegir el conjunto en "Conjunto de anuncios", el texto en "Texto de base" → **Subir en pausa**. Subtítulo: "The ad is always created with status PAUSED. It cannot spend money yet".
5. Abrir al lado el Administrador de anuncios, entrar al conjunto y mostrar el anuncio nuevo **en pausa**, con el mismo nombre que en el panel.
6. Volver al panel, pestaña **Para aprobar** → **Aprobar y activar** → **Sí, confirmar**. Subtítulo: "Only an agency administrator can activate an ad. We store who approved it and when".
7. En el Administrador, recargar y mostrar que el anuncio pasó a activo o en revisión. Volver a ponerlo en pausa a mano al terminar.
8. Menú **Pauta** → pestaña **Reglas** → en "Gastó 2 veces el objetivo sin ninguna seña", **Usar esta** → **Guardar en modo prueba** → **Revisar ahora**. Mostrar "Qué pasó". Subtítulo: "New rules only log what they would do. An administrator turns them on".

### Texto para el formulario (en inglés)

> Full House OS is a hotel management system used by a marketing agency and its hotel clients. We read campaigns, ad sets, ads and daily insights from ad accounts the agency manages, and show them next to the bookings each ad generated, so the hotel knows the real cost of a paid booking. With ads_management we create ads inside an ad set the hotel already has, always paused, and an agency administrator approves each one before it runs. Optional rules can pause an ad or change an ad set's daily budget by at most 30%, with a daily cap; they start in a log-only mode and an administrator has to turn them on. Custom audiences include only guests who opted in to personalized ads. Emails and phone numbers are hashed with SHA-256 before being sent, and guests who withdraw consent are removed in the next daily sync.

## Texto para el formulario de WhatsApp (en inglés)

> Full House OS is a hotel management system. Hotels connect their WhatsApp Business number so guests can ask about availability and prices. Replies are drafted by an assistant and approved by hotel staff, or sent by staff directly. Guests can ask for a human at any time. We only message guests who wrote first, inside the 24 hour window, or with approved templates.
