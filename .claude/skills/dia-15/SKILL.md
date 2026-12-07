---
name: dia-15
description: Día 15 de Full House OS. Conserje digital por QR, catálogo de ofertas, motor de próxima oferta (muestreo de Thompson) y operaciones con tareas para limpieza y mantenimiento.
disable-model-invocation: true
---

# Día 15: conserje, upsell y operaciones

**Objetivo:** que el huésped tenga todo en el celular, pida lo que necesita, reciba la oferta justa en el momento justo, y que cada pedido sea una tarea con responsable.

**Leé antes:** `docs/PRD.md` (M15 y M16), `docs/METRICAS.md` (experiencia).

## Plan

1. **Conserje `/g/[token]`** (sin login, mobile first, con logo y colores del alojamiento): bienvenida con nombre, información útil (wifi, horarios, mapa, normas), pedidos, ofertas personalizadas, actividades para chicos si corresponde, recomendaciones locales cargadas por el hotel, chat con recepción (entra a la bandeja) y pulso.
2. **QR por unidad `/u/[codigo]`:** redirige a la estadía en curso de esa unidad; si no hay, muestra información general. Generador de PDF imprimible con todos los QR del alojamiento.
3. **Catálogo de ofertas:** pantalla con nombre, descripción, precio, costo, categoría, segmentos, ventanas, capacidad diaria e imagen. Plantillas iniciales por tipo de alojamiento (cabañas, hotel, spa solo adultos) con precios en blanco para que los complete el hotel.
4. **Motor de próxima oferta** (`src/domain/offers/`): elegibles por segmento, ventana, capacidad y stock del día; elección con muestreo de Thompson (distribución Beta de aceptación por oferta, segmento y ventana) ponderado por margen; priors de la cartera cuando hay pocos datos; registro en `offer_impressions`. Tests con simulación que muestre que aprende.
5. **Entrega de ofertas:** en el conserje y por WhatsApp en las ventanas (desde las secuencias del día 14), una por vez y siempre pidiendo permiso al motor de contacto del día 14 (las ventas durante la estadía cuentan como marketing y respetan los silencios).
6. **Pedidos:** aceptar una oferta o pedir algo crea un pedido; cargo a la cuenta del huésped del día 9 (`folio_items`, suma a `extras_revenue_cents`) o link de Mercado Pago; evento `order_placed`.
7. **Operaciones:** pedidos del conserje y pedidos detectados en conversaciones (clasificación con Haiku) crean tareas con tipo, unidad, prioridad y tiempo objetivo, dentro del mismo tablero de limpieza y mantenimiento que armó el día 9. Alerta al encargado si una tarea vence.
8. **Ofertas antes de llegar:** las ofertas con ventana `pre_arrival_*` también se muestran en el motor de reservas web (día 10) y en el check-in online (día 9).

## Subagentes en paralelo

- `disenador-ui`: pasos 1, 2, 3 y la vista de tareas.
- `analista-revenue`: paso 4.
- Vos: pasos 5, 6 y 7.
- `auditor-seguridad`: revisión de las rutas públicas del conserje y del QR.
- `qa-tester`: token inválido, oferta sin capacidad, pedido duplicado, tarea vencida.

## Terminado cuando

- [ ] Escanear el QR de una unidad con estadía en curso abre el conserje de esa estadía.
- [ ] Pedir toallas crea una tarea que ve el usuario de limpieza.
- [ ] Aceptar una oferta suma al gasto de la estadía y aparece en la ficha.
- [ ] `npm run check` y `npm run e2e` pasan.

## Pruebas para Matías

1. Imprimí o abrí en pantalla el PDF de QR del alojamiento de prueba y escaneá uno con el celular.
2. Pedí toallas y entrá con un usuario de limpieza (Claude Code te crea uno) para ver la tarea.
3. Aceptá una oferta y mirá cómo cambia el gasto de la estadía.
4. Cargá 5 ofertas reales que tenga sentido vender en La Guarida.

## Cierre

Seguí el paso 7 de `/siguiente`.
