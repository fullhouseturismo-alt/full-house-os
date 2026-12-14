# Certificación de Channex: respuestas para el formulario

Formulario: https://forms.gle/xA8F3eSYBPBd8apYA (guía: docs.channex.io, "PMS Certification Tests").
Pruebas hechas el 14/12/2026 en staging, sobre la propiedad de test `bde06d2d-e13b-4b2f-933e-6432995006bd`
(en nuestra base: "Test Property - Full House OS", org `channex-certificacion`, armada con `scripts/channex-cert-setup.mts`).

Todas las pruebas 2 a 8 se hicieron desde la pantalla Tarifas; las 9 y 10 con bloqueos de unidades (la misma función
que usa el botón "Bloquear unidad" del calendario); la 11 con la app Booking CRS. Después de cada prueba se leyeron
los valores de vuelta desde Channex y coinciden.

Los datos de contacto (nombre, email, empresa) los completa Matías al enviar. No van en este archivo.

## Task IDs

| Prueba                             | Pedidos                         | Task ID                                                                                                      |
| ---------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1. Full sync (500 días)            | 1 availability + 1 restrictions | `a828cf92-987f-4b44-ad9b-1f52d2befabb` (availability), `b7109724-3c61-4fec-90ba-cbea2f5242c0` (restrictions) |
| 2. Un día, una tarifa              | 1 restrictions                  | `341a49b9-ae22-4848-893e-c0cdc91b468c`                                                                       |
| 3. Un día en varias tarifas        | 1 restrictions                  | `c053e4ae-3f12-4431-b99a-7b64cb22108b`                                                                       |
| 4. Varias fechas en varias tarifas | 1 restrictions                  | `fbe0d3c6-f2ff-4f28-bfec-d10a8129e8ac`                                                                       |
| 5. Estadía mínima                  | 1 restrictions                  | `ad273c0f-1dcc-4ad6-8902-d98bfc0bba94`                                                                       |
| 6. Stop sell                       | 1 restrictions                  | `469370c5-2f49-45a7-ae62-ca1752b30154`                                                                       |
| 7. Varias restricciones            | 1 restrictions                  | `43e69e66-35a2-42e2-a9d0-356dc8bfe943`                                                                       |
| 8. Medio año de tarifa y mínima    | 1 restrictions                  | `09b3a249-c84e-451b-93c9-924b0305e634`                                                                       |
| 9. Disponibilidad, un día por tipo | 1 availability                  | `fa854e33-9512-4e1c-90bf-0888aa708ddb`                                                                       |
| 10. Disponibilidad, varios días    | 1 availability                  | `25b4a64c-1ab6-4651-a8c1-0a4e841d1950`                                                                       |

## 11. Booking receiving (Booking CRS)

- Nueva: booking `4a5f901f-f82e-451f-be38-85977658fb73`, revisión `3ce11eb7-84ab-40e8-8e35-43cf50dd264d` (5 al 7/12/2027, USD 240).
- Modificada: revisión `33109434-46e2-4ca0-964e-ac19463968fd` (6 al 9/12/2027, USD 375).
- Cancelada: revisión `c4af7d6f-6bbf-478b-8a3b-9b7205cb05c3`.
- Las tres entraron solas al PMS y quedaron con acknowledge (`acknowledge_status: acknowledged`).
- Usamos `GET /booking_revisions/feed` y `GET /booking_revisions/:id`, nunca `GET /bookings`.
- En producción las reservas entran por webhook (se registra al conectar el alojamiento, con URL pública https).
  El feed queda como respaldo cada 2 minutos. En staging local no hay URL pública, así que la prueba entró por el feed.

## 12. Rate limits (borrador de respuesta)

Each property has an outbox. Changes from the PMS (rate editor, blocks, reservations, iCal) are queued with
what changed (room types, rate plans, dates) and a background worker groups them per property after a short
quiet period, so several edits in a row leave as one call. The dispatcher counts calls per property in the last
minute and sends at most 8 availability and 8 restrictions calls per minute (the limit is 10 each); anything over waits for the
next run. 429 responses wait the full Retry-After before retrying, and 5xx responses are retried with exponential backoff.

## 13. Update logic

Yes. We only send changed cells (one /availability call for inventory changes, one /restrictions call for rate and
restriction changes). The full sync (500 days, 2 calls) runs once every 24 hours at night, with a pause between
properties, and on demand when a hotel connects or asks for a resync.

## 14. Extra notes (borrador de respuesta)

- Min stay: we support Min Stay Arrival only. Max stay is supported too.
- Restrictions: we support Stop Sell, Closed To Arrival, Closed To Departure, Min Stay Arrival and Max Stay.
- Multiple room types and multiple rate plans per room type: yes. Plans are per person (one rate per occupancy).
- Credit card details: no, we do not need them. Deposits are collected with Mercado Pago.
- PCI: we do not store or process card data, so we are not PCI certified and do not use a PCI vault.
