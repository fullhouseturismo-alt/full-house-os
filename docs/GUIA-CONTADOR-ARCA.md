# Guía para el contador: conectar la factura electrónica

Full House OS emite facturas A, B o C y notas de crédito desde la cuenta de cada huésped, con el CUIT del alojamiento. Para facturar de verdad hacen falta un punto de venta, un certificado digital y tu visto bueno. Los nombres de los menúes de ARCA pueden cambiar: si algo no coincide, buscá el trámite por su nombre.

## 1. Punto de venta

En ARCA, servicio "Administración de puntos de venta y domicilios", dar de alta un punto de venta nuevo del tipo **web services** (Factura Electrónica, o Monotributo según corresponda). No sirve uno de Comprobantes en línea ni de controlador fiscal.

## 2. Certificado digital

1. Generar en tu computadora una clave privada (archivo `.key`) y un pedido de certificado (archivo `.csr`) con el CUIT del alojamiento. Con OpenSSL:
   - `openssl genrsa -out alojamiento.key 2048`
   - `openssl req -new -key alojamiento.key -subj "/C=AR/O=RAZON SOCIAL/CN=fullhouseos/serialNumber=CUIT 30123456789" -out alojamiento.csr`
2. En ARCA, servicio "Administración de Certificados Digitales", agregar un alias, subir el `.csr` y descargar el certificado (`.crt`).
3. En "Administrador de Relaciones de Clave Fiscal", asociar ese alias al servicio **Facturación Electrónica** (web service `wsfe`).

## 3. Cargarlo en el sistema

El dueño o encargado entra a Caja y facturación, Facturas, Datos fiscales, y carga razón social, CUIT, condición frente al IVA, punto de venta, domicilio comercial, Ingresos Brutos, inicio de actividades y los dos archivos (`.crt` y `.key`). Se guardan cifrados y no se pueden volver a descargar. **No mandes la clave privada por email ni por WhatsApp.**

El certificado vence (en general a los dos años): hay que renovarlo y volver a cargarlo.

## 4. Qué te pedimos validar antes de pasar a producción

- [ ] Letra del comprobante según la condición del alojamiento y la del cliente.
- [ ] Alícuota: el sistema usa IVA del 21% para alojamiento y consumos. ¿Corresponde otra en algún caso?
- [ ] Monto desde el cual hay que identificar al consumidor final: hoy está en $ 10.000.000. Confirmar el vigente.
- [ ] Concepto "Servicios", con las fechas de la estadía como período.
- [ ] Datos del PDF: encabezado, leyenda de transparencia fiscal (Ley 27.743) y QR.
- [ ] Cuándo se factura: hoy se emite a mano, por el total de la estadía o por partes, nunca por más.
- [ ] Señas retenidas cuando el huésped no viene: cómo se facturan.
- [ ] Turistas extranjeros (reintegro de IVA, comprobante T): está **apagado**. Se habilita cuando definas el tratamiento.
- [ ] Estadías en dólares: hoy no se facturan desde el sistema.
