// Elección de la próxima oferta con muestreo de Thompson: para cada oferta se sortea una tasa de
// aceptación posible según lo que pasó hasta ahora (distribución Beta de mostradas y aceptadas) y se la
// multiplica por el margen. Las que funcionan salen más, las nuevas tienen su oportunidad y las que no
// rinden se van apagando solas. Con pocos datos se arranca de la tasa de la cartera. Lógica pura.

export type Counts = { shown: number; accepted: number };
export type Arm = {
  id: string;
  marginCents: number;
  /** Lo que pasó en este hotel, con este tipo de huésped y en este momento. */
  own: Counts;
  /** Lo que pasó en toda la cartera con esta categoría en este momento. */
  prior: Counts;
};
export type Rng = () => number;

/** Tasa de arranque sin ningún dato y cuánto pesa (HIPÓTESIS: 1 de cada 10). */
const BASE_RATE = 0.1;
const BASE_WEIGHT = 10;
/** La cartera pesa como mucho 10 ofertas mostradas: con datos propios, mandan los propios. */
const PRIOR_WEIGHT = 10;

export function betaFor(arm: Pick<Arm, "own" | "prior">): {
  a: number;
  b: number;
} {
  const rate =
    (arm.prior.accepted + BASE_RATE * BASE_WEIGHT) /
    (arm.prior.shown + BASE_WEIGHT);
  return {
    a: rate * PRIOR_WEIGHT + arm.own.accepted,
    b:
      (1 - rate) * PRIOR_WEIGHT + Math.max(arm.own.shown - arm.own.accepted, 0),
  };
}

function normal(rng: Rng): number {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

/** Gamma(k, 1) por Marsaglia y Tsang. */
function gamma(k: number, rng: Rng): number {
  if (k < 1) return gamma(k + 1, rng) * Math.pow(1 - rng(), 1 / k);
  const d = k - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(rng);
    const v = (1 + c * x) ** 3;
    if (
      v > 0 &&
      Math.log(1 - rng()) < 0.5 * x * x + d - d * v + d * Math.log(v)
    )
      return d * v;
  }
}

export function sampleBeta(a: number, b: number, rng: Rng): number {
  const x = gamma(a, rng);
  return x / (x + gamma(b, rng));
}

/** La oferta que conviene mostrar ahora. Las que no dejan margen no se empujan. */
export function chooseArm(
  arms: readonly Arm[],
  rng: Rng = Math.random,
): string | null {
  let best: string | null = null;
  let top = 0;
  for (const arm of arms) {
    if (arm.marginCents <= 0) continue;
    const { a, b } = betaFor(arm);
    const value = sampleBeta(a, b, rng) * arm.marginCents;
    if (value > top) {
      top = value;
      best = arm.id;
    }
  }
  return best;
}
