---
name: dia-05
description: Día 5 de Full House OS. Vendedor IA v1. Cliente de Claude, instrucciones, herramientas, base de conocimiento, modos sombra, copiloto y piloto, pase a persona y guion del video de revisión de Meta.
disable-model-invocation: true
---

# Día 5: el vendedor IA

**Objetivo:** que el vendedor responda texto y audio, cotice con tarifa real, mande link de seña (simulado hasta el día 7) y derive cuando corresponde, empezando en modo sombra.

**Leé antes:** `docs/AGENTE-VENDEDOR.md` completo, `docs/MARCA-UI.md`, `docs/ARQUITECTURA.md` (flujo 2).

## Plan

1. **`src/ai/client.ts`:** modelo por propósito, caché de instrucciones en el bloque fijo, registro en `ai_runs` con costo calculado desde una tabla de precios por modelo (`src/ai/pricing.ts`), corte por presupuesto mensual del alojamiento.
2. **Cotizador y disponibilidad mínimos** en `src/domain/booking/` sobre las tablas `rates`, `calendar_blocks` y `reservations` (el día 7 suma iCal, Pxsol, Mercado Pago real y pantallas).
3. **Herramientas del vendedor** (`src/ai/seller/tools.ts`) según la tabla de `docs/AGENTE-VENDEDOR.md`. `create_payment_link` usa el modo simulado de Mercado Pago por ahora.
4. **Instrucciones** (`src/ai/prompts/seller.ts`) desde el borrador base, con versión. Datos del alojamiento armados desde `knowledge_items`, `policies`, resumen de tarifas y medios de pago.
5. **Editor de base de conocimiento y políticas** en el panel (formularios simples) para cargar los datos de La Guarida.
6. **Tarea `seller-reply`:** agrupar mensajes seguidos (esperar unos segundos y, si llegó otro mensaje después, terminar sin responder: responde la ejecución del último), bucle de herramientas (máximo 6 vueltas), filtro de salida (frases prohibidas, sin markdown, máximo 600 caracteres, máximo 2 mensajes), indicador de escritura y demora variable, envío según modo.
7. **Modos:** `off`, `shadow`, `copilot`, `autopilot` por alojamiento y por intención. En sombra: borrador visible en la bandeja con Aprobar, Editar y Descartar; aviso al encargado por WhatsApp con plantilla utility, y si responde "1" se aprueba.
8. **Pase a persona:** `handoff_to_human` pausa el bot en esa conversación, marca la conversación y avisa al encargado. Una persona que escribe pausa el bot 12 horas o hasta "Devolver al bot".
9. **Imágenes del huésped** se pasan a Claude; comprobantes de transferencia siempre derivan.
10. **Guion para la revisión de Meta:** creá `docs/APP-REVIEW.md` con el paso a paso del video que Matías tiene que grabar para los permisos de WhatsApp e Instagram (qué mostrar, en qué orden, qué decir en cada campo del formulario). Avisale que lo grabe y lo mande hoy.

## Subagentes en paralelo

- `ingeniero-ia`: pasos 1, 3, 4, 6 a 9.
- `analista-revenue`: paso 2.
- `disenador-ui`: paso 5 y la interfaz de borradores.
- `qa-tester`: tests de herramientas (sin lugar, estadía mínima, capacidad con chicos, disponibilidad no verificada), del filtro de salida y de los modos.

## Terminado cuando

- [ ] En modo sombra, un pedido de precio genera un borrador con cotización correcta y link de seña.
- [ ] En piloto automático, la respuesta llega al celular con demora natural.
- [ ] Pedir "pasame con alguien" pausa el bot y avisa al encargado.
- [ ] Cada respuesta deja su costo en `ai_runs`.
- [ ] `npm run check` pasa.

## Pruebas para Matías

1. Cargá en el panel la información de La Guarida (o de la demo) en Base de conocimiento y Políticas.
2. Mandá un audio: "Hola, quería saber precio para el finde del 12 al 14, somos dos adultos y un nene de 6".
3. Aprobá el borrador desde el panel y fijate cómo te llega.
4. Preguntale "¿sos un bot?" y después "pasame con alguien".
5. Grabá el video de `docs/APP-REVIEW.md` y mandá la revisión de Meta.

## Cierre

Seguí el paso 7 de `/siguiente`.
