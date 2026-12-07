---
name: explicame
description: Explica a Matías en criollo qué se construyó en la última sesión de Full House OS y por qué, para que vaya aprendiendo. Usalo cuando escribe /explicame o pregunta qué se hizo o por qué.
disable-model-invocation: true
argument-hint: "[tema opcional]"
---

# /explicame

Si Matías pasó un tema ($ARGUMENTS), explicá ese tema. Si no, explicá lo hecho desde la última explicación (mirá `git log`, el "Historial" de `PROGRESS.md` y los archivos cambiados).

Formato (5 minutos de lectura, sin código salvo que lo pida):

1. **En una frase:** qué se agregó y qué problema del hotel resuelve.
2. **Cómo funciona por dentro:** el recorrido paso a paso con una analogía del mundo hotelero (por ejemplo: "el webhook es el timbre de recepción; el motor de tareas es el botones que hace los mandados").
3. **Por qué se hizo así:** cada decisión importante en una o dos líneas, con la alternativa descartada.
4. **Palabras nuevas:** 3 a 6 términos técnicos que aparecieron, cada uno en una línea.
5. **Qué mirar para entenderlo mejor:** una pantalla de la app o un panel (Supabase, Trigger.dev, Vercel) donde se ve funcionando.
6. **Una pregunta para vos:** algo de negocio que este avance abre (por ejemplo, "¿qué ofertas tiene sentido cargar para parejas?").

Tono: mentor directo, sin condescendencia. Nada de frases de IA ni guiones largos.
