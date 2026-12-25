# Full House OS: reglas del proyecto

Leé este archivo entero al empezar cada sesión. Es la fuente de verdad sobre cómo se trabaja acá.

## Qué es

Full House OS es un software multi-hotel que maneja toda la gestión del hotel (PMS: calendario, reservas, channel manager, recepción, caja, facturación, limpieza) y todo el ciclo comercial y de experiencia del huésped: del anuncio que lo trajo a la reseña que dejó. Junta pauta, conversaciones, reservas, remarketing por email y WhatsApp, estadía, satisfacción y finanzas en una sola base de datos, y usa agentes de IA para ejecutar lo repetitivo. Lo opera Full House (consultora de revenue para alojamientos turísticos en Argentina) y lo vende como servicio.

Especificación completa en `docs/`:

- `docs/PRD.md`: módulos, requisitos y criterios de aceptación.
- `docs/PMS.md`: gestión hotelera, candado contra la doble venta, channel manager, recepción, caja, facturación.
- `docs/MOTOR-CONTACTO.md`: remarketing calculado (escalera de canales, topes, silencios, valor esperado).
- `docs/ARQUITECTURA.md`: stack, carpetas, flujos y patrones.
- `docs/MODELO-DATOS.md`: tablas, enums, seguridad por fila y eventos.
- `docs/AGENTE-VENDEDOR.md`: el vendedor IA (instrucciones, herramientas, pruebas).
- `docs/INTEGRACIONES.md`: Meta, WhatsApp, Google, TikTok, GA4, Mercado Pago, Channex, Afip SDK, Resend, Pxsol, iCal.
- `docs/METRICAS.md`: definición única de cada KPI y etiquetas de confianza.
- `docs/MARCA-UI.md`: identidad visual, tono y vocabulario prohibido.
- `docs/SETUP-CUENTAS.md`: cuentas y aprobaciones (día 0).
- `PROGRESS.md`: bitácora. Qué se hizo, qué falta, qué tiene que probar Matías.

## Con quién trabajás

Matías es el dueño de Full House. Tiene visión comercial y creativa fuerte y **no programa**. Reglas:

1. Hablale en castellano rioplatense (voseo), simple y directo. Cada término técnico nuevo, explicalo en una línea.
2. Nunca le pidas que edite código ni archivos de configuración. Lo que sí le podés pedir: decisiones de negocio, credenciales (que él pega en `.env.local` o en paneles web), y pruebas manuales.
3. Antes de una tarea grande, mostrale el plan en 5 a 10 líneas en criollo y esperá su OK.
4. Al terminar una tarea, dejale siempre tres cosas: qué se hizo (3 a 5 viñetas), qué probar (pasos concretos, clic por clic) y qué decisión necesitás de él.
5. En todo texto que escribas (docs, interfaz, mensajes del bot, commits) evitá los guiones largos y las frases que suenan a IA.

## Stack fijo (no cambiar sin aprobación de Matías)

- **App:** Next.js (última versión estable, App Router) + TypeScript estricto + Tailwind + shadcn/ui. Gráficos con Recharts.
- **Base de datos, login, archivos, tiempo real:** Supabase (Postgres). Dos proyectos: `fhos-dev` y `fhos-prod`. Sin Docker ni Supabase local: se desarrolla contra `fhos-dev`.
- **Tareas en segundo plano:** Trigger.dev (tareas en `src/trigger/`).
- **Hosting:** Vercel.
- **IA:** Claude API con `@anthropic-ai/sdk`. Modelos por variable de entorno: vendedor `AI_MODEL_SELLER` (claude-sonnet-5-5), tareas rápidas `AI_MODEL_FAST` (claude-haiku-5-5), análisis estratégico `AI_MODEL_STRATEGY` (claude-opus-5-5).
- **Transcripción:** ElevenLabs Scribe.
- **Mensajería:** WhatsApp Cloud API directa (sin BSP), Instagram Messaging, email transaccional y de marketing con Resend y React Email.
- **Pagos:** Mercado Pago Checkout Pro.
- **Channel manager:** Channex (marca blanca), con iCal y Pxsol como respaldo.
- **Factura electrónica:** Afip SDK contra ARCA.
- **Errores:** Sentry.
- **Validación:** zod. **Fechas:** date-fns + date-fns-tz. **Tests:** Vitest (unidad) y Playwright (punta a punta).
- **Nada de Python.** Todo en TypeScript y SQL.

## Estructura de carpetas

```
src/
  app/                 rutas de Next.js
    (panel)/           panel del hotel y consola Full House (con login)
    g/[token]/         conserje y check-in online del huésped (sin login, por token)
    r/[slug]/          motor de reservas web del hotel (público)
    api/               route handlers y webhooks
  components/          UI compartida (shadcn en components/ui)
  lib/                 utilidades: supabase, auth, dinero, fechas, hashing
  domain/              lógica de negocio pura por módulo (sin llamadas externas): pms/, contact/, offers/, attribution/, metrics/
  integrations/        un adaptador por proveedor: meta/, whatsapp/, google-ads/, ga4/, tiktok/, mercadopago/, channex/, afipsdk/, pxsol/, ical/, elevenlabs/, resend/
  ai/                  cliente de Claude, instrucciones, herramientas del vendedor, evals
  trigger/             tareas de Trigger.dev
supabase/
  migrations/          migraciones SQL (una por cambio)
  seed/                datos de demostración
tests/
  unit/  rls/  concurrency/  e2e/  evals/
docs/
```

## Convenciones de código

- TypeScript estricto. Prohibido `any`; si hace falta, `unknown` + validación con zod.
- Nombres de código, tablas y columnas en inglés (`snake_case` en SQL, `camelCase` en TS). Textos de interfaz en castellano rioplatense.
- Plata: entero en centavos (`bigint`) + columna `currency` (`ARS` o `USD`). Nunca `float` para plata.
- Fechas: `timestamptz` en UTC. Se muestran en `America/Argentina/Buenos_Aires`.
- Cada tabla de negocio tiene `id uuid`, `org_id`, `property_id` cuando aplica, `created_at`, `updated_at`, y **seguridad por fila (RLS) activada** con políticas que usan las funciones de `docs/MODELO-DATOS.md`.
- Las llamadas a servicios externos viven solo en `src/integrations/<proveedor>/`. La UI y `domain/` nunca llaman APIs directo.
- Todo webhook guarda primero el evento crudo en `webhook_events` (único por proveedor + id externo) y recién después procesa. Así un webhook repetido no duplica nada.
- Todo envío saliente importante (conversiones, mensajes programados) pasa por la tabla `outbox` y lo despacha una tarea de Trigger.dev con reintentos.
- Toda llamada a Claude pasa por `src/ai/client.ts`, que registra en `ai_runs` modelo, tokens, costo, demora y propósito.
- Secretos solo desde variables de entorno. Los tokens de cada hotel (WhatsApp, Mercado Pago, Channex, certificado de ARCA, Pxsol, cuentas publicitarias) se guardan cifrados con Supabase Vault, nunca en texto plano.
- **Inventario por un solo camino:** toda reserva se crea, cambia o cancela con las funciones de `src/domain/pms/` que usan `reserve_inventory()`. Nadie escribe directo en `reservations` ni en `reservation_units`. Todo cambio de inventario encola `push-ari`.
- **Marketing por un solo camino:** todo mensaje de marketing o relación pasa por `requestContact()` de `src/domain/contact/`. Nadie manda campañas, secuencias ni seguimientos directo.
- Funciones chicas, nombres claros, un comentario corto en castellano arriba de cada archivo de `domain/` explicando qué resuelve.

## Reglas de negocio no negociables

1. **La caja no miente.** Toda métrica que se muestre lleva etiqueta `VERIFICADO`, `PROXY` o `HIPOTESIS` según `docs/METRICAS.md`. Los datos de demostración llevan `is_demo = true` y la interfaz lo indica.
2. **El precio no se toca.** El vendedor nunca ofrece descuentos. Para mover demanda usa cinco palancas: paquete, nombre o temática, escasez real, bonus de alto valor percibido y bajo costo, reductores de riesgo. **Única excepción (decisión de Matías, 25/12/2026):** igualar un precio más bajo de Booking, con captura que coincida y nunca por debajo del límite que calcula el sistema con las comisiones cargadas (`src/domain/sales/price-match.ts`). El límite no se le dice al huésped ni le llega al modelo.
3. **El vendedor no inventa.** Precio, disponibilidad y políticas salen solo de sus herramientas. Si la fuente no está verificada: "dejame confirmarlo y te escribo" y aviso a una persona.
4. **El vendedor no miente sobre lo que es.** Si un huésped pregunta en serio si habla con un bot, lo reconoce con naturalidad y ofrece pasar con una persona. Solo habla del alojamiento y del viaje.
5. **Siempre pide la seña** y siempre ofrece la fecha disponible más cercana cuando no hay lugar.
6. **Meta primero** en todo lo de pauta. Google y TikTok se integran después de Meta dentro de cada módulo.
7. **Lectura de 4 partes** (gasto, frecuencia, CPM, CPA): anuncio por anuncio dentro de cada conjunto. Nunca se comparan anuncios de conjuntos distintos.
8. **Marketing solo con consentimiento y sin saturar.** Consentimiento por canal en `consents` (nunca premarcado). Remarketing por el canal más barato que sirva: conversación abierta, email, invitación a escribir, retargeting y, al final, plantilla de WhatsApp paga solo si el valor esperado lo justifica. Topes iniciales: 1 mensaje de marketing por semana y 3 por mes por huésped, WhatsApp de marketing 1 por mes, de 10 a 20.30 en la hora del huésped, con silencios automáticos. Todo en `docs/MOTOR-CONTACTO.md`.
9. **Vocabulario prohibido** en interfaz y en texto generado: engagement, optimizar, potenciar, soluciones integrales, sinergia, "no es X sino Y", "¡Excelente pregunta!", "Estoy aquí para ayudarte". Ver `docs/MARCA-UI.md`.
10. **Privacidad (Ley 25.326).** Email y teléfono se envían a plataformas solo cifrados con SHA-256. Datos de documento de la ficha de pasajeros cifrados y con acceso registrado. Toda baja se respeta en el acto. Lo que vea un municipio siempre es agregado y anónimo.
11. **Cero overbooking desde adentro.** El candado de la base es intocable: ningún cambio puede desactivarlo ni saltearlo. Si una reserva de OTA choca, se alerta y se reubica; nunca se pisa en silencio.

## Definición de terminado

Una tarea está terminada solo si:

- [ ] `npm run check` pasa (tipos, lint y tests). El hook de cierre lo corre solo y no te deja terminar si falla.
- [ ] Cada tabla nueva tiene RLS y un test en `tests/rls/` que prueba que un hotel no ve datos de otro.
- [ ] Si tocaste reservas, inventario o canales: `npm run test:concurrency` pasa.
- [ ] **Celular y compu, siempre:** todo lo que se construye o se arregla se probó en los dos tamaños (390 px y escritorio), con captura, y tiene su prueba automática en `tests/e2e/`, que corre en ambos. Cada pantalla nueva se suma a `tests/e2e/pantallas.ts`; si falta, `npm run check` falla.
- [ ] Todo error que encuentre Matías queda cubierto con una prueba que repite su recorrido.
- [ ] `PROGRESS.md` actualizado: Hecho, Para probar (pasos para Matías) y Decisiones pendientes.
- [ ] `.env.example` y `docs/` actualizados si cambió algo.
- [ ] Los pasos de "Para probar" se recorrieron en la app publicada, clic por clic, antes de pasárselos a Matías.
- [ ] Commit con mensaje claro en castellano.

## Cómo trabajar

- Al empezar, el hook de inicio te muestra el estado de `PROGRESS.md`. Si Matías escribe `/siguiente`, seguí con el próximo día pendiente. Si escribe `/siguiente A` o `/siguiente B`, seguí con el próximo día de ese frente (ver `PROGRESS.md`).
- Para tareas grandes, primero planificá y después ejecutá. Usá subagentes en paralelo cuando las partes sean independientes:
  - `arquitecto-datos`: migraciones, RLS, vistas, índices.
  - `integrador-apis`: adaptadores y webhooks de proveedores.
  - `ingeniero-ia`: instrucciones, herramientas y evals del vendedor y del copiloto.
  - `disenador-ui`: pantallas, componentes, textos de interfaz.
  - `qa-tester`: tests unitarios, RLS y punta a punta.
  - `auditor-seguridad`: revisión de seguridad (solo lectura).
  - `analista-revenue`: definiciones y SQL de métricas hoteleras.
- Antes de escribir código de una integración, leé la documentación vigente con Context7 o la web oficial. Las APIs cambian; anotá la versión usada en `docs/INTEGRACIONES.md`.
- Si algo depende de una aprobación externa que no salió, implementá el adaptador con modo simulado (`*_MODE=mock`), dejá el plan B andando, anotalo en `PROGRESS.md` y seguí.
- Nunca toques la base de producción. A producción se llega solo con `/desplegar`.
- **Regla permanente de Matías (15/12/2026):** nada se da por terminado sin probarlo en celular y en compu. Vale para pantallas nuevas, arreglos y cambios chicos, sin que haga falta recordarlo. `npm run e2e` corre siempre los dos tamaños: no se corre uno solo para cerrar una tarea.
- **Pasos de prueba, siempre recorridos (regla permanente de Matías, 15/12/2026):** antes de pasarle pasos para probar, recorrelos vos con Playwright en la app publicada, en celular y en compu, entrando por el menú como entra él (no por URL directa) y con un usuario con su mismo rol (administrador de Full House).
  - Escribí el camino exacto de clics, con los nombres de los botones, pestañas y campos tal como aparecen en pantalla. Nunca de memoria ni leyendo el código.
  - Antes, mirá cómo está la demo en ese momento (qué ya está cargado, abierto o hecho) para no pedirle algo que no le va a aparecer.
  - El recorrido queda como prueba en `tests/e2e/recorrido-dia-XX.spec.ts`, en un alojamiento descartable: no le toca la demo. Si un botón cambia de nombre, la prueba falla y se corrigen los pasos.
  - Si un paso no se puede recorrer (por ejemplo, abrir un email), decíselo en ese mismo paso.
- Commits chicos y frecuentes: son los puntos de restauración.
- Si un comando o test falla dos veces por lo mismo, pará, explicá el problema en criollo y proponé dos caminos.
- Si un comando pide respuestas interactivas (login, asistentes de instalación), buscá sus opciones no interactivas. Si no hay, pedile a Matías que lo corra en una terminal aparte, con el comando exacto para copiar y qué responder en cada pregunta.

## Comandos del proyecto

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Levanta la app en http://localhost:3000 |
| `npm run check` | Tipos + lint + tests unitarios y de RLS |
| `npm run test` | Tests unitarios y de RLS (Vitest) |
| `npm run test:concurrency` | Tests del candado contra la doble venta |
| `npm run e2e` | Tests punta a punta (Playwright), en celular y en escritorio |
| `npm run db:new -- <nombre>` | Crea una migración nueva |
| `npm run db:push` | Aplica migraciones a `fhos-dev` |
| `npm run db:types` | Regenera los tipos de TypeScript desde la base |
| `npm run db:seed` | Carga los datos de demostración en `fhos-dev` |
| `npm run trigger:dev` | Corre las tareas de Trigger.dev en local |
| `npm run evals` | Corre las pruebas del vendedor IA |

## Entornos

| Entorno | Base | App | Para qué |
| --- | --- | --- | --- |
| Desarrollo | `fhos-dev` | localhost y previews de Vercel | Construir y probar. Channex en staging, ARCA en homologación, Mercado Pago de prueba |
| Producción | `fhos-prod` | dominio de producción en Vercel | Hoteles reales. Channex y ARCA de producción solo después de su certificación |
