---
name: nuevo-hotel
description: Alta guiada de un alojamiento cliente en Full House OS. La carga básica lleva menos de 30 minutos; la migración de canales y la facturación siguen su propio ritmo. Usalo cuando Matías escribe /nuevo-hotel.
disable-model-invocation: true
argument-hint: "[nombre del alojamiento]"
---

# /nuevo-hotel

Alojamiento: $ARGUMENTS

Guiá a Matías de a un bloque por vez. Lo que se pueda cargar desde un archivo (Excel, PDF del tarifario, exportación de reservas, fotos), pedíselo y cargalo vos. Si el hotel viene de otro sistema, usá el asistente de migración del día 8 y no actives Channex hasta terminar la verificación canal por canal.

1. **Ficha:** nombre, tipo, ciudad, cantidad de unidades, contacto del encargado para alertas, zona horaria.
2. **Organización:** crear organización cliente y vincularla a la agencia Full House (`agency_clients`). Invitar por email al dueño (`owner`), al encargado (`manager`), a recepción (`reception`) y a limpieza (`housekeeping`). Preguntarle al dueño qué nivel de acceso le da a Full House: completo o "solo comercial" (sin caja, cuentas, facturación ni finanzas totales).
3. **Inventario:** tipos de unidad, unidades (con código para QR), capacidades.
4. **Tarifas, restricciones y políticas:** tarifario de 6 meses, restricciones (estadía mínima, cerrado a la llegada o a la salida en fines de semana largos), ajustes por canal, seña, diferencias por medio de pago, una sola política por tema (menores, mascotas, cancelación, horarios).
5. **Reservas existentes:** importar las reservas futuras ya vendidas y revisar el calendario con el encargado.
6. **Base de conocimiento:** pedí la web, el PDF del tarifario y las respuestas rápidas de WhatsApp que usen; pasalos por el importador de conocimiento y revisá el borrador con el encargado punto por punto (preguntas frecuentes, servicios, cómo llegar, alias para transferencias). Si hay historial de conversaciones, importalo para extraer tono, objeciones y preguntas frecuentes.
7. **Channel manager:** crear la propiedad en Channex, mapear tipos y planes, conectar cada OTA en la que está publicado el hotel (Booking, Airbnb, Expedia, Despegar, Google), sincronización completa y verificación canal por canal. Si todavía no migra: iCal o Pxsol como respaldo, con el aviso de riesgo mayor.
8. **Recepción y administración:** datos fiscales (CUIT, condición frente al IVA, punto de venta), certificado de ARCA cargado por su contador (homologación primero), campos de la ficha de pasajeros que pide su municipio o provincia, horario del cierre diario, medios de pago de la caja.
9. **Canales de mensajería y cobro:** botón de Embedded Signup para WhatsApp (o plan B acordado), Instagram, token de Mercado Pago, cuentas publicitarias (Meta primero), pixel y dataset. Para Meta, el hotel agrega al portfolio comercial de Full House como **socio** de su cuenta publicitaria, su dataset (pixel) y su página; si Matías ya es administrador del portfolio del hotel, lo hace él mismo. El sistema usa un usuario del sistema del portfolio de Full House, nunca el perfil personal de Matías, así nada depende de su Facebook personal y el hotel puede quitar el acceso cuando quiera.
10. **Web del hotel:** generar el script de rastreo y el botón o recuadro del motor de reservas, con las instrucciones para quien administra la web. Elegir el beneficio de reservar directo (sin bajar precio).
11. **Email:** autenticar su dominio en Resend (registros DNS para quien administra el dominio), nombre y email de remitente, importar su lista de ex-huéspedes solo con la base legal o el consentimiento que corresponda.
12. **Vendedor:** nombre del asistente, tono, encargado para derivaciones, modo `shadow` por defecto, presupuestos mensuales de IA y WhatsApp.
13. **Motor de contacto y viaje del huésped:** revisar topes y horario con el hotel (empezar con los valores por defecto), cargar el objetivo de ocupación por mes para el relleno de fechas flojas, activar secuencias base y revisar textos de plantillas con Matías antes de mandarlas a aprobación de Meta.
14. **Ofertas:** catálogo inicial a partir de una plantilla por tipo de alojamiento, con precios y costos del hotel.
15. **Costos fijos y comisiones de OTA** para la economía por canal.
16. **Prueba final:** mensaje de prueba al WhatsApp, cotización, link de seña en modo prueba, reserva desde el motor web, intento de doble venta (tiene que fallar), check-in online, QR de una unidad, email de prueba que llegue a la bandeja principal.
17. **Línea de base:** registrar la fecha de activación para medir lo incremental contra los 30 días previos.

Al terminar: resumen de lo cargado, lo que falta y la lista de pruebas para el encargado del hotel.
