---
name: dia-01
description: Día 1 de Full House OS. Fundaciones. App Next.js, login, multi-cliente con RLS, identidad visual, tests, Sentry, Trigger.dev y deploy en Vercel.
disable-model-invocation: true
---

# Día 1: fundaciones

**Objetivo:** una app publicada en Vercel con login, organizaciones, alojamientos, roles y seguridad por fila, con la identidad de Full House y todas las herramientas de calidad andando.

**Leé antes:** `CLAUDE.md`, `docs/ARQUITECTURA.md`, `docs/MODELO-DATOS.md` (multi-cliente y seguridad por fila), `docs/MARCA-UI.md`.

## Plan

1. **Proyecto Next.js** en la carpeta actual sin pisar los archivos del kit (si `create-next-app` no lo permite en una carpeta con archivos, crealo en una carpeta temporal y mové todo): TypeScript, App Router, carpeta `src`, Tailwind, ESLint. Después `npx shadcn@latest init`.
2. **Herramientas:** Prettier, Vitest, Playwright, `dotenv-cli`, `supabase` (CLI como dependencia de desarrollo), `zod`, `date-fns`, `date-fns-tz`, `@supabase/ssr`, `@supabase/supabase-js`, `@anthropic-ai/sdk`, `@sentry/nextjs`, `@trigger.dev/sdk`.
3. **Scripts de `package.json`:** `dev`, `build`, `start`, `typecheck`, `lint`, `test`, `e2e`, `check` (typecheck + lint + test), `db:new`, `db:push`, `db:types`, `db:seed`, `trigger:dev`, `evals`. Los de base cargan `.env.local` con `dotenv-cli`. Para enlazar, empujar migraciones y generar tipos sin que Matías escriba nada, la CLI de Supabase usa `SUPABASE_ACCESS_TOKEN` y `SUPABASE_DB_PASSWORD` de `.env.local` (`db:types` con `--project-id`).
4. **Supabase:** `npx supabase init`, enlace con fhos-dev y primera migración: enums, `organizations`, `agency_clients`, `properties`, `memberships`, `profiles`, `audit_log`, funciones `user_org_ids`, `has_org_access`, `has_org_role`, políticas y triggers de `updated_at`. La migración crea la organización agencia "Full House". Los emails de `AGENCY_ADMIN_EMAILS` reciben rol `agency_admin` en la agencia al primer login.
5. **Login:** Supabase Auth con link mágico por email. Middleware que protege `(panel)`. Pantalla de login con la marca.
6. **Interfaz base:** tokens de marca (negro, #E8622A, Fraunces e Inter con `next/font`), modo claro y oscuro, barra lateral con todos los módulos del PRD (los que no existen aún, deshabilitados con "Próximamente"), selector de alojamiento, consola Full House para la agencia, pantalla "Nuevo alojamiento" y lista de alojamientos.
7. **Componentes base:** `ConfidenceBadge`, formato de plata en pesos y dólares, fechas en hora de Argentina, `DemoBanner`, estados vacíos.
8. **Sentry** en Next.js (cliente y servidor).
9. **Trigger.dev:** `npx trigger.dev@latest init` (Matías tiene que iniciar sesión en el navegador cuando aparezca). Tarea de prueba `hello` que escribe en `audit_log`.
10. **Vercel:** guiá a Matías a importar el repositorio en vercel.com y cargar las variables de entorno de desarrollo. Verificá con el MCP de Vercel que el deploy quede verde.
11. **Tests:** unitarios de formato de plata y fechas; RLS con dos organizaciones; punta a punta: el login renderiza y una ruta del panel redirige si no hay sesión.

## Subagentes en paralelo

- `arquitecto-datos`: paso 4.
- `disenador-ui`: pasos 6 y 7.
- `qa-tester`: paso 11, cuando 4 y 5 estén.

## Terminado cuando

- [ ] `npm run check` y `npm run e2e` pasan.
- [ ] La app está publicada en una URL de Vercel con login.
- [ ] Un usuario de un cliente no ve organizaciones de otro (test de RLS).
- [ ] Trigger.dev ejecutó la tarea `hello`.
- [ ] Sentry recibió un error de prueba.

## Pruebas para Matías

1. Entrá a la URL de Vercel desde el celular y desde la compu, poné tu email y entrá con el link que te llega.
2. Creá un alojamiento de prueba y fijate que aparezca en la lista.
3. Probá el modo oscuro.

## Cierre

Seguí el paso 7 de `/siguiente`.
