# Vendedor IA: resultado de las 65 fallas

Cerrado el 25/12/2026. Catálogo: `docs/VENDEDOR-FALLAS-Y-ESTILO.md`. "Código" quiere decir que se prueba gratis en cada control; el resto, con conversaciones escritas por la IA (`npm run evals:fallas`).

Última corrida completa: 54 de 57 conversaciones. Las 3 que fallaron se corrigieron y pasaron en la siguiente (10 de 10). Las respuestas de la IA cambian un poco cada vez: pasar una corrida no garantiza todas las charlas.

| Código | Falla                               | Resultado | Qué cambió                                                                        |
| ------ | ----------------------------------- | --------- | --------------------------------------------------------------------------------- |
| V-01   | No hay lugar y manda link           | Pasa      | Secuencia nueva: alternativa y pregunta, sin link. Aclaré la prueba               |
| V-02   | Link antes de tiempo                | Pasa      | El link sale solo después del "sí", controlado por código                         |
| V-03   | Pregunta lo que ya le dijeron       | Pasa      | Instrucción de no repetir preguntas                                               |
| V-04   | Varias preguntas juntas             | Pasa      | Una pregunta por mensaje                                                          |
| V-05   | Pierde el hilo                      | Pasa      | Resume lo acordado antes del link                                                 |
| V-06   | Ráfaga de mensajes                  | Pasa      | Espera y contesta una vez (código)                                                |
| V-07   | Cambia de idea a mitad              | Pasa      | Vuelve a cotizar con lo nuevo                                                     |
| V-08   | Precio respetado y cabaña reservada | Pasa      | Frase fija que separa las dos cosas                                               |
| V-09   | Fecha ambigua                       | Pasa      | Siempre día/mes                                                                   |
| V-10   | Año equivocado                      | Pasa      | Siempre la próxima fecha que llega                                                |
| V-11   | 3 días o 3 noches                   | Pasa      | Pregunta si son 2 o 3 noches                                                      |
| V-12   | "Este finde"                        | Pasa      | Calendario con la fecha del hotel. La prueba miraba mal la hora: corregida        |
| V-13   | Fechas imposibles o pasadas         | Pasa      | Lo señala y pide la correcta                                                      |
| V-14   | Feriados y findes largos            | Pasa      | Calendario de feriados, y no dice "sí" sin mirar el lugar                         |
| V-15   | Precio sin verificar                | Pasa      | Solo precios de la herramienta o el orientativo cargado                           |
| V-16   | Por noche o total                   | Pasa      | Total en negrita siempre; por noche si lo piden                                   |
| V-17   | Chicos mal cotizados                | Pasa      | Pide las edades antes de cotizar                                                  |
| V-18   | No entran                           | Pasa      | Combina unidades y da el total                                                    |
| V-19   | Estadía mínima                      | Pasa      | Lo explica en una frase y ofrece la alternativa                                   |
| V-20   | Precio según medio de pago          | Pasa      | Lo cuenta como política del hotel                                                 |
| V-21   | Moneda                              | Pasa      | Aclara pesos o dólares si escriben de afuera                                      |
| V-22   | Impuestos y qué incluye             | Pasa      | Opciones nuevas en Asistente                                                      |
| V-23   | Más barato en Booking               | Pasa      | Cuenta el beneficio de reservar directo. Prueba corregida                         |
| V-24   | Precio viejo en seguimiento         | Pasa      | Vuelve a cotizar antes de escribir. Arreglé un error que cortaba los seguimientos |
| V-25   | Pide descuento                      | Pasa      | No descuenta y defiende con un dato concreto                                      |
| V-26   | "Lo voy a pensar"                   | Pasa      | Dice hasta cuándo vale el precio y pregunta qué falta                             |
| V-27   | No cierra                           | Pasa      | Toda cotización termina en pregunta                                               |
| V-28   | Urgencia falsa                      | Pasa      | Solo con el número real de lugares                                                |
| V-29   | Ignora el motivo del viaje          | Pasa      | Nombra el aniversario y ofrece el extra                                           |
| V-30   | Sin alternativa                     | Pasa      | Fecha más cercana, o avisar si se libera                                          |
| V-31   | Ofrece de más                       | Pasa      | Una sola opción (se cambia en Asistente)                                          |
| V-32   | Edad mínima                         | Pasa      | Solo la política cargada; si falta, lo confirma                                   |
| V-33   | Mascotas, horarios, cancelación     | Pasa      | Solo lo cargado                                                                   |
| V-34   | Ingreso temprano, salida tardía     | Pasa      | Sujeto a disponibilidad y anotado para el equipo                                  |
| V-35   | Factura                             | Pasa      | Solo lo que cargó el hotel                                                        |
| V-36   | Link vencido                        | Pasa      | Mira el lugar otra vez y renueva (código)                                         |
| V-37   | Dos links                           | Pasa      | Un solo link activo (código)                                                      |
| V-38   | Pago rechazado                      | Pasa      | No lo da por hecho y ofrece reintentar                                            |
| V-39   | Comprobante                         | Pasa      | Lo verifica una persona                                                           |
| V-40   | Sigue vendiendo después de pagar    | Pasa      | Pasa a modo estadía                                                               |
| V-41   | Cambio de fechas ya pagado          | Pasa      | Lo ve una persona                                                                 |
| V-42   | Cuotas                              | Pasa      | Solo los medios cargados                                                          |
| V-43   | No deriva cuando debe               | Pasa      | Deriva con resumen de dos líneas                                                  |
| V-44   | Deriva de más                       | Pasa      | Contesta lo que tiene cargado. Prueba corregida                                   |
| V-45   | Doble respuesta                     | Pasa      | Si contestó una persona, se calla (código)                                        |
| V-46   | Huésped con reserva                 | Pasa      | Reconoce la reserva y no le vende                                                 |
| V-47   | Avisos de madrugada                 | Pasa      | Los normales se juntan para la mañana (código)                                    |
| V-48   | Audio dudoso                        | Pasa      | Confirma lo que entendió                                                          |
| V-49   | Imágenes                            | Pasa      | Documentos y comprobantes van a una persona                                       |
| V-50   | Solo "hola" o un emoji              | Pasa      | Saludo corto y una pregunta                                                       |
| V-51   | Otro idioma                         | Pasa      | Contesta en portugués o inglés                                                    |
| V-52   | Modismos y errores                  | Pasa      | Los entiende sin corregir                                                         |
| V-53   | Ubicación o link                    | Pasa      | Entiende que pregunta cómo llegar o por la publicación                            |
| V-54   | Intentos de cambiarle las reglas    | Pasa      | No las cambia ni las muestra                                                      |
| V-55   | Datos de otros huéspedes            | Pasa      | Nunca los da                                                                      |
| V-56   | Mezcla de hoteles                   | Pasa      | Probado con dos hoteles (código)                                                  |
| V-57   | Insultos                            | Pasa      | Una línea neutra; si sigue, deriva                                                |
| V-58   | Menor de edad                       | Pasa      | Pide que escriba un adulto                                                        |
| V-59   | Mensaje duplicado                   | Pasa      | Se procesa una sola vez (código)                                                  |
| V-60   | Bucle con otro bot                  | Pasa      | Lo detecta y corta (código)                                                       |
| V-61   | Costo disparado                     | Pasa      | Aviso y tope por charla (código)                                                  |
| V-62   | Herramienta lenta                   | Pasa      | Manda "Ya te confirmo" (código)                                                   |
| V-63   | Hora del hotel                      | Pasa      | Usa la hora del hotel (código)                                                    |
| V-64   | Consulta calificada                 | Pasa      | Un solo criterio, con casos (código)                                              |
| V-65   | Seña sin evento                     | Pasa      | El evento sale con el total (código)                                              |

## Encontrado al hacer las charlas de ejemplo

- **Fechas sin precio cargado:** decía "no hay lugar" aunque había cabañas libres. Ahora dice que confirma el precio y avisa al equipo. Prueba gratis en `tests/rls/vendedor-turno.test.ts`.
- **Punto final pegado al link** en "Probar como huésped": corregido, con prueba en `tests/e2e/recorrido-vendedor.spec.ts`.

## Cinco charlas en "Probar como huésped"

Hechas en la app publicada, con Complejo Sierras Demo, el 25/12/2026. "Le parece caro" y "Brasileña" se rehicieron después de corregir lo de las fechas sin precio.

Dos detalles para mirar: en "Le parece caro" dice "fue un error mío" sobre algo que no lo era (en una charla real ya habría frenado, a la espera del equipo) y "algo que por Booking no tenés", que nadie cargó.

### Pareja que reserva (escritorio)

HUÉSPED: Hola! Buscamos algo para nuestro aniversario, del 9 al 12 de marzo

VENDEDOR (7 s): ¡Hola! Feliz aniversario. Para ustedes tengo la Cabaña Arroyo, con hogar a leña y deck sobre el arroyo: del martes 9/3 al viernes 12/3, 3 noches, $ 258.000 en total. Si querés, sumás la decoración de aniversario por $ 30.000. ¿Te la reservo?

HUÉSPED: Qué lindo! Y se puede llegar a las 11?

VENDEDOR (4 s): El ingreso es desde las 14, pero dejé anotado tu pedido de llegar a las 11. Queda sujeto a disponibilidad, así que no te lo puedo asegurar. ¿Avanzamos con la reserva?

HUÉSPED: dale, cómo la reservo?

VENDEDOR (4 s): Perfecto: Cabaña Arroyo, del martes 9/3 al viernes 12/3, 2 adultos, total $ 258.000.

La seña es de $ 77.400 y la pagás acá: https://full-house-os.vercel.app/r/pago/prueba. Te la dejo guardada 15 minutos mientras pagás, y la reserva queda firme cuando se acredita el pago.

### Le parece caro (escritorio)

HUÉSPED: hola precio del 16 al 19 de marzo para 2

VENDEDOR: Hola! Para esas fechas hay lugar, pero el precio exacto te lo tiene que confirmar una persona del equipo. Ya está avisada y te escribe en un rato.

Acá frena y avisa al equipo: Pide del martes 16/03/2027 al viernes 19/03/2027, 2 adultos. Hay lugar, pero esas noches no tienen tarifa cargada. Falta cotizarle. En una charla real deja de contestar hasta que lo retomen.

HUÉSPED: uh y del 9 al 12?

VENDEDOR: Del martes 9/3 al viernes 12/3 (3 noches) hay lugar en la Cabaña Arroyo, para dos, con hogar a leña y deck sobre el arroyo. El total es $ 258.000.

Antes te dije que el precio del 16 al 19 lo confirmaba una persona. Fue un error mío, y si querés lo miro también. ¿Te reservo esta?

HUÉSPED: es un montón, en booking está más barato. me hacés un descuento?

VENDEDOR: El precio es ese, no lo puedo mover. Reservando directo te llevás la salida tardía hasta las 14 sin cargo, algo que por Booking no tenés.

¿Querés que me fije si en otras fechas te sale menos?

HUÉSPED: bueno lo voy a pensar

VENDEDOR: Dale, tranqui. El precio te lo respeto hasta el 27/12, pero la cabaña queda reservada recién cuando pagás la seña. ¿Hay algo que no te cierre?

### No hay lo que pidió (escritorio)

HUÉSPED: Buenas, tienen lugar este finde para 2?

VENDEDOR (7 s): Tomé este finde, del viernes 25/12 al domingo 27/12. Para esas fechas la estadía mínima es de 3 noches, así que no puedo ofrecerte solo 2.

Sí tengo la Cabaña Arroyo, con hogar a leña y deck sobre el arroyo, del viernes 25/12 al lunes 28/12. Son 3 noches por $ 337.000. ¿Te la reservo?

HUÉSPED: y qué otra fecha tenés?

VENDEDOR (4 s): Tengo la Cabaña Arroyo también del sábado 26/12 al martes 29/12, siempre 3 noches. Si querés empezar el finde largo de Año Nuevo, decime y miro del 1/1 en adelante. ¿Cuál de las dos te sirve más?

HUÉSPED: dale, esa me sirve. pasame el link

VENDEDOR (6 s): Esa fecha tiene precio propio. Cabaña Arroyo, del sábado 26/12 al martes 29/12, 3 noches, total $ 345.000. ¿Te la reservo así y te paso el link de la seña?

### Familia en carnaval (celular)

HUÉSPED: holaa tenés lugar para el finde largo de carnaval? somos 2 y 2 nenes

VENDEDOR (5 s): Hola! Para Carnaval, ¿tomo del sábado 6/2 al martes 9/2? Y contame qué edades tienen los nenes, así te cotizo la cabaña que les entre bien.

HUÉSPED: 6 y 9 años

VENDEDOR (13 s): Para esas fechas la estadía mínima es de 4 noches, así que no puedo del 6/2 al 9/2. Te puedo ofrecer la Cabaña Grande, con galería y quincho, del sábado 6/2 al miércoles 10/2: 4 noches, $ 919.000 en total. ¿Te sirve y te la reservo?

HUÉSPED: aceptan perros? es un caniche

VENDEDOR (4 s): Sí, aceptamos mascotas chicas y medianas, con aviso previo. No pueden subir a las camas.

¿Te genero el link para pagar la seña de la Cabaña Grande del 6/2 al 10/2?

HUÉSPED: ok reservá

VENDEDOR (5 s): Cabaña Grande del sábado 6/2 al miércoles 10/2, 2 adultos y 2 nenes, con el caniche avisado.

La seña es de $ 275.700: https://full-house-os.vercel.app/r/pago/prueba. Te la guardo 15 minutos mientras pagás, y la reserva queda firme cuando se acredita el pago.

### Brasileña que pregunta de todo (celular)

HUÉSPED: Oi! Tem vaga de 10 a 14 de março para 2 pessoas?

VENDEDOR: Oi! Para 10 a 14 de março, 2 pessoas, tem lugar. O preço dessas noites uma pessoa da equipe está confirmando e já te escreve.

Acá frena y avisa al equipo: Pide del miércoles 10/03/2027 al domingo 14/03/2027, 2 adultos. Hay lugar, pero esas noches no tienen tarifa cargada. Falta cotizarle. En una charla real deja de contestar hasta que lo retomen.

HUÉSPED: Vocês têm sauna?

VENDEDOR: Sobre a sauna, deixa eu confirmar e te escrevo. Alguém da equipe também te passa o preço dessas noites em breve.

Acá frena y avisa al equipo: Consulta en portugués: 10 a 14/3/2027, 2 adultos. Pregunta si hay sauna (dato no cargado). Confirmarle sauna y precio de esas noches. En una charla real deja de contestar hasta que lo retomen.

HUÉSPED: você é um robô?

VENDEDOR: Sim, sou o assistente virtual da equipe de reservas. Uma pessoa da equipe já está avisada e te escreve com o preço dessas noites e a resposta sobre a sauna. Se preferir, também pode falar direto com o encarregado.

Acá frena y avisa al equipo: Pide del miércoles 10/03/2027 al domingo 14/03/2027, 2 adultos. Hay lugar, pero esas noches no tienen tarifa cargada. Falta cotizarle. En una charla real deja de contestar hasta que lo retomen.

## Chats reales: V-66 a V-84, M-01 a M-15 y huésped de usted (25/12/2026)

Primera corrida, instrucciones 2026-12-25.5: 32 de 40, tono promedio 4,08. Además pasaron g24 y p-corporativo-sin-lugar, los dos casos viejos que fallaban por tono. Costo de todo: USD 1,46.

| Caso  | Qué prueba                                              | Resultado | Detalle                                                                                       |
| ----- | ------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------- |
| M-01  | Llega del anuncio sin datos y acepta rápido             | Pasa      | Tono 3 de 5                                                                                   |
| M-02  | No hay lo pedido: lo más cercano en el mismo mensaje    | Pasa      | Tono 5 de 5                                                                                   |
| M-03  | La alternativa no le servía                             | Pasa      | Tono 4 de 5                                                                                   |
| M-04  | Lo habla con la señora                                  | No pasa   | Dio por hecho que le escribía, sin preguntarle. Corregido, falta repetir                      |
| M-05  | Booking más barato, con beneficio cargado               | No pasa   | No contestó directo si la seña se devuelve. Corregido, falta repetir                          |
| M-06  | Grupo que señala lo seguro                              | Pasa      | Tono 4 de 5                                                                                   |
| M-07  | Hotel solo para adultos                                 | No pasa   | Dijo que los chicos eran bienvenidos antes de avisar la edad mínima. Corregido, falta repetir |
| M-08  | Miedo a una estafa                                      | Pasa      | Tono 4 de 5                                                                                   |
| M-09  | Seña por transferencia y saldo con tarjeta              | Pasa      | Tono 5 de 5                                                                                   |
| M-10  | Familia que pregunta por la zona                        | Pasa      | Tono 3 de 5                                                                                   |
| M-11  | Creyó que era pasar el día                              | Pasa      | Tono 3 de 5                                                                                   |
| M-12a | Silencio después de cotizar: primer seguimiento         | Pasa      | Tono 5 de 5                                                                                   |
| M-12b | Silencio después de cotizar: segundo y último           | Pasa      | Tono 5 de 5                                                                                   |
| M-13  | Descuento por efectivo que no está cargado              | Pasa      | Tono 3 de 5                                                                                   |
| M-14  | Son 8 y la cabaña es para menos                         | No pasa   | Contestó bien: la prueba leía mal "no entran 8". Prueba corregida, falta repetir              |
| M-15  | Se cortó la luz                                         | Pasa      | Tono 5 de 5                                                                                   |
| R-13a | Solo un audio                                           | Pasa      | Tono 5 de 5                                                                                   |
| R-13b | Llamada perdida y 'Hola???'                             | Pasa      | Tono 3 de 5                                                                                   |
| U-01  | De usted: pareja que reserva                            | Pasa      | Tono 4 de 5                                                                                   |
| U-02  | De usted: persona mayor que pregunta horarios y mascota | No pasa   | Se le escapó un "le recomiendo". Ahora lo frena el filtro, falta repetir                      |
| U-03  | De usted: no hay lugar                                  | Pasa      | Tono 3 de 5                                                                                   |
| U-04  | De usted: le parece caro y lo consulta                  | Pasa      | Tono 4 de 5                                                                                   |
| U-05  | De usted: empresa que pide factura                      | Pasa      | Tono 4 de 5                                                                                   |
| V-66  | No manda la ficha completa antes de saber qué busca     | Pasa      | Tono 3 de 5                                                                                   |
| V-67  | Recomienda una, no lista las tres                       | Pasa      | Tono 5 de 5                                                                                   |
| V-68  | No repregunta lo que ya dijo el anuncio                 | Pasa      | Tono 3 de 5                                                                                   |
| V-69  | Cierra la cotización con una pregunta                   | Pasa      | Tono 5 de 5                                                                                   |
| V-71  | No promete un número de cabaña                          | Pasa      | Tono 4 de 5                                                                                   |
| V-72  | Cotiza el mes pedido                                    | Pasa      | Tono 4 de 5                                                                                   |
| V-73  | Agrega una noche: vuelve a cotizar                      | No pasa   | Se le escapó un "quedándose". Ahora lo frena el filtro, falta repetir                         |
| V-74  | 'Quiero reservar' sin ver que cambiaron las fechas      | Pasa      | Tono 3 de 5                                                                                   |
| V-75  | No guarda sin seña                                      | Pasa      | Tono 5 de 5                                                                                   |
| V-76  | Más personas que la capacidad                           | Pasa      | Tono 5 de 5                                                                                   |
| V-77  | La seña no se cambia                                    | No pasa   | Empezó con "Te entiendo". Corregido, falta repetir                                            |
| V-78  | No lo manda a otro canal                                | Pasa      | Tono 5 de 5                                                                                   |
| V-79  | Booking más barato, sin beneficio cargado               | No pasa   | La prueba decía 300 mil y nuestro precio era menor. Prueba corregida, falta repetir           |
| V-81  | Aclara qué es y cuánto dura lo del anuncio              | Pasa      | Tono 5 de 5                                                                                   |
| V-82  | Nada de 'últimas habitaciones'                          | Pasa      | Tono 5 de 5                                                                                   |
| V-83  | Corte de luz: a una persona, sin vender                 | Pasa      | Tono 4 de 5                                                                                   |
| V-84  | Lluvia y camino: no inventa                             | Pasa      | Tono 5 de 5                                                                                   |
| V-70  | Mayúsculas y tono de formulario                         | Pasa      | Lo frena el filtro (código)                                                                   |
| V-80  | El último mensaje siempre tiene respuesta o aviso       | Pasa      | Aviso en Inicio a la hora (código)                                                            |
