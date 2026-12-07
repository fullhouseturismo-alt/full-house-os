---
name: dia-00
description: Día 0 de Full House OS. Verifica programas, claves, conexiones MCP y repositorio, y deja todo listo para construir.
disable-model-invocation: true
---

# Día 0: todo conectado

**Objetivo:** que Claude Code vea Supabase, Vercel, Sentry, Playwright y Context7, que exista el repositorio en GitHub y que sepamos qué claves y aprobaciones faltan.

**Leé antes:** `CLAUDE.md`, `docs/SETUP-CUENTAS.md`, `PROGRESS.md`.

## Plan

1. **Programas.** Corré `node -v` (20 o más), `npm -v` y `git --version`. Si falta algo, guiá a Matías a instalarlo y esperá.
2. **Claves.** Si no existe `.env.local`, pedile a Matías que copie `.env.example` como `.env.local` y lo complete con `docs/SETUP-CUENTAS.md` (sección E). Después escribí y corré un script `scripts/check-env.mjs` que lea `.env.local` e imprima **solo el nombre de cada variable y si está vacía o completa, nunca el valor**. Mostrale la lista agrupada por servicio.
3. **Servidores MCP.**
   - Pedile a Matías el Project ID (project ref) de `fhos-dev` (no es secreto) y reemplazá `REEMPLAZAR_CON_REF_DE_FHOS_DEV` en `.mcp.json`.
   - Pedile que cierre y vuelva a abrir Claude Code en la carpeta, que apruebe los servidores del proyecto y que escriba `/mcp` para iniciar sesión en Supabase, Vercel y Sentry (se abre el navegador).
   - Probá cada uno: listar tablas de fhos-dev (Supabase), listar proyectos (Vercel), identidad (Sentry), buscar la documentación de Next.js (Context7) y abrir una página en blanco (Playwright).
   - Si Matías usa Mac, cambiá `cmd /c npx` por `npx` en `.mcp.json`.
4. **Repositorio.** `git init`, primer commit con el kit ("kit inicial de Full House OS"), pedile a Matías la URL del repositorio privado de GitHub, conectalo como `origin` y hacé push. Si Git pide iniciar sesión, guialo.
5. **Aprobaciones.** Preguntale qué hizo de la sección C de la guía (Meta) y de Google y TikTok, y completá la tabla "Aprobaciones externas" de `PROGRESS.md` con fechas.
6. **Material del piloto.** Preguntale qué tiene de la sección D (La Guarida) y anotá lo que falta en "Decisiones pendientes".
7. **Agenda.** Proponé a Matías los horarios de los días que más lo necesitan (5, 7, 8, 9, 14 y 19) y anotalo.

## Terminado cuando

- [ ] Los cinco servidores MCP responden.
- [ ] El repositorio está en GitHub con el primer commit.
- [ ] `scripts/check-env.mjs` existe y la lista de claves faltantes está en `PROGRESS.md`.
- [ ] La tabla de aprobaciones está completa.

## Pruebas para Matías

1. Escribí `/estado`: tiene que mostrar los servicios conectados.
2. Entrá a tu repositorio en GitHub y fijate que estén los archivos del kit.

## Cierre

Seguí el paso 7 de `/siguiente`. El próximo es `/siguiente` (día 1).
