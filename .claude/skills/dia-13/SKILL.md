---
name: dia-13
description: Día 13 de Full House OS. Email marketing vinculado a la ficha del huésped. Dominio autenticado, plantillas con la marca del hotel, segmentos, campañas, baja con un clic y métricas con reservas atribuidas.
disable-model-invocation: true
---

# Día 13: email marketing

**Objetivo:** que el email sea el canal de remarketing principal y casi sin costo por envío, con la marca del hotel, bien entregado y conectado a la ficha de cada huésped.

**Leé antes:** `docs/PRD.md` (M12), `docs/MOTOR-CONTACTO.md`, `docs/INTEGRACIONES.md` (Resend), `docs/MARCA-UI.md`.

## Plan

1. **Dominio:** guiá a Matías para autenticar el dominio de Full House en Resend. Para cada hotel, asistente que muestra los registros DNS exactos (SPF, DKIM, DMARC) para pegar en su proveedor de dominio, y verifica cuando quedaron bien.
2. **Adaptador de email** (`src/integrations/resend/`): envíos automáticos y de marketing, sincronización de contactos por hotel, y aviso de eventos (entregado, abierto, clic, rebote, queja) hacia `email_events`.
3. **Plantillas por bloques** con React Email y la marca del hotel: encabezado, imagen, texto, botón, oferta, botón de WhatsApp con texto precargado (la invitación a escribir), pie con datos legales y baja.
4. **Editor en el panel:** elegir plantilla, Claude escribe el borrador según objetivo y segmento (rioplatense, sin frases de IA, sin vocabulario prohibido, sin bajar precio), vista previa en celular y escritorio, envío de prueba.
5. **Segmentos dinámicos** desde la ficha: estadías, gasto, ocasión, temporada en que vino, persona, consentimiento y actividad de email.
6. **Campañas:** programación, envío gradual al principio para cuidar la reputación del dominio, y **todo envío pasa por el motor de contacto** (día 14) para respetar topes y silencios.
7. **Baja con un clic** (encabezados `List-Unsubscribe` y `List-Unsubscribe-Post`) y página de preferencias (frecuencia y temas). Supresiones por hotel que ningún envío puede saltear.
8. **Métricas:** entregados, aperturas (aproximadas), clics, reservas atribuidas (UTM e identidad), bajas, rebotes y quejas. Limpieza automática de rebotes y quejas.
9. **Altas desde la web:** formulario con doble confirmación opcional.

## Subagentes en paralelo

- `integrador-apis`: pasos 1, 2 y 7.
- `ingeniero-ia`: paso 4 (redacción con evals de tono y vocabulario).
- `disenador-ui`: pasos 3, 4 (pantalla), 5 y 8.
- `qa-tester`: baja, supresión, rebote, envío a segmento sin consentimiento (tiene que fallar).

## Terminado cuando

- [ ] El dominio de Full House figura verificado en Resend.
- [ ] Una campaña de prueba llega a la bandeja principal (no a spam) en Gmail.
- [ ] Darse de baja impide cualquier envío posterior de marketing por email.
- [ ] Un clic en el email que termina en reserva queda atribuido a la campaña.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Cargá los registros DNS que te dicta Claude Code en el proveedor de tu dominio.
2. Armá una campaña de prueba para el segmento "parejas que vinieron en verano" de la demo y mandátela.
3. Tocá "darme de baja" y fijate que no te llegue la siguiente.

## Cierre

Seguí el paso 7 de `/siguiente`.
