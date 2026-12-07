---
name: revisar
description: Revisión de calidad y seguridad de Full House OS antes de desplegar o al cerrar un bloque grande. Usalo cuando Matías escribe /revisar.
disable-model-invocation: true
---

# /revisar

Corré en paralelo:

1. Subagente `auditor-seguridad` con su checklist completo.
2. Subagente `qa-tester`: corre `npm run check` y `npm run e2e`, y reporta qué partes críticas no tienen test.
3. Vos, en paralelo:
   - Convenciones de `CLAUDE.md`: llamadas externas fuera de `src/integrations/`, uso de la clave secreta sin `org_id`, plata en `float`, fechas sin zona, `any` en TypeScript.
   - Vocabulario prohibido en interfaz y prompts: buscá con grep las palabras y frases de `docs/MARCA-UI.md` y los guiones largos.
   - Etiquetas de confianza: toda métrica en pantalla con `ConfidenceBadge`.
   - Caminos únicos: ninguna escritura en `reservations` o `reservation_units` fuera de `src/domain/pms/`; ningún envío de marketing o relación fuera de `requestContact()`; `npm run test:concurrency` en verde.
   - Si cambió algo de IA desde la última revisión: `npm run evals`.

Entregá un reporte único:

| Hallazgo | Gravedad | Dónde | Cómo se arregla |
| --- | --- | --- | --- |

Después, un párrafo para Matías: si se puede desplegar o no, y por qué. Ofrecé arreglar todo lo crítico y alto en esta misma sesión.
