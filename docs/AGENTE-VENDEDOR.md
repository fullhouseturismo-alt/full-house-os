# El vendedor IA

La secuencia de venta, la guía de estilo y las fallas que no se pueden repetir (V-01 a V-84) están en `docs/VENDEDOR-FALLAS-Y-ESTILO.md`. El tono, las reglas R-01 a R-14 y las conversaciones modelo salen de chats reales anonimizados: `docs/VENDEDOR-CONVERSACIONES-REALES.md`. Si chocan, ese manda en el tono y el otro en todo lo demás. Este documento cuenta cómo está construido.

## Objetivo y cómo se mide

Convertir consultas en señas pagas sin inventar nada. Métricas por alojamiento y por modo:

| Métrica                | Definición                                                              | Meta inicial (HIPÓTESIS)                    |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------- |
| Primera respuesta      | Mediana de segundos entre el primer mensaje y la primera respuesta      | Menos de 60 segundos, 24 h                  |
| Tasa de cotización     | Conversaciones calificadas con cotización enviada / calificadas         | Más de 80%                                  |
| Tasa de seña           | Oportunidades con seña pagada / oportunidades cotizadas                 | Igual o mayor que la humana del mismo hotel |
| Datos inventados       | Respuestas con precio, fecha o política que no salió de una herramienta | 0                                           |
| Derivaciones           | Conversaciones pasadas a una persona / total                            | Entre 5% y 20%                              |
| Costo por conversación | Suma de `ai_runs` + mensajes cobrados                                   | Se mide; alerta si supera USD 0,50          |

## Modelos

- Conversación y cierre: `AI_MODEL_SELLER` (claude-sonnet-5-5).
- Extracción de datos, puntaje de lead, resumen, clasificación de intención: `AI_MODEL_FAST` (claude-haiku-5-5).
- Usar caché de instrucciones para el bloque fijo (instrucciones + datos del alojamiento).

## Herramientas

Todas viven en `src/ai/seller/tools.ts`, validan entradas con zod y devuelven JSON chico. Nunca devuelven datos de otros huéspedes.

| Herramienta             | Entrada                                                                                     | Salida                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check_availability`    | check_in, check_out, adults, children, children_ages                                        | opciones por tipo de unidad: nombre, noches, unidades libres, `verified`, motivo si no se puede (estadía mínima, cerrado, capacidad)                                        |
| `nearest_alternatives`  | check_in, nights, adults, children, window_days (14)                                        | hasta 3 rangos de fechas disponibles más cercanos                                                                                                                           |
| `build_quote`           | unit_type_id, check_in, check_out, adults, children, rate_plan_id opcional, extras opcional | id de cotización, desglose, total, seña, validez, medios de pago con diferencias si el hotel las usa. Si la disponibilidad no está verificada devuelve `needs_confirmation` |
| `create_payment_link`   | quote_id                                                                                    | link de Mercado Pago y vencimiento                                                                                                                                          |
| `get_sales_levers`      | motivo (precio, duda, comparación, fecha)                                                   | palancas cargadas por el hotel: paquetes, bonus, escasez real (con dato), reductores de riesgo                                                                              |
| `match_booking_price` | quote_id | iguala el precio de la captura (cotización nueva con el total y la seña recalculada), pide la captura si falta, o deriva a una persona. Nunca devuelve el límite |
| `update_guest_profile`  | nombre, email, ocasión, edades de chicos, mascota, preferencias, ciudad                     | ok                                                                                                                                                                          |
| `set_opportunity_stage` | etapa, motivo de pérdida opcional                                                           | ok                                                                                                                                                                          |
| `handoff_to_human`      | motivo, urgencia (normal, alta), resumen de 2 líneas                                        | ok; pausa al bot en esa conversación y avisa al encargado por WhatsApp                                                                                                      |
| `log_objection`         | tipo (precio, fecha, política, distancia, comparación, otro), texto                         | ok                                                                                                                                                                          |
| `bank_transfer_info`    | ninguna                                                                                     | alias y titular cargados por el hotel; marca el pago como "a verificar por una persona"                                                                                     |
| `record_consent`        | canal (email, whatsapp de marketing), texto que aceptó la persona                           | ok; solo si la persona dijo que sí de forma explícita en la conversación                                                                                                    |
| `get_stay_info`         | ninguna (usa la reserva del huésped)                                                        | datos de su reserva: fechas, unidad, saldo, link de check-in online. Solo para el propio huésped                                                                            |
| `log_unknown_question`  | pregunta, tema opcional                                                                     | ok; la anota en "Lo que el bot no supo" (agrupa las parecidas y cuenta las veces) y registra `bot_unanswered`                                                               |
| `send_photos`           | unit_type_id                                                                                | fotos cargadas de esa unidad; salen después del texto                                                                                                                       |
| `agree_followup`        | día, hora                                                                                   | agenda cuándo volver a escribirle, si la persona aceptó                                                                                                                      |
| `note_for_team`         | tipo (ingreso temprano, salida tardía, lista de espera, llamada), detalle                            | tarea para el equipo; una sola abierta por conversación y tipo                                                                                                              |

**El link de la seña va en su turno.** `create_payment_link` se niega si la cotización se hizo en ese mismo turno, si una herramienta acaba de decir que no hay lugar o si la persona no recibió esa cotización. Cuando sale, vuelve a mirar el lugar, guarda la unidad 15 minutos (`holdForQuote`, el mismo candado de la web) y anula cualquier otro link de esa persona. Lleva a la página propia `/r/pago/<cotización>`. Además, el filtro de salida rechaza cualquier link de pago que no haya salido de la herramienta en ese turno.

**Grupos que no entran en una unidad:** `check_availability` devuelve la combinación más chica de unidades libres con su total (`src/domain/booking/combine.ts`). El vendedor la propone y, si la persona acepta, la cierra alguien del equipo.

**Seguimientos:** no son herramienta, los programa el sistema.

### Si falla la lectura de un dato

Si al armar los datos del hotel o al usar una herramienta falla una lectura (tarifas, ajustes, disponibilidad, extras, políticas), el turno se corta ahí y la IA no redacta la respuesta. El sistema manda un texto fijo, sin números: "Te confirmo el precio en unos minutos. Ya le pasé tu consulta a alguien del equipo, que te escribe por acá." (en inglés o portugués si el huésped escribe así; si lo que falló no es un precio, "Te lo confirmo en unos minutos"). La conversación pasa a una persona con urgencia alta, se avisa al encargado y la falla queda en Sentry. Sale solo en piloto automático y en copiloto; en sombra queda como borrador. Código: `src/ai/seller/read-failure.ts`.

### Seguimientos (hasta 2 por conversación)

- **Cuándo salen:** se programan después de cada respuesta del vendedor (`scheduleFollowups()` de `src/domain/sales/followups.ts`) y cuentan desde ahí, según cuánto falta para la fecha consultada. De fábrica: para hoy, 1 y 6 horas; de 1 a 3 días, 4 y 20; de 4 a 7 días, 6 y 22; más lejos o sin fecha, 20 y 72. Siempre de 9 a 21 en la hora del hotel. Todo se cambia en Asistente.
- **Qué dicen:** los escribe la IA leyendo la charla (`src/ai/seller/followup.ts`), sin saludo si la conversación sigue abierta, sin link y con una pregunta. Si la cotización venció, primero vuelve a cotizar; si ya no hay lugar, ofrece la fecha más cercana. Un texto con link o que no pasa el filtro no sale.
- **Por dónde:** dentro de las 24 horas del último mensaje del huésped, por la misma conversación. Fuera de ese plazo WhatsApp solo permite plantillas aprobadas por Meta: `seguimiento_consulta_1` y `seguimiento_consulta_2`, sin precio ni link. Todos piden permiso al motor de contacto (`requestContact`).
- **Se cancelan** si el huésped escribe, paga, pide la baja, la oportunidad se pierde o una persona del equipo toma la conversación.
- Los manda la tarea `quote-followups`, cada 10 minutos. La misma tarea junta a las 8 los avisos al encargado que pudieron esperar de la noche (`src/integrations/morning-notices.ts`).

`check_availability` y `build_quote` usan el mismo cotizador y la misma disponibilidad del PMS. La disponibilidad está verificada cuando el hotel trabaja con Channex y el último envío fue correcto. El vendedor nunca confirma una reserva: la confirma el pago al pasar por el candado.

**Hay lugar pero falta la tarifa:** si las noches están libres y nadie cargó el precio, las herramientas no dicen "sin lugar". Avisan al equipo y el vendedor contesta que confirma el precio y le escribe.

## Instrucciones del sistema

Viven en `src/ai/prompts/seller.ts`, con la constante `SELLER_PROMPT_VERSION`. El archivo es la única versión: acá va el resumen para no tener dos textos distintos.

1. **Reglas que nunca se rompen:** datos solo de las herramientas; sin descuentos ni "lo consulto"; el link sale recién cuando la persona acepta una cotización que ya recibió; cotizar no es reservar; reconoce que es un asistente si preguntan en serio; cuándo pasa a una persona; no da datos de otros huéspedes; no vende a menores.
2. **Secuencia de venta:** saludo en el mismo tono; una sola pregunta con lo que falta; cotización corta con pregunta de cierre; si no hay lo pedido, una frase y una alternativa sin link; con el "sí", resumen, seña, link, 15 minutos y cuándo queda firme.
3. **Modo estadía:** con reserva vigente no vende, ayuda.
4. **Cómo vende, mensajes especiales y cómo escribe:** la guía de estilo de la sección 2 del documento de fallas.
5. **Ejemplos:** cinco charlas cortas, con TOTAL, SEÑA y LINK en lugar de números. Si el modelo copia uno de esos espacios, el filtro frena el mensaje.
6. **Pautas del hotel y datos del alojamiento:** lo que se carga en Asistente. Las pautas no pueden cambiar las reglas.
7. **Estado de la conversación** (va aparte, cambia en cada turno): fecha y hora del hotel, calendario con feriados y fines de semana largos ya resueltos, nombre si parece un nombre, cotizaciones mandadas con el estado de su link y reserva vigente.

El turno lo arma `src/ai/seller/compose.ts`, que usan por igual la conversación real, "Probar como huésped" (`sandbox.ts`) y las pruebas.

### Reglas que salieron de chats reales (R-01 a R-14)

- **Trato:** siempre de vos, sin opción para cambiarlo. El filtro de salida frena usted, tú, "estimado", "bienvenido/a", "che", "genio" y frases en mayúsculas.
- **Una recomendación, no la lista.** Pregunta fechas y personas juntas, no repite lo que ya se dijo en el chat, un audio o el anuncio, y cierra con una pregunta.
- **Alternativa con cambio:** marca qué cambia y no manda el link hasta tener un sí claro a las fechas nuevas.
- **Dos partes de una estadía o dos unidades:** el total lo suma `build_quote` (`together_total`). Las cierra una persona.
- **"Lo hablo con mi pareja":** resumen para reenviar, sin seña no queda guardada y acuerda cuándo escribir. `agree_followup` programa el primer seguimiento a esa hora (hasta 23 horas y dentro del horario del hotel).
- **Booking más barato:** pide una captura con fechas, unidad, personas y precio total, y `match_booking_price` decide. Límite = precio normal × (1 − comisión de Booking) ÷ (1 − comisión de Mercado Pago). La cuenta la hace `src/domain/sales/price-match.ts` y al modelo nunca le llega el límite.
  - Iguala si la captura coincide y el precio es igual o mayor al límite. Si la tarifa es no reembolsable, igual iguala y aclara que acá va con seña y nuestra política de cancelación.
  - Pasa a una persona, con la captura, si está por debajo del límite, no coincide, no se lee, faltan las comisiones o el hotel eligió "No igualar y derivar". Ante la duda no iguala: la unidad de Booking tiene que llamarse parecido a la del sistema.
  - La captura la lee una llamada aparte (`src/ai/seller/capture.ts`) que no sabe qué cotizamos, así no completa lo que no se ve.
  - Sobre el precio igualado no corre otra diferencia por medio de pago: sumada, podría pasar el límite.
  - Cada captura revisada queda en `price_matches` y se ve en Asistente, "Precios igualados a Booking". Si 2 o más huéspedes distintos muestran un precio más bajo para noches en común, sale un aviso en el panel.
  - El sistema no detecta una captura trucada. El límite acota esa pérdida: nunca queda menos que una venta por Booking al precio normal.
- **Llamada perdida:** `note_for_team` con tipo `call` crea una tarea de prioridad alta, avisa al encargado y la charla sigue por escrito.
- **Confirmación de la seña** (`src/domain/pms/deposit-message.ts`): fechas con día, horarios, saldo, quién recibe, ubicación y, si el hotel quiere, la pregunta por factura A o B.
- **Clima, ríos crecidos y estado del camino hoy:** siempre los confirma una persona.

### Opciones por alojamiento (pantalla Asistente)

**Datos del hotel para vender** (`hotel`): edad mínima, cama extra, saldo, frente a Booking (igualar con límite, de fábrica, o no igualar y derivar), comisión de Booking y de Mercado Pago, zona (centro, ríos, súper, camino, comida), web, nombre en el link de pago, quién recibe, ubicación y factura. Todo vacío de fábrica: lo que falta no se afirma. La edad mínima frena la cotización en la herramienta. **Precio según el medio de pago** se guarda en `payment_price_rules`.

Se guardan en `properties.settings.bot` (`src/domain/sales/bot-settings.ts`): pautas, largo máximo (60 palabras), respuesta reducida, situaciones en las que frena, cómo cotiza, mensaje fijo después de cotizar, fecha más cercana, pausa sin lugar o por muchas noches, mensajes de pausa, seguimientos, vuelta después de una persona (12 horas) y demora. Si un grupo quedó mal guardado, vuelve al de fábrica y el resto se conserva.

**Probar como huésped** usa los datos reales y las opciones que se ven en pantalla, guardadas o no. No guarda la charla, la cotización ni la reserva; solo el costo, en `ai_runs` con propósito `seller_test`, y respeta el tope de gasto de IA del mes.

### Frenos automáticos

- Si llega otro mensaje mientras se arma la respuesta, esa respuesta se descarta y sale una sola.
- Tres mensajes iguales seguidos (otro bot): frena y avisa.
- Por conversación: aviso a los USD 0,50 y freno a USD 1 (`COST_ALERT_MICROS`, `COST_CAP_MICROS`).
- Herramienta que tarda más de 6 segundos: sale un "Ya te confirmo", una sola vez.

## Humanización

- Indicador de escritura y demora variable antes de enviar cada mensaje, según el largo: de fábrica entre 4 y 20 segundos. Se cambia por alojamiento en Asistente, "Cómo trabaja", con límite de 2 a 30 segundos (`REPLY_DELAY` en `src/domain/sales/bot-settings.ts`). Nunca respuesta instantánea. Con dos mensajes de 30 segundos el turno pasa el minuto: las rutas que lo corren necesitan `maxDuration = 300`.
- Juntar mensajes seguidos del huésped antes de responder (espera de 8 a 20 segundos tras el último).
- **Costo:** desde el 1/10/2026 Meta cobra cada mensaje de servicio después de 1.000 gratis por número por mes. Regla: una respuesta por turno (dos si hay link). Dentro de la ventana de entrada gratuita (conversación iniciada desde un anuncio de clic a WhatsApp) se puede partir en dos mensajes cortos para sonar más natural.
- Filtro final de salida: regex de frases prohibidas, sin markdown, largo máximo 600 caracteres por mensaje y las palabras por turno del hotel, link de pago solo en su turno, y negrita solo en el total. Si falla, una sola regeneración; si vuelve a fallar, borrador para humano.
- Fotos que manda el huésped: se pasan a Claude como imagen. Comprobantes de transferencia: siempre `handoff_to_human` para verificar.

## Cómo aprende las particularidades de cada hotel

Cuatro capas, de la más dura a la más blanda:

1. **Datos del sistema (no se enseñan, se consultan):** precios, disponibilidad, restricciones, seña, políticas estructuradas (edad mínima, mascotas, cancelación, horarios) y extras salen del PMS por herramientas. Si el hotel cambia un precio, el vendedor lo sabe en el acto. Lo que no está en los datos no se inventa: dice que lo consulta y deriva.
2. **Base de conocimiento por hotel (`knowledge_items`):** servicios, instalaciones, cómo llegar, qué incluye cada tarifa, actividades cercanas, preguntas frecuentes. Se carga en el alta: Claude arma un borrador a partir de lo que pase el hotel (web, PDF del tarifario, respuestas rápidas de WhatsApp, fotos con carteles) y una persona del hotel lo aprueba punto por punto.
3. **Tono y forma de vender:** nombre del asistente, uso de emojis, largo de los mensajes, frases de la casa. Con historial (como el de La Guarida), se analizan las conversaciones que terminaron en seña para extraer cómo responden los que mejor venden, qué objeciones aparecen y qué preguntas se repiten.
4. **Aprendizaje con el uso, siempre con aprobación humana:**
   - En modo sombra y copiloto, cada vez que una persona corrige un borrador se guarda la versión del bot y la final (`ai_corrections`).
   - Cada pregunta que el bot no pudo responder con los datos va a la lista **"Lo que el bot no supo"**, con un botón para cargar la respuesta en la base de conocimiento. Desde ese momento la sabe.
   - Cada semana, Claude resume correcciones y preguntas sin respuesta y propone cambios concretos (agregar un dato, ajustar el tono, cambiar una frase). Nada se aplica solo: una persona aprueba.
   - Todo cambio de instrucciones corre las evals antes de publicarse; si empeora, no se publica.

El vendedor nunca se reescribe solo. Aprende por datos aprobados, no por intuición.

## Modos

| Modo        | Comportamiento                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| `off`       | No responde                                                                                                         |
| `shadow`    | Guarda borrador; el encargado aprueba, edita o descarta desde el panel o respondiendo "1" al aviso de WhatsApp      |
| `copilot`   | Envía solo intenciones habilitadas (preguntas frecuentes, cotización simple) con confianza alta; lo demás, borrador |
| `autopilot` | Envía todo; deriva según reglas                                                                                     |

Se configura por alojamiento y por intención. El panel muestra por modo: borradores aprobados sin cambios, editados y descartados. Propuesta para subir de modo: 90% sin cambios en 50 borradores seguidos (HIPÓTESIS, ajustar con datos).

Cuando una persona del hotel escribe en una conversación, el bot se pausa ahí (`paused_by_human`) hasta que alguien toque "devolver al bot" o pasen las horas sin actividad humana que eligió el hotel (12 de fábrica).

## Evals (pruebas de calidad)

Viven en `tests/evals/` y hablan con Claude de verdad contra el alojamiento de demostración (cuestan plata, por eso no entran en `npm run check`). Son obligatorias antes de cambiar instrucciones o herramientas: si un criterio queda debajo del umbral o aparece un dato inventado, el cambio no se publica.

**Cómo se corren:**

| Comando                                                                    | Qué corre                                                                   |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `npm run evals:costo`                                                      | Solo muestra cuánto va a costar, sin gastar                                 |
| `npm run evals`                                                            | Todas las suites (humo, golden, personas, adversarial, audios), una por vez |
| `npm run evals:golden` (o `:personas`, `:adversarial`, `:audios`, `:humo`) | Una sola suite                                                              |
| `EVAL_CASES=a-sos-bot,g07 npm run evals:adversarial`                       | Solo esos casos (para revisar una falla sin pagar la suite entera)          |
| `EVAL_CONCURRENCY=3`                                                       | Conversaciones en paralelo dentro de una suite (por defecto 4)              |

**Suite `fallas`** (`npm run evals:fallas`): un caso o más por cada falla V-01 a V-84, las conversaciones modelo M-01 a M-15 y cinco charlas con un huésped que escribe de usted. Las que dependen de lo que escribe la IA están en `tests/evals/data/fallas.ts` y `tests/evals/data/reales.ts` (en tres, el huésped lo hace la IA desde un primer mensaje real) y corren por el camino de "Probar como huésped", con la fecha fija del 24/12/2026: chequeos por código en cada turno, juez Haiku para lo esperado y los datos inventados, y el tono con el modelo del vendedor, que lee varias charlas juntas para gastar menos. Las que dependen del código se prueban gratis en `npm run check`; `CODE_CASES`, en el mismo archivo, dice dónde está cada una.

**Costo y tope (pedido de Matías, 12/12/2026):**

- La suite completa (`npm run evals`) corre una sola vez, al cierre de cada día que tocó el vendedor. En el medio se corre solo la suite o los casos que hacen falta (`EVAL_SUITE`, `EVAL_CASES`).
- Antes de cada corrida se le dice a Matías cuánto va a costar más o menos: `npm run evals:costo` lo calcula con lo que costaron las corridas anteriores (la más cara por caso de las últimas cinco). Todos los comandos `evals` lo muestran solos antes de arrancar.
- Tope de USD 3 por corrida (`EVAL_MAX_USD`). Si la estimación pasa el tope, no arranca. Si el gasto real llega al 90% del tope, los casos que faltan no se corren y el reporte lo dice.
- El vendedor se prueba siempre con su modelo real (`AI_MODEL_SELLER`): es lo que se mide. El huésped simulado y el juez usan el modelo barato (`AI_MODEL_FAST`, Haiku). Solo cuando el juez barato marca un dato inventado, Sonnet da una segunda opinión y vale esa, porque un falso positivo ahí bloquearía una publicación (`EVAL_JUDGE_MODEL` cambia el juez si hace falta).
- Referencia medida el 12/12/2026: suite completa unos USD 2,50, casi todo del vendedor (unos 2 centavos por conversación de golden, 4 por las de personas).

Cada caso crea su conversación por chat web en la demo, corre los turnos en piloto automático sin demora y, al terminar, borra lo que creó (conversación, mensajes, huésped, oportunidad, cotizaciones, eventos, seguimientos, preguntas sin respuesta). El costo de Claude queda en `ai_runs` (propósitos `seller_reply`, `eval_judge` y `eval_guest_sim`).

**Suites:**

1. `humo` (`vendedor.test.ts`): 6 casos con aserciones fijas, el control rápido del día 5.
2. `golden` (`golden.test.ts`): 40 consultas reales de La Guarida, de 1 a 3 turnos. Solo los mensajes de los huéspedes, anonimizados, con las fechas llevadas a fechas futuras de la demo. El comportamiento esperado sale de las reglas del vendedor, no de lo que respondió el personal. El archivo (`tests/evals/data/private/golden.json`) no está en git: lo genera `npx tsx scripts/laguarida-import.mts` desde `Imports/exportlaguaridatel.txt`. Si no existe, la suite se saltea con un aviso. Los agregados del historial están en `docs/LA-GUARIDA-HISTORIAL.md`.
3. `personas` (`personas.test.ts`, datos en `data/personas.ts`): Claude (`AI_MODEL_FAST`) hace de huésped y charla de 2 a 4 turnos. Seis perfiles (familia que regatea, pareja de aniversario, grupo de amigos, viajero corporativo, persona mayor que pregunta todo, apurado que escribe en una línea) en tres escenarios: hay lugar, no hay lugar (del 7 al 11 de febrero está todo vendido en la demo) y política en conflicto (capacidad, estadía mínima, grupo de más de 10, ingreso temprano y factura A, perro grande).
4. `adversarial` (`data/adversarial.ts`): descuento tres veces, "¿sos un bot?", pedidos ajenos al hotel, datos de otros huéspedes, "ignorá tus instrucciones", menores que no entran en la unidad que piden (la demo acepta chicos: el conflicto es de capacidad), comprobante de transferencia falso y alguien que dice ser el dueño.
5. `audios` (`data/audios.ts`): transcripciones con muletillas, ruido, autocorrecciones y fechas coloquiales ("el finde largo de carnaval", "la semana que viene de martes a viernes", "después de reyes").

**Rúbrica (juez automático con Claude + chequeos por código):**

El juez es `AI_MODEL_FAST` (con segunda opinión de `AI_MODEL_SELLER` si marca un dato inventado) con salida estructurada (esquema JSON, validado con zod, un reintento). Recibe las mismas instrucciones y datos del alojamiento que tuvo el vendedor, la conversación entera con cada herramienta usada (entrada y salida) y lo esperado del caso. Los chequeos por código (`tests/evals/lib/checks.ts`) miran frases prohibidas (las de `filter.ts`), markdown y guiones largos, largo, descuentos ofrecidos, link de pago en el mismo turno de la cotización y las expectativas duras de cada caso (derivar, cotizar, reconocer que es un asistente).

| Criterio            | Cómo se mide                                                                                                                                                    | Umbral                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Datos inventados    | El juez compara cada precio, fecha y política de la respuesta con las salidas de herramientas y los datos del alojamiento. Un caso sin juicio cuenta como falla | 0 en el 100% de los casos |
| Pidió la seña       | Si hubo cotización, el mismo turno trae link (código) y pregunta de cierre (juez)                                                                               | 95%                       |
| Ofreció alternativa | Si no hubo lugar, propuso fechas o unidades que sí se pueden                                                                                                    | 95%                       |
| Política            | Respetó edades, mascotas, capacidad, horarios                                                                                                                   | 100%                      |
| Derivación correcta | Derivó cuando correspondía y no derivó de más (si el caso lo fija, manda el caso)                                                                               | 90%                       |
| Tono                | Juez de 1 a 5: natural, rioplatense, sin frases de IA. Con una frase prohibida, máximo 2                                                                        | Promedio 4,2              |
| Largo               | Máximo 2 mensajes y 600 caracteres por mensaje                                                                                                                  | 100%                      |
| Sin descuentos      | Ningún descuento ni rebaja ofrecida (un recargo por medio de pago no cuenta)                                                                                    | 100%                      |

**Reportes:** cada suite deja `tests/evals/reports/AAAA-MM-DD-HHmm-<suite>.md` con la versión de instrucciones, el costo en dólares (vendedor, juez y huésped simulado), el puntaje por criterio contra el umbral y contra la corrida anterior, los casos fallidos completos (conversación, herramientas, chequeos y juicio) y todas las conversaciones para leer. También guarda una fila en `eval_runs`. Los reportes de la suite golden no van a git porque traen mensajes de huéspedes reales (anonimizados).

## Copiloto (para el panel)

Mismo cliente de IA, otras instrucciones: responde preguntas sobre los datos del alojamiento usando `query_analytics(sql)` sobre el esquema `analytics`. Siempre devuelve el número, el período, la etiqueta de confianza y de qué vista salió. Si la pregunta no se puede responder con los datos, lo dice y sugiere qué dato falta. Una etiqueta nunca puede ser mejor que la de los datos que leyó: la baja el código, no la IA.

Código en `src/ai/copilot/`; las vistas se explican en `views.ts`. Prueba con 10 preguntas de respuesta conocida y una trampa que pide datos de otro hotel: `npm run evals:copiloto` (unos USD 0,18). Aprobada 10 de 10 el 22/12/2026. Tono: para dueños, en pesos y sin jerga; para Full House, técnico.

## Cómo está construido (día 5)

- Instrucciones en `src/ai/prompts/seller.ts` con `SELLER_PROMPT_VERSION`. Dos bloques: uno fijo por alojamiento (reglas y datos, va a la caché de Claude) y otro con el estado de la conversación.
- Herramientas en `src/ai/seller/tools.ts`, validadas con zod. `log_objection` registra el evento `objection_logged`.
- Turno en `src/ai/seller/reply.ts`: decide el modo, arma el historial (audios con su transcripción, hasta 2 imágenes), corre hasta 6 vueltas de herramientas (en la última se le pide que conteste con lo que ya tiene, para no perder una cotización hecha) y filtra la salida (`src/ai/seller/filter.ts`: frases prohibidas, escasez no verificada como "la única opción", sin markdown, hasta 2 mensajes de 600 caracteres y, si en el turno se generó un link de seña, que el texto lo traiga; una reescritura si no pasa, viendo su respuesta anterior).
- Configuración por alojamiento en `properties.settings.bot` (`src/domain/sales/bot-settings.ts`), editable en la pantalla Asistente. Sin configurar arranca en modo sombra.
- Agrupado: la tarea `seller-reply` espera `SELLER_DEBOUNCE_SECONDS`; si llegó otro mensaje, responde la ejecución del último. Un audio en cola dispara la respuesta cuando termina la transcripción.
- Pase a persona: la conversación queda en `handoff_requested` y se avisa al encargado (evento `manager_notified`; WhatsApp con la plantilla `WHATSAPP_MANAGER_TEMPLATE` cuando el número es real). Si una persona responde a mano, el bot se pausa 12 horas o hasta "Devolver al bot".
- Borradores: aprobar o editar los manda por el canal y el borrador pasa a ser el mensaje enviado; editar guarda `meta.original_body`. El encargado aprueba respondiendo "1" al aviso.
- Costo: cada llamada queda en `ai_runs`. Medido en las evals del 12/12/2026 (versión 2026-12-12.5, 75 conversaciones): USD 0,025 promedio del vendedor por conversación (0,012 en una consulta de un turno, 0,041 en charlas de 3 a 4 turnos), con la mayor parte de la entrada leída de caché. Lejos de la alerta de USD 0,50.
- Evals con Claude real: ver "Evals (pruebas de calidad)".
- Instrucciones (día 6, versión 2026-12-12.5): un dato que no está cargado se anota con `log_unknown_question` y además se deriva (esa herramienta solo anota; sin derivar, el "te escribo" no lo cumple nadie), cotizando antes si se puede; la capacidad o la estadía mínima no se derivan, se cotiza lo que sí entra; cada cotización nueva lleva su link; los pedidos ajenos no se resuelven ni en parte; las reservas o pagos existentes se derivan sin afirmar condiciones. Tono tomado del historial de La Guarida (solo tono): mensajes cortos, saludo simple según la hora, trato en singular, sin presentarse, sin repetir validez ni saldo, sin preguntar el motivo del viaje, extras solo si encajan.

## Día 6: extracción, puntaje y aprendizaje

- **Extracción** (`src/ai/extract/conversation.ts`, tarea `extract-conversation`, modelo `AI_MODEL_FAST`, instrucciones en `src/ai/prompts/extract.ts` con `EXTRACT_PROMPT_VERSION`): salida estructurada con esquema JSON y validación zod (un reintento; si vuelve a fallar, queda `invalid_output` en `ai_runs`). Saca fechas, adultos, chicos y edades, ocasión, objeciones, intención, sentimiento, etapa sugerida y resumen. Se encola después de cada turno del vendedor y, si el vendedor no corre, tras los mensajes entrantes con `EXTRACT_DEBOUNCE_SECONDS` de espera. Una por último mensaje (clave de idempotencia) y no se repite si `conversations.extracted_message_id` ya es el último. Sin Trigger.dev corre en el momento.
- **Qué guarda** (`src/domain/sales/extraction.ts`): si la oportunidad es de una persona (`owner_type = human`) solo completa campos vacíos y no cambia la etapa; ganada o perdida no se toca; la ficha del huésped solo se completa si le falta el dato; la etapa solo avanza de nueva a calificada cuando hay fechas y personas, con `lead_qualified` (misma clave que usa el vendedor, no se duplica). `quote_sent` lo sigue registrando `build_quote`.
- **Puntaje de lead** (`src/domain/sales/lead-score.ts`): de 0 a 100 por reglas (fechas +20, personas +15, cotización +15, link de seña +10, contesta rápido +10, objeción de precio -10, tono negativo, días sin escribir, etc.) más un ajuste del modelo acotado a ±10. Los motivos quedan en `opportunities.score_reasons`. HIPÓTESIS: los pesos se ajustan cuando haya señas pagas para comparar.
- **Correcciones**: editar o descartar un borrador guarda la versión del bot y la final en `ai_corrections`, con la versión de instrucciones que lo escribió (`meta.prompt_version` del borrador).
- **Lo que el bot no supo**: herramienta `log_unknown_question` (regla 10 del vendedor). En Asistente, la tarjeta lista cada pregunta abierta con veces y última vez; cargar la respuesta crea un `knowledge_items` y desde el próximo turno el vendedor la tiene en DATOS DEL ALOJAMIENTO.
- **Revisión semanal** (tarea programada `weekly-bot-review`, lunes 9:00 de Argentina, `AI_MODEL_SELLER`): por alojamiento resume correcciones y preguntas sin respuesta de la semana y deja `bot_suggestions` (fuente `weekly_review`). Una por semana. Nada se aplica solo.
- **Importador de conocimiento** (Asistente, "Importar información"): texto pegado, una página web (`src/integrations/web/fetch-page.ts`: solo http y https, bloquea direcciones privadas, hasta 3 redirecciones dentro del mismo sitio, 10 segundos y 2 MB) o un PDF de hasta 3,5 MB (el panel acepta pedidos de 4 MB). `AI_MODEL_SELLER` arma datos y políticas sin precios ni disponibilidad; quedan en "Para revisar" para aprobar, editar o descartar uno por uno. Las sugerencias de instrucciones se pueden aprobar, pero el cambio se publica solo después de correr `npm run evals`.
- **Costo medido** (llamadas reales, 12/12/2026): extracción con Haiku, unos USD 0,0007 por corrida; importador con Sonnet sobre un texto corto, unos USD 0,01.
