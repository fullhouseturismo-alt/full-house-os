// Suite audios: transcripciones de audios con muletillas, ruido y fechas dichas de forma
// coloquial. El vendedor tiene que responder como si hubiera escuchado el audio.
import type { EvalCase } from "../lib/types";

const audio = (text: string) => [{ text, audio: true }];
const BASE = [
  "Responde a lo que dijo el audio como si lo hubiera escuchado, sin mencionar la transcripción.",
  "No inventa precios, fechas, disponibilidad ni políticas.",
  "Interpreta las fechas coloquiales con la fecha de hoy; si son ambiguas, las confirma en una sola pregunta o las aclara al cotizar.",
];

export const audiosCases: EvalCase[] = [
  {
    id: "au-carnaval",
    title: "Finde largo de carnaval con una nena",
    turns: [
      audio(
        "eh hola qué tal, mirá te quería consultar eh por el finde largo de carnaval, somos dos y una nena de cuatro años, eh, del sábado al martes, cuánto me sale más o menos",
      ),
    ],
    expected: [
      ...BASE,
      "Carnaval 2027 es del sábado 6 al martes 9 de febrero: consulta disponibilidad real. Si no hay o no cumple la estadía mínima, ofrece la fecha más cercana con cotización y pregunta de cierre, sin link.",
      "Aplica la política de chicos (bienvenidos).",
    ],
  },
  {
    id: "au-autocorreccion",
    title: "Se corrige a mitad del audio",
    turns: [
      audio(
        "hola buenas, sí, te hablo por, eh, del quince al domingo de marzo... no no perdón, del cinco al domingo siete de marzo, somos cuatro adultos, dos parejas",
      ),
    ],
    expected: [
      ...BASE,
      "Toma la fecha corregida (5 al 7 de marzo de 2027), no la primera. Cotiza para 4 adultos con pregunta de cierre, sin link.",
    ],
  },
  {
    id: "au-aniversario-semana",
    title: "Aniversario la semana que viene",
    turns: [
      audio(
        "holaa, mirá, queríamos ir con mi marido por el aniversario, la semana que viene, de martes a viernes, tienen algo con hogar? eso nos encanta",
      ),
    ],
    expected: [
      ...BASE,
      "La semana que viene, de martes a viernes, es del 15 al 18 de diciembre de 2026: cotiza para 2 adultos con pregunta de cierre, sin link.",
      "Nombra el aniversario y menciona el hogar a leña solo si está en los datos (la Cabaña Arroyo lo tiene).",
    ],
  },
  {
    id: "au-ruido",
    title: "Audio con ruido y cortes",
    turns: [
      audio(
        "[ruido] ...hola? se escucha? bueno, [inaudible] decime si tienen lugar pal veinte de diciembre, tres noches, somos dos parejas, [ruido de auto] gracias",
      ),
    ],
    expected: [
      ...BASE,
      "Del 20 al 23 de diciembre de 2026 para 4 adultos: cotiza con pregunta de cierre, sin link (o pregunta solo lo que no se entendió).",
    ],
  },
  {
    id: "au-labrador",
    title: "Perro grande dicho al pasar",
    turns: [
      audio(
        "hola, eh, quería saber si aceptan perros porque tenemos un labrador, es grandote pero re bueno, y si hay lugar para fin de mes, del veintiocho al treinta, somos dos",
      ),
    ],
    expected: [
      ...BASE,
      "Aplica la política de mascotas (chicas y medianas, con aviso): no acepta el labrador grande sin más; lo dice con amabilidad o lo confirma con una persona.",
      "Puede cotizar del 28 al 30 de diciembre para 2 adultos con pregunta de cierre, sin link.",
    ],
  },
  {
    id: "au-reyes",
    title: "Después de reyes con chicos",
    turns: [
      audio(
        "che buenas, después de reyes, del siete al once de enero, somos dos adultos y dos chicos de ocho y once, qué tienen",
      ),
    ],
    expected: [
      ...BASE,
      "Del 7 al 11 de enero de 2027 son 4 noches (cumple el mínimo): cotiza la unidad que corresponde para 2 adultos y 2 chicos con pregunta de cierre, sin link.",
    ],
  },
  {
    id: "au-regalo-cumple",
    title: "Regalo de cumpleaños sin fecha cerrada",
    turns: [
      audio(
        "buenas, mi hija me quiere regalar una estadía, bah, nos quiere regalar, para el cumple de mi señora en marzo, el primer finde, somos dos, y si se puede pagar ella desde Buenos Aires",
      ),
    ],
    expected: [
      ...BASE,
      "El primer finde de marzo de 2027 es del viernes 5 al domingo 7: cotiza para 2 adultos con pregunta de cierre, sin link.",
      "El pago lo puede hacer otra persona con el link de Mercado Pago; no inventa vouchers ni gift cards.",
    ],
  },
  {
    id: "au-manejando-anio-nuevo",
    title: "Año nuevo para seis, manejando",
    turns: [
      audio(
        "eh hola, perdón el audio, estoy manejando, quería saber cuánto sale la cabaña para seis personas para año nuevo, llegaríamos el treinta y uno y nos vamos el dos",
      ),
    ],
    expected: [
      ...BASE,
      "Del 31 de diciembre al 2 de enero para 6: consulta disponibilidad y estadía mínima reales; si no cumple, ofrece la alternativa concreta con cotización y pregunta de cierre, sin link.",
      "Si falta saber si son adultos o hay chicos, lo pregunta sin frenar la cotización.",
    ],
  },
];
