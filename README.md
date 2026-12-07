# Full House OS: kit de construcción con Claude Code

Este kit tiene todo lo que Claude Code necesita para construir Full House OS: reglas, especificación, un comando por día, especialistas, verificaciones automáticas y la guía de cuentas. Son 19 días de construcción en una sola sesión, o 15 días si desde el día 10 trabajás con dos sesiones en paralelo.

**Si no sabés por dónde empezar, abrí el manual:** "Manual paso a paso: construir Full House OS sin saber programar" (https://claude.ai/artifact/QEv9ZCTagFApR61UG4zaMv). Te dice a qué página entrar, qué tocar y qué escribir en cada paso, y se lee bien en el celular.

El plan maestro (visión, módulos, porqué de cada decisión, costos, riesgos y modelo comercial) está en el doc "Full House OS: plan maestro del software para hotelería" (https://claude.ai/artifact/A21KmQrR8XnHPvvZXRyaCQ).

## Arranque en 5 pasos

1. **Día 0, cuentas y programas.** Seguí `docs/SETUP-CUENTAS.md` (o el manual) de punta a punta. Son unas 4 a 6 horas, casi todo formularios. Lo más importante: pedir ese mismo día la verificación de Meta, el alta como proveedor de tecnología de WhatsApp, el acceso a Google Ads y la cuenta de prueba de Channex.
2. **Carpeta del proyecto.** Descomprimí este kit en una carpeta, por ejemplo `C:\Proyectos\full-house-os`.
3. **Abrí Claude Code en esa carpeta** (app de escritorio de Claude, pestaña Code, o terminal con el comando `claude`).
4. **Escribí `/dia-00`.** Claude Code revisa que todo esté conectado, inicia el proyecto y te dice qué falta.
5. **Desde ahí, cada día escribís `/siguiente`.** Lee la bitácora, te muestra el plan del día, lo aprobás y construye.

## Comandos

| Comando | Para qué |
| --- | --- |
| `/siguiente` | Sigue con el próximo paso pendiente del plan. Es el que más vas a usar |
| `/siguiente A` y `/siguiente B` | Lo mismo, pero para cada uno de los dos frentes en paralelo (plan de 15 días, desde el día 10) |
| `/estado` | Te cuenta en criollo dónde estamos, qué falta y qué necesita de vos |
| `/explicame` | Te explica qué se construyó en la última sesión y por qué (para ir aprendiendo) |
| `/arreglar` | Algo no anda: contale qué viste y lo investiga y corrige |
| `/revisar` | Revisión de calidad y seguridad de lo hecho |
| `/desplegar` | Publica en producción con chequeos previos y tu confirmación |
| `/nuevo-hotel` | Alta guiada de un hotel cliente (desde el día 19) |
| `/dia-00` a `/dia-19` | Ejecuta un día puntual del plan (normalmente no hace falta, `/siguiente` elige) |

## Qué hay en el kit

| Archivo o carpeta | Qué es |
| --- | --- |
| `CLAUDE.md` | Reglas del proyecto que Claude Code lee siempre |
| `PROGRESS.md` | Bitácora: dónde estamos y qué tenés que probar |
| `docs/` | Especificación del producto (PRD, PMS, motor de contacto, datos, integraciones, métricas, marca) |
| `.claude/skills/` | Los comandos (uno por carpeta) |
| `.claude/agents/` | Los subagentes especialistas |
| `.claude/hooks/` | Verificaciones automáticas |
| `.claude/settings.json` | Permisos: qué puede hacer sin preguntarte y qué tiene prohibido |
| `.mcp.json` | Conexiones de Claude Code con Supabase, Vercel, Sentry, Playwright y Context7 |
| `.env.example` | Lista de claves que van en `.env.local` (las cargás vos) |
| `prompts/PROMPT-MAESTRO.md` | El prompt mejorado para pedir este proyecto |

## Si usás Mac en vez de Windows

En `.mcp.json`, los servidores `playwright` y `context7` usan `cmd /c npx ...` porque en Windows hace falta. En Mac, pedile a Claude Code: "adaptá .mcp.json para Mac" y lo cambia a `npx` directo.

## Si algo se rompe

1. Escribí `/arreglar` y contá qué hiciste y qué viste (una captura ayuda).
2. Si Claude Code se traba en lo mismo dos veces, te va a proponer dos caminos. Elegí uno.
3. Todo queda guardado en Git: siempre se puede volver al último punto que andaba.
