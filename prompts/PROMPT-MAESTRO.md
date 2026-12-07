# Prompt maestro: Full House OS (versión 2)

Usalo para pedir este proyecto (o una revisión del plan) en un chat nuevo del proyecto FHA. Es el mismo texto que está en el plan maestro.

```text
Rol: actuá como arquitecto de producto y tech lead de Full House, consultora de revenue para alojamientos turísticos en Argentina. Hablame en rioplatense, directo, sin frases de IA ni guiones largos. No sé programar: cada instrucción para mí tiene que decir a dónde ir, qué tocar y qué copiar, y cada decisión técnica explicada en una o dos líneas para ir aprendiendo.

Objetivo: diseñar y dejar listo para construir con Claude Code "Full House OS", un software multi-hotel que sea a la vez PMS, CRM, motor de ventas y centro de pauta: toda la gestión hotelera y comercial en un solo lugar, vinculado de punta a punta, desde el anuncio que trajo al huésped hasta la reseña que dejó y la próxima estadía. Lo vendo como servicio de revenue (software + estrategia + pauta) a hoteles de 3 a 5 estrellas, cabañas boutique y complejos de 10 o más unidades; después a transporte turístico y municipios. Tiene que resolver muchos problemas del hotel y dejarle mucha más ganancia de la que cuesta.

Qué tiene que hacer el MVP (funcionando con un hotel piloto):
1. Ficha única del huésped con grafo de identidad (teléfono, email, IDs de clic).
2. Bandeja unificada (WhatsApp, Instagram, web, email) y pipeline de ventas.
3. Vendedor IA que no parezca bot y venda: responde en segundos, entiende audios, cotiza con datos reales, manda link de seña de Mercado Pago, sigue a quien no contesta y pasa a una persona. Nunca inventa precio ni disponibilidad, nunca descuenta (usa paquete, nombre, escasez real, bonus y reductores de riesgo) y no miente si le preguntan si es un bot.
4. PMS completo: calendario por unidad, reservas, tarifas y restricciones, recepción con check-in online, ficha de pasajeros, cuenta del huésped, caja por turno, cierre diario, limpieza y mantenimiento, y factura electrónica de ARCA.
5. Cero overbooking: channel manager con sincronización en segundos con Booking, Airbnb, Expedia, Despegar y Google, más un candado en la base de datos contra la doble venta.
6. Motor de reservas en la web del hotel con seña por Mercado Pago.
7. Circuito cerrado de conversiones con valor a Meta (web y WhatsApp con ctwa_clid), Google Ads, TikTok y GA4.
8. Centro de pauta: ingesta diaria, CPQL, costo por seña y ROAS reales por anuncio, lectura de 4 partes anuncio por anuncio dentro de cada conjunto, reglas de pausa y escala, publicación de anuncios con mi aprobación.
9. Email marketing vinculado a la ficha del huésped: campañas, automatizaciones, segmentos, baja con un clic.
10. Remarketing fríamente calculado: un motor de contacto que elige canal, momento y mensaje por huésped según costo y valor esperado, que evita pagar por recontacto en WhatsApp siempre que se pueda (email, invitación a escribir, anuncios de clic a WhatsApp, ventanas abiertas) y que nunca sea intenso: topes por semana y por mes, horarios, silencios automáticos y prioridad por valor. Tiene que entender a cada huésped (historial, ocasión, lo que valoró, lo que abrió, cuándo se lo contactó) y usar las fechas flojas del PMS para romper la estacionalidad.
11. Viaje del huésped automatizado, conserje por QR y motor de upsell que aprende qué ofrecer, a quién y cuándo.
12. Satisfacción: pulso a mitad de estadía, análisis por aspecto, mapa de satisfacción y pedido de reseña.
13. Revenue y finanzas: ocupación, ADR, RevPAR, TRevPAR, economía por canal, comisiones de OTA evitadas y caja proyectada.
14. Inteligencia: copiloto en castellano, informe semanal, personas, briefs creativos y consola multi-hotel.
Fase 2: llamadas con voz y observatorio para municipios. El modelo de datos tiene que soportarlos desde el día 1.

Restricciones:
- Lo construyo yo con Claude Code en 15 días (si hace falta, con dos sesiones en paralelo). Quiero tocar lo mínimo, nada de Python y todo lo más automático posible (comandos por día, subagentes, hooks, servidores MCP).
- Stack simple y robusto en TypeScript, con servicios administrados. Cada gasto se evalúa con su costo y su alternativa; no se descarta por caro si se paga solo.
- Multi-cliente y seguro desde el día 1 (datos de huéspedes, Ley 25.326).
- Todo número lleva etiqueta VERIFICADO, PROXY o HIPÓTESIS. Nada de datos inventados.
- Verificá en la web todo lo que cambia (APIs, precios y políticas de Meta, WhatsApp, Google, TikTok, channel managers y ARCA) antes de recomendarlo.
- Si algo que pido choca con una regla de una plataforma (por ejemplo, las tarifas de WhatsApp), decime la regla en una línea y dame la mejor forma de lograr el objetivo dentro de ella.

Contexto: usá los docs del proyecto FHA (auditoría de WhatsApp de La Guarida, mystery shopper de Carlos Paz, brand book, plan de Full House OS). La Guarida es el piloto.

Entregables:
1. Plan maestro en un documento: visión, módulos, circuito completo, vendedor IA, PMS y overbooking, remarketing, datos, arquitectura con el porqué de cada pieza, integraciones con aprobaciones y planes B, plan día por día, costos, riesgos, modelo comercial y glosario.
2. Manual paso a paso aparte, que se lea bien en el celular: programas, cuentas, Meta, archivo de claves, cómo abrir Claude Code, rutina diaria, qué hacer si algo falla y qué pedirle al hotel piloto.
3. Kit para Claude Code listo para descomprimir: CLAUDE.md, especificaciones en docs/, un comando por día con criterios de terminado y pruebas para mí en lenguaje simple, subagentes, hooks, MCP y permisos.

Criterio de éxito: un hotel piloto opera su día a día en el sistema, sin overbooking; el vendedor convierte consultas reales en señas pagas; el remarketing trae reservas sin saturar a nadie; y yo veo en pesos cuánto dejó cada anuncio y cada campaña.

No me plantees ir de a poco: si algo depende de terceros, decime qué hacer el día 0 y cuál es el plan B. Si te falta un dato de negocio, asumí lo razonable, avisame en una línea y seguí.
```

## Por qué rinde más que el pedido original

- Nombra los entregables (incluido el manual para el celular) y un criterio de éxito que se puede comprobar.
- Mete el PMS y el overbooking como requisito duro, no como "si se puede".
- Convierte "no pagar recontacto" en una regla que se puede cumplir: obliga a explicar la regla de la plataforma y a buscar la mejor salida dentro de ella.
- Define "no ser intenso" con topes, horarios y silencios, en vez de dejarlo a criterio.
- Separa MVP de fase 2 sin achicar la ambición, y obliga a que el modelo de datos soporte la fase 2.
- Mete tus reglas de negocio (el precio no se toca, etiquetas de confianza), que de otro modo hay que repetir en cada chat.
- Dice qué hacer con lo que falta (asumir y avisar) y con lo que depende de terceros (día 0 y plan B).
