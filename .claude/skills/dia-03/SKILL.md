---
name: dia-03
description: Día 3 de Full House OS. Núcleo de datos. Eventos, resolución de identidad, ficha 360 del huésped y script de rastreo para la web del hotel.
disable-model-invocation: true
---

# Día 3: núcleo de datos

**Objetivo:** que cada interacción quede en la ficha del huésped correcto, con su origen y su etiqueta de confianza.

**Leé antes:** `docs/PRD.md` (M1 y M2), `docs/MODELO-DATOS.md` (huéspedes, identidad, eventos, atribución).

## Plan

1. **`src/domain/identity/`:** normalización de teléfonos argentinos con `libphonenumber-js` (casos: `0351 15 1234567`, `+54 9 351 1234567`, `351 1234567`, `11 1234-5678`, extranjeros), normalización de email, `resolveGuest(orgId, identificadores)` que busca por cualquier identidad, une si hay coincidencia exacta, crea si no, y registra cada identidad nueva.
2. **`src/domain/events/`:** `track()` con nombres permitidos, `dedup_key`, etiqueta de confianza según el origen y vínculo con el huésped cuando se conoce.
3. **Endpoint `/api/track`:** acepta eventos del script web, valida con zod, CORS por dominios del alojamiento, límite de frecuencia.
4. **Script `/t.js`** (sin dependencias, menos de 5 KB): identificador anónimo en cookie del dominio del hotel por 90 días; captura `utm_*`, `fbclid`, `gclid`, `ttclid`, `_fbp`, `_fbc` (o lo arma desde el fbclid) y el client id de `_ga`; manda `page_view`; expone `window.FHOS.track()`; decora los links a WhatsApp agregando al texto un código corto `ref:XXXX` y registra `whatsapp_click` con ese código.
5. **Unión por código de referencia:** cuando un mensaje entrante (día 4) traiga `ref:XXXX`, se une la sesión anónima con el huésped. Dejá la función lista y testeada.
6. **Web de prueba:** página `/demo-web` dentro de la app que simula la web de un hotel, con el script, un formulario (nombre, teléfono, email) y un botón de WhatsApp.
7. **Ficha 360:** encabezado (identidades, segmento, valor de vida, estadías, consentimientos), línea de tiempo de eventos con canal y etiqueta, pestañas de conversaciones, reservas, consumos y opiniones. Lista de huéspedes con búsqueda y filtros. Unión manual de duplicados con registro en `audit_log`.

## Subagentes en paralelo

- `arquitecto-datos` y vos: pasos 1, 2 y 5.
- `integrador-apis`: pasos 3 y 4.
- `disenador-ui`: pasos 6 y 7.
- `qa-tester`: tests de normalización, resolución de identidad, deduplicación y del script (Playwright sobre `/demo-web`).

## Terminado cuando

- [ ] Entrar a `/demo-web?utm_source=meta&utm_campaign=test&fbclid=TEST123` y completar el formulario crea una ficha con el fbclid, la UTM, el `page_view` y el `form_submit`.
- [ ] Un segundo envío con el mismo teléfono escrito distinto no crea otra ficha.
- [ ] `npm run check` y `npm run e2e` pasan.

## Pruebas para Matías

1. Abrí `/demo-web?utm_source=meta&fbclid=PRUEBA1` en el celular y completá el formulario con tu número.
2. Buscate en Huéspedes y abrí tu ficha: tenés que ver de dónde viniste y la etiqueta VERIFICADO en el fbclid.
3. Repetí con el número escrito de otra forma (con 15, sin 9) y fijate que no se duplique.

## Cierre

Seguí el paso 7 de `/siguiente`.
