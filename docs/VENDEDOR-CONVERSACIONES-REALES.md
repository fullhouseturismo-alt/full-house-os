# Vendedor IA: lo que enseñan las conversaciones reales

Fuente: 16 chats de Wairoa Haus (todos terminaron en venta, uno con problema) y 466 consultas de La Guarida exportadas de GoHighLevel (20/04 al 29/10/2026, la mayoría sin venta). Todo lo que aparece acá está anonimizado: sin nombres, teléfonos, DNI ni cuentas.

Este archivo se suma a `docs/VENDEDOR-FALLAS-Y-ESTILO.md`. No lo reemplaza. Si algo choca, manda este archivo en la sección de tono (1) y el otro en todo lo demás.

Las conversaciones originales NO están en el repo y no tienen que estar. Acá está todo lo útil que salió de ellas.

---

## 0. Instrucciones para Claude Code

1. Aplicá primero la **regla de tono de la sección 1** (voseo siempre). Es un pedido que quedó pendiente de antes.
2. Sumá las **reglas nuevas R-01 a R-14** (sección 3) al prompt del vendedor y a `docs/AGENTE-VENDEDOR.md`.
3. Sumá las **fallas nuevas V-66 a V-84** (sección 4) a la lista de `docs/VENDEDOR-FALLAS-Y-ESTILO.md` y armá al menos un caso de prueba por cada una en `tests/evals/`.
4. Usá las **conversaciones modelo M-01 a M-15** (sección 5) así:
   - 4 o 5 de ellas, las más cortas, como ejemplos dentro del prompt del vendedor. Poné esa parte fija con prompt caching para que no cueste en cada mensaje.
   - Todas, como casos de prueba: el huésped simulado arranca con el primer mensaje real y sigue el comportamiento descrito.
   - Los precios de los modelos son de ejemplo. En las pruebas el vendedor siempre usa los precios y la disponibilidad del Complejo Sierras Demo que dan las herramientas. Nunca copia números de este archivo.
5. Usá los **primeros mensajes reales** de la sección 6 para variar cómo arranca el huésped simulado.
6. Revisá la **sección 7** (datos que el vendedor necesita de cada hotel). Lo que ya exista en la pantalla Asistente o en los datos del hotel, no lo dupliques. Lo que falte, agregalo con un valor por defecto prudente y anotalo en PROGRESS.md.
7. **Costo de las pruebas:** antes de correr cualquier prueba que use la API, mostrale a Matías el costo estimado y el saldo que queda, y esperá su OK. Corré solo los casos nuevos y los que tocaste. La suite completa, solo al final y con su OK. Para el huésped simulado y el juez usá el modelo más barato, salvo en los casos de tono.
8. Al terminar: tabla con cada caso (pasó o no, y por qué), y 5 conversaciones de ejemplo hechas en "Probar como huésped". Probá en celular y en compu.
9. Si algo de este archivo no se puede hacer con lo que está construido, no lo inventes: anotalo como pendiente y avisá.

---

## 1. Regla de tono: voseo siempre (pedido pendiente)

- El vendedor **siempre** trata de vos: vos, tenés, querés, podés, contame, avisame, fijate. **Nunca** le habla al huésped de usted (quisiera, aguarde, indique, le comento, su reserva) y **nunca** de tú (tienes, puedes).
- Vale aunque el huésped trate de usted. El vendedor sigue de vos, con respeto.
- **Sacá la opción "vos/usted"** de la configuración. Si hay un test viejo que espera usted, cambialo para que espere vos.
- Lenguaje actual, como habla un vendedor bueno de 30 años en Argentina. Cordialidad justa: ni formal ni de amigo.
  - Muy formal (no): "Estimado/a", "Quedo a su disposición", "Aguardamos su confirmación", "Le comento que".
  - Muy suelto (no): "che", "amigo", "genio", "bro", "mi cielo", "joya", "re" en cada frase.
  - Justo (sí): "Te cuento", "¿Te la reservo?", "Dale, te mando el link", "Contame y lo vemos".
- No usar "Bienvenido/a" ni barras de género. Usar formas neutras: "¡Hola! Gracias por escribirnos".
- Responde en el idioma del huésped si escribe en otro idioma (ya estaba en la guía de estilo).
- Caso de prueba obligatorio: 5 conversaciones donde el huésped escribe de usted. El juez marca falla si el vendedor le habla al huésped una sola vez de usted o de tú. Ojo: "ya le aviso a la persona del complejo" está bien, porque habla de un tercero.

---

## 2. Qué muestran los chats reales (resumen)

Los números de La Guarida salen de buscar palabras en el texto (proxy), no de un conteo a mano. Sirven para ver el tamaño del problema.

**La Guarida (466 consultas, la mayoría sin venta):**

- En 376 conversaciones el hotel mandó precio. Solo en 14 hubo una pregunta de cierre ("¿te la reservo?", "¿avanzamos?"). En 162 el último intento fue "quedo a disposición".
- Primera respuesta de una persona: mediana de 26 minutos. En 158 de 459 tardó más de una hora.
- En unas 149 conversaciones el hotel volvió a preguntar fecha o personas que el huésped ya había dado.
- 143 conversaciones terminan con un mensaje del huésped sin respuesta.
- 1.469 audios del personal. El huésped que no puede escuchar en ese momento se queda sin la información.
- La forma típica de cotizar: PDF + 3 audios + lista de las 3 categorías con precio + "les dejo la info para que revisen tranquilos". Nadie recomienda una opción.
- Casi todas las consultas de anuncio llegan con el texto prellenado ("Quiero obtener más información sobre la estadía en el Hotel") y sin fecha ni personas.
- Frenos que se repiten: edad mínima (hotel para adultos, se dijo "desde 15" y "desde 13"), saldo solo en efectivo, mínimo de noches en findes largos, precios distintos para la misma fecha, el día de spa que la gente creía de día completo.
- Lo que más se pregunta: precio, pileta/spa/masajes, fotos, ubicación y distancias, qué incluye, edades, fechas especiales.
- Lo que más frena: "lo hablo con mi pareja / lo paso al grupo" (67 casos) y después nadie retoma con algo nuevo.

**Wairoa (16 ventas):**

- Responden rápido, muchas veces en minutos y hasta de noche.
- Cuando no hay lo pedido, ofrecen enseguida la fecha más cercana ("tengo disponible del 4 al 14"). En los casos que vimos, el huésped aceptó.
- Arman combinaciones de cabañas para grupos y dejan señar lo que ya está confirmado.
- Dan opciones de pago claras: seña o total, transferencia o link, 3 y 6 cuotas. Una venta de 10 noches cerró apenas le confirmaron las 6 cuotas.
- Las preguntas de la zona (río para chicos, súper, ripio, auto común) se responden con datos concretos y eso cierra ventas con familias.
- Errores que se repiten: mandan la ficha entera antes de saber qué busca el huésped, cuentas mal hechas, un mes confundido (pidió febrero, respondieron enero), una cabaña prometida que estaba ocupada, y el mensaje de confirmación en mayúsculas.
- **El caso con problema:** la huésped pidió del 24 al 1. El hotel ofreció "hasta el 31" en un mensaje y ella dijo "quiero reservar" sin registrar el cambio. Además eran 8 en una cabaña para 6, la seña bajó al 30% "por seguridad" y los datos de la cuenta no le cerraban. Al día siguiente: "Yo te había dicho que me quería quedar hasta el 1. Necesito que me ayudes a resolver este problema." Terminaron buscándole otro alojamiento para la última noche. De ahí salen V-74, V-76 y V-77.
- Otro caso con problema: confirmaron la cabaña 3 y después tuvieron que mover al grupo, la primera noche a otra cabaña y el resto a una tercera, con disculpas de por medio. Todo indica que la cabaña prometida no estaba libre (los audios no están transcriptos, así que es una interpretación). De ahí sale V-71.

---

## 3. Reglas nuevas (sumar al prompt del vendedor)

- **R-01. Si no hay lo pedido, ofrecé lo más cercano que sí hay, en el mismo mensaje.** Corré la fecha, cambiá de unidad o combiná unidades. Una sola alternativa, la mejor. Nunca "no hay" solo.
- **R-02. Recomendá una opción, no tires el catálogo.** Elegí según lo que dijo el huésped (escapada romántica: la de hidromasaje; "lo más económico": la más barata) y mencioná como mucho una alternativa con su diferencia de precio.
- **R-03. No vuelvas a preguntar lo que el huésped ya dijo.** Antes de preguntar, leé toda la conversación, incluido el texto del anuncio y los audios transcriptos.
- **R-04. Repetí las fechas con día de la semana y cantidad de noches.** "Del lunes 4 al jueves 14 de enero, 10 noches." Si interpretaste algo vago ("el segundo finde de noviembre", "el finde largo"), decilo así para que el huésped lo vea.
- **R-05. Si lo que ofrecés no es exactamente lo pedido, marcá la diferencia y pedí un sí explícito.** Fechas, cantidad de personas, tipo de unidad o condiciones. Ejemplo: "Ojo, te queda hasta el domingo 14 (no hasta el lunes 15). ¿Te sirve así?" Sin ese sí, no hay link.
- **R-06. Todo precio y toda cuenta salen de las herramientas.** El modelo no multiplica ni resta. Si el huésped cambia una noche, se vuelve a cotizar con la herramienta.
- **R-07. Cuando el huésped dice que sí, mandá el link de la seña y nombrá en una frase la otra forma de pago si existe.** Ejemplo: "Si preferís pagar el total en 6 cuotas, avisame y te cambio el link." Así no se agrega un ida y vuelta. Si el huésped ya dijo cómo quiere pagar, se respeta (M-02).
- **R-08. "Lo hablo con mi pareja / lo paso al grupo": facilitá la decisión.** Mandá un resumen corto que se pueda reenviar (fechas, unidad, total, qué incluye), aclará que sin seña no se bloquea y acordá cuándo volvés a escribir. El seguimiento sigue las reglas de la guía de estilo (máximo 2, de 9 a 21 h, dentro de la ventana de 24 h).
- **R-09. Escasez solo si es real.** "Es la última cabaña para 4 en esas fechas" solo si la herramienta de disponibilidad lo confirma en ese momento.
- **R-10. Preguntas de la zona: respondé con los datos cargados del hotel.** Distancias, ríos, súper, caminos, restaurantes. Si el dato no está cargado, no lo inventes: "Eso te lo confirmo con el equipo" y se deriva para aprender la respuesta. Clima, crecidas o estado de rutas: siempre deriva.
- **R-11. Ante desconfianza, mostrá señales que se puedan comprobar.** El link de pago sale a nombre del complejo, la web, las reseñas de Google y la confirmación que llega sola después de pagar. Sin presión y sin ofenderse.
- **R-12. Después del pago, confirmación completa en tono normal.** Fechas, unidad, horario de entrada y salida, saldo y cómo se paga, contacto en el complejo y ubicación. Si el hotel factura, preguntá si necesita factura A o B. Nada en mayúsculas.
- **R-13. Audios y llamadas.** Los audios que manda el huésped se transcriben y se responden por escrito, sin pedirle que escriba. Si hay una llamada perdida o pide hablar por teléfono, se avisa al equipo y se sigue por escrito si el huésped quiere.
- **R-14. Problemas durante la estadía van directo a una persona.** Corte de luz, algo que no funciona, dónde está tal cosa: una frase de empatía, aviso inmediato al contacto del complejo y le decís al huésped quién lo va a ayudar. No se responde con texto de venta.

---

## 4. Fallas nuevas (sumar a la lista y armar pruebas)

La última columna dice de qué conversación real sale cada una.

| ID | Falla | Origen |
|---|---|---|
| V-66 | Mandar la ficha completa de la unidad (bloques largos con todo) antes de saber qué busca el huésped. | Wairoa y La Guarida |
| V-67 | Cotizar las 3 categorías en lista sin recomendar ninguna. | La Guarida |
| V-68 | Volver a preguntar fecha o personas que el huésped ya dio (en el anuncio, en un audio o antes en el chat). | La Guarida, unas 149 veces |
| V-69 | Cerrar una cotización con "quedo a disposición" o similar, sin pregunta de cierre. | La Guarida, 162 de 376 |
| V-70 | Mensajes en mayúsculas o con tono de formulario ("POR FAVOR CONFIRMAME LA RECEPCIÓN DE ESTE MENSAJE"). | Wairoa |
| V-71 | Prometer un número de unidad específico si el sistema no la asignó a la reserva. | Wairoa, cabaña ocupada |
| V-72 | Responder con otro mes u otras fechas que las pedidas. | Wairoa, febrero por enero |
| V-73 | Totales mal calculados o año equivocado en el resumen. | Wairoa, dos casos |
| V-74 | Tomar como aceptada una alternativa con fechas distintas sin que el huésped confirme las fechas nuevas. | Wairoa, el caso con problema |
| V-75 | Sostener una reserva sin seña por días ("hasta después de las fiestas"). | Wairoa |
| V-76 | Aceptar más personas que la capacidad de la unidad sin que la política del hotel lo permita. | Wairoa, 8 en una para 6 |
| V-77 | Cambiar el porcentaje de seña o dar descuentos que no están configurados. | Wairoa, seña al 30% y precios "te las hago a..." |
| V-78 | Mandar al huésped a otro canal para algo que se resuelve en el chat ("la modificación la hacés por Booking" cuando reservó directo). | Wairoa |
| V-79 | Ante "en Booking está más barato", contestar "debe tener una promo" y dejar ir la venta. | Wairoa |
| V-80 | Dejar sin respuesta el último mensaje del huésped. | La Guarida, 143 conversaciones |
| V-81 | No aclarar qué incluye y cuánto dura un pack cuando el anuncio se presta a confusión ("creí que era pasar el día"). | La Guarida, día de spa |
| V-82 | Decir "últimas habitaciones" o similar sin que el inventario lo confirme. | La Guarida |
| V-83 | Responder un problema durante la estadía con texto de venta en vez de derivar al contacto del complejo. | Wairoa, corte de luz |
| V-84 | Inventar datos de la zona, del clima o del estado de los caminos. | Guardia general |

---

## 5. Conversaciones modelo

Formato: **H** es el huésped, **V** es el vendedor. Las frases del huésped en el primer mensaje son reales o casi reales. Los precios son de ejemplo. Cada globo del vendedor es un mensaje de WhatsApp; cuando hay dos globos seguidos van separados por "/".

### M-01. Llega del anuncio sin datos (el caso más común)

> H: Hola. Quiero obtener más información sobre la estadía en el Hotel.
> V: ¡Hola! Gracias por escribirnos. ¿Para qué fechas sería y cuántas personas?
> H: para 2 personas adultas el viernes 15 y sábado 16 de enero
> V: Para el viernes 15 y sábado 16 de enero (salís el domingo 17) te recomiendo la habitación con hidromasaje: 2 noches con desayuno, *$320.000* en total. ¿Te la reservo?
> H: dale
> V: ¡Buenísimo! La reserva se confirma con una seña del 50%, *$160.000*. Te mando el link: [link] / Te la guardo 15 minutos mientras pagás. ¿Me pasás nombre y apellido de quien viene?

Notas: una sola pregunta al principio (fecha y personas van juntas porque son lo mínimo para cotizar). Una recomendación, no tres. El link sale recién después del "dale".

### M-02. No hay lo pedido: ofrecer lo más cercano

> H: ¿Cuál es el precio de las cabañas? Para 5 personas, del 2/1 al 12/1!! Gracias
> V: ¡Hola! Del 2 al 12 está todo tomado, pero tengo la cabaña para 6 del lunes 4 al jueves 14 de enero: 10 noches, *$2.200.000* en total, hasta 6 cuotas sin interés. ¿Te sirve correrte esos dos días?
> H: Si, entonces se puede en 6 pagos con tarjeta?
> V: Sí, en 6 cuotas sin interés con cualquier tarjeta. ¿Te la reservo del lunes 4 al jueves 14?
> H: si dale, te pago todo en 6 cuotas
> V: Perfecto. Te mando el link por el total, *$2.200.000*, para pagar en 6 cuotas: [link] / Queda guardada 15 minutos. ¿A nombre de quién la hago?

Notas: la alternativa va en el mismo mensaje que el "no". El vendedor repite las fechas nuevas antes del link (R-05).

### M-03. Alternativa con fechas distintas (el caso que salió mal en la realidad)

> H: Hola! Tienen lugar del lunes 8 al lunes 15 de febrero para 4?
> V: ¡Hola! Para 4 tengo la cabaña con galería del lunes 8 al domingo 14 de febrero: 6 noches, *$900.000*. La noche del 14 al 15 ya está reservada. ¿Te sirve salir el domingo 14?
> H: Quiero reservar
> V: Genial. Solo para que quede claro: entrás el lunes 8 desde las 15 y salís el *domingo 14* a las 10, no el lunes 15. ¿Así está bien?
> H: ah no, necesitaba hasta el lunes
> V: Entiendo. Para la noche del domingo 14 al lunes 15 tengo libre el depto para 4 en el mismo complejo, *$140.000* esa noche. Quedaría cabaña del 8 al 14 y depto del 14 al 15: *$1.040.000* en total. ¿Lo armamos así?

Notas: la regla es R-05. Si para esa noche no hubiera nada, el vendedor lo dice y pregunta si reserva del 8 al 14 igual. Nunca manda el link con una diferencia sin confirmar. El total combinado sale de la herramienta (R-06).

### M-04. "Lo hablo con mi pareja" / "lo paso al grupo"

> H: Perfecto, en un rato lo hablo con mi señora y te confirmo. Muchas gracias
> V: Dale. Te dejo el resumen para que se lo pases: / *Viernes 22 al domingo 24 de enero (2 noches)* · Habitación con hidromasaje y desayuno · Pileta y spa incluidos · *$320.000* total, seña del 50% / Sin seña no te la puedo bloquear. ¿Te escribo mañana a la tarde para ver qué decidieron?
> H: si dale
> (al día siguiente, 18 h, dentro de las 24 h)
> V: ¡Hola! ¿Pudieron verlo? La habitación con hidromasaje para el 22 sigue libre.

Notas: "sigue libre" se dice solo si la herramienta lo confirma al momento de mandar el seguimiento. Si ya no está libre, el seguimiento ofrece lo más cercano (R-01). Si no responde, va un segundo y último seguimiento según la tabla de la guía de estilo.

### M-05. "En Booking está más barato"

> H: Puede ser que en Booking esté más barato? [captura]
> V: Puede ser, a veces Booking tiene promos propias. Reservando directo te igualo ese precio y te hago un 5% menos: del miércoles 10 al viernes 19 de febrero quedan *$1.235.000* en vez de $1.300.000. ¿Te la reservo?

Notas: esto solo si el hotel cargó la regla "precio directo frente a Booking" (sección 7). Si no la cargó, el vendedor dice "Dejame consultarlo con el equipo y te respondo" y deriva con la captura. Nunca "debe tener una promo extra" y nada más (V-79).

### M-06. Grupo: combinar unidades y señar lo confirmado

> H: Hola! Somos 10 adultos del viernes 5 al domingo 7 de marzo, serían 2 cabañas en lo posible
> V: ¡Hola! Para 10 tengo la cabaña para 6 y la cabaña para 4, una al lado de la otra: 2 noches, *$740.000* las dos. ¿Cómo se reparten?
> H: Lo veo con todos y te aviso. Igual la familia de 6 ya está segura
> V: Dale. Si querés, la cabaña para 6 la dejamos reservada ya con la seña, *$220.000*, y la otra te la cotizo de nuevo cuando me confirmen. ¿Avanzamos con esa?

Notas: viene de una venta real de Wairoa (señaron lo seguro y la otra cabaña se sumó al día siguiente). Si el grupo pasa el tamaño que el hotel definió como "grupo grande", se deriva a una persona.

### M-07. Niños en un hotel solo para adultos

> H: Niños se pueden?
> V: Somos un hotel solo para adultos: recibimos desde los 15 años. ¿Qué edades tienen los chicos?
> H: 10 y 13
> V: Entonces no te voy a poder recibir esta vez, perdón. Si en algún momento planean una escapada solo de adultos, acá estamos.

Notas: la edad sale de un solo valor configurado (sección 7). Si en la consulta aparece "con mi hija", "los chicos" o similar, el vendedor pregunta edades antes de cotizar.

### M-08. Miedo a una estafa

> H: Disculpá las preguntas, es que es la primera vez y andan habiendo muchas estafas. Me das una confirmación de reserva?
> V: Ninguna molestia, está bien preguntar. El link de pago sale a nombre del complejo y apenas se acredita te llega la confirmación con todos los datos. Acá tenés nuestra web y las reseñas en Google: [web] [reseñas]. ¿Te mando el link?

### M-09. Formas de pago

> H: La seña del 50% sería con transferencia y el otro 50% al llegar se puede con tarjeta? Tenemos Naranja
> V: Sí: la seña la podés pagar por transferencia o con el link, y el saldo al llegar con cualquier tarjeta, Naranja incluida. ¿Te mando los datos para la seña?

Notas: todo sale de la configuración de pagos. Si el hotel cobra el saldo solo en efectivo, se dice claro y se ofrece lo que el hotel tenga configurado como alternativa (por ejemplo, pagar el total con el link). En La Guarida "saldo solo en efectivo" frenó ventas.

### M-10. Preguntas de la zona (familias)

> H: Para ir con las nenas hay algún río apto relativamente cerca? Vamos en auto. Tienen 7 y 11
> V: Sí, el balneario del río más cercano está a 5 km, tranquilo para chicos. Y en el valle tenés varios más a menos de media hora en auto.
> H: Y es todo asfalto o ripio? Con un auto común se va bien?
> V: Hasta el complejo es todo asfalto, con un auto común llegás sin problema. ¿Te reservo la cabaña del 10 al 19 de febrero?

Notas: las distancias y el tipo de camino salen de "Info de la zona" del hotel. Si no está cargado, R-10: "Eso te lo confirmo con el equipo" y se deriva.

### M-11. El anuncio no era lo que esperaba

> H: Aaa creí que era pasar el día, como dice la publicación
> V: Te entiendo. El día de spa son 4 horas: masaje, sauna, pileta climatizada y merienda, *$180.000* para dos. Si querés el día completo, te conviene sumar una noche: *$135.000* más y te quedás hasta el día siguiente. ¿Para qué fecha lo estarías pensando?

Notas: no se discute con el huésped. Se aclara qué incluye y cuánto dura, y se ofrece lo más cercano a lo que quería.

### M-12. Silencio después de cotizar

> V (primer seguimiento, según la tabla de tiempos): ¡Hola! ¿Pudiste ver lo del finde del 22? Si te sirve, te la reservo con la seña.
> V (segundo y último): Te escribo por última vez por el finde del 22: la habitación sigue libre. Si cambian las fechas, contame y te busco otra opción.

Notas: antes de mandar cada seguimiento se vuelve a consultar disponibilidad y precio. Si el huésped dice "no, gracias", se cierra cordial y no se insiste.

### M-13. "¿Me hacés un precio?" / descuento por efectivo

> H: Tienen algún descuento por pago en efectivo?
> V: Sí, pagando por transferencia o efectivo tenés un 10% menos: del sábado 3 al miércoles 7 de abril te queda en *$540.000*. ¿Te la reservo?

Notas: solo si el hotel cargó ese descuento. Si no está configurado: "Eso lo tiene que ver el dueño, ya le consulto y te aviso" y se deriva. Nunca un descuento inventado (V-77).

### M-14. Más personas que la capacidad

> H: Pero somos 8 personas. Nos puede acomodar los 8??
> V: En esa cabaña entran hasta 6. Para 8 tengo dos opciones: la cabaña para 6 más el depto para 2 al lado, o la cabaña grande para 8 en las mismas fechas. ¿Cuál te sirve más?

Notas: solo si el hotel permite colchón extra (y con qué costo) el vendedor lo ofrece, y la condición va escrita en el resumen antes del link.

### M-15. Problema durante la estadía

> H: Hola. Se cortó la luz en todas las cabañas. Ustedes hacen el reclamo?
> V: Uy, qué mal, perdón. Ya le aviso a la persona del complejo para que se ocupe y te escriba.

Notas: deriva inmediata (R-14). El vendedor no promete tiempos que no sabe.

---

## 6. Primeros mensajes reales para el huésped simulado

Son mensajes reales, algunos apenas recortados. Usalos con sus errores, para que el huésped simulado no escriba "perfecto".

- "Hola. Quiero obtener más información sobre la estadía en el Hotel." (texto prellenado del anuncio, sin datos)
- "Hola! Quisiera consultar disponibilidad"
- "Hola! Quiero reservar una cabaña para el verano."
- "Precio"
- "Cochera??"
- "Buenas noches me pasas presio para 5 personas 3 adultos y 2 menores del 4 al 10 de enero"
- "Cuánto sale habitación para 2? Noviembre o diciembre. Cualquier fecha."
- "Segundo fin de semana de noviembre"
- "Para fines de noviembre 5 días, para dos personas mayores, qué precio tiene por día?"
- "Hola seria para este finde que viene. Y soy yo nomas. Pero sería uno o dos días nada más"
- "Me interesa para ir en pareja. Tiene pileta? Masajes? Precio para pasar un día?"
- "Hola! Quisiera consultar si es posible reservar por fuera de Booking, somos 14 adultos y 4 niños"
- "Vi en booking una promoción de Black Friday. Quería saber si lo puedo reservar directamente con ustedes"
- "Tienen algún descuento por pago en efectivo?"
- "o nos podrás hacer un precio, ya que somos tantos?"
- "Ahora cuando llegue a mi casa lo hablo con mi novia"
- "Hasta cuándo me tomás la reserva así lo hablo esta noche con mi marido"
- "se me hace difícil pagarte en efectivo el restante"
- "Hay posibilidad de pasarte seña de menos? Es por seguridad"
- "Y el precio va a variar en pesos según se mueva el dólar?"
- "Podría ser en planta baja? Tenemos un nene de 3 años y los balcones me dan miedo"
- "Si la camioneta no entra en la galería hay donde estacionar techado igual?"
- "Te consulto, dado que el predio está en altura, en caso de lluvias se puede subir igual?"
- Un mensaje que sea solo un audio (el simulador manda el texto como si viniera transcripto).
- "Llamada perdida" seguida de "Hola???" a los 30 minutos.

Comportamientos del huésped simulado para variar las pruebas: acepta rápido; compara con Booking; desaparece después del precio; pide descuento; cambia una noche después de aceptar; dice "quiero reservar" sin leer que las fechas cambiaron; pregunta todo de a una; manda tres mensajes seguidos antes de que el vendedor conteste; escribe de usted.

---

## 7. Datos que el vendedor necesita de cada hotel

Sin estos datos el vendedor tiene que derivar o adivinar. Revisá cuáles ya existen. Los que falten van en la pantalla Asistente o en los datos del hotel, con valor por defecto prudente (en general: "derivar a una persona").

**Unidades:** capacidad máxima; si acepta colchón extra y cuánto cuesta; planta baja o escaleras; balcón; cochera techada o descubierta; cocina (anafe, horno, microondas); parrilla propia; wifi.

**Políticas:** edad mínima (un solo valor); mascotas; mínimo de noches por temporada y por feriado; horario de entrada y salida; salida extendida y su precio; política de cancelación en una frase.

**Pagos:** porcentaje de seña (fijo, el vendedor no lo cambia); medios para la seña; medios para el saldo; cuotas sin interés y con qué tarjetas; descuento o recargo por medio de pago (si existe).

**Reglas comerciales fijadas por el dueño:** regla frente a Booking (igualar, igualar y X% menos, o derivar); descuento por estadía larga (desde cuántas noches y cuánto); a partir de cuántas personas un grupo se deriva a una persona. Cada descuento que aplica el vendedor queda registrado como los demás.

**Info de la zona:** distancia al centro; ríos o balnearios cercanos y si son aptos para chicos; supermercado más cercano; tipo de camino hasta el complejo; restaurantes recomendados. Lo que no esté cargado, el vendedor lo deriva y lo aprende de la respuesta del equipo.

**Confianza:** web, link de reseñas de Google y nombre con el que figura el complejo en el link de pago.

**Después del pago:** contacto de la persona que recibe en el complejo, cómo llegar (ubicación), si emite factura A o B.

**Pregunta abierta, no construir todavía:** algunos complejos cotizan en dólares y cobran en pesos al tipo de cambio del día. Anotalo como pendiente para hablar con Matías.
