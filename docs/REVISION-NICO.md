# Paquete de revisión técnica

Para Nico. Resume qué es el sistema, cómo está armado, qué se revisó de seguridad y dónde tu mirada suma más. Estado al 23/12/2026: funciona en desarrollo, **no hay producción todavía** y ningún hotel real lo usa.

## En dos minutos

Full House OS junta la gestión de un hotel (calendario, reservas, portales, recepción, caja, factura) con su venta (pauta, WhatsApp, vendedor con IA, email, conserje, satisfacción, números). Es multi-hotel: una sola base, cada hotel ve lo suyo por seguridad por fila de Postgres.

- **App:** Next.js 16 (App Router, server actions), TypeScript estricto, Tailwind. En Vercel, región `gru1`.
- **Datos:** Supabase (Postgres, Auth, Storage, Realtime, Vault), en `sa-east-1`.
- **Fondo:** Trigger.dev. **IA:** Claude API. **Errores:** Sentry.

Lo escribió Claude Code, dirigido por Matías, que no programa. Por eso las reglas están en pruebas automáticas y en la base, no en la costumbre de alguien.

## Cómo correrlo

1. Node 22 o más nuevo, `npm install`.
2. Matías te pasa las variables por un canal seguro: van en `.env.local` (la lista está en `.env.example`). No hay Docker ni Supabase local: se trabaja contra `fhos-dev`.
3. `npm run dev` y, en otra terminal, `npm run trigger:dev` para las tareas de fondo.

| Comando | Qué prueba |
| --- | --- |
| `npm run check` | Tipos, lint, pruebas de unidad y de aislamiento entre hoteles (12 minutos) |
| `npm run test:concurrency` | El candado contra la doble venta |
| `npm run e2e` | Punta a punta en celular y escritorio. Con poca memoria: `npm run build` y después correrlo con `E2E_BUILT=1` (todas menos `lecturas*.spec.ts`, que necesitan el servidor de desarrollo) |
| `npm run evals` | El vendedor IA. Gasta créditos: tope de USD 3 por corrida |

**Por dónde empezar a leer:** `CLAUDE.md`, `docs/ARQUITECTURA.md`, `docs/MODELO-DATOS.md`, `src/domain/pms/inventory.ts`, `src/domain/pms/deposit.ts`, `src/ai/seller/reply.ts`, `tests/e2e/recorrido-completo.spec.ts` (todo el recorrido de un huésped en un archivo).

## Decisiones que conviene discutir

| Decisión | Por qué | Qué se paga |
| --- | --- | --- |
| Candado de inventario en Postgres (`no_double_booking`, restricción de exclusión) y una sola función para reservar | Ningún error de la app puede vender dos veces | Todo cambio de inventario pasa por SQL |
| Permisos en RLS, y otra vez en cada server action | Dos barreras independientes | Políticas que hay que mantener en cada tabla |
| Webhooks guardados crudos antes de procesar, únicos por proveedor e id | Un aviso repetido no duplica nada | Una tabla más para limpiar |
| Tabla `outbox` propia para conversiones y portales, en vez de una cola | Se ve en SQL y se reintenta solo | Demora de hasta un minuto |
| Sin servicio de API aparte: server actions y route handlers | Menos piezas | Lógica atada a Next, salvo `src/domain/`, que es pura |
| Una sola base para todos los hoteles | Costo y comparaciones entre hoteles | El aislamiento depende de RLS |
| Huéspedes compartidos entre alojamientos de una misma empresa | Una cadena reconoce a su cliente | Un encargado de un alojamiento ve la ficha de contacto de los otros de su empresa |

## Seguridad

### Qué se revisó

Políticas de cada tabla, funciones con permisos elevados, server actions, rutas públicas, webhooks, archivos, secretos en el repositorio, dependencias y cabeceras.

### Qué se encontró y se cerró (día 19)

| Hallazgo | Gravedad | Arreglo |
| --- | --- | --- |
| Quien trabajaba en un solo alojamiento podía leer, por la API, datos de otros de la misma empresa | Alta | Política restrictiva por alojamiento en cada tabla y en los archivos (`20261228090000`, `20261228091000`) |
| Una persona podía cambiar el email de su perfil. Con el alta por email, eso permitía recibir el acceso de otra | Alta | Columna bloqueada, email único y sincronizado desde Auth (`20261228093000`) |
| Un dueño limitado a un alojamiento podía darse acceso a toda la empresa | Alta | `can_manage_team()` exige alcance completo |
| El pago simulado funcionaba en hoteles no marcados como demo | Alta | Solo si `properties.is_demo` |
| Permisos de tabla de más para `anon` | Media | Revocados, también por omisión |
| Webhooks sin límite de tamaño y sin reintento en Instagram | Media | Límites y reproceso cada 5 minutos |
| Faltaban cabeceras (CSP parcial, HSTS, nosniff, Referrer-Policy) | Media | `next.config.ts` |

Pruebas que lo cuidan: `tests/rls/modelo-completo.test.ts` (recorre todas las tablas), `tests/rls/equipo.test.ts`, `tests/rls/datos-huesped.test.ts`. No queda ningún hallazgo crítico ni alto abierto en nuestro código.

### Qué queda, a sabiendas

- **Dependencias:** avisos altos en `html-to-text` y `domutils`, que entran por `react-email`. Solo procesan emails que armamos nosotros. No hay versión corregida sin romper compatibilidad.
- **Límite de pedidos en memoria:** es por instancia de Vercel. Frena abusos simples, no un ataque distribuido.
- **CSP parcial:** controla marcos, `base-uri` y `object-src`, no los scripts en línea.
- **Claves de verificación** de los webhooks comparadas con `===` y no en tiempo constante. Las firmas sí usan comparación segura.
- **Webhooks de Mercado Pago y Channex** aceptan avisos sin firma mientras no estén en modo real. Hay que confirmarlo al salir a producción.
- **Avisos del asesor de Supabase:** 26 funciones `security definer` que puede llamar un usuario con sesión. Son a propósito y cada una revisa permisos adentro. Cuatro tablas con RLS y sin políticas: solo las usa el servidor.
- **Protección de contraseñas filtradas** apagada: se entra con link por email.
- **Clave secreta de Supabase:** se salta RLS. Se usa en webhooks, tareas de fondo y rutas públicas con token. Es el lugar donde un error cuesta más.

## Dónde tu mirada suma más

1. **Clave secreta:** buscá `createServiceClient` y `createServiceReader`. ¿Hay algún uso sin filtro de `org_id` o alojamiento?
2. **Rutas públicas:** `/g/[token]`, `/u/[code]`, `/r/[slug]` y `/api/`. ¿Se puede adivinar, repetir o abusar algo?
3. **Flujo de seña:** `src/domain/pms/deposit.ts`. ¿Qué pasa con pagos parciales, dobles, tardíos o devueltos?
4. **Candado:** `reserve_inventory()` y `tests/concurrency/`. ¿Se te ocurre una carrera que no estemos probando?
5. **Vendedor IA:** ¿un huésped puede hacerle decir un precio falso o sacarle datos de otro con lo que escribe?
6. **Migraciones a producción:** ¿cómo harías la vuelta atrás? Hoy se corrige con una migración nueva.
7. **Respaldos:** el plan es Supabase Pro con copia diaria. ¿Alcanza, o conviene recuperación a un punto en el tiempo?
8. **Costo de mantenimiento:** ¿qué simplificarías para que otra persona lo pueda tomar?

## Velocidad

Medido en `fhos-dev` (plan gratis) con un usuario de Full House, después de reescribir los permisos para que se resuelvan una vez por consulta y no una por fila:

| Lectura | Antes | Después |
| --- | --- | --- |
| Mensajes (3.900) | 246 ms | 2 ms |
| Eventos (3.000) | 190 ms | 2 ms |
| Huéspedes (800) | 51 ms | 1 ms |
| Oportunidades (580) | 43 ms | 1,5 a 9 ms |
| Reservas (480) | 31 ms | 1,5 ms |

La función más pesada es la proyección de revenue: unos 160 ms.

## Qué está simulado hoy

WhatsApp, Instagram, Mercado Pago, Resend, Meta, Google, TikTok y ARCA corren en modo simulado hasta tener cuentas y aprobaciones. Los adaptadores están en `src/integrations/` y se encienden con variables `*_MODE`. El detalle de qué falta para cada uno está en `PROGRESS.md`. **Ninguno se probó todavía con tráfico real:** es el mayor riesgo de la salida.
