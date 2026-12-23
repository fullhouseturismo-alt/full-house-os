# Qué hacer cuando algo falla

Manual para Matías y el equipo de Full House. No hace falta saber programar. Cada caso dice cómo te das cuenta, qué hacer primero y cuándo pedir ayuda.

**Regla general:** primero que el huésped no quede sin respuesta, después el arreglo. Si dudás, abrí Claude Code en el proyecto y escribí `/arreglar` con lo que viste: la hora, el alojamiento y, si podés, una captura.

## Dónde mirar primero

| Qué querés saber | Dónde |
| --- | --- |
| Qué necesita atención en un hotel | Menú → **Avisos** |
| Qué hoteles están peor hoy | Menú → **Consola** |
| Si los portales reciben precios y lugar | Menú → **Canales**, pestaña **Salud** |
| Si las ventas llegan a Meta y Google | Menú → **Conversiones** |
| Errores del sistema | Sentry (el servicio que nos avisa cuando algo se rompe) |
| Si las tareas automáticas están corriendo | Trigger.dev (el reloj del sistema: recordatorios, informes, envíos a portales) |

## 1. El asistente está respondiendo mal

**Cómo te das cuenta:** un precio raro, un tono que no va, algo inventado.

1. Elegí el alojamiento arriba y entrá a Menú → **Asistente**.
2. Tocá **Pasar a sombra ahora**. Desde ese momento no manda nada solo: cada respuesta queda en borrador para que alguien la apruebe en **Bandeja**. Si el botón no aparece, ya estaba en sombra o apagado.
3. En **Bandeja**, abrí la charla, tocá **Tomar control** y corregile al huésped lo que haga falta.
4. Fijate de dónde salió el error: las políticas y la información están en **Asistente**, los precios en **Tarifas**. Muchas veces el dato cargado está viejo.
5. Si el dato estaba bien, pedí ayuda con `/arreglar`. No lo vuelvas a automático hasta probarlo.

**Para volver:** Asistente → **Modo** → elegí el anterior → **Guardar**.

## 2. WhatsApp no funciona

**Cómo te das cuenta:** no entran mensajes, o los que mandás desde Bandeja quedan con error.

1. Mandale un mensaje al número del hotel desde tu celular. Si no aparece en **Bandeja** en un minuto, no está entrando.
2. Mirá si es de Meta: https://metastatus.com. Si WhatsApp Business figura con problemas, solo queda esperar.
3. Mientras tanto, contestá por Instagram, email o llamada. Los teléfonos están en **Huéspedes**.
4. Si Meta está bien, entrá al administrador de WhatsApp de Meta y mirá el estado del número: si está restringido o falta un pago, ahí dice qué piden.
5. Si el número está bien, pedí ayuda con `/arreglar`: puede haber vencido la clave de conexión.

**Qué se pierde:** cuando el problema está de nuestro lado, Meta reintenta los mensajes por un tiempo y no se duplican.

## 3. El huésped pagó y la reserva no aparece

**Cómo te das cuenta:** el huésped manda el comprobante y en Bandeja la cotización sigue sin pagar.

1. Verificá el pago en la cuenta de Mercado Pago del hotel. **No confirmes solo con la captura.**
2. Esperá cinco minutos: el sistema vuelve a intentar solo los avisos que no pudo procesar.
3. Si sigue igual y la plata está, abrí la charla en **Bandeja** y tocá **Confirmar transferencia** con el importe exacto. Hace lo mismo que el aviso automático: revisa que haya lugar y confirma.
4. Avisá con `/arreglar`, aunque lo hayas resuelto. Si después llega el aviso atrasado, puede quedar el pago anotado dos veces: revisalo en **Caja y facturación**.

**Si dice que ya no hay lugar:** la plata queda registrada y se crea una tarea urgente. Llamá al huésped: ofrecé otra unidad, la fecha libre más cercana o la devolución.

## 4. Se agotó el tope de gasto

**Cómo te das cuenta:** aparece en **Avisos** (al 80% y al 100%), o el asistente deja de contestar y las consultas quedan para una persona.

1. Contestá lo pendiente en **Bandeja**.
2. Menú → **Revenue y finanzas** → **Costos y comisiones** → **Topes de gasto por mes**.
3. Mirá si el gasto tiene sentido. Si subió por más consultas, subí el tope y tocá **Guardar topes**. Si subió sin motivo, no lo subas y pedí ayuda.
4. El asistente vuelve a contestar con el próximo mensaje que entre. Lo que quedó en el medio lo contesta una persona.

**Ojo:** también se puede agotar el saldo general de la cuenta de Claude. En ese caso falla en todos los hoteles a la vez y se carga en la consola de Anthropic.

## 5. Salió una versión nueva y algo se rompió

**Cómo te das cuenta:** una pantalla que andaba ayer da error en todos los hoteles.

1. Entrá a Vercel (donde vive la app) → el proyecto → **Deployments**.
2. Buscá la versión anterior que funcionaba, abrí sus tres puntitos y elegí volver a esa versión. Tarda menos de un minuto.
3. Avisá con `/arreglar` y contá qué pantalla fallaba.

**Importante:** esto vuelve atrás la app, no los datos. Las reservas y los pagos que entraron en el medio quedan.

## 6. Los portales no se actualizan (Channex)

**Cómo te das cuenta:** **Canales** → **Salud** muestra errores o el último envío es viejo.

1. En **Canales**, tocá **Sincronizar ahora**. Muchas veces alcanza.
2. Si sigue con error, mirá si es de ellos: https://status.channex.io.
3. **Mientras esté caído hay riesgo de vender dos veces.** Si queda poco lugar en fechas próximas, cerralas a mano en el panel de Booking y Airbnb.
4. Los cambios quedan en cola y salen cuando vuelve. Después revisá una fecha en el portal y otra en **Calendario**: tienen que coincidir.
5. Si pasó más de una hora, pedí ayuda con `/arreglar`.

## 7. Alerta de doble venta

**Cómo te das cuenta:** llega un aviso urgente al WhatsApp del encargado y queda una tarea. Pasa cuando un portal vende una fecha que ya estaba ocupada. Desde adentro el sistema no deja vender dos veces.

1. Entrá a **Calendario** y mirá la reserva sin unidad. El sistema sugiere otras unidades libres.
2. Si hay otra igual o mejor, asignala. El huésped no paga diferencia.
3. Si no hay, buscá un alojamiento cercano de igual o mejor nivel, llamá al huésped **antes** de que viaje y ofrecele el cambio.
4. Avisale al portal desde su panel. No canceles sin hablar con ellos: puede haber penalidad.
5. Anotá qué pasó. Si se repite, casi siempre es por un calendario iCal, que se actualiza con demora.

## 8. ARCA no responde y hay que facturar

**Cómo te das cuenta:** al facturar dice "No hubo respuesta de ARCA. El comprobante quedó pendiente".

1. No hagas otra factura. La que quedó pendiente está guardada.
2. Esperá unos minutos, volvé a la cuenta de la estadía y tocá **Reintentar**. Antes de emitir, el sistema pregunta a ARCA si ya había salido, así no se duplica.
3. Si el huésped se va, avisale que se la mandás por email.
4. Si dice "ARCA rechazó el comprobante", no es una caída: hay un dato mal, casi siempre el CUIT o la condición frente al IVA. Corregilo y hacé una nueva.
5. Si sigue al otro día, avisale al contador.

## 9. Los emails caen en spam o hay quejas

**Cómo te das cuenta:** una campaña aparece **en pausa** en Menú → **Email**, o varios huéspedes dicen que no les llega.

1. La campaña se frena sola si rebota más del 4% o si varias personas la marcan como spam. **No la reenvíes a los mismos.**
2. Entrá a **Email** → **Ajustes** → **Dominio** y tocá **Verificar**. Si algo figura mal, pasáselo a quien maneja la web del hotel.
3. Si hay rebotes, la lista está vieja: mandá solo a quienes se hospedaron en el último año.
4. Si hay quejas, frená las campañas dos semanas. Después volvé de a poco, con los que más abren.
5. Los emails de reservas pueden salir perjudicados por lo mismo: a quien reserve esos días, confirmale también por WhatsApp.

## 10. Un huésped pide sus datos o que los borren

Es un derecho por ley (25.326). El plazo legal para la copia es de 10 días corridos y para borrar, 5 días hábiles.

1. Confirmá que es la persona: que escriba desde el teléfono o email que tenemos.
2. **Huéspedes** → su ficha → **Datos personales**.
3. Para la copia: **Bajar sus datos en Excel** y mandásela.
4. Para borrar: **Borrar sus datos**, escribí BORRAR y confirmá. No se puede deshacer. Si tiene una estadía abierta, no te deja hasta que termine.

## 11. Alguien dejó el equipo o perdió el celular

1. Menú → **Equipo** → **Sacar del equipo** en su nombre. Deja de ver los datos en el momento.
2. Si era alguien de Full House, su acceso no está en esa pantalla: pedí ayuda.
3. Si perdió el celular pero sigue trabajando, que cambie la clave de su email: con el email se entra al sistema.

## A quién avisar

| Problema | Contacto |
| --- | --- |
| Algo del sistema | Claude Code con `/arreglar` |
| Mirada técnica externa | Nico |
| Mercado Pago, Meta, Channex | Soporte de cada uno, desde la cuenta del hotel |
| Facturas | Contador del hotel |

Las funciones que hoy están simuladas (WhatsApp, emails, Mercado Pago, ARCA y portales) figuran en `PROGRESS.md`. Mientras sigan así, los casos 2, 3, 6, 8 y 9 no pueden pasar de verdad.
