---
name: siguiente
description: Sigue con el próximo paso pendiente del plan de 19 días de Full House OS. Acepta A o B para trabajar en uno de los dos frentes en paralelo. Usalo cuando Matías escribe /siguiente o pide continuar.
disable-model-invocation: true
argument-hint: "[A|B]"
---

# /siguiente $ARGUMENTS

1. Leé `PROGRESS.md` completo y `CLAUDE.md`.
2. Elegí el día:
   - Sin argumento: el día en curso si tiene tareas a medio hacer (anotadas en "Estado actual"); si no, el primer día sin tildar del "Plan de 19 días".
   - Con `A` o `B`: el primer día sin tildar de ese frente (sección "Dos frentes en paralelo"). Antes de empezar, traé lo último de `main` a la rama del frente (`git pull origin main` estando en la rama `frente-a` o `frente-b`) para tener lo que terminó el otro frente.
3. Abrí `.claude/skills/dia-XX/SKILL.md` de ese día (dos dígitos: `dia-03`) y seguilo al pie de la letra.
4. Antes de construir, mostrale a Matías en 5 a 10 líneas en criollo:
   - qué vas a construir hoy y para qué le sirve al hotel,
   - qué necesitás de él (datos, credenciales, decisiones),
   - qué va a poder probar al final.
   Esperá su OK.
5. Revisá "Aprobaciones externas" en `PROGRESS.md`. Si algo que necesita el día no salió, usá el modo simulado y anotalo; no frenes.
6. Ejecutá el día. Usá subagentes en paralelo donde el skill del día lo indica.
6b. Si el día tocó instrucciones o herramientas del vendedor: al cierre (y solo ahí) corré la suite completa `npm run evals`. Antes, decile a Matías cuánto va a costar (`npm run evals:costo`); el tope es USD 3 por corrida. En el medio del día, solo la suite o los casos que hagan falta.
7. Al final, cumplí la "Definición de terminado" de `CLAUDE.md` y actualizá `PROGRESS.md`:
   - tildá el día si quedó completo, o dejá en "Estado actual" exactamente qué falta,
   - "Para probar" con los pasos del día, ya recorridos clic por clic en la app publicada (regla de `CLAUDE.md`),
   - "Decisiones pendientes",
   - una línea en "Historial" con fecha, frente (si aplica) y hash del commit.
   - Si trabajaste en un frente: con `npm run check` en verde, pasá la rama a `main` (`git switch main`, `git pull`, `git merge frente-x`, `git push`) y volvé a la rama del frente. Si hay conflictos, explicale a Matías qué chocó y resolvelo antes de seguir.
8. Cerrá con un mensaje corto: qué quedó andando, qué tiene que probar (link a la sección) y cuál es el próximo paso.

Si el día es muy largo para una sola sesión, partilo en bloques que terminen con algo funcionando y commiteado, y dejá anotado el siguiente bloque.

## Preparar los dos frentes (al terminar el día 9, solo si Matías eligió el plan de 15 días)

Explicale primero en criollo: "Vamos a tener dos copias de trabajo del mismo proyecto, cada una con su propia sesión de Claude Code. Cada una construye partes distintas y al final del día juntamos todo en la versión principal".

1. **Contratos primero**, en `main`, antes de separar:
   - `src/domain/contact/` con la interfaz completa de `requestContact()` (`docs/MOTOR-CONTACTO.md`) y una versión provisoria que acepta todo por email en horario permitido y registra en `contact_log`. El día 14 la reemplaza por la real.
   - Tipos de los eventos nuevos y de las tareas de Trigger.dev que se van a cruzar entre frentes.
   - Commit y push.
2. Ramas: `git branch frente-a` y `git branch frente-b`.
3. Segunda carpeta para el frente B: `git worktree add ../full-house-os-b frente-b`. La carpeta actual pasa a la rama `frente-a` (`git switch frente-a`).
4. Copiá las claves sin mostrarlas: `node -e "require('fs').copyFileSync('.env.local','../full-house-os-b/.env.local')"`. Después `npm install` dentro de `../full-house-os-b`.
5. Reglas de convivencia, anotadas en `PROGRESS.md`:
   - Las dos usan `fhos-dev`. El modelo de datos ya existe desde el día 2, así que casi no hacen falta migraciones. Si un frente necesita una, la aplica, la anota en "Migraciones entre frentes" y el otro trae `main` antes de seguir. Si la CLI de Supabase se queja del orden, usá `npm run db:push -- --include-all`.
   - `npm run dev` del frente B en el puerto 3001.
   - `npm run trigger:dev` corre solo en el frente A; el frente B prueba sus tareas con los tests o le pide al A que las corra.
   - Si un día necesita algo que el otro frente todavía no terminó, se construye contra el contrato del paso 1 o contra los datos de demostración, y se anota en "Estado actual" para conectarlo cuando llegue a `main`.
6. Decile a Matías exactamente qué hacer: "Abrí una segunda sesión de Claude Code eligiendo la carpeta `full-house-os-b` y escribí `/siguiente B`. En esta sesión escribí `/siguiente A`".
7. Al terminar los dos frentes, el día 19 se hace en `main` en la carpeta original. Al final del día 19, `git worktree remove ../full-house-os-b`.
